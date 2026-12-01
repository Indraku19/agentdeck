import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WorkspaceStore } from '../../src/server/store.ts';
import { applyCommand } from '../../src/server/domain.ts';
import { parseAgentUpdates } from '../../src/runtime/agent-protocol.ts';
import { initialState, isState } from '../../shared/index.ts';
import type { WorkspaceCommand } from '../../shared/types/commands.ts';

function setup() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'agentdeck-task-numbering-')));
  let store = new WorkspaceStore(root);
  const command = (action: WorkspaceCommand, id = randomUUID(), baseVersion = store.snapshot().version) => store.command({ id, baseVersion, action });
  const project = (name: string) => command({ type: 'project.create', name, description: 'Numbering test', repositories: [{ name: 'app', path: null }] });
  const task = (projectId: string, title: string) => command({ type: 'task.create', project: projectId, title, repo: 'app', account: null }).state.tasks.find(t => t.title === title)!;
  return { command, project, task, snapshot: () => store.snapshot(), restart() { store.close(); store = new WorkspaceStore(root); }, close() { store.close(); rmSync(root, { recursive: true, force: true }); } };
}

test('new projects start at 1 and advance independently, including projects with the same display name', () => {
  const t = setup();
  try {
    t.project('Project A');
    for (let n = 1; n <= 11; n++) assert.equal(t.task('project-a', `A ${n}`).id, `AA-${n}`);
    t.project('Project B');
    assert.equal(t.task('project-b', 'B first').id, 'AB-1');
    assert.equal(t.task('project-a', 'A next').id, 'AA-12');
    assert.equal(t.task('project-b', 'B next').id, 'AB-2');
    t.project('Project A');
    assert.equal(t.task('project-a-2', 'Same name first').id, 'AC-1');
    const ids = t.snapshot().state.tasks.map(task => task.id);
    assert.equal(new Set(ids).size, ids.length);
  } finally { t.close(); }
});

test('project sequence survives deleting every task, renaming the project and restarting the store', () => {
  const t = setup();
  try {
    t.project('Project A');
    const first = t.task('project-a', 'First');
    t.command({ type: 'task.delete', taskId: first.id });
    t.command({ type: 'project.update', projectId: 'project-a', name: 'Renamed project' });
    t.restart();
    assert.equal(t.task('project-a', 'After restart').id, 'AA-2');
    assert.ok(isState(t.snapshot().state));
  } finally { t.close(); }
});

test('legacy IDs and dependencies stay intact and only the same project influences its next number', () => {
  let state = structuredClone(initialState);
  const template = state.tasks[0];
  state.tasks = [
    { ...structuredClone(template), id: 'AD-11', project: 'commerce', dependencies: [] },
    { ...structuredClone(template), id: 'AD-10', project: 'commerce', dependencies: ['AD-11'] },
    { ...structuredClone(template), id: 'AD-99', project: 'docs', dependencies: [] },
  ];
  const legacy = structuredClone(state.tasks);
  state = applyCommand(state, { type: 'task.create', project: 'commerce', title: 'New commerce task', repo: 'storefront', account: null }, randomUUID()).state;
  assert.equal(state.tasks.at(-1)!.id, 'AA-12');
  state = applyCommand(state, { type: 'task.create', project: 'docs', title: 'New docs task', repo: 'documentation', account: null }, randomUUID()).state;
  assert.equal(state.tasks.at(-1)!.id, 'AB-100');
  assert.deepEqual(state.tasks.slice(0, 3), legacy);
});

test('approved plans use the project sequence and preserve task dependency references', () => {
  const t = setup();
  try {
    t.project('Plan');
    const approve: WorkspaceCommand = { type: 'plan.approve', project: 'plan', goal: 'Two dependent tasks', mode: 'Plan & approve', drafts: [
      { title: 'First planned', repo: 'app', account: 'personal', depends: false },
      { title: 'Second planned', repo: 'app', account: 'work', depends: true },
    ] };
    const commandId = randomUUID();
    const baseVersion = t.snapshot().version;
    const first = t.command(approve, commandId, baseVersion);
    const tasks = first.state.tasks.filter(task => task.project === 'plan');
    assert.deepEqual(tasks.map(task => task.id), ['AA-1', 'AA-2']);
    assert.deepEqual(tasks[1].dependencies, ['AA-1']);
    // Exact idempotent replay must not consume another sequence number.
    const replay = t.command(approve, commandId, baseVersion);
    assert.equal(replay.duplicate, true);
    assert.equal(t.task('plan', 'Next manual task').id, 'AA-3');
  } finally { t.close(); }
});

test('PM updates accept project-scoped IDs for the longest supported project ID', () => {
  const t = setup();
  try {
    const projectId = 'a'.repeat(40);
    t.command({ type: 'project.create', id: projectId, name: 'Long project', description: 'Long ID', repositories: [{ name: 'app', path: null }] });
    const task = t.task(projectId, 'Long ID task');
    assert.equal(task.id, 'AA-1');
    const updates = parseAgentUpdates('```agentdeck\n' + JSON.stringify({ updates: [{ taskId: task.id, instruction: 'Continue this task.' }] }) + '\n```');
    assert.equal(updates?.[0].taskId, task.id);
    t.command({ type: 'task.update', taskId: task.id, patch: { priority: 'High' } });
    assert.equal(t.snapshot().state.tasks.find(item => item.id === task.id)?.priority, 'High');
  } finally { t.close(); }
});


test('project code allocation survives deletion and restart without reusing codes', () => {
  const t = setup();
  try {
    t.project('Temporary');
    assert.equal(t.task('temporary', 'Temporary task').id, 'AA-1');
    t.command({ type: 'project.delete', projectId: 'temporary' });
    t.restart();
    t.project('Replacement');
    assert.equal(t.task('replacement', 'Replacement task').id, 'AB-1');
  } finally { t.close(); }
});

test('compact codes roll over from ZZ to AAA and reserve legacy AD', () => {
  let state = structuredClone(initialState);
  for (let i = 0; i < 676; i++) {
    state = applyCommand(state, { type: 'project.create', name: `Project ${i}`, description: 'Code rollover', repositories: [{ name: 'app', path: null }] }, randomUUID()).state;
  }
  const codes = state.projects.slice(initialState.projects.length).map(p => p.taskCode);
  assert.deepEqual(codes.slice(0, 4), ['AA', 'AB', 'AC', 'AE']);
  assert.equal(codes.at(-2), 'ZZ');
  assert.equal(codes.at(-1), 'AAA');
  assert.equal(new Set(codes).size, codes.length);
});

test('previous project-name IDs retain their references when compact codes are introduced', () => {
  const state = structuredClone(initialState);
  state.tasks = [{ ...state.tasks[0], id: 'AD-COMMERCE-11', project: 'commerce', dependencies: [] }];
  const next = applyCommand(state, { type: 'task.create', project: 'commerce', title: 'Compact task', repo: 'storefront', account: null, dependencies: ['AD-COMMERCE-11'] }, randomUUID()).state;
  assert.equal(next.tasks.at(-1)?.id, 'AA-12');
  assert.deepEqual(next.tasks.at(-1)?.dependencies, ['AD-COMMERCE-11']);
  assert.equal(next.tasks[0].id, 'AD-COMMERCE-11');
});
