import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { WorkspaceStore } from '../../src/server/store.ts';
import { WorkspaceRuntime } from '../../src/runtime/runtime.ts';
import { parseAgentPlan, ACTION_FILE } from '../../src/runtime/agent-protocol.ts';
import { integrateReviewedTask } from '../../src/runtime/integrate.ts';
import type { RuntimeAdapter, StartTurnInput } from '../../src/runtime/providers/agy-adapter.ts';
import type { WorkspaceCommand } from '../../shared/types/commands.ts';

class DivisionAdapter implements RuntimeAdapter {
  readonly mode = 'agy-print' as const;
  turns: Array<{ input: StartTurnInput; finish: (text?: string, code?: number) => void }> = [];
  capabilities() { return { agyAvailable: true, agyVersion: 'test', acpSupported: true, printSupported: true, cmuxAvailable: false, cmuxSocketReachable: false }; }
  startTurn(input: StartTurnInput) {
    let ended = false;
    const turn = { input, finish: (text = '', code = 0) => { if (ended) return; ended = true; if (text) input.onEvent({ type: 'assistant', text }); input.onEvent({ type: 'exit', code, signal: null }); } };
    this.turns.push(turn);
    return { stop: () => turn.finish('', 1) };
  }
}
const envelope = (value: unknown) => 'Plan\n```agentdeck\n' + JSON.stringify(value) + '\n```';
async function until(check: () => boolean, label: string) {
  const deadline = Date.now() + 6000;
  while (Date.now() < deadline) { if (check()) return; await new Promise(r => setTimeout(r, 20)); }
  assert.fail(`Timed out: ${label}`);
}
function setup() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'division-test-')));
  const repo = join(root, 'repo'); mkdirSync(repo);
  const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git('init', '-b', 'main');
  writeFileSync(join(repo, 'package.json'), '{"type":"module","scripts":{"test":"node --test"}}');
  git('add', '.'); git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', 'init');
  const store = new WorkspaceStore(join(root, 'data'));
  const command = (action: WorkspaceCommand) => store.command({ id: randomUUID(), baseVersion: store.snapshot().version, action });
  command({ type: 'account.auth.set', accountId: 'personal', authState: 'user-confirmed' });
  command({ type: 'account.auth.set', accountId: 'work', authState: 'user-confirmed' });
  command({ type: 'project.create', name: 'Division', workflowMode: 'Automatic', description: 'Real test repo', repositories: [{ name: 'app', path: repo, checkCommand: 'npm test' }] });
  const adapter = new DivisionAdapter();
  const runtime = new WorkspaceRuntime({ store, adapter });
  const spec = { key: 'a', title: 'Implement greeting', agent: 'backend', repo: 'app', description: 'Write greet.js and real tests.', acceptance: ['greeting is tested'], dependsOn: [] };
  async function plan() { await runtime.delegateViaPmInRoom('division', 'Build the greeting', true); const pm = adapter.turns.at(-1)!; pm.finish(envelope({ tasks: [spec] })); await until(() => store.snapshot().state.tasks.some(t => t.project === 'division'), 'plan applied'); return store.snapshot().state.tasks.find(t => t.project === 'division')!; }
  function decision(turn: DivisionAdapter['turns'][number], action: string, summary = 'Verified actual changes') {
    const generation = Number(/"generation":(\d+)/.exec(turn.input.prompt)?.[1]);
    writeFileSync(join(turn.input.cwd, ACTION_FILE), JSON.stringify({ action, generation, summary }));
    turn.finish(summary);
  }
  function implement(turn: DivisionAdapter['turns'][number]) {
    writeFileSync(join(turn.input.cwd, 'greet.js'), 'export const greet = () => "hello";\n');
    writeFileSync(join(turn.input.cwd, 'greet.test.js'), 'import {test} from "node:test"; import assert from "node:assert/strict"; import {greet} from "./greet.js"; test("greeting",()=>assert.equal(greet(),"hello"));\n');
  }
  return { root, repo, store, command, adapter, runtime, spec, plan, decision, implement, git, async close() { await runtime.close(); store.close(); rmSync(root, { recursive: true, force: true }); } };
}

test('PM plan validation rejects cycles, missing dependencies and incomplete implementation prompts', () => {
  const spec = { key: 'a', title: 'A', agent: 'backend', repo: 'app', description: 'Implement A', acceptance: ['tested'], dependsOn: [] };
  assert.equal(parseAgentPlan('No new plan'), null);
  assert.throws(() => parseAgentPlan(envelope({ tasks: [{ ...spec, dependsOn: ['a'] }] })), /cycle/);
  assert.throws(() => parseAgentPlan(envelope({ tasks: [{ ...spec, dependsOn: ['missing'] }] })), /does not exist/);
  assert.throws(() => parseAgentPlan(envelope({ tasks: [{ ...spec, acceptance: [] }] })), /acceptance/);
});

test('Antigravity dispatch defaults follow project mode and preserve explicit execution modes', async () => {
  const cases = [
    { project: 'Automatic', expected: 'auto' },
    { project: 'Manual workflow', expected: 'accept-edits' },
    { project: 'Plan & approve', expected: 'accept-edits' },
    { project: 'Automatic', requested: 'plan', expected: 'plan' },
    { project: 'Automatic', requested: 'accept-edits', expected: 'accept-edits' },
  ] as const;
  for (const scenario of cases) {
    const t = setup();
    try {
      t.command({ type: 'project.update', projectId: 'division', workflowMode: scenario.project });
      t.command({ type: 'task.create', project: 'division', title: 'Execution mode', repo: 'app', account: 'personal' });
      const task = t.store.snapshot().state.tasks.find(task => task.project === 'division')!;
      t.command({ type: 'instruction.queue', taskId: task.id, text: 'Inspect this task.' });
      t.runtime.dispatch({ taskId: task.id, ...('requested' in scenario ? { workflowMode: scenario.requested } : {}) });
      assert.equal(t.adapter.turns[0].input.workflowMode, scenario.expected);
    } finally { await t.close(); }
  }
});

test('PM owns complete task instructions; developer submission hands to reviewer; only reviewed, checked and integrated work becomes Done', async () => {
  const t = setup();
  try {
    const task = await t.plan();
    const coordMsg = t.store.roomMessages('division').find(m => m.senderName === 'Team coordination');
    assert.ok(coordMsg, 'expected Team coordination announcement');
    assert.equal(coordMsg.senderType, 'system');
    assert.equal(coordMsg.agentId, null);
    assert.equal(coordMsg.accountId, null);
    assert.equal(task.description, t.spec.description);
    assert.deepEqual(task.acceptance, t.spec.acceptance);
    await until(() => t.adapter.turns.length === 2, 'developer dispatched');
    const developer = t.adapter.turns[1];
    assert.equal(t.adapter.turns[0].input.workflowMode, 'plan');
    assert.equal(developer.input.workflowMode, 'auto');
    assert.equal(developer.input.taskId, task.id);
    assert.match(developer.input.prompt, /assigned developer/);
    assert.equal(t.store.snapshot().state.tasks.find(x => x.id === task.id)!.messages[0].authorAgentId, 'pm', JSON.stringify(t.store.snapshot().state.tasks.find(x => x.id === task.id)));
    assert.equal(t.store.snapshot().state.tasks.find(x => x.id === task.id)!.messages[0].targetAgentId, task.agentId);
    t.implement(developer); t.decision(developer, 'review');
    await until(() => t.adapter.turns.length === 3, 'automatic review handoff');
    let fresh = t.store.snapshot().state.tasks.find(x => x.id === task.id)!;
    assert.equal(fresh.status, 'Review'); assert.equal(fresh.agentId, 'reviewer');
    assert.equal(fresh.messages[0].targetAgentId, task.agentId);
    assert.equal(t.adapter.turns[2].input.cwd, developer.input.cwd);
    assert.match(t.adapter.turns[2].input.prompt, /independent reviewer/);
    t.decision(t.adapter.turns[2], 'approve');
    await until(() => t.store.snapshot().state.tasks.find(x => x.id === task.id)?.status === 'Done', 'accepted integration');
    fresh = t.store.snapshot().state.tasks.find(x => x.id === task.id)!;
    assert.equal(fresh.automation?.phase, 'approved'); assert.ok(fresh.automation?.integratedCommit);
    assert.match(readFileSync(join(t.repo, 'greet.js'), 'utf8'), /hello/);
    assert.equal(t.git('status', '--porcelain'), '');
    assert.equal(t.store.taskChanges(task.id).merged, true);
    assert.equal(t.store.taskChecks(task.id).filter(c => c.status === 'passed').length, 2);
  } finally { await t.close(); }
});

test('reviewer requests revisions and the developer receives feedback before a second independent review', async () => {
  const t = setup();
  try {
    const task = await t.plan(); await until(() => t.adapter.turns.length === 2, 'developer');
    t.implement(t.adapter.turns[1]); t.decision(t.adapter.turns[1], 'review');
    await until(() => t.adapter.turns.length === 3, 'reviewer');
    t.decision(t.adapter.turns[2], 'revise', 'Add an explanatory comment.');
    await until(() => t.adapter.turns.length === 4, 'revision developer');
    assert.match(t.adapter.turns[3].input.prompt, /Add an explanatory comment/);
    writeFileSync(join(t.adapter.turns[3].input.cwd, 'greet.js'), '// A friendly greeting.\nexport const greet = () => "hello";\n');
    t.decision(t.adapter.turns[3], 'review');
    await until(() => t.adapter.turns.length === 5, 'second reviewer');
    t.decision(t.adapter.turns[4], 'approve');
    await until(() => t.store.snapshot().state.tasks.find(x => x.id === task.id)?.status === 'Done', 'revision approved');
  } finally { await t.close(); }
});

test('a developer cannot self-approve and empty/no-output runs never complete autonomously', async () => {
  for (const action of ['approve', 'none', 'review']) {
    const t = setup();
    try {
      const task = await t.plan(); await until(() => t.adapter.turns.length === 2, 'developer');
      if (action === 'approve') t.implement(t.adapter.turns[1]);
      if (action === 'none') t.adapter.turns[1].finish(); else t.decision(t.adapter.turns[1], action);
      await until(() => t.store.snapshot().state.tasks.find(x => x.id === task.id)?.automation?.phase === 'blocked', 'invalid submission rejected');
      const fresh = t.store.snapshot().state.tasks.find(x => x.id === task.id)!;
      assert.equal(fresh.automation?.phase, 'blocked'); assert.notEqual(fresh.status, 'Done');
      assert.equal(t.adapter.turns.length, 2);
    } finally { await t.close(); }
  }
});

test('human interruption supersedes an active developer and the new instruction is dispatched without approving stale work', async () => {
  const t = setup();
  try {
    const task = await t.plan(); await until(() => t.adapter.turns.length === 2, 'developer');
    const old = t.adapter.turns[1]; t.implement(old);
    old.input.onEvent({ type: 'conversation', conversationId: 'superseded-native-conversation' });
    t.runtime.interruptTask(task.id, 'Use a clear explanatory comment before review.');
    await until(() => t.adapter.turns.length === 3, 'replacement run');
    assert.match(t.adapter.turns[2].input.prompt, /Use a clear explanatory comment/);
    assert.equal(t.adapter.turns[2].input.conversationId, undefined);
    assert.equal(t.adapter.turns[2].input.workflowMode, 'auto');
    assert.equal(t.store.snapshot().state.tasks.find(x => x.id === task.id)?.automation?.generation, 2, JSON.stringify(t.store.snapshot().state.tasks.find(x => x.id === task.id)));
    old.finish(envelope({ action: 'approve', generation: 1, summary: 'stale' }));
    assert.notEqual(t.store.snapshot().state.tasks.find(x => x.id === task.id)?.status, 'Done');
    t.decision(t.adapter.turns[2], 'review');
    await until(() => t.adapter.turns.length === 4, 'review after replacement');
    t.decision(t.adapter.turns[3], 'approve');
    await until(() => t.store.snapshot().state.tasks.find(x => x.id === task.id)?.status === 'Done', 'replacement accepted');
  } finally { await t.close(); }
});

test('invalid PM plan is atomic and a second conversion of the same PM message does not duplicate tasks', async () => {
  const t = setup();
  try {
    await t.runtime.delegateViaPmInRoom('division', 'Build', true);
    t.adapter.turns[0].finish(envelope({ tasks: [t.spec, { ...t.spec, key: 'b', agent: 'reviewer' }] }));
    assert.equal(t.store.snapshot().state.tasks.filter(x => x.project === 'division').length, 0);
    await until(() => /PM plan needs attention/.test(t.store.roomMessages('division').at(-1)!.text), 'invalid PM plan rejected');
    assert.match(t.store.roomMessages('division').at(-1)!.text, /PM plan needs attention/);
    await t.plan(); await until(() => t.adapter.turns.length >= 3, 'valid plan');
    const message = t.store.roomMessages('division').find(m => m.senderRole === 'orchestrator' && m.delegatedTaskIds?.length)!;
    const first = t.store.createAgentPlan('division', message.id, [t.spec], 'reviewer');
    const second = t.store.createAgentPlan('division', message.id, [t.spec], 'reviewer');
    assert.deepEqual(second.map(x => x.id), first.map(x => x.id));
    assert.equal(t.store.snapshot().state.tasks.filter(x => x.project === 'division').length, 1);
  } finally { await t.close(); }
});

test('PM can interrupt existing work from Kanban and issue scoped replacement prompts without duplicating tasks', async () => {
  const t = setup();
  try {
    const task = await t.plan(); await until(() => t.adapter.turns.length === 2, 'developer');
    t.runtime.interruptTask(task.id, '@pm Make this task the top priority and request a useful comment.');
    await until(() => t.adapter.turns.length === 3, 'PM direction');
    assert.match(t.adapter.turns[2].input.taskId, /^room:/);
    t.adapter.turns[2].finish(envelope({ updates: [{ taskId: task.id, instruction: 'Add a useful comment and complete the greeting tests.', priority: 'High' }] }));
    await until(() => t.adapter.turns.length === 4, 'PM replacement instruction');
    const fresh = t.store.snapshot().state.tasks.find(x => x.id === task.id)!;
    assert.equal(fresh.priority, 'High'); assert.equal(fresh.automation?.generation, 2);
    assert.match(t.adapter.turns[3].input.prompt, /Add a useful comment/);
    assert.equal(t.store.snapshot().state.tasks.filter(x => x.project === 'division').length, 1);
    const replacement = fresh.messages.find(m => m.text === 'Add a useful comment and complete the greeting tests.')!;
    assert.equal(replacement.authorAgentId, 'pm');
  } finally { await t.close(); }
});

test('multiple PM tasks retain their full prompts and dependency keys are resolved against actual task IDs', async () => {
  const t = setup();
  try {
    await t.runtime.delegateViaPmInRoom('division', 'Build independent modules then integrate', true);
    t.adapter.turns[0].finish(envelope({ tasks: [{ ...t.spec, dependsOn: ['b'] }, { ...t.spec, key: 'b', title: 'Dependency first' }] }));
    await until(() => t.store.snapshot().state.tasks.filter(x => x.project === 'division').length === 2, 'tasks planned');
    const tasks = t.store.snapshot().state.tasks.filter(x => x.project === 'division');
    assert.equal(tasks.length, 2);
    assert.deepEqual(tasks[0].dependencies, [tasks[1].id]);
    assert.equal(tasks[0].description, t.spec.description);
    assert.equal(tasks[1].description, t.spec.description);
    await until(() => t.adapter.turns.length === 2, 'dependency starts');
    assert.equal(t.adapter.turns[1].input.taskId, tasks[1].id);
  } finally { await t.close(); }
});

test('integration refuses a dirty linked repository and preserves its local changes', async () => {
  const t = setup();
  try {
    const task = await t.plan(); await until(() => t.adapter.turns.length === 2, 'developer');
    t.implement(t.adapter.turns[1]); t.decision(t.adapter.turns[1], 'review');
    await until(() => t.adapter.turns.length === 3, 'reviewer');
    writeFileSync(join(t.repo, 'personal.txt'), 'Keep this local work.');
    t.decision(t.adapter.turns[2], 'approve');
    await until(() => t.store.snapshot().state.tasks.find(x => x.id === task.id)?.automation?.phase === 'blocked', 'integration blocked');
    assert.equal(readFileSync(join(t.repo, 'personal.txt'), 'utf8'), 'Keep this local work.');
    assert.notEqual(t.store.snapshot().state.tasks.find(x => x.id === task.id)?.status, 'Done');
    assert.throws(() => integrateReviewedTask(t.store.snapshot().state.tasks.find(x => x.id === task.id)!), /local changes/);
  } finally { await t.close(); }
});

test('a reviewer cannot edit implementation and approve those edits as an independent review', async () => {
  const t = setup();
  try {
    const task = await t.plan(); await until(() => t.adapter.turns.length === 2, 'developer');
    t.implement(t.adapter.turns[1]); t.decision(t.adapter.turns[1], 'review');
    await until(() => t.adapter.turns.length === 3, 'reviewer');
    writeFileSync(join(t.adapter.turns[2].input.cwd, 'greet.js'), 'export const greet = () => "changed by reviewer";');
    t.decision(t.adapter.turns[2], 'approve');
    await until(() => t.store.snapshot().state.tasks.find(x => x.id === task.id)?.automation?.phase === 'blocked', 'invalid reviewer or role blocked');
    assert.equal(t.store.snapshot().state.tasks.find(x => x.id === task.id)?.automation?.phase, 'blocked');
    assert.notEqual(t.store.snapshot().state.tasks.find(x => x.id === task.id)?.status, 'Done');
  } finally { await t.close(); }
});

test('an Automatic-mode goal addressed to PM does not trigger mentioned specialists directly in Team room', async () => {
  const t = setup();
  try {
    await t.runtime.postRoomMessage('division', '@pm Divide this between @backend and @frontend.', true);
    assert.equal(t.adapter.turns.length, 1);
    assert.match(t.adapter.turns[0].input.prompt, /PM Orchestrator/);
  } finally { await t.close(); }
});

test('direct instructions to a dependent autonomous task stay queued until dependencies are approved and an isolated worktree exists', async () => {
  const t = setup();
  try {
    t.command({ type: 'agent.update', agentId: 'frontend', accountId: 'personal' });
    await t.runtime.delegateViaPmInRoom('division', 'Build dependency then integration', true);
    t.adapter.turns[0].finish(envelope({ tasks: [t.spec, { ...t.spec, key: 'b', title: 'Integrate after greeting', agent: 'frontend', dependsOn: ['a'] }] }));
    await until(() => t.adapter.turns.length === 2, 'first developer');
    const tasks = t.store.snapshot().state.tasks.filter(x => x.project === 'division');
    t.runtime.interruptTask(tasks[1].id, 'Use this updated integration instruction after dependencies finish.');
    assert.equal(t.adapter.turns.length, 2, 'must not start early in the linked repository');
    assert.equal(t.store.snapshot().state.tasks.find(x => x.id === tasks[1].id)?.worktree, undefined);
    assert.throws(() => t.runtime.dispatch({ taskId: tasks[1].id }), /dependencies/);
    t.implement(t.adapter.turns[1]); t.decision(t.adapter.turns[1], 'review');
    await until(() => t.adapter.turns.length === 3, 'review first task');
    t.decision(t.adapter.turns[2], 'approve');
    await until(() => t.adapter.turns.length === 4, 'dependent integration');
    const fresh = t.store.snapshot().state.tasks.find(x => x.id === tasks[1].id)!;
    assert.ok(fresh.worktree);
    assert.equal(t.adapter.turns[3].input.cwd, fresh.worktree.path);
    assert.notEqual(t.adapter.turns[3].input.cwd, t.repo);
    assert.match(readFileSync(join(fresh.worktree.path, 'greet.js'), 'utf8'), /hello/);
    assert.match(t.adapter.turns[3].input.prompt, /updated integration instruction/);
  } finally { await t.close(); }
});

test('independent reviewer receives the latest PM scope directions, not only the original acceptance wording', async () => {
  const t = setup();
  try {
    const task = await t.plan(); await until(() => t.adapter.turns.length === 2, 'developer');
    t.runtime.interruptTask(task.id, '@pm Clarify that visual inspection is deferred to integration.');
    await until(() => t.adapter.turns.length === 3, 'PM');
    t.adapter.turns[2].finish(envelope({ updates: [{ taskId: task.id, instruction: 'Visual inspection is deferred to final integration. Complete this module and real unit tests now.' }] }));
    await until(() => t.adapter.turns.length === 4, 'updated developer');
    t.implement(t.adapter.turns[3]); t.decision(t.adapter.turns[3], 'review');
    await until(() => t.adapter.turns.length === 5, 'reviewer');
    assert.match(t.adapter.turns[4].input.prompt, /Authoritative task directions/);
    assert.match(t.adapter.turns[4].input.prompt, /@pm: Visual inspection is deferred/);
  } finally { await t.close(); }
});

test('PM explicitly reassigns active implementation using registered handles, with a fresh generation and preserved worktree', async () => {
  const t = setup();
  try {
    t.command({ type: 'agent.update', agentId: 'frontend', handle: 'ui-specialist' });
    const task = await t.plan(); await until(() => t.adapter.turns.length === 2, 'original developer');
    const original = t.adapter.turns[1];
    original.input.onEvent({ type: 'assistant', text: 'Original developer partial output.' });
    t.runtime.interruptTask(task.id, '@pm Assign the UI scope to @ui-specialist.');
    await until(() => t.adapter.turns.length === 3, 'PM');
    assert.match(t.adapter.turns[2].input.prompt, /recipient: @backend, developer: @backend, reviewer: @reviewer/);
    t.adapter.turns[2].finish(envelope({ updates: [{ taskId: task.id, agent: '@ui-specialist', instruction: 'Implement the greeting with the UI team.' }] }));
    await until(() => t.adapter.turns.length === 4, 'new developer');
    const fresh = t.store.snapshot().state.tasks.find(x => x.id === task.id)!;
    assert.equal(fresh.agentId, 'frontend');
    assert.equal(fresh.automation?.developerAgentId, 'frontend');
    assert.equal(fresh.automation?.generation, 2);
    assert.equal(fresh.automation?.phase, 'implementing');
    assert.equal(fresh.messages.find(m => m.text === 'Implement the greeting with the UI team.')?.targetAgentId, 'frontend');
    assert.equal(fresh.messages.find(m => m.text === 'Original developer partial output.')?.authorAgentId, 'backend');
    assert.equal(t.adapter.turns[3].input.cwd, original.input.cwd);
    assert.equal(t.adapter.turns[3].input.conversationId, undefined);
    t.implement(t.adapter.turns[3]); t.decision(t.adapter.turns[3], 'review');
    await until(() => t.adapter.turns.length === 5, 'independent reviewer');
    t.decision(t.adapter.turns[4], 'approve');
    await until(() => t.store.snapshot().state.tasks.find(x => x.id === task.id)?.status === 'Done', 'reassigned work accepted');
  } finally { await t.close(); }
});

test('PM reassignment during review returns to implementation instead of asking a developer to approve', async () => {
  const t = setup();
  try {
    const task = await t.plan(); await until(() => t.adapter.turns.length === 2, 'developer');
    t.implement(t.adapter.turns[1]); t.decision(t.adapter.turns[1], 'review');
    await until(() => t.adapter.turns.length === 3, 'reviewer');
    t.runtime.interruptTask(task.id, 'Implement the revised UI scope.', 'pm', 'frontend');
    await until(() => t.adapter.turns.length === 4, 'replacement developer');
    const fresh = t.store.snapshot().state.tasks.find(x => x.id === task.id)!;
    assert.equal(fresh.agentId, 'frontend');
    assert.equal(fresh.automation?.phase, 'implementing');
    assert.equal(fresh.automation?.verdict, undefined);
    assert.equal(fresh.automation?.worktreeFingerprint, undefined);
    assert.match(t.adapter.turns[3].input.prompt, /assigned developer/);
    assert.match(t.adapter.turns[3].input.prompt, /"action":"review"/);
    t.decision(t.adapter.turns[3], 'review');
    await until(() => t.adapter.turns.length === 5, 'reviewer after reassignment');
    t.decision(t.adapter.turns[4], 'approve');
    await until(() => t.store.snapshot().state.tasks.find(x => x.id === task.id)?.status === 'Done', 'fresh review accepted');
  } finally { await t.close(); }
});

test('invalid PM reassignment is rejected before applying any update in the batch', async () => {
  const t = setup();
  try {
    const task = await t.plan(); await until(() => t.adapter.turns.length === 2, 'developer');
    t.runtime.interruptTask(task.id, '@pm Correct assignment.');
    await until(() => t.adapter.turns.length === 3, 'PM');
    t.adapter.turns[2].finish(envelope({ updates: [
      { taskId: task.id, instruction: 'Must not apply', priority: 'High' },
      { taskId: task.id, agent: 'reviewer', instruction: 'Invalid implementation owner' },
    ] }));
    const fresh = t.store.snapshot().state.tasks.find(x => x.id === task.id)!;
    assert.equal(fresh.agentId, 'backend');
    assert.equal(fresh.automation?.generation, 1);
    assert.equal(fresh.priority, task.priority);
    assert.ok(!fresh.messages.some(m => m.text === 'Must not apply'));
    await until(() => /PM plan needs attention/.test(t.store.roomMessages('division').at(-1)!.text), 'invalid PM plan rejected');
    assert.match(t.store.roomMessages('division').at(-1)!.text, /PM plan needs attention/);
  } finally { await t.close(); }
});

test('changing an agent on the same account cannot bypass handoff or change the autonomous role', async () => {
  const t = setup();
  try {
    t.command({ type: 'agent.update', agentId: 'frontend', accountId: 'work' });
    const task = await t.plan(); await until(() => t.adapter.turns.length === 2, 'developer');
    assert.throws(() => t.command({ type: 'task.update', taskId: task.id, patch: { agentId: 'frontend' } }), /explicit handoff/);
    assert.equal(t.store.snapshot().state.tasks.find(x => x.id === task.id)?.agentId, 'backend');
  } finally { await t.close(); }
});


test('an incompatible role change cannot submit work or leak an execution slot on redispatch', async () => {
  const t = setup();
  try {
    const task = await t.plan(); await until(() => t.adapter.turns.length === 2, 'developer');
    t.command({ type: 'agent.update', agentId: 'backend', role: 'reviewer' });
    t.implement(t.adapter.turns[1]); t.decision(t.adapter.turns[1], 'review');
    await until(() => t.store.snapshot().state.tasks.find(x => x.id === task.id)?.automation?.phase === 'blocked', 'invalid reviewer or role blocked');
    assert.equal(t.store.snapshot().state.tasks.find(x => x.id === task.id)?.automation?.phase, 'blocked');
    t.runtime.interruptTask(task.id, 'Try to continue with the invalid role.');
    assert.throws(() => t.runtime.dispatch({ taskId: task.id }), /does not match its division role/);
    assert.equal(t.runtime.status().activeRuns.length, 0);
    assert.equal(t.adapter.turns.length, 2);
  } finally { await t.close(); }
});

test('parseAgentPlan normalizes capitalized @handles and failed check keeps checks=0 while handoff recovers blocked autonomous task', async () => {
  const parsed = parseAgentPlan(envelope({ tasks: [{ key: 'a', title: 'Test case', agent: '@Backend', repo: 'app', description: 'Do work', acceptance: ['Pass'], dependsOn: [] }] }))!;
  assert.equal(parsed[0].agent, 'backend');

  const t = setup();
  try {
    const task = await t.plan();
    await until(() => t.adapter.turns.length === 2, 'developer');
    t.implement(t.adapter.turns[1]);
    t.decision(t.adapter.turns[1], 'review');
    await until(() => t.adapter.turns.length === 3, 'reviewer');
    t.decision(t.adapter.turns[2], 'revise', 'Add missing edge case');
    await until(() => t.adapter.turns.length === 4, 'revision developer');

    const revisedTask = t.store.snapshot().state.tasks.find(x => x.id === task.id)!;
    assert.equal(revisedTask.checks, 0);
    assert.equal(revisedTask.automation?.round, 1);

    // Failed check run after resetChecks must not restore prior passed check count
    const check = {
      id: randomUUID(),
      taskId: task.id,
      projectId: 'division',
      repo: 'app',
      command: 'npm test',
      cwd: revisedTask.worktree!.path,
      status: 'running' as const,
      exitCode: null,
      durationMs: null,
      outputPreview: '',
      truncated: false,
      startedAt: new Date().toISOString(),
    };
    t.store.startCheckRun(check);
    t.store.finishCheckRun({
      checkId: check.id,
      taskId: task.id,
      status: 'failed',
      exitCode: 1,
      durationMs: 10,
      outputPreview: 'Assertion failed',
      truncated: false,
      finishedAt: new Date().toISOString(),
    });
    assert.equal(t.store.snapshot().state.tasks.find(x => x.id === task.id)!.checks, 0);

    // Simulate blocked autonomous task and recover via handoff.approve to another developer
    t.adapter.turns[3].finish('', 1);
    await until(() => t.store.snapshot().state.tasks.find(x => x.id === task.id)?.automation?.phase === 'blocked', 'blocked');
    t.command({ type: 'agent.update', agentId: 'frontend', accountId: 'personal' });
    t.command({ type: 'handoff.approve', taskId: task.id, agentId: 'frontend', text: 'Continue with frontend' });
    const recovered = t.store.snapshot().state.tasks.find(x => x.id === task.id)!;
    assert.equal(recovered.blocked, undefined);
    assert.equal(recovered.agentId, 'frontend');
    assert.equal(recovered.automation?.developerAgentId, 'frontend');
    assert.equal(recovered.automation?.phase, 'implementing');
  } finally { await t.close(); }
});
