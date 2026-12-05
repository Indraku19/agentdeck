import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { WorkspaceStore } from '../../src/server/store.ts';
import { parseCommand } from '../../src/server/validation.ts';
import { getMaxConcurrency, initialState, isState, transitionError } from '../../shared/index.ts';

test('concurrency validates integer bounds and accepts legacy state without the preference', () => {
  for (const value of [1, 2, 4, 16]) assert.deepEqual(parseCommand({ type: 'preferences.update', maxConcurrency: value }), { type: 'preferences.update', maxConcurrency: value });
  for (const value of [0, -1, 17, 1.5, '4', null, true, Infinity]) {
    assert.throws(() => parseCommand({ type: 'preferences.update', maxConcurrency: value }), /integer between 1 and 16/);
    assert.equal(isState({ ...initialState, maxConcurrency: value }), false);
  }
  const legacy = structuredClone(initialState); delete legacy.maxConcurrency;
  assert.equal(isState(legacy), true);
  assert.equal(getMaxConcurrency(legacy), 2);
});

test('concurrency persists, defaults on legacy preferences, and survives sample reset without changing accounts', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'agentdeck-concurrency-store-')));
  let store = new WorkspaceStore(root);
  try {
    const before = store.snapshot();
    assert.equal(before.state.maxConcurrency, 2);
    store.command({ id: randomUUID(), baseVersion: before.version, action: { type: 'preferences.update', maxConcurrency: 6 } });
    store.close(); store = new WorkspaceStore(root);
    assert.equal(store.snapshot().state.maxConcurrency, 6);
    assert.equal(store.snapshot().runtime.maxConcurrency, 6);
    assert.deepEqual(store.snapshot().state.accounts, before.state.accounts);
    store.command({ id: randomUUID(), baseVersion: store.snapshot().version, action: { type: 'workspace.reset' } });
    assert.equal(store.snapshot().state.maxConcurrency, 6);
    assert.deepEqual(store.snapshot().state.accounts, before.state.accounts);
    const prefs = JSON.parse((store.db.prepare('SELECT preferences FROM workspace_meta').get() as { preferences: string }).preferences);
    delete prefs.maxConcurrency;
    store.db.prepare('UPDATE workspace_meta SET preferences=?').run(JSON.stringify(prefs));
    store.close(); store = new WorkspaceStore(root);
    assert.equal(store.snapshot().state.maxConcurrency, 2);
    assert.deepEqual(store.snapshot().state.accounts, before.state.accounts);
    store.db.prepare('UPDATE workspace_meta SET preferences=?').run(JSON.stringify({ ...prefs, maxConcurrency: 99 }));
    assert.throws(() => store.snapshot(), /could not be validated/);
  } finally { store.close(); rmSync(root, { recursive: true, force: true }); }
});

test('Board transition respects configured capacity and retains per-account ownership', () => {
  const state = structuredClone(initialState);
  const task = state.tasks.find(task => task.status === 'Ready' && task.account)!;
  const busy = state.tasks.filter(other => other.status === 'In progress');
  const candidate = { ...task, account: 'third-account', dependencies: [] };
  assert.match(transitionError(candidate, 'In progress', state.tasks, 2)!, /slots/);
  assert.equal(transitionError(candidate, 'In progress', state.tasks, 4), null);
  assert.match(transitionError({ ...candidate, account: busy[0].account }, 'In progress', state.tasks, 4)!, /active turn/);
});
