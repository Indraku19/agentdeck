import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { WorkspaceStore } from '../../src/server/store.ts';
import { GroupRoomCoordinator } from '../../src/runtime/room.ts';
import type { RuntimeAdapter, StartTurnInput } from '../../src/runtime/providers/agy-adapter.ts';
import type { WorkspaceCommand } from '../../shared/types/commands.ts';
import { generalRoomId } from '../../shared/domain/rooms.ts';

test('room membership isolates broadcast, history, queues and stop while retaining account locks', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'agentdeck-rooms-')));
  const store = new WorkspaceStore(root);
  const started: StartTurnInput[] = [];
  const stopped = new Set<string>();
  const adapter: RuntimeAdapter = {
    mode: 'agy-print', capabilities: () => ({ agyAvailable: true, agyVersion: 'test', acpSupported: false, printSupported: true, cmuxAvailable: false, cmuxSocketReachable: false }),
    startTurn(input) { started.push(input); return { stop() { stopped.add(input.runId); input.onEvent({ type: 'exit', code: null, signal: 'SIGTERM' }); } }; },
  };
  const command = (action: WorkspaceCommand) => store.command({ id: randomUUID(), baseVersion: store.snapshot().version, action });
  const coordinator = new GroupRoomCoordinator({ store, adapter, getActiveTaskRunsCount: () => 0, isAccountBusyInTaskRun: () => false });
  store.setRoomBusyGuard(id => coordinator.isRoomBusy(id));
  try {
    const state = store.snapshot().state;
    const projectId = state.projects[0].id;
    const agent = state.agents[0];
    command({ type: 'account.auth.set', accountId: agent.accountId, authState: 'user-confirmed' });
    const makeRoom = (name: string) => {
      const res = command({ type: 'room.create', projectId, name, purpose: `${name} purpose`, memberIds: [agent.id], coordinatorId: null, reviewerId: null });
      return res.state.rooms!.find(r => r.name === name)!;
    };
    const building = makeRoom('Building');
    const marketing = makeRoom('Marketing');
    const one = await coordinator.postUserMessage({ projectId, roomId: building.id, text: '@all building-only context', autoDelegate: false });
    assert.equal(one.queuedAgents.length, 1);
    assert.equal(started.length, 1);
    await coordinator.postUserMessage({ projectId, roomId: marketing.id, text: '@all marketing-only context', autoDelegate: false });
    assert.equal(started.length, 1, 'same account must queue across rooms');
    assert.throws(() => command({ type: 'room.archive', projectId, roomId: marketing.id, archived: true }), /Stop or finish/);
    coordinator.stopProjectTurns(projectId, building.id);
    assert.equal(stopped.size, 1);
    assert.equal(started.length, 2, 'other room resumes when account slot frees');
    assert.ok(started[1].prompt.includes('marketing-only context'));
    assert.ok(!started[1].prompt.includes('building-only context'));
    assert.notEqual(started[0].cwd, started[1].cwd);
    assert.deepEqual(store.roomMessages(projectId), [], 'legacy route contains only General');
    assert.equal(store.roomMessages(projectId, building.id).length, 1);
    assert.equal(coordinator.activeSummaries().filter(t => t.roomId === marketing.id).length, 1);
    const outsider = state.agents.find(a => a.id !== agent.id)!;
    const miss = await coordinator.postUserMessage({ projectId, roomId: building.id, text: `@${outsider.handle} hello` });
    assert.equal(miss.queuedAgents.length, 0);
    coordinator.stopProjectTurns(projectId, marketing.id);
    command({ type: 'room.archive', projectId, roomId: marketing.id, archived: true });
    await assert.rejects(coordinator.postUserMessage({ projectId, roomId: marketing.id, text: '@all hello' }), /archived/);
    assert.throws(() => store.requireRoom(state.projects[1].id, building.id), /Room not found/);
    const beforeRole = agent.role;
    const changed = command({ type: 'agent.update', agentId: agent.id, jobRole: 'Sales coordinator', tags: ['reviewer', 'admin'] });
    assert.equal(changed.state.agents.find(a => a.id === agent.id)!.role, beforeRole, 'labels confer no system authority');
  } finally { await coordinator.close(); store.close(); rmSync(root, { recursive: true, force: true }); }
});

test('v5 room history migrates to General without losing IDs, roles, tasks or messages', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'agentdeck-room-migration-')));
  let store = new WorkspaceStore(root);
  try {
    const before = store.snapshot().state;
    const projectId = before.projects[0].id;
    const id = randomUUID();
    store.appendRoomMessage({ id, projectId, senderType: 'user', senderName: 'You', kind: 'chat', text: 'legacy context', mentions: [], delivery: 'sent', time: new Date().toISOString() });
    store.close();
    const db = new DatabaseSync(join(root, 'workspace.db'));
    db.exec('DROP TABLE workflow_events; DROP TABLE workspace_room_turns; DROP TABLE workflow_checkpoint_writes; DROP TABLE workflow_checkpoints; DROP TABLE workflow_operations; DROP TABLE workspace_rooms; DROP INDEX room_history; ALTER TABLE workspace_room_messages DROP COLUMN room_id; PRAGMA user_version=5;');
    const row = db.prepare('SELECT data FROM workspace_room_messages WHERE id=?').get(id) as { data: string };
    const message = JSON.parse(row.data); delete message.roomId;
    db.prepare('UPDATE workspace_room_messages SET data=? WHERE id=?').run(JSON.stringify(message), id);
    db.close();
    store = new WorkspaceStore(root);
    const after = store.snapshot().state;
    assert.deepEqual(after.tasks, before.tasks);
    assert.deepEqual(after.agents, before.agents);
    assert.equal(store.roomMessages(projectId)[0].id, id);
    assert.equal(store.roomMessages(projectId)[0].roomId, generalRoomId(projectId));
    assert.equal(after.rooms!.filter(r => r.name === 'General').length, after.projects.length);
  } finally { store.close(); rmSync(root, { recursive: true, force: true }); }
});
