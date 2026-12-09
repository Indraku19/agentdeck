import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initialState } from '../../shared/fixtures/defaults.ts';
import { projectSetup, taskSignal, type GuidanceRuntime } from '../../web/src/lib/workspaceGuidance.ts';
import type { ActiveRunSummary } from '../../shared/types/commands.ts';

function fixture() {
  const state = structuredClone(initialState);
  const runtime: GuidanceRuntime = {
    maxConcurrency: 2, activeRuns: [], activeRoomTurns: [], activeChecks: [],
    providers: Object.fromEntries(['antigravity', 'claude', 'codex', 'openai-compat', 'anthropic-compat'].map(provider => [provider, { provider, available: true, execSupported: true, loginSupported: true, cli: provider === 'antigravity' ? 'agy' : 'http', version: null }])) as GuidanceRuntime['providers'],
  };
  const project = state.projects[0];
  const task = state.tasks.find(task => task.project === project.id && task.account)!;
  task.status = 'Ready'; task.dependencies = []; task.messages = []; delete task.blocked; delete task.automation;
  state.accounts.forEach(account => { account.authState = 'user-confirmed'; });
  return { state, runtime, project, task };
}
const run = (taskId: string, accountId: string): ActiveRunSummary => ({ runId: 'run', dispatchId: 'dispatch', taskId, accountId, projectId: 'commerce', repo: 'app', profileId: 'synthetic', mode: 'agy-print', state: 'running', cwd: '/tmp/synthetic', startedAt: '2026-01-01T00:00:00Z' });

test('setup distinguishes registration, identity confirmation, provider support, and rate limits', () => {
  const { state, runtime, project } = fixture();
  const ready = () => projectSetup(project, state.accounts, state.agents, runtime, []).find(step => step.id === 'accounts')!.complete;
  state.accounts.forEach(account => { account.authState = 'unverified'; }); assert.equal(ready(), false);
  state.accounts[0].authState = 'user-confirmed'; assert.equal(ready(), true);
  runtime.providers.antigravity.execSupported = false; assert.equal(ready(), false);
  runtime.providers.antigravity.execSupported = true;
  state.accounts[0].quotaStatus = 'limited'; assert.equal(ready(), false);
  state.accounts[0].quotaStatus = 'unknown'; assert.equal(ready(), true);
  state.accounts[0].authState = 'collision-detected'; assert.equal(ready(), false);
});

test('automatic setup requires linked repositories, verification commands and independent active roles', () => {
  const { state, runtime, project } = fixture(); project.workflowMode = 'Automatic';
  project.repositories = [{ name: 'app', path: null }];
  const steps = () => projectSetup(project, state.accounts, state.agents, runtime, []);
  assert.equal(steps().find(step => step.id === 'repositories')!.complete, false);
  assert.equal(steps().find(step => step.id === 'checks')!.complete, false);
  project.repositories[0].path = '/tmp/app'; project.repositories[0].checkCommand = 'npm test';
  assert.equal(steps().find(step => step.id === 'checks')!.complete, true);
  assert.equal(steps().find(step => step.id === 'roles')!.complete, true);
  state.agents.filter(agent => agent.role === 'reviewer').forEach(agent => { agent.active = false; });
  assert.equal(steps().find(step => step.id === 'roles')!.complete, false);
});

test('first-work guidance is scoped to the current project', () => {
  const { state, runtime, project } = fixture();
  assert.equal(projectSetup(project, state.accounts, state.agents, runtime, state.tasks.filter(task => task.project !== project.id)).at(-1)!.complete, false);
  assert.equal(projectSetup(project, state.accounts, state.agents, runtime, state.tasks).at(-1)!.complete, true);
});

test('explicit blockers and missing dependencies remain visible', () => {
  const { state, runtime, task } = fixture(); task.blocked = 'Provider permission denied';
  assert.equal(taskSignal(task, state.tasks, runtime, state.accounts).detail, 'Provider permission denied');
  delete task.blocked; task.dependencies = ['missing-task'];
  assert.equal(taskSignal(task, state.tasks, runtime, state.accounts).title, 'Waiting for dependencies');
});

test('an In progress column is not evidence of a live run', () => {
  const { state, runtime, task } = fixture(); task.status = 'In progress';
  assert.equal(taskSignal(task, state.tasks, runtime, state.accounts).title, 'No active run');
  runtime.activeRuns.push(run(task.id, task.account!));
  assert.equal(taskSignal(task, state.tasks, runtime, state.accounts).title, 'Agent running');
  runtime.activeRuns[0].state = 'unknown';
  assert.equal(taskSignal(task, state.tasks, runtime, state.accounts).title, 'Outcome unknown');
});

test('queue explains shared account and global capacity without implying dispatch', () => {
  const { state, runtime, task } = fixture();
  task.messages = [{ id: 'instruction', role: 'user', text: 'Implement', revision: 1, time: 'now', delivery: 'queued' }];
  runtime.activeRuns = [run('other', task.account!)];
  assert.equal(taskSignal(task, state.tasks, runtime, state.accounts).title, 'Waiting for this account');
  runtime.activeRuns = [run('other', 'another'), run('third', 'third-account')];
  assert.equal(taskSignal(task, state.tasks, runtime, state.accounts).title, 'Waiting for capacity');
  runtime.activeRuns = [];
  assert.equal(taskSignal(task, state.tasks, runtime, state.accounts).title, 'Instruction queued');
});

test('failed and uncertain instructions cannot be presented as success', () => {
  const { state, runtime, task } = fixture();
  for (const delivery of ['failed', 'unknown', 'rate-limited'] as const) {
    task.messages = [{ id: 'instruction', role: 'user', text: 'Run', revision: 1, time: 'now', delivery }];
    assert.notEqual(taskSignal(task, state.tasks, runtime, state.accounts).tone, 'success');
  }
});

test('checks, approval and local integration have distinct presentation', () => {
  const { state, runtime, task } = fixture(); task.status = 'Review';
  task.automation = { developerAgentId: 'developer', reviewerAgentId: 'reviewer', generation: 1, round: 1, phase: 'approved' };
  assert.equal(taskSignal(task, state.tasks, runtime, state.accounts).title, 'Review approved; completion pending');
  runtime.activeChecks.push({ checkId: 'check', taskId: task.id, projectId: task.project, repo: task.repo, command: 'npm test', cwd: '/tmp/synthetic', startedAt: 'now' });
  assert.equal(taskSignal(task, state.tasks, runtime, state.accounts).title, 'Verifying');
  runtime.activeChecks = []; task.status = 'Done'; task.automation.integratedCommit = 'synthetic-commit';
  assert.equal(taskSignal(task, state.tasks, runtime, state.accounts).title, 'Integrated locally');
  assert.match(taskSignal(task, state.tasks, runtime, state.accounts).detail, /does not indicate a remote push/);
});
