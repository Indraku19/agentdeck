import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initialState, isState, transitionError } from '../../web/src/model.ts';

const snapshot = () => structuredClone(initialState);
test('persisted demo state validates and rejects broken storage', () => {
  assert.equal(isState(snapshot()), true);
  assert.equal(isState({ tasks: [{}], activity: [], revision: 12 }), false);
  assert.equal(isState(null), false);
  const state = snapshot();
  state.tasks[0].messages = [{ id: 'bad', role: 'agent', text: 'x', revision: 12, time: 'now', account: 'not-an-account' as never }];
  assert.equal(isState(state), false);

  const missingProjectRev = snapshot();
  delete (missingProjectRev.contextRevisions as Record<string, number>).docs;
  assert.equal(isState(missingProjectRev), false);

  const zeroRev = snapshot();
  zeroRev.contextRevisions.commerce = 0;
  assert.equal(isState(zeroRev), false);

  const badDelivery = snapshot();
  badDelivery.tasks[0].messages = [{ id: 'bad-del', role: 'user', text: 'x', revision: 12, time: 'now', delivery: 'sent' as never }];
  assert.equal(isState(badDelivery), false);

  assert.equal(snapshot().tasks.find(t => t.id === 'DOC-1')!.contextRevision, 1);
});
test('a backlog card cannot skip execution and review', () => {
  const { tasks } = snapshot();
  const task = tasks.find(t => t.id === 'AD-28')!;
  assert.ok(transitionError(task, 'Review', tasks));
  assert.ok(transitionError(task, 'Done', tasks));
  assert.equal(transitionError(task, 'Ready', tasks), null);
});
test('dependencies prevent readiness until completed', () => {
  const { tasks } = snapshot();
  const task = tasks.find(t => t.id === 'AD-29')!;
  assert.match(transitionError(task, 'Ready', tasks)!, /dependencies/);
  tasks.find(t => t.id === 'AD-24')!.status = 'Done';
  assert.equal(transitionError(task, 'Ready', tasks), null);
});
test('capacity and account ownership prevent overlapping turns', () => {
  const { tasks } = snapshot();
  const task = tasks.find(t => t.id === 'AD-25')!;
  assert.match(transitionError(task, 'In progress', tasks)!, /slots/);
  tasks.find(t => t.id === 'AD-24')!.status = 'Ready';
  assert.match(transitionError(task, 'In progress', tasks)!, /active turn/);
  tasks.find(t => t.id === 'AD-23')!.status = 'Ready';
  assert.equal(transitionError(task, 'In progress', tasks), null);
});
test('unassigned and blocked tasks cannot be started', () => {
  const { tasks } = snapshot();
  const task = { ...tasks[0], status: 'Ready' as const };
  assert.match(transitionError(task, 'In progress', tasks)!, /Assign/);
  task.account = 'personal'; task.blocked = 'Account limit';
  assert.match(transitionError(task, 'In progress', tasks)!, /blocker/);
});
test('review acceptance requires recorded evidence and no blocker', () => {
  const { tasks } = snapshot();
  const task = tasks.find(t => t.id === 'AD-21')!;
  assert.equal(transitionError(task, 'Done', tasks), null);
  assert.ok(transitionError({ ...task, checks: 0 }, 'Done', tasks));
  assert.ok(transitionError({ ...task, blocked: 'Needs approval' }, 'Done', tasks));
});
test('historical agent messages retain source account after reassignment', () => {
  const task = snapshot().tasks.find(t => t.id === 'AD-24')!;
  task.account = 'work';
  assert.equal(task.messages.find(m => m.role === 'agent')!.account, 'personal');
});
