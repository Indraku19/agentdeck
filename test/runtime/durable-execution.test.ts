import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Annotation, END, START, StateGraph } from '@langchain/langgraph';
import { WorkspaceStore } from '../../src/server/store.ts';
import { WorkspaceCheckpointer } from '../../src/runtime/sqlite-checkpointer.ts';
import { ExecutionService } from '../../src/runtime/execution-service.ts';
import type { RuntimeAdapter, StartTurnInput } from '../../src/runtime/providers/agy-adapter.ts';
import type { WorkspaceCommand } from '../../shared/types/commands.ts';

test('shared execution admission enforces account/capacity gates and never replays a recorded provider operation', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'agentdeck-execution-')));
  const store = new WorkspaceStore(root), turns: StartTurnInput[] = [];
  const command = (action: WorkspaceCommand) => store.command({ id: randomUUID(), baseVersion: store.snapshot().version, action });
  const adapter: RuntimeAdapter = { mode: 'agy-print', capabilities: () => ({ agyAvailable: true, agyVersion: 'test', acpSupported: false, printSupported: true, cmuxAvailable: false, cmuxSocketReachable: false }), startTurn(input) { turns.push(input); return { stop: () => input.onEvent({ type: 'exit', code: null, signal: 'SIGTERM' }) }; } };
  const service = new ExecutionService(store, adapter);
  const input = (accountId: string, taskId: string): StartTurnInput => ({ runId: randomUUID(), dispatchId: randomUUID(), taskId, accountId, profileId: store.snapshot().state.accounts.find(a => a.id === accountId)!.profileId, provider: 'antigravity', cwd: join(root, taskId), prompt: 'Synthetic work', workflowMode: 'plan', onEvent() {} });
  try {
    const first = input('personal', 'room:first');
    assert.throws(() => service.start(first), /identity/);
    for (const account of store.snapshot().state.accounts) command({ type: 'account.auth.set', accountId: account.id, authState: 'user-confirmed' });
    command({ type: 'preferences.update', maxConcurrency: 1 });
    service.start(first);
    assert.throws(() => service.start({ ...input('work', 'different-task'), runId: first.runId }), /already active/);
    assert.throws(() => service.start(input('work', 'task-second')), /slots/);
    command({ type: 'preferences.update', maxConcurrency: 2 });
    assert.throws(() => service.start(input('personal', 'other-room')), /account/);
    const second = input('work', 'task-second');
    service.start(second);
    command({ type: 'preferences.update', maxConcurrency: 1 });
    assert.equal(turns.length, 2, 'lowering capacity does not stop admitted runs');
    turns[0].onEvent({ type: 'exit', code: 0, signal: null });
    assert.equal(store.operations(first.taskId)[0].state, 'completed');
    turns[1].onEvent({ type: 'error', message: 'Synthetic permission denied' });
    turns[1].onEvent({ type: 'exit', code: 0, signal: null });
    assert.equal(store.operations(second.taskId)[0].state, 'failed', 'zero exit cannot conceal a permission failure');
    assert.throws(() => service.start(first), /execution evidence/);
    assert.equal(turns.length, 2);
  } finally { service.close(); store.close(); rmSync(root, { recursive: true, force: true }); }
});

test('SQLite LangGraph checkpoints survive restart and resume completed pure steps without replay', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'agentdeck-checkpoints-')));
  let store = new WorkspaceStore(root), pureCalls = 0, failNext = true;
  const State = Annotation.Root({ count: Annotation<number> });
  const build = () => new StateGraph(State).addNode('prepare', state => { pureCalls++; return { count: state.count + 1 }; }).addNode('verify', state => { if (failNext) throw new Error('Synthetic interruption'); return { count: state.count + 1 }; }).addEdge(START, 'prepare').addEdge('prepare', 'verify').addEdge('verify', END).compile({ checkpointer: new WorkspaceCheckpointer(store.db) });
  const config = { configurable: { thread_id: 'task:synthetic:generation:1' }, callbacks: [] };
  try {
    await assert.rejects(build().invoke({ count: 0 }, config), /Synthetic interruption/);
    assert.equal(pureCalls, 1);
    store.close(); store = new WorkspaceStore(root);
    failNext = false;
    assert.equal((await build().invoke(null, config)).count, 2);
    assert.equal(pureCalls, 1, 'successful checkpointed step must not run again');
    const saver = new WorkspaceCheckpointer(store.db);
    const saved = await saver.getTuple(config);
    assert.equal(saved?.checkpoint.channel_values.count, 2);
    assert.equal(await saver.getTuple({ configurable: { thread_id: 'another-room' } }), undefined);
    const history = [];
    for await (const item of saver.list(config, { limit: 2 })) history.push(item);
    assert.equal(history.length, 2);
    await saver.deleteThread(config.configurable.thread_id);
    assert.equal(await saver.getTuple(config), undefined);
  } finally { store.close(); rmSync(root, { recursive: true, force: true }); }
});

test('uncertain operation receipts require attention after restart and block duplicate effects', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'agentdeck-operation-')));
  let store = new WorkspaceStore(root);
  try {
    store.beginOperation({ id: 'integration:task:1', kind: 'integration', subjectId: 'AA-1' });
    store.close(); store = new WorkspaceStore(root);
    assert.equal(store.operations('AA-1')[0].state, 'attention');
    assert.throws(() => store.beginOperation({ id: 'integration:task:1', kind: 'integration', subjectId: 'AA-1' }), /execution evidence/);
  } finally { store.close(); rmSync(root, { recursive: true, force: true }); }
});
