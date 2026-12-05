import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, realpathSync, rmSync, mkdirSync, writeFileSync, symlinkSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { WorkspaceStore } from '../../src/server/store.ts';
import { GroupRoomCoordinator } from '../../src/runtime/room.ts';
import { WorkflowCoordinator } from '../../src/runtime/workflows.ts';
import { createLocalTaskWorkspace, integrateLocalTaskWorkspace } from '../../src/fs/local-workspace.ts';
import type { RuntimeAdapter, StartTurnInput } from '../../src/runtime/providers/agy-adapter.ts';
import type { Task } from '../../shared/types/workspace.ts';

for (const running of [false, true]) test(`Stop cancels room routing before provider admission (${running ? 'running graph' : 'queued graph'})`, async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'agentdeck-stop-routing-')));
  const store = new WorkspaceStore(root), turns: StartTurnInput[] = [];
  for (const a of store.snapshot().state.accounts) store.command({ id: randomUUID(), baseVersion: store.snapshot().version, action: { type: 'account.auth.set', accountId: a.id, authState: 'user-confirmed' } });
  const adapter: RuntimeAdapter = { mode: 'agy-print', capabilities: () => ({ agyAvailable: true, agyVersion: 'test', acpSupported: false, printSupported: true, cmuxAvailable: false, cmuxSocketReachable: false }), startTurn(input) { turns.push(input); return { stop() { input.onEvent({ type: 'exit', code: null, signal: 'SIGTERM' }); } }; } };
  const room = new GroupRoomCoordinator({ store, adapter, getActiveTaskRunsCount: () => 0, isAccountBusyInTaskRun: () => false });
  try {
    const setEvent = store.setWorkflowEvent.bind(store);
    if (running) store.setWorkflowEvent = (id, state, detail) => {
      setEvent(id, state, detail);
      if (state === 'running') room.stopProjectTurns('commerce');
    };
    const posting = room.postUserMessage({ projectId: 'commerce', text: '@pm old direction', autoDelegate: false });
    if (!running) room.stopProjectTurns('commerce');
    await posting;
    store.setWorkflowEvent = setEvent;
    assert.equal(turns.length, 0, 'Stop must prevent queued graph actions from launching a provider');
    assert.equal(store.roomMessages('commerce')[0].delivery, 'cancelled');
    const second = room.postUserMessage({ projectId: 'commerce', text: '@pm @backend replacement', explicitHandles: ['pm', 'backend'], autoDelegate: false });
    room.stopAgentTurns('commerce', 'pm');
    await second;
    assert.equal(turns.length, 1, 'agent stop must retain other recipients');
    assert.match(turns[0].prompt, /You are .*\(@backend\)/);
  } finally { await room.close(); store.close(); rmSync(root, { recursive: true, force: true }); }
});

test('recovery processes queued events older than the latest 500 completed entries', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'agentdeck-event-recovery-')));
  const store = new WorkspaceStore(root);
  const event = { id: 'old-queued', kind: 'recover' as const, projectId: 'commerce', scopeId: 'project:commerce', generation: 0, definitionVersion: 1, payload: {} };
  store.enqueueWorkflowEvent(event);
  for (let i = 0; i < 501; i++) { store.enqueueWorkflowEvent({ ...event, id: `completed-${i}` }); store.setWorkflowEvent(`completed-${i}`, 'completed'); }
  assert.ok(!store.workflowEvents().some(e => e.id === event.id), 'activity feed is intentionally bounded');
  const workflow = new WorkflowCoordinator({ store, changed() {}, start() {}, dispatch() {}, check() {}, interrupt() {}, accountBusy: () => false, slotsFree: () => true });
  try {
    workflow.resume();
    const deadline = Date.now() + 3000;
    while (store.workflowEvent(event.id)?.state === 'queued' || store.workflowEvent(event.id)?.state === 'running') {
      assert.ok(Date.now() < deadline, 'old queued event must recover');
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.equal(store.workflowEvent(event.id)?.state, 'completed');
  } finally { await workflow.close(); store.close(); rmSync(root, { recursive: true, force: true }); }
});

test('local integration rejects dangling destination symlinks, including parent links', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'agentdeck-dangling-link-')));
  try {
    const repo = join(root, 'project'), data = join(root, 'data'); mkdirSync(repo); mkdirSync(data);
    symlinkSync(join(root, 'outside.txt'), join(repo, 'new.txt'));
    const worktree = createLocalTaskWorkspace({ dataRoot: data, repoPath: repo, taskId: 'AA-1' });
    writeFileSync(join(worktree.path, 'new.txt'), 'Reviewed content');
    assert.throws(() => integrateLocalTaskWorkspace(data, { id: 'AA-1', worktree } as Task), /symlink/);
    assert.equal(existsSync(join(root, 'outside.txt')), false);
    rmSync(join(repo, 'new.txt')); rmSync(join(worktree.path, 'new.txt'));
    symlinkSync(join(root, 'outside-dir'), join(repo, 'nested'));
    mkdirSync(join(worktree.path, 'nested')); writeFileSync(join(worktree.path, 'nested', 'new.txt'), 'Reviewed nested content');
    assert.throws(() => integrateLocalTaskWorkspace(data, { id: 'AA-1', worktree } as Task), /symlink/);
    assert.equal(existsSync(join(root, 'outside-dir')), false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('local integration supports a reviewed baseline file becoming a directory', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'agentdeck-file-directory-')));
  try {
    const repo = join(root, 'project'), data = join(root, 'data'); mkdirSync(repo); mkdirSync(data);
    writeFileSync(join(repo, 'module'), 'Original module');
    const worktree = createLocalTaskWorkspace({ dataRoot: data, repoPath: repo, taskId: 'AA-1' });
    rmSync(join(worktree.path, 'module')); mkdirSync(join(worktree.path, 'module')); writeFileSync(join(worktree.path, 'module', 'index.js'), 'export const value = 1;');
    assert.match(integrateLocalTaskWorkspace(data, { id: 'AA-1', worktree } as Task), /^[a-f0-9]{64}$/);
    assert.equal(readFileSync(join(repo, 'module', 'index.js'), 'utf8'), 'export const value = 1;');
  } finally { rmSync(root, { recursive: true, force: true }); }
});
