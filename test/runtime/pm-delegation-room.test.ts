import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { RuntimeAdapter, StartTurnInput, TurnEvent } from '../../src/runtime/providers/agy-adapter.ts';
import { createWorkspaceService } from '../../src/server/http.ts';
import type { ActiveRoomTurnSummary, RoomMessage, RuntimeStatus, WorkspaceCommand, WorkspaceEnvelope } from '../../shared/types/commands.ts';
import type { Task, WorkspaceAgent } from '../../shared/index.ts';

function makeTempRoot(prefix = 'agentdeck-bab3-') {
  return realpathSync(mkdtempSync(join(tmpdir(), prefix)));
}

async function waitFor(condition: () => boolean, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() >= deadline) throw new Error('Timed out waiting for async workflow condition.');
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
}

class MockRoomAdapter implements RuntimeAdapter {
  readonly mode = 'agy-print' as const;
  readonly started: Array<{ input: StartTurnInput; finish: (events: TurnEvent[], code?: number) => void }> = [];

  capabilities() {
    return {
      agyAvailable: true,
      agyVersion: '1.5.18',
      acpSupported: true,
      printSupported: true,
      cmuxAvailable: false,
      cmuxSocketReachable: false,
    };
  }

  startTurn(input: StartTurnInput) {
    const entry = {
      input,
      finish: (events: TurnEvent[], code = 0) => {
        for (const evt of events) input.onEvent(evt);
        input.onEvent({ type: 'exit', code, signal: null });
      },
    };
    this.started.push(entry);
    return {
      stop: () => {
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
  async delegate(projectId: string, goal: string, autoDelegate = true) {
    const res = await fetch(`${this.origin}/api/projects/${encodeURIComponent(projectId)}/room/delegate`, {
      method: 'POST',
      headers: { Origin: this.origin, Cookie: this.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ goal, autoDelegate }),
    });
    assert.equal(res.status, 200);
    return (await res.json()) as {
      message: RoomMessage;
      queuedAgents: Array<{ agentId: string; handle: string; accountId: string }>;
      pmAgent: WorkspaceAgent;
      runtime: RuntimeStatus;
    };
  }
  async createTasksFromMessage(projectId: string, messageId: string) {
    const res = await fetch(
      `${this.origin}/api/projects/${encodeURIComponent(projectId)}/room/messages/${encodeURIComponent(messageId)}/create-tasks`,
      {
        method: 'POST',
        headers: { Origin: this.origin, Cookie: this.cookie, 'Content-Type': 'application/json' },
        body: '{}',
      },
    );
    assert.equal(res.status, 200);
    return (await res.json()) as {
      createdTasks: Task[];
      message: RoomMessage;
      workspace: WorkspaceEnvelope;
    };
  }
  async workflowStep(projectId: string) {
    const res = await fetch(`${this.origin}/api/projects/${encodeURIComponent(projectId)}/workflow/step`, {
      method: 'POST',
      headers: { Origin: this.origin, Cookie: this.cookie, 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(res.status, 200);
    return (await res.json()) as { result: { dispatchedRuns: Array<{ taskId: string }> } };
  }
}

test('PM delegation in group chat triggers depth-1 @mentioned developers without loops and converts to Kanban tasks', async () => {
  const root = makeTempRoot();
  const adapter = new MockRoomAdapter();
  const { service, origin } = await startService(root, adapter);
  try {
    const client = new Client(origin);
    await client.login();
    let snap = await client.workspace();
    snap = await client.command(snap.version, { type: 'account.auth.set', accountId: 'personal', authState: 'user-confirmed' });
    snap = await client.command(snap.version, { type: 'account.auth.set', accountId: 'work', authState: 'user-confirmed' });

    // 1. Trigger PM delegation via group chat room
    const delegated = await client.delegate('commerce', 'Implement webhook handler and checkout banner', true);
    assert.equal(delegated.pmAgent.handle, 'pm');
    assert.equal(delegated.queuedAgents.length, 1);
    assert.equal(delegated.queuedAgents[0].handle, 'pm');
    assert.equal(adapter.started.length, 1);
    assert.equal(adapter.started[0].input.profileId, 'account-a');

    // 2. PM replies tagging @backend and @frontend -> depth-1 auto-trigger queues both on account-b sequentially
    adapter.started[0].finish([
      {
        type: 'assistant',
        text: [
          'Berikut pembagian tugas tim:',
          '- @backend [commerce-api]: Add webhook handler',
          '- @frontend [storefront]: Add checkout banner',
        ].join('\n'),
      },
    ]);

    await waitFor(() => adapter.started.length >= 2);
    assert.equal(adapter.started.length, 2);
    assert.equal(adapter.started[1].input.profileId, 'account-b');
    assert.ok(adapter.started[1].input.prompt.includes('@backend'));

    // 3. @backend replies mentioning @pm and @frontend -> must NOT chain depth-2 (@frontend starts because it was already queued at depth-1, then stops)
    adapter.started[1].finish([
      { type: 'assistant', text: '@pm Siap, saya mulai webhook handler. Nanti @frontend silakan sambungkan UI.' },
    ]);
    assert.equal(adapter.started.length, 3);
    assert.equal(adapter.started[2].input.profileId, 'account-b');
    assert.ok(adapter.started[2].input.prompt.includes('@frontend'));

    // Finish @frontend -> mentions @pm as well -> depth-2 MUST NOT trigger (total starts remains 3)
    adapter.started[2].finish([
      { type: 'assistant', text: '@pm Checkout banner UI segera saya kerjakan.' },
    ]);
    assert.equal(adapter.started.length, 3);

    const roomAfterDelegate = await client.room('commerce');
    assert.equal(roomAfterDelegate.activeRoomTurns.length, 0);
    const pmMsg = roomAfterDelegate.messages.find((m) => m.senderHandle === 'pm' && m.kind === 'delegation')!;
    assert.ok(pmMsg);
    assert.deepEqual(pmMsg.mentions, ['backend', 'frontend']);

    // 4. Convert PM delegation message into Kanban tasks
    const beforeTaskCount = (await client.workspace()).state.tasks.length;
    const converted = await client.createTasksFromMessage('commerce', pmMsg.id);
    assert.equal(converted.createdTasks.length, 2);
    assert.equal(converted.workspace.state.tasks.length, beforeTaskCount + 2);

    const beTask = converted.createdTasks.find((t) => t.title === 'Add webhook handler')!;
    const feTask = converted.createdTasks.find((t) => t.title === 'Add checkout banner')!;
    assert.ok(beTask);
    assert.ok(feTask);
    assert.equal(beTask.repo, 'commerce-api');
    assert.equal(feTask.repo, 'storefront');
    assert.equal(beTask.account, 'work');
    assert.equal(feTask.account, 'work');
    assert.equal(beTask.agentId, 'backend');
    assert.equal(feTask.agentId, 'frontend');
    assert.deepEqual(
      converted.message.delegatedTaskIds,
      converted.createdTasks.map((t) => t.id),
    );
  } finally {
    await service.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('board plan.approve and workflow.step announce PM delegations with @agent tags in group chat room', async () => {
  const root = makeTempRoot();
  const adapter = new MockRoomAdapter();
  const { service, origin } = await startService(root, adapter);
  try {
    const client = new Client(origin);
    await client.login();
    let snap = await client.workspace();
    snap = await client.command(snap.version, { type: 'account.auth.set', accountId: 'personal', authState: 'user-confirmed' });
    snap = await client.command(snap.version, { type: 'account.auth.set', accountId: 'work', authState: 'user-confirmed' });

    snap = await client.command(snap.version, {
      type: 'project.create',
      id: 'order-room',
      name: 'Order Room',
      description: 'Clean project for plan.approve and workflow sync test',
      workflowMode: 'Manual workflow',
      repositories: [{ name: 'api', path: null }],
    });

    // Approve a plan in Manual workflow mode -> posts announcement in Team room
    snap = await client.command(snap.version, {
      type: 'plan.approve',
      project: 'order-room',
      goal: 'Ship order tracking widget',
      mode: 'Manual workflow',
      drafts: [
        { title: 'Expose order tracking endpoint', repo: 'api', account: 'work', depends: false },
      ],
    });

    const roomAfterPlan = await client.room('order-room');
    const planAnnouncement = roomAfterPlan.messages.find(
      (m) => m.kind === 'delegation' && m.text.includes('Approved plan: Ship order tracking widget'),
    );
    assert.ok(planAnnouncement);
    assert.equal(planAnnouncement.delegatedTaskIds?.length, 1);
    assert.ok(planAnnouncement.mentions.length >= 1);

    const approvedTaskId = planAnnouncement.delegatedTaskIds![0];
    const approvedTask = snap.state.tasks.find((t) => t.id === approvedTaskId)!;
    if (approvedTask.status !== 'Ready') {
      snap = await client.command(snap.version, { type: 'task.move', taskId: approvedTaskId, status: 'Ready' });
    }

    const step = await client.workflowStep('order-room');
    assert.ok(step.result.dispatchedRuns.some((r) => r.taskId === approvedTaskId));

    const roomAfterStep = await client.room('order-room');
    const stepAnnouncement = roomAfterStep.messages.find(
      (m) =>
        m.kind === 'delegation' &&
        m.text.includes('Workflow dispatched') &&
        m.delegatedTaskIds?.includes(approvedTaskId),
    );
    assert.ok(stepAnnouncement);
    assert.ok(stepAnnouncement.text.includes(approvedTaskId));
    assert.ok(stepAnnouncement.mentions.length >= 1);
  } finally {
    await service.close();
    rmSync(root, { recursive: true, force: true });
  }
});
