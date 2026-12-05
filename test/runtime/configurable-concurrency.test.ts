import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { createWorkspaceService } from '../../src/server/http.ts';
import type { RuntimeAdapter, StartTurnInput } from '../../src/runtime/providers/agy-adapter.ts';
import type { WorkspaceCommand, WorkspaceEnvelope } from '../../shared/types/commands.ts';

class ControlledAdapter implements RuntimeAdapter {
  readonly mode = 'agy-print' as const;
  readonly turns: Array<{ input: StartTurnInput; stopped: boolean; finish: () => void }> = [];
  capabilities() { return { agyAvailable: true, agyVersion: 'synthetic', acpSupported: true, printSupported: true, cmuxAvailable: false, cmuxSocketReachable: false }; }
  startTurn(input: StartTurnInput) {
    const turn = { input, stopped: false, finish: () => input.onEvent({ type: 'exit', code: 0, signal: null }) };
    this.turns.push(turn);
    return { stop: () => { turn.stopped = true; input.onEvent({ type: 'exit', code: null, signal: 'SIGTERM' }); } };
  }
}
function fixture() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'agentdeck-concurrency-runtime-')));
  const adapter = new ControlledAdapter();
  const service = createWorkspaceService({ root, runtimeAdapter: adapter });
  function command(action: WorkspaceCommand) {
    const result = service.store.command({ id: randomUUID(), baseVersion: service.store.snapshot().version, action });
    service.runtime.onWorkspaceChanged();
    return result;
  }
  for (const id of ['third', 'fourth']) command({ type: 'account.create', id, name: id });
  const accounts = ['personal', 'work', 'third', 'fourth'];
  for (const accountId of accounts) command({ type: 'account.auth.set', accountId, authState: 'user-confirmed' });
  command({ type: 'agent.create', handle: 'third', name: 'Third', role: 'custom', accountId: 'third' });
  command({ type: 'agent.create', handle: 'fourth', name: 'Fourth', role: 'custom', accountId: 'fourth' });
  const project = command({ type: 'project.create', name: 'Concurrency test', description: 'Synthetic scheduling fixture', repositories: [{ name: 'app', path: null }] }).state.projects.find(p => p.name === 'Concurrency test')!;
  function task(account: string, queue = true) {
    const result = command({ type: 'task.create', project: project.id, repo: 'app', title: `Work ${randomUUID()}`, account });
    const taskId = result.state.tasks.at(-1)!.id;
    if (queue) command({ type: 'instruction.queue', taskId, text: 'Synthetic instruction' });
    return taskId;
  }
  return { service, adapter, command, task, project, accounts, async close() { await service.close(); rmSync(root, { recursive: true, force: true }); } };
}

test('four-way batch dispatch follows the configured limit and retains account gates', async () => {
  const f = fixture();
  try {
    const ids = f.accounts.map(account => f.task(account));
    assert.throws(() => f.service.runtime.dispatchParallel(ids.map(taskId => ({ taskId }))), /max 2/);
    assert.equal(f.adapter.turns.length, 0);
    f.command({ type: 'preferences.update', maxConcurrency: 4 });
    assert.equal(f.service.runtime.dispatchParallel(ids.map(taskId => ({ taskId }))).length, 4);
    assert.equal(f.service.runtime.status().maxConcurrency, 4);
    const duplicateAccountTask = f.task('personal');
    f.command({ type: 'preferences.update', maxConcurrency: 5 });
    assert.throws(() => f.service.runtime.dispatch({ taskId: duplicateAccountTask }), /already has an active run/);
    assert.equal(f.adapter.turns.length, 4);
  } finally { await f.close(); }
});

test('lowering capacity never interrupts runs and blocks new work until capacity is free', async () => {
  const f = fixture();
  try {
    f.command({ type: 'preferences.update', maxConcurrency: 3 });
    const ids = f.accounts.map(account => f.task(account));
    f.service.runtime.dispatchParallel(ids.slice(0, 3).map(taskId => ({ taskId })));
    f.command({ type: 'preferences.update', maxConcurrency: 1 });
    assert.equal(f.service.runtime.status().activeRuns.length, 3);
    assert.equal(f.adapter.turns.some(turn => turn.stopped), false);
    assert.throws(() => f.service.runtime.dispatch({ taskId: ids[3] }), /slots/);
    f.adapter.turns[0].finish(); f.adapter.turns[1].finish();
    assert.throws(() => f.service.runtime.dispatch({ taskId: ids[3] }), /slots/);
    f.adapter.turns[2].finish();
    assert.ok(f.service.runtime.dispatch({ taskId: ids[3] }));
  } finally { await f.close(); }
});

test('room and Board share configured capacity; raising capacity wakes queued room turns', async () => {
  const f = fixture();
  try {
    f.command({ type: 'preferences.update', maxConcurrency: 1 });
    f.service.runtime.dispatch({ taskId: f.task('personal') });
    await f.service.runtime.postRoomMessage(f.project.id, '@pm @backend @third @fourth status', false);
    assert.equal(f.service.runtime.status().activeRoomTurns.filter(turn => turn.state === 'running').length, 0);
    f.command({ type: 'preferences.update', maxConcurrency: 4 });
    const status = f.service.runtime.status();
    assert.equal(status.activeRuns.length, 1);
    assert.equal(status.activeRoomTurns.filter(turn => turn.state === 'running').length, 3);
    assert.equal(new Set([...status.activeRuns, ...status.activeRoomTurns.filter(turn => turn.state === 'running')].map(turn => turn.accountId)).size, 4);
    assert.throws(() => f.service.runtime.dispatch({ taskId: f.task('work') }), /slots/);
    f.command({ type: 'preferences.update', maxConcurrency: 5 });
    assert.equal(f.service.runtime.status().activeRoomTurns.filter(turn => turn.state === 'running').length, 3);
    assert.throws(() => f.service.runtime.dispatch({ taskId: f.task('work') }), /currently replying in Team room/);
    f.command({ type: 'preferences.update', maxConcurrency: 1 });
    assert.equal(f.adapter.turns.some(turn => turn.stopped), false);
    assert.equal(f.service.runtime.status().activeRoomTurns.filter(turn => turn.state === 'running').length, 3);
  } finally { await f.close(); }
});

test('workflow batches use the configured limit and keep excess tasks pending', async () => {
  const f = fixture();
  try {
    f.command({ type: 'preferences.update', maxConcurrency: 3 });
    for (const account of f.accounts) f.task(account);
    const result = f.service.runtime.runWorkflowStep(f.project.id);
    assert.equal(result.dispatchedRuns.length, 3);
    assert.equal(result.skipped.some(item => /All 3 agent slots/.test(item.reason)), true);
    f.command({ type: 'preferences.update', maxConcurrency: 4 });
    assert.equal(f.service.runtime.runWorkflowStep(f.project.id).dispatchedRuns.length, 1);
  } finally { await f.close(); }
});

test('HTTP preference update returns the latest version after queued room work starts', async () => {
  const f = fixture();
  try {
    await new Promise<void>(resolve => f.service.server.listen(0, '127.0.0.1', resolve));
    const origin = `http://127.0.0.1:${(f.service.server.address() as AddressInfo).port}`;
    const session = await fetch(`${origin}/api/session`, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: '{}' });
    const cookie = session.headers.get('set-cookie')!.split(';')[0];
    const headers = { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' };
    f.command({ type: 'preferences.update', maxConcurrency: 1 });
    await f.service.runtime.postRoomMessage(f.project.id, '@pm @backend @third status', false);
    const response = await fetch(`${origin}/api/commands`, { method: 'POST', headers, body: JSON.stringify({ id: randomUUID(), baseVersion: f.service.store.snapshot().version, action: { type: 'preferences.update', maxConcurrency: 3 } }) });
    assert.equal(response.status, 200);
    const snapshot = await response.json() as WorkspaceEnvelope;
    assert.equal(snapshot.runtime.maxConcurrency, 3);
    assert.equal(snapshot.version, f.service.store.snapshot().version);
    assert.equal(snapshot.runtime.activeRoomTurns.filter(turn => turn.state === 'running').length, 3);
    const invalid = await fetch(`${origin}/api/commands`, { method: 'POST', headers, body: JSON.stringify({ id: randomUUID(), baseVersion: snapshot.version, action: { type: 'preferences.update', maxConcurrency: 0 } }) });
    assert.equal(invalid.status, 400);
    assert.equal(f.service.runtime.status().maxConcurrency, 3);
  } finally { await f.close(); }
});


test('active automatic scheduler admits additional queued work after increasing capacity', async () => {
  const f = fixture();
  try {
    f.command({ type: 'preferences.update', maxConcurrency: 1 });
    for (const account of f.accounts) f.task(account);
    f.command({ type: 'workflow.mode.set', projectId: f.project.id, mode: 'Automatic' });
    assert.equal(f.service.runtime.startScheduler(f.project.id).dispatchedRuns.length, 1);
    f.command({ type: 'preferences.update', maxConcurrency: 3 });
    const deadline = Date.now() + 2000;
    while (f.service.runtime.status().activeRuns.length < 3 && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(f.service.runtime.status().activeRuns.length, 3);
    assert.equal(f.adapter.turns.length, 3);
    assert.equal(f.service.runtime.status().scheduler.activeProjectIds.includes(f.project.id), true);
  } finally { await f.close(); }
});
