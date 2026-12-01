import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createWorkspaceService } from '../../src/server/http.ts';
import { Store } from '../../src/cli/cli-store.ts';
import { prepare, profilePaths } from '../../src/core/profiles.ts';
import type { ContextPacket, Dispatch, WorkspaceCommand, WorkspaceEnvelope } from '../../shared/types/commands.ts';

function makeTempRoot() {
  return realpathSync(mkdtempSync(join(tmpdir(), 'agentdeck-ws-test-')));
}

async function startService(root: string, options: { assets?: string; development?: boolean; devOrigins?: string[] } = {}) {
  const service = createWorkspaceService({ root, ...options });
  await new Promise<void>((resolve) => service.server.listen(0, '127.0.0.1', resolve));
  const { port } = service.server.address() as AddressInfo;
  const origin = `http://127.0.0.1:${port}`;
  return { service, port, origin };
}

class Client {
  origin: string;
  cookie = '';
  constructor(origin: string) {
    this.origin = origin;
  }
  async login() {
    const res = await fetch(`${this.origin}/api/session`, {
      method: 'POST',
      headers: { Origin: this.origin, 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(res.status, 200);
    const setCookie = res.headers.get('set-cookie');
    assert.ok(setCookie);
    this.cookie = setCookie.split(';')[0];
  }
  async workspace(): Promise<WorkspaceEnvelope> {
    const res = await fetch(`${this.origin}/api/workspace`, {
      headers: { Cookie: this.cookie },
    });
    assert.equal(res.status, 200);
    return (await res.json()) as WorkspaceEnvelope;
  }
  async queue(): Promise<Dispatch[]> {
    const res = await fetch(`${this.origin}/api/queue`, {
      headers: { Cookie: this.cookie },
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { dispatches: Dispatch[] };
    return body.dispatches;
  }
  async context(id: string): Promise<ContextPacket> {
    const res = await fetch(`${this.origin}/api/context/${encodeURIComponent(id)}`, {
      headers: { Cookie: this.cookie },
    });
    assert.equal(res.status, 200);
    return (await res.json()) as ContextPacket;
  }
  async commandRaw(baseVersion: number, action: WorkspaceCommand, id = randomUUID()) {
    const res = await fetch(`${this.origin}/api/commands`, {
      method: 'POST',
      headers: {
        Origin: this.origin,
        Cookie: this.cookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ id, baseVersion, action }),
    });
    const body = await res.json();
    return { status: res.status, body, id };
  }
  async command(baseVersion: number, action: WorkspaceCommand, id = randomUUID()): Promise<WorkspaceEnvelope & { duplicate: boolean }> {
    const res = await this.commandRaw(baseVersion, action, id);
    assert.equal(res.status, 200, `Expected 200 for ${action.type}, got ${res.status}: ${JSON.stringify(res.body)}`);
    return res.body as WorkspaceEnvelope & { duplicate: boolean };
  }
}

test('workspace state, queue, and context packets persist across service restart', async () => {
  const root = makeTempRoot();
  try {
    const first = await startService(root);
    const client = new Client(first.origin);
    await client.login();
    let snap = await client.workspace();
    assert.equal(snap.version, 1);

    snap = await client.command(snap.version, {
      type: 'task.create',
      project: 'commerce',
      title: 'Persist checkout retry',
      repo: 'commerce-api',
      account: 'personal',
    });
    const created = snap.state.tasks.find((t) => t.title === 'Persist checkout retry')!;
    assert.ok(created);

    snap = await client.command(snap.version, {
      type: 'context.publish',
      project: 'commerce',
    });
    assert.equal(snap.state.contextRevisions.commerce, 13);

    snap = await client.command(snap.version, {
      type: 'instruction.queue',
      taskId: created.id,
      text: 'Add idempotent retry header',
    });
    snap = await client.command(snap.version, {
      type: 'preferences.update',
      compact: true,
      notifications: false,
    });
    const savedVersion = snap.version;
    const contextId = snap.state.tasks.find((t) => t.id === created.id)!.messages[0].contextId!;
    await first.service.close();

    const second = await startService(root);
    try {
      const client2 = new Client(second.origin);
      await client2.login();
      const reloaded = await client2.workspace();
      assert.equal(reloaded.version, savedVersion);
      assert.equal(reloaded.state.compact, true);
      assert.equal(reloaded.state.notifications, false);
      assert.equal(reloaded.state.contextRevisions.commerce, 13);
      const task = reloaded.state.tasks.find((t) => t.id === created.id)!;
      assert.equal(task.messages.length, 1);
      assert.equal(task.messages[0].delivery, 'queued');
      const dispatches = await client2.queue();
      assert.equal(dispatches.length, 1);
      assert.equal(dispatches[0].state, 'queued');
      const packet = await client2.context(contextId);
      assert.equal(packet.revision, 13);
      assert.equal(packet.sourceStatus, 'sample-fixture');
    } finally {
      await second.service.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('duplicate command IDs are idempotent and mismatched payloads are rejected', async () => {
  const root = makeTempRoot();
  const { service, origin } = await startService(root);
  try {
    const client = new Client(origin);
    await client.login();
    const initial = await client.workspace();

    const cmdId = randomUUID();
    const first = await client.command(
      initial.version,
      { type: 'task.create', project: 'commerce', title: 'Idempotent task', repo: 'storefront', account: null },
      cmdId,
    );
    assert.equal(first.duplicate, false);

    // Same command ID with identical payload (and different key order in raw JSON) returns duplicate: true.
    const dupRes = await fetch(`${origin}/api/commands`, {
      method: 'POST',
      headers: { Origin: origin, Cookie: client.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: { account: null, repo: 'storefront', title: 'Idempotent task', project: 'commerce', type: 'task.create' },
        baseVersion: initial.version,
        id: cmdId,
      }),
    });
    assert.equal(dupRes.status, 200);
    const dupBody = (await dupRes.json()) as WorkspaceEnvelope & { duplicate: boolean };
    assert.equal(dupBody.duplicate, true);
    assert.equal(dupBody.version, first.version);
    assert.equal(dupBody.state.tasks.filter((t) => t.title === 'Idempotent task').length, 1);

    // Reusing the same command ID for instruction.queue also does not duplicate messages/dispatches.
    const qId = randomUUID();
    const queued1 = await client.command(dupBody.version, { type: 'instruction.queue', taskId: 'AD-24', text: 'Run check' }, qId);
    const queued2 = await client.command(dupBody.version, { type: 'instruction.queue', taskId: 'AD-24', text: 'Run check' }, qId);
    assert.equal(queued2.duplicate, true);
    assert.equal(queued2.state.tasks.find((t) => t.id === 'AD-24')!.messages.filter((m) => m.id === qId).length, 1);
    assert.equal((await client.queue()).length, 1);

    // Same command ID with different payload -> 409 IDEMPOTENCY_CONFLICT.
    const mismatch = await client.commandRaw(
      queued1.version,
      { type: 'task.create', project: 'commerce', title: 'Different title', repo: 'storefront', account: null },
      cmdId,
    );
    assert.equal(mismatch.status, 409);
    assert.equal((mismatch.body as { code: string }).code, 'IDEMPOTENCY_CONFLICT');
    assert.equal((await client.workspace()).version, queued1.version);
  } finally {
    await service.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('stale baseVersion yields VERSION_CONFLICT without lost updates', async () => {
  const root = makeTempRoot();
  const { service, origin } = await startService(root);
  try {
    const a = new Client(origin);
    const b = new Client(origin);
    await a.login();
    await b.login();

    const snapA = await a.workspace();
    const snapB = await b.workspace();
    assert.equal(snapA.version, snapB.version);

    const updatedA = await a.command(snapA.version, {
      type: 'task.update',
      taskId: 'AD-28',
      patch: { priority: 'High' },
    });
    assert.equal(updatedA.version, snapA.version + 1);

    const conflictB = await b.commandRaw(snapB.version, {
      type: 'task.update',
      taskId: 'AD-28',
      patch: { description: 'Stale overwrite attempt' },
    });
    assert.equal(conflictB.status, 409);
    assert.equal((conflictB.body as { code: string }).code, 'VERSION_CONFLICT');

    const latest = await b.workspace();
    const task = latest.state.tasks.find((t) => t.id === 'AD-28')!;
    assert.equal(task.priority, 'High');
    assert.notEqual(task.description, 'Stale overwrite attempt');
  } finally {
    await service.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('server enforces lifecycle, dependencies, capacity, ownership, and strict validation', async () => {
  const root = makeTempRoot();
  const { service, origin } = await startService(root);
  try {
    const client = new Client(origin);
    await client.login();
    let snap = await client.workspace();

    // Lifecycle skip
    const skip = await client.commandRaw(snap.version, { type: 'task.move', taskId: 'AD-28', status: 'Review' });
    assert.equal(skip.status, 409);
    assert.equal((skip.body as { code: string }).code, 'TRANSITION_REJECTED');

    // Unmet dependency (AD-29 depends on AD-24)
    const dep = await client.commandRaw(snap.version, { type: 'task.move', taskId: 'AD-29', status: 'Ready' });
    assert.equal(dep.status, 409);
    assert.match((dep.body as { message: string }).message, /dependencies/i);

    // 2-slot capacity (AD-24 and AD-23 are In progress)
    const cap = await client.commandRaw(snap.version, { type: 'task.move', taskId: 'AD-25', status: 'In progress' });
    assert.equal(cap.status, 409);
    assert.match((cap.body as { message: string }).message, /slots/i);

    // Pause AD-24 (personal) -> AD-25 (work) still blocked by AD-23 (work)
    snap = await client.command(snap.version, { type: 'task.move', taskId: 'AD-24', status: 'Ready' });
    const sameAcc = await client.commandRaw(snap.version, { type: 'task.move', taskId: 'AD-25', status: 'In progress' });
    assert.equal(sameAcc.status, 409);
    assert.match((sameAcc.body as { message: string }).message, /active turn/i);

    // Unassigned start rejected (move AD-28 to Ready, then try In progress)
    snap = await client.command(snap.version, { type: 'task.move', taskId: 'AD-28', status: 'Ready' });
    snap = await client.command(snap.version, { type: 'task.move', taskId: 'AD-23', status: 'Ready' });
    const unassigned = await client.commandRaw(snap.version, { type: 'task.move', taskId: 'AD-28', status: 'In progress' });
    assert.equal(unassigned.status, 409);
    assert.match((unassigned.body as { message: string }).message, /Assign/i);

    // Blocker prevents starting
    snap = await client.command(snap.version, { type: 'task.blocker', taskId: 'AD-25', blocked: true });
    const blockedStart = await client.commandRaw(snap.version, { type: 'task.move', taskId: 'AD-25', status: 'In progress' });
    assert.equal(blockedStart.status, 409);
    assert.match((blockedStart.body as { message: string }).message, /blocker/i);

    // Review acceptance requires checks > 0 and no blocker
    const badReview = await client.commandRaw(snap.version, { type: 'task.move', taskId: 'AD-21', status: 'Done' });
    assert.equal(badReview.status, 200); // AD-21 has checks: 3
    snap = badReview.body as WorkspaceEnvelope;
    // Editing Done task or queuing on Done task rejected with REOPEN_REQUIRED
    const editDone = await client.commandRaw(snap.version, { type: 'task.update', taskId: 'AD-21', patch: { description: 'Changed' } });
    assert.equal(editDone.status, 409);
    assert.equal((editDone.body as { code: string }).code, 'REOPEN_REQUIRED');
    const queueDone = await client.commandRaw(snap.version, { type: 'instruction.queue', taskId: 'AD-21', text: 'Do more' });
    assert.equal(queueDone.status, 409);
    assert.equal((queueDone.body as { code: string }).code, 'REOPEN_REQUIRED');

    // Direct account change on task with conversation requires handoff
    const directReassign = await client.commandRaw(snap.version, { type: 'task.update', taskId: 'AD-24', patch: { account: 'work' } });
    assert.equal(directReassign.status, 409);
    assert.equal((directReassign.body as { code: string }).code, 'HANDOFF_REQUIRED');

    // Extra unknown fields and cross-project repo mismatch rejected with 400
    const extraRes = await fetch(`${origin}/api/commands`, {
      method: 'POST',
      headers: { Origin: origin, Cookie: client.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: randomUUID(),
        baseVersion: snap.version,
        action: { type: 'task.create', project: 'docs', title: 'Bad repo', repo: 'storefront', account: null },
      }),
    });
    assert.equal(extraRes.status, 400);

    const extraTop = await fetch(`${origin}/api/commands`, {
      method: 'POST',
      headers: { Origin: origin, Cookie: client.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: randomUUID(),
        baseVersion: snap.version,
        unexpected: true,
        action: { type: 'preferences.update', compact: true },
      }),
    });
    assert.equal(extraTop.status, 400);
  } finally {
    await service.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('context revisions are per-project and context packets remain immutable', async () => {
  const root = makeTempRoot();
  const { service, origin } = await startService(root);
  try {
    const client = new Client(origin);
    await client.login();
    let snap = await client.workspace();

    snap = await client.command(snap.version, { type: 'context.publish', project: 'commerce' });
    assert.equal(snap.state.contextRevisions.commerce, 13);
    assert.equal(snap.state.contextRevisions.docs, 1);
    assert.equal(snap.state.contextRevisions.playground, 1);

    snap = await client.command(snap.version, {
      type: 'instruction.queue',
      taskId: 'AD-24',
      text: 'Capture rev 13 packet',
    });
    const ad24 = snap.state.tasks.find((t) => t.id === 'AD-24')!;
    const packetId = ad24.messages.at(-1)!.contextId!;
    const originalDescription = ad24.description;

    // Publish rev 14 and edit task description
    snap = await client.command(snap.version, { type: 'context.publish', project: 'commerce' });
    snap = await client.command(snap.version, {
      type: 'task.update',
      taskId: 'AD-24',
      patch: { description: 'Updated description after packet capture' },
    });

    const packet = await client.context(packetId);
    assert.equal(packet.revision, 13);
    assert.equal(packet.task.description, originalDescription);
    assert.equal(packet.sourceStatus, 'sample-fixture');

    // SQLite trigger prevents UPDATE on stored context packets
    assert.throws(() => {
      service.store.db.prepare('UPDATE workspace_context_packets SET data=? WHERE id=?').run('{}', packetId);
    }, /immutable/i);

    // Docs project uses its own revision 1
    snap = await client.command(snap.version, {
      type: 'task.update',
      taskId: 'DOC-1',
      patch: { account: 'work' },
    });
    snap = await client.command(snap.version, {
      type: 'instruction.queue',
      taskId: 'DOC-1',
      text: 'Draft docs intro',
    });
    const docMsg = snap.state.tasks.find((t) => t.id === 'DOC-1')!.messages[0];
    assert.equal(docMsg.revision, 1);
    assert.equal((await client.context(docMsg.contextId!)).revision, 1);
  } finally {
    await service.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('queue binds account/context without fake replies; cancel and handoff preserve history', async () => {
  const root = makeTempRoot();
  const { service, origin } = await startService(root);
  try {
    const client = new Client(origin);
    await client.login();
    let snap = await client.workspace();

    const beforeCount = snap.state.tasks.find((t) => t.id === 'AD-24')!.messages.length;
    const queueCmdId = randomUUID();
    snap = await client.command(
      snap.version,
      { type: 'instruction.queue', taskId: 'AD-24', text: 'Verify price locking' },
      queueCmdId,
    );
    const ad24AfterQueue = snap.state.tasks.find((t) => t.id === 'AD-24')!;
    assert.equal(ad24AfterQueue.messages.length, beforeCount + 1);
    assert.equal(ad24AfterQueue.messages.some((m, i) => i >= beforeCount && m.role === 'agent'), false);

    const queuedMsg = ad24AfterQueue.messages.at(-1)!;
    assert.equal(queuedMsg.id, queueCmdId);
    assert.equal(queuedMsg.role, 'user');
    assert.equal(queuedMsg.account, 'personal');
    assert.equal(queuedMsg.delivery, 'queued');
    assert.ok(queuedMsg.contextId);

    // Handoff blocked while instruction is queued
    const blockedHandoff = await client.commandRaw(snap.version, {
      type: 'handoff.approve',
      taskId: 'AD-24',
      account: 'work',
      text: 'Please continue validation',
    });
    assert.equal(blockedHandoff.status, 409);
    assert.equal((blockedHandoff.body as { code: string }).code, 'PENDING_INSTRUCTIONS');

    // Cancel queued instruction
    snap = await client.command(snap.version, {
      type: 'instruction.cancel',
      instructionId: queueCmdId,
    });
    const dispatchesAfterCancel = await client.queue();
    assert.equal(dispatchesAfterCancel.length, 1);
    assert.equal(dispatchesAfterCancel[0].state, 'cancelled');
    assert.equal(dispatchesAfterCancel[0].account, 'personal');
    assert.equal(dispatchesAfterCancel[0].contextId, queuedMsg.contextId);

    // Same-account handoff rejected
    const sameHandoff = await client.commandRaw(snap.version, {
      type: 'handoff.approve',
      taskId: 'AD-24',
      account: 'personal',
      text: 'Same account',
    });
    assert.equal(sameHandoff.status, 409);
    assert.equal((sameHandoff.body as { code: string }).code, 'SAME_ACCOUNT');

    // Explicit handoff to work succeeds, preserving old message authors and bindings
    snap = await client.command(snap.version, {
      type: 'handoff.approve',
      taskId: 'AD-24',
      account: 'work',
      text: 'Continue checkout validation on work account.',
    });
    const ad24Handed = snap.state.tasks.find((t) => t.id === 'AD-24')!;
    assert.equal(ad24Handed.account, 'work');
    assert.equal(ad24Handed.status, 'Ready');
    assert.equal(ad24Handed.messages.find((m) => m.id === 'm2')!.account, 'personal');
    assert.equal(ad24Handed.messages.find((m) => m.id === queueCmdId)!.account, 'personal');
    assert.equal(ad24Handed.messages.find((m) => m.id === queueCmdId)!.delivery, 'cancelled');
    const handoffMsg = ad24Handed.messages.at(-1)!;
    assert.equal(handoffMsg.role, 'system');
    assert.equal(handoffMsg.account, 'work');
    assert.equal(handoffMsg.delivery, 'context-approved');
  } finally {
    await service.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('HTTP service enforces Host/Origin, auth, size limits, and path safety', async () => {
  const root = makeTempRoot();
  const assetsDir = join(root, 'assets');
  mkdirSync(assetsDir, { recursive: true });
  writeFileSync(join(assetsDir, 'index.html'), '<!doctype html><html><body>ok</body></html>');
  const { service, origin, port } = await startService(root, { assets: assetsDir });
  try {
    // Unauthenticated API access -> 401
    const unauth = await fetch(`${origin}/api/workspace`);
    assert.equal(unauth.status, 401);
    assert.equal((await unauth.json() as { code: string }).code, 'SESSION_REQUIRED');

    // Bad Host -> 403 (use raw http.request since Fetch forbids overriding Host)
    const badHost = await new Promise<{ status: number; body: { code: string } }>((resolve, reject) => {
      const req = httpRequest({ hostname: '127.0.0.1', port, path: '/healthz', headers: { Host: `evil.example:${port}` } }, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.from(c)));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) }));
      });
      req.on('error', reject);
      req.end();
    });
    assert.equal(badHost.status, 403);
    assert.equal(badHost.body.code, 'HOST_REJECTED');

    // Protocol-relative //evil -> 400
    const protoRelative = await new Promise<{ status: number; body: { code: string } }>((resolve, reject) => {
      const req = httpRequest({ hostname: '127.0.0.1', port, path: '//evil.example/api/workspace', headers: { Host: `127.0.0.1:${port}` } }, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.from(c)));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) }));
      });
      req.on('error', reject);
      req.end();
    });
    assert.equal(protoRelative.status, 400);
    assert.equal(protoRelative.body.code, 'INVALID_COMMAND');

    // Malformed path that throws in new URL() -> 400 (never crashes server)
    const malformedUrl = await new Promise<{ status: number; body: { code: string } }>((resolve, reject) => {
      const req = httpRequest({ hostname: '127.0.0.1', port, path: '/\\[::1', headers: { Host: `127.0.0.1:${port}` } }, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.from(c)));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) }));
      });
      req.on('error', reject);
      req.end();
    });
    assert.equal(malformedUrl.status, 400);
    assert.equal(malformedUrl.body.code, 'INVALID_COMMAND');

    // Bad Origin -> 403
    const badOrigin = await fetch(`${origin}/api/session`, {
      method: 'POST',
      headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(badOrigin.status, 403);
    assert.equal((await badOrigin.json() as { code: string }).code, 'ORIGIN_REJECTED');

    // Sec-Fetch-Site: cross-site -> 403
    const crossSite = await fetch(`${origin}/healthz`, { headers: { 'Sec-Fetch-Site': 'cross-site' } });
    assert.equal(crossSite.status, 403);

    // POST without Origin -> 403 ORIGIN_REQUIRED
    const noOrigin = await fetch(`${origin}/api/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(noOrigin.status, 403);
    assert.equal((await noOrigin.json() as { code: string }).code, 'ORIGIN_REQUIRED');

    // Authenticated requests for content-type, size limit, malformed encoding, and static traversal
    const client = new Client(origin);
    await client.login();

    const badType = await fetch(`${origin}/api/commands`, {
      method: 'POST',
      headers: { Origin: origin, Cookie: client.cookie, 'Content-Type': 'text/plain' },
      body: '{}',
    });
    assert.equal(badType.status, 415);

    const tooLarge = await fetch(`${origin}/api/commands`, {
      method: 'POST',
      headers: { Origin: origin, Cookie: client.cookie, 'Content-Type': 'application/json' },
      body: 'x'.repeat(262145),
    });
    assert.equal(tooLarge.status, 413);

    const badEncoding = await fetch(`${origin}/api/context/%E0%A4%A`, {
      headers: { Cookie: client.cookie },
    });
    assert.equal(badEncoding.status, 400);

    const missingAsset = await fetch(`${origin}/assets/does-not-exist.js`);
    assert.equal(missingAsset.status, 404);

    const traversal = await fetch(`${origin}/../workspace.db`);
    assert.equal(traversal.status, 404);
  } finally {
    await service.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('secrets are redacted before storage and unexpected errors are sanitized', async () => {
  const root = makeTempRoot();
  const { service, origin } = await startService(root);
  try {
    const client = new Client(origin);
    await client.login();
    let snap = await client.workspace();

    const secrets = [
      'ya29.a0AfB_secret_oauth_token_12345',
      'ghp_SecretGitHubToken123456789',
      'AIzaSyDummyGoogleApiKey1234567890',
      'Bearer super_secret_bearer_token',
      'refresh_token=super_secret_refresh_val',
      'https://accounts.google.com/o/oauth2/auth?code=secret_auth_code_123',
    ];
    snap = await client.command(snap.version, {
      type: 'task.create',
      project: 'commerce',
      title: `Leak test ${secrets[0]} ${secrets[1]}`,
      repo: 'commerce-api',
      account: 'personal',
    });
    const task = snap.state.tasks.find((t) => t.title.startsWith('Leak test'))!;
    snap = await client.command(snap.version, {
      type: 'instruction.queue',
      taskId: task.id,
      text: `${secrets[2]} ${secrets[3]} ${secrets[4]} ${secrets[5]}`,
    });

    const packet = await client.context(snap.state.tasks.find((t) => t.id === task.id)!.messages[0].contextId!);
    const dbBytes = readFileSync(join(root, 'workspace.db'), 'utf8');
    const serialized = JSON.stringify({ snap, packet });

    for (const secret of ['ya29.a0AfB_secret_oauth_token_12345', 'ghp_SecretGitHubToken123456789', 'AIzaSyDummyGoogleApiKey1234567890', 'super_secret_bearer_token', 'super_secret_refresh_val', 'secret_auth_code_123']) {
      assert.equal(serialized.includes(secret), false, `API response leaked ${secret}`);
      assert.equal(dbBytes.includes(secret), false, `SQLite DB leaked ${secret}`);
    }

    // Unexpected internal error is sanitized (500 SERVICE_ERROR, no stack/path)
    service.store.snapshot = () => {
      throw new Error(`/Users/sensitive/path/secret_token_999 failed`);
    };
    const errRes = await fetch(`${origin}/api/workspace`, {
      headers: { Cookie: client.cookie },
    });
    assert.equal(errRes.status, 500);
    const errBody = (await errRes.json()) as { code: string; message: string };
    assert.equal(errBody.code, 'SERVICE_ERROR');
    assert.equal(errBody.message.includes('/Users/sensitive'), false);
    assert.equal(errBody.message.includes('secret_token_999'), false);
  } finally {
    await service.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('workspace.reset only resets workspace.db and leaves CLI metadata.db and profiles intact', async () => {
  const root = makeTempRoot();
  prepare(root);
  const cliStore = new Store(root);
  cliStore.addProfile('account-a');
  cliStore.reserve('sess-keep-1', 'account-a', '/tmp/project');
  const { service, origin } = await startService(root);
  try {
    const client = new Client(origin);
    await client.login();
    let snap = await client.workspace();
    snap = await client.command(snap.version, {
      type: 'task.create',
      project: 'playground',
      title: 'Temporary task before reset',
      repo: 'experiments',
      account: null,
    });
    assert.ok(snap.state.tasks.some((t) => t.title === 'Temporary task before reset'));

    const reset = await client.command(snap.version, { type: 'workspace.reset' });
    assert.equal(reset.state.tasks.some((t) => t.title === 'Temporary task before reset'), false);
    assert.equal(reset.state.activity[0].title, 'Sample workspace restored');

    // Verify CLI metadata.db and profile directories are completely untouched
    const cliSessions = cliStore.sessions();
    assert.equal(cliSessions.length, 1);
    assert.equal(cliSessions[0].id, 'sess-keep-1');
    assert.ok(profilePaths(root, 'account-a').home);
  } finally {
    await service.close();
    cliStore.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('SSE invalidation notifies second client/tab on state change without duplicating on idempotent replay', async () => {
  const root = makeTempRoot();
  const { service, origin } = await startService(root);
  const abortA = new AbortController();
  const abortB = new AbortController();
  try {
    const clientA = new Client(origin);
    const clientB = new Client(origin);
    await clientA.login();
    await clientB.login();

    const streamResB = await fetch(`${origin}/api/events`, {
      headers: { Cookie: clientB.cookie },
      signal: abortB.signal,
    });
    assert.equal(streamResB.status, 200);
    const readerB = streamResB.body!.getReader();
    const decoder = new TextDecoder();

    const readEvent = async () => {
      let buffer = '';
      while (!buffer.includes('\n\n')) {
        const { value, done } = await readerB.read();
        if (done) throw new Error('SSE closed early');
        buffer += decoder.decode(value, { stream: true });
      }
      return buffer;
    };

    const initialEvent = await readEvent();
    assert.match(initialEvent, /"version":1/);

    const snapA = await clientA.workspace();
    const cmdId = randomUUID();
    const created = await clientA.command(
      snapA.version,
      { type: 'task.create', project: 'commerce', title: 'Synced across tabs', repo: 'storefront', account: null },
      cmdId,
    );

    const updateEvent = await readEvent();
    assert.match(updateEvent, new RegExp(`"version":${created.version}`));

    const snapB = await clientB.workspace();
    assert.ok(snapB.state.tasks.some((t) => t.title === 'Synced across tabs'));

    // Duplicate replay emits no new SSE event
    await clientA.command(
      snapA.version,
      { type: 'task.create', project: 'commerce', title: 'Synced across tabs', repo: 'storefront', account: null },
      cmdId,
    );
    const noExtra = await Promise.race([
      readEvent().then(() => 'got-event'),
      new Promise<string>((resolve) => setTimeout(() => resolve('timeout'), 150)),
    ]);
    assert.equal(noExtra, 'timeout');

    await readerB.cancel();
  } finally {
    abortA.abort();
    abortB.abort();
    await service.close();
    rmSync(root, { recursive: true, force: true });
  }
});
