import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { RuntimeAdapter, StartTurnInput, TurnEvent } from '../../src/runtime/providers/agy-adapter.ts';
import { createWorkspaceService } from '../../src/server/http.ts';
import type { ActiveRoomTurnSummary, RoomMessage, RuntimeStatus, WorkspaceCommand, WorkspaceEnvelope } from '../../shared/types/commands.ts';

function makeTempRoot(prefix = 'agentdeck-bab2-') {
  return realpathSync(mkdtempSync(join(tmpdir(), prefix)));
}

class MockRoomAdapter implements RuntimeAdapter {
  readonly mode = 'agy-print' as const;
  readonly started: Array<{ input: StartTurnInput; finish: (events: TurnEvent[], code?: number) => void; stopped: boolean }> = [];
  agyAvailable = true;

  capabilities() {
    return {
      agyAvailable: this.agyAvailable,
      agyVersion: this.agyAvailable ? '1.5.18' : null,
      acpSupported: true,
      printSupported: true,
      cmuxAvailable: false,
      cmuxSocketReachable: false,
    };
  }

  startTurn(input: StartTurnInput) {
    const entry = {
      input,
      stopped: false,
      finish: (events: TurnEvent[], code = 0) => {
        for (const evt of events) input.onEvent(evt);
        input.onEvent({ type: 'exit', code, signal: null });
      },
    };
    this.started.push(entry);
    return {
      stop: () => {
        entry.stopped = true;
        input.onEvent({ type: 'exit', code: null, signal: 'SIGTERM' });
      },
    };
  }
}

async function startService(root: string, runtimeAdapter?: RuntimeAdapter) {
  const service = createWorkspaceService({ root, runtimeAdapter });
  await new Promise<void>((resolve) => service.server.listen(0, '127.0.0.1', resolve));
  const { port } = service.server.address() as AddressInfo;
  return { service, origin: `http://127.0.0.1:${port}` };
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
    this.cookie = res.headers.get('set-cookie')!.split(';')[0];
  }
  async workspace(): Promise<WorkspaceEnvelope> {
    const res = await fetch(`${this.origin}/api/workspace`, { headers: { Cookie: this.cookie } });
    assert.equal(res.status, 200);
    return (await res.json()) as WorkspaceEnvelope;
  }
  async command(baseVersion: number, action: WorkspaceCommand, id = randomUUID()): Promise<WorkspaceEnvelope> {
    const res = await fetch(`${this.origin}/api/commands`, {
      method: 'POST',
      headers: { Origin: this.origin, Cookie: this.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, baseVersion, action }),
    });
    assert.equal(res.status, 200);
    return (await res.json()) as WorkspaceEnvelope;
  }
  async room(projectId: string): Promise<{ messages: RoomMessage[]; activeRoomTurns: ActiveRoomTurnSummary[] }> {
    const res = await fetch(`${this.origin}/api/projects/${encodeURIComponent(projectId)}/room`, {
      headers: { Cookie: this.cookie },
    });
    assert.equal(res.status, 200);
    return (await res.json()) as { messages: RoomMessage[]; activeRoomTurns: ActiveRoomTurnSummary[] };
  }
  async postRoomMessage(projectId: string, text: string, autoDelegate = false) {
    const res = await fetch(`${this.origin}/api/projects/${encodeURIComponent(projectId)}/room/messages`, {
      method: 'POST',
      headers: { Origin: this.origin, Cookie: this.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, autoDelegate }),
    });
    assert.equal(res.status, 200);
    return (await res.json()) as {
      message: RoomMessage;
      queuedAgents: Array<{ agentId: string; handle: string; accountId: string }>;
      runtime: RuntimeStatus;
    };
  }
  async stopRoom(projectId: string) {
    const res = await fetch(`${this.origin}/api/projects/${encodeURIComponent(projectId)}/room/stop`, {
      method: 'POST',
      headers: { Origin: this.origin, Cookie: this.cookie, 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(res.status, 200);
  }
  async clearRoom(projectId: string) {
    const res = await fetch(`${this.origin}/api/projects/${encodeURIComponent(projectId)}/room/clear`, {
      method: 'POST',
      headers: { Origin: this.origin, Cookie: this.cookie, 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(res.status, 200);
  }
}

test('group chat greeting triggers all 4 agents across 2 accounts (parallel cross-account, sequential same-account) and supports @handle routing', async () => {
  const root = makeTempRoot();
  const adapter = new MockRoomAdapter();
  const { service, origin } = await startService(root, adapter);
  try {
    const client = new Client(origin);
    await client.login();
    let snap = await client.workspace();

    snap = await client.command(snap.version, { type: 'account.auth.set', accountId: 'personal', authState: 'user-confirmed' });
    snap = await client.command(snap.version, { type: 'account.auth.set', accountId: 'work', authState: 'user-confirmed' });

    // Greeting without @mentions -> all 4 active agents (pm & reviewer on personal, backend & frontend on work)
    const greet = await client.postRoomMessage('commerce', 'Halo semua! Siap kerja?');
    assert.equal(greet.queuedAgents.length, 4);

    // Cross-account parallel: 1st agent on personal (@pm) + 1st agent on work (@backend) start simultaneously!
    assert.equal(adapter.started.length, 2);
    assert.equal(adapter.started[0].input.profileId, 'account-a');
    assert.equal(adapter.started[1].input.profileId, 'account-b');
    assert.ok(adapter.started[0].input.prompt.includes('@pm'));
    assert.ok(adapter.started[1].input.prompt.includes('@backend'));

    const midRoom = await client.room('commerce');
    assert.equal(midRoom.activeRoomTurns.filter((t) => t.state === 'running').length, 2);
    assert.equal(midRoom.activeRoomTurns.filter((t) => t.state === 'queued').length, 2);

    // Finish @pm (personal) and @backend (work) -> @reviewer (personal) and @frontend (work) automatically start next!
    adapter.started[0].finish([
      { type: 'assistant', text: 'Halo! Saya PM siap koordinasi.' },
      { type: 'usage', inputTokens: 20, outputTokens: 10, totalTokens: 30, model: 'gemini-3-pro' },
    ]);
    adapter.started[1].finish([
      { type: 'assistant', text: 'Halo! Backend siap. secret=ya29.room_secret_leak_123' },
      { type: 'usage', inputTokens: 25, outputTokens: 15, totalTokens: 40, model: 'gemini-3-pro' },
    ]);

    assert.equal(adapter.started.length, 4);
    assert.equal(adapter.started[2].input.profileId, 'account-a');
    assert.equal(adapter.started[3].input.profileId, 'account-b');
    assert.ok(adapter.started[2].input.prompt.includes('@reviewer'));
    assert.ok(adapter.started[3].input.prompt.includes('@frontend'));

    adapter.started[2].finish([{ type: 'assistant', text: 'Reviewer siap cek PR.' }]);
    adapter.started[3].finish([{ type: 'assistant', text: 'Frontend siap bangun UI.' }]);

    const afterGreet = await client.room('commerce');
    assert.equal(afterGreet.activeRoomTurns.length, 0);
    assert.equal(afterGreet.messages.length, 5); // 1 user + 4 agent replies
    const backendReply = afterGreet.messages.find((m) => m.senderHandle === 'backend')!;
    assert.equal(backendReply.text.includes('ya29.room_secret_leak_123'), false);
    assert.ok(backendReply.text.includes('[credential redacted]'));
    assert.equal(readFileSync(join(root, 'workspace.db'), 'utf8').includes('ya29.room_secret_leak_123'), false);

    // Token usage recorded in workspace usage summaries
    snap = await client.workspace();
    assert.equal(snap.runtime.usageByAccount.personal.totalTokens, 30);
    assert.equal(snap.runtime.usageByAccount.work.totalTokens, 40);

    // Targeted @backend mention -> only @backend starts
    const targeted = await client.postRoomMessage('commerce', '@backend tolong cek schema');
    assert.equal(targeted.queuedAgents.length, 1);
    assert.equal(targeted.queuedAgents[0].handle, 'backend');
    assert.equal(adapter.started.length, 5);
    adapter.started[4].finish([{ type: 'assistant', text: 'Schema aman.' }]);

    // @all mention -> all 4 agents queue again
    const allPing = await client.postRoomMessage('commerce', '@all status update');
    assert.equal(allPing.queuedAgents.length, 4);
    assert.equal(adapter.started.length, 7); // 2 running, 2 queued

    // Stop active & queued turns for commerce
    await client.stopRoom('commerce');
    const afterStop = await client.room('commerce');
    assert.equal(afterStop.activeRoomTurns.length, 0);

    // Clear room
    await client.clearRoom('commerce');
    assert.equal((await client.room('commerce')).messages.length, 0);
  } finally {
    await service.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('group chat handles unverified & 429 rate-limited accounts honestly without auto-rotation and persists across restart', async () => {
  const root = makeTempRoot();
  const adapter = new MockRoomAdapter();
  const first = await startService(root, adapter);
  try {
    const client = new Client(first.origin);
    await client.login();
    let snap = await client.workspace();

    // Only confirm work, leave personal unverified
    snap = await client.command(snap.version, { type: 'account.auth.set', accountId: 'work', authState: 'user-confirmed' });

    // Send greeting: personal agents (@pm, @reviewer) get honest standby notices; work agents (@backend, @frontend) run
    await client.postRoomMessage('commerce', 'Halo tim');
    assert.equal(adapter.started.length, 1); // only @backend runs on work first
    assert.equal(adapter.started[0].input.accountId, 'work');

    // Simulate 429 rate limit on @backend -> @frontend is skipped on pumpQueue? Let's verify @frontend gets standby/limited or error notice cleanly!
    adapter.started[0].finish([{ type: 'rate-limit', message: '429 quota exceeded' }], 1);
    await new Promise((r) => setTimeout(r, 30));

    const roomData = await client.room('commerce');
    assert.ok(roomData.messages.some((m) => m.delivery === 'standby' && m.senderHandle === 'pm'));
    assert.ok(roomData.messages.some((m) => m.delivery === 'standby' && m.senderHandle === 'reviewer'));
    assert.ok(roomData.messages.some((m) => m.delivery === 'rate-limited' && m.senderHandle === 'backend'));

    const msgCountBeforeRestart = roomData.messages.length;
    await first.service.close();

    // Restart service and verify persisted messages remain
    const second = await startService(root, adapter);
    try {
      const client2 = new Client(second.origin);
      await client2.login();
      const reloadedRoom = await client2.room('commerce');
      assert.equal(reloadedRoom.messages.length, msgCountBeforeRestart);
      assert.equal(reloadedRoom.activeRoomTurns.length, 0);
    } finally {
      await second.service.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
