import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { WorkspaceStore } from '../../src/server/store.ts';
import { formatTurnPrompt } from '../../src/runtime/providers/agy-adapter.ts';
import { formatRoomTurnPrompt } from '../../src/runtime/room.ts';

function makeTempRoot(prefix = 'agentdeck-ctx-edit-') {
  return realpathSync(mkdtempSync(join(tmpdir(), prefix)));
}

test('context.update persists manual context, updates new ContextPackets while preserving old snapshots, and supports publishRevision', () => {
  const root = makeTempRoot();
  try {
    let store = new WorkspaceStore(root);
    let snap = store.snapshot();
    const initialRev = snap.state.contextRevisions.commerce;

    // Queue an instruction before editing context -> captures initial snapshot
    snap = store.command({
      id: randomUUID(),
      baseVersion: snap.version,
      action: { type: 'instruction.queue', taskId: 'AD-24', text: 'Check initial packet' },
    });
    const oldContextId = snap.state.tasks
      .find((t) => t.id === 'AD-24')!
      .messages.at(-1)!.contextId!;
    const oldPacket = store.context(oldContextId);

    // Edit context without publishing a revision
    snap = store.command({
      id: randomUUID(),
      baseVersion: snap.version,
      action: {
        type: 'context.update',
        project: 'commerce',
        brief: 'Custom commerce brief focused on checkout reliability.',
        workingRules: ['Always write regression tests.', 'Never expose internal errors.'],
        architectureDecisions: 'Use SQLite transactions for checkout state.',
        exclusions: ['.env', 'secrets.json'],
        publishRevision: false,
      },
    });
    assert.equal(snap.state.contextRevisions.commerce, initialRev);

    // Edit and publish revision atomically
    snap = store.command({
      id: randomUUID(),
      baseVersion: snap.version,
      action: {
        type: 'context.update',
        project: 'commerce',
        brief: 'Updated commerce brief v2.',
        workingRules: ['Always write regression tests.', 'Keep API contracts backward-compatible.'],
        architectureDecisions: 'API owns validation; shared-ui owns DTO types.',
        exclusions: ['.env', '*.key'],
        publishRevision: true,
      },
    });
    assert.equal(snap.state.contextRevisions.commerce, initialRev + 1);

    // Reopen store to confirm SQLite persistence
    store.close();
    store = new WorkspaceStore(root);
    snap = store.snapshot();
    const commerce = snap.state.projects.find((p) => p.id === 'commerce')!;
    assert.equal(commerce.context?.brief, 'Updated commerce brief v2.');
    assert.deepEqual(commerce.context?.workingRules, [
      'Always write regression tests.',
      'Keep API contracts backward-compatible.',
    ]);
    assert.equal(
      commerce.context?.architectureDecisions,
      'API owns validation; shared-ui owns DTO types.',
    );

    // Queue a new instruction -> captures updated context at new revision
    snap = store.command({
      id: randomUUID(),
      baseVersion: snap.version,
      action: { type: 'instruction.queue', taskId: 'AD-24', text: 'Check updated packet' },
    });
    const newContextId = snap.state.tasks
      .find((t) => t.id === 'AD-24')!
      .messages.at(-1)!.contextId!;
    const newPacket = store.context(newContextId);

    assert.equal(newPacket.revision, initialRev + 1);
    assert.equal(newPacket.brief, 'Updated commerce brief v2.');
    assert.deepEqual(newPacket.rules, [
      'Always write regression tests.',
      'Keep API contracts backward-compatible.',
    ]);
    assert.equal(
      newPacket.architectureDecisions,
      'API owns validation; shared-ui owns DTO types.',
    );
    assert.deepEqual(newPacket.exclusions, ['.env', '*.key']);

    // Old packet remains immutable
    assert.equal(store.context(oldContextId).revision, initialRev);
    assert.equal(store.context(oldContextId).brief, oldPacket.brief);
    assert.equal(store.context(oldContextId).architectureDecisions, oldPacket.architectureDecisions);

    // Both turn prompt and room prompt include the edited context
    const turnPrompt = formatTurnPrompt(newPacket, 'Proceed');
    assert.match(turnPrompt, /Updated commerce brief v2\./);
    assert.match(turnPrompt, /API owns validation; shared-ui owns DTO types\./);

    const roomPrompt = formatRoomTurnPrompt({
      project: commerce,
      agent: snap.state.agents[0],
      roster: snap.state.agents,
      history: [],
      triggerMessage: {
        id: 'm1',
        projectId: 'commerce',
        senderType: 'user',
        senderName: 'You',
        kind: 'chat',
        text: 'Check context',
        mentions: [],
        delivery: 'sent',
        time: new Date().toISOString(),
      },
    });
    assert.match(roomPrompt, /Updated commerce brief v2\./);
    assert.match(roomPrompt, /API owns validation; shared-ui owns DTO types\./);
    assert.match(roomPrompt, /Keep API contracts backward-compatible\./);

    store.close();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
