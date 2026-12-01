import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { createWorkspaceService } from '../../src/server/http.ts';
import type { WorkspaceCommand, WorkspaceEnvelope } from '../../shared/types/commands.ts';

function makeTempRoot(prefix = 'agentdeck-audit-crud-') {
  return realpathSync(mkdtempSync(join(tmpdir(), prefix)));
}

async function startService(root: string) {
  const service = createWorkspaceService({ root });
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
  async commandRaw(baseVersion: number, action: WorkspaceCommand, id = randomUUID()) {
    const res = await fetch(`${this.origin}/api/commands`, {
      method: 'POST',
      headers: { Origin: this.origin, Cookie: this.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, baseVersion, action }),
    });
    return { status: res.status, body: (await res.json()) as { code?: string } & WorkspaceEnvelope };
  }
  async command(baseVersion: number, action: WorkspaceCommand, id = randomUUID()): Promise<WorkspaceEnvelope> {
    const res = await this.commandRaw(baseVersion, action, id);
    assert.equal(res.status, 200, `Command ${action.type} failed (${res.status}): ${JSON.stringify(res.body)}`);
    return res.body as WorkspaceEnvelope;
  }
}

test('task.delete removes inactive task, cleans dangling dependencies, guards active/worktree tasks, and persists', async () => {
  const root = makeTempRoot();
  let { service, origin } = await startService(root);
  try {
    const client = new Client(origin);
    await client.login();
    let snap = await client.workspace();

    // Free active slots from seeded sample tasks so we can move test tasks to In progress
    for (const active of snap.state.tasks.filter((t) => t.status === 'In progress')) {
      snap = await client.command(snap.version, { type: 'task.move', taskId: active.id, status: 'Ready' });
    }

    // Create two Backlog tasks where task B depends on task A
    snap = await client.command(snap.version, {
      type: 'task.create',
      project: 'commerce',
      title: 'Prerequisite task A',
      repo: 'storefront',
      account: 'personal',
    });
    const taskA = snap.state.tasks.find((t) => t.title === 'Prerequisite task A')!;

    snap = await client.command(snap.version, {
      type: 'task.create',
      project: 'commerce',
      title: 'Dependent task B',
      repo: 'storefront',
      account: 'personal',
      dependencies: [taskA.id],
    });
    const taskB = snap.state.tasks.find((t) => t.title === 'Dependent task B')!;
    assert.deepEqual(taskB.dependencies, [taskA.id]);

    // Move taskA to In progress -> delete must reject with 409 TASK_BUSY
    snap = await client.command(snap.version, { type: 'task.move', taskId: taskA.id, status: 'Ready' });
    snap = await client.command(snap.version, { type: 'task.move', taskId: taskA.id, status: 'In progress' });
    const busyRes = await client.commandRaw(snap.version, { type: 'task.delete', taskId: taskA.id });
    assert.equal(busyRes.status, 409);
    assert.equal(busyRes.body.code, 'TASK_BUSY');

    // Queue instruction while paused in Ready -> delete must still reject with 409 TASK_BUSY
    snap = await client.command(snap.version, { type: 'task.move', taskId: taskA.id, status: 'Ready' });
    snap = await client.command(snap.version, { type: 'instruction.queue', taskId: taskA.id, text: 'Run check' });
    const queuedRes = await client.commandRaw(snap.version, { type: 'task.delete', taskId: taskA.id });
    assert.equal(queuedRes.status, 409);
    assert.equal(queuedRes.body.code, 'TASK_BUSY');

    // Cancel queued instruction -> delete succeeds and removes dangling dependency from taskB (even with dispatch/context FK rows)
    const queuedMsg = snap.state.tasks.find((t) => t.id === taskA.id)!.messages[0];
    snap = await client.command(snap.version, { type: 'instruction.cancel', instructionId: queuedMsg.id });
    snap = await client.command(snap.version, { type: 'task.delete', taskId: taskA.id });

    assert.equal(snap.state.tasks.some((t) => t.id === taskA.id), false);
    const updatedB = snap.state.tasks.find((t) => t.id === taskB.id)!;
    assert.deepEqual(updatedB.dependencies, []);

    // Restart service and confirm deletion persisted
    await service.close();
    ({ service, origin } = await startService(root));
    const client2 = new Client(origin);
    await client2.login();
    const restarted = await client2.workspace();
    assert.equal(restarted.state.tasks.some((t) => t.id === taskA.id), false);
    assert.deepEqual(restarted.state.tasks.find((t) => t.id === taskB.id)!.dependencies, []);
  } finally {
    await service.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('account.delete enforces LAST_ACCOUNT, ACCOUNT_IN_USE, ACCOUNT_BUSY, clears task refs, and persists', async () => {
  const root = makeTempRoot();
  let { service, origin } = await startService(root);
  try {
    const client = new Client(origin);
    await client.login();
    let snap = await client.workspace();

    for (const active of snap.state.tasks.filter((t) => t.status === 'In progress')) {
      snap = await client.command(snap.version, { type: 'task.move', taskId: active.id, status: 'Ready' });
    }

    // Create a temporary third account
    snap = await client.command(snap.version, {
      type: 'account.create',
      id: 'temp-codex',
      name: 'Temp Codex',
      provider: 'codex',
    });

    // Attach an agent to temp-codex -> delete must reject with 409 ACCOUNT_IN_USE
    snap = await client.command(snap.version, {
      type: 'agent.create',
      id: 'temp-agent',
      handle: 'tempdev',
      name: 'Temp Dev',
      role: 'developer',
      accountId: 'temp-codex',
    });
    const inUseRes = await client.commandRaw(snap.version, {
      type: 'account.delete',
      accountId: 'temp-codex',
    });
    assert.equal(inUseRes.status, 409);
    assert.equal(inUseRes.body.code, 'ACCOUNT_IN_USE');

    // Delete the agent, then assign an In progress task to temp-codex -> ACCOUNT_BUSY
    snap = await client.command(snap.version, { type: 'agent.delete', agentId: 'temp-agent' });
    snap = await client.command(snap.version, {
      type: 'task.create',
      project: 'commerce',
      title: 'Temp account task',
      repo: 'storefront',
      account: 'temp-codex',
    });
    const tempTask = snap.state.tasks.find((t) => t.title === 'Temp account task')!;
    snap = await client.command(snap.version, { type: 'task.move', taskId: tempTask.id, status: 'Ready' });
    snap = await client.command(snap.version, { type: 'task.move', taskId: tempTask.id, status: 'In progress' });

    const busyRes = await client.commandRaw(snap.version, {
      type: 'account.delete',
      accountId: 'temp-codex',
    });
    assert.equal(busyRes.status, 409);
    assert.equal(busyRes.body.code, 'ACCOUNT_BUSY');

    // Pause task back to Ready, add & cancel a historical message on temp-codex -> account.delete still succeeds
    snap = await client.command(snap.version, { type: 'task.move', taskId: tempTask.id, status: 'Ready' });
    snap = await client.command(snap.version, { type: 'instruction.queue', taskId: tempTask.id, text: 'Historical run before removal' });
    const histMsg = snap.state.tasks.find((t) => t.id === tempTask.id)!.messages[0];
    assert.equal(histMsg.account, 'temp-codex');
    snap = await client.command(snap.version, { type: 'instruction.cancel', instructionId: histMsg.id });

    snap = await client.command(snap.version, { type: 'account.delete', accountId: 'temp-codex' });
    assert.equal(snap.state.accounts.some((a) => a.id === 'temp-codex'), false);
    const afterDeleteTask = snap.state.tasks.find((t) => t.id === tempTask.id)!;
    assert.equal(afterDeleteTask.account, null);
    assert.equal(afterDeleteTask.messages[0].account, null);

    // Confirm LAST_ACCOUNT guard when only 1 account remains
    for (const ag of snap.state.agents.filter((a) => a.accountId === 'work')) {
      snap = await client.command(snap.version, { type: 'agent.update', agentId: ag.id, accountId: 'personal' });
    }
    for (const t of snap.state.tasks.filter((item) => item.account === 'work' && item.status === 'In progress')) {
      snap = await client.command(snap.version, { type: 'task.move', taskId: t.id, status: 'Ready' });
    }
    snap = await client.command(snap.version, { type: 'account.delete', accountId: 'work' });
    assert.equal(snap.state.accounts.length, 1);

    const lastRes = await client.commandRaw(snap.version, {
      type: 'account.delete',
      accountId: snap.state.accounts[0].id,
    });
    assert.equal(lastRes.status, 409);
    assert.equal(lastRes.body.code, 'LAST_ACCOUNT');

    // Restart service and confirm account deletion persisted
    await service.close();
    ({ service, origin } = await startService(root));
    const client2 = new Client(origin);
    await client2.login();
    const restarted = await client2.workspace();
    assert.equal(restarted.state.accounts.length, 1);
    assert.equal(restarted.state.accounts.some((a) => a.id === 'temp-codex'), false);
  } finally {
    await service.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('handoff.approve accepts destination agentId, updates task agentId and account, and guards same agent', async () => {
  const root = makeTempRoot('agentdeck-handoff-agent-');
  const { service, origin } = await startService(root);
  try {
    const client = new Client(origin);
    await client.login();
    let snap = await client.workspace();

    const agentA = snap.state.agents[0];
    const agentB = snap.state.agents.find((ag) => ag.id !== agentA.id)!;

    snap = await client.command(snap.version, {
      type: 'task.create',
      project: 'commerce',
      title: 'Handoff to specific agent',
      repo: 'storefront',
      account: agentA.accountId,
      agentId: agentA.id,
    });
    const task = snap.state.tasks.find((t) => t.title === 'Handoff to specific agent')!;
    assert.equal(task.agentId, agentA.id);

    // Same agent handoff must reject with 409 SAME_ACCOUNT
    const sameRes = await client.commandRaw(snap.version, {
      type: 'handoff.approve',
      taskId: task.id,
      agentId: agentA.id,
      text: 'Same agent check',
    });
    assert.equal(sameRes.status, 409);
    assert.equal(sameRes.body.code, 'SAME_ACCOUNT');

    // Handoff to agentB updates both agentId and account
    snap = await client.command(snap.version, {
      type: 'handoff.approve',
      taskId: task.id,
      agentId: agentB.id,
      text: 'Please continue from here.',
    });
    const updated = snap.state.tasks.find((t) => t.id === task.id)!;
    assert.equal(updated.agentId, agentB.id);
    assert.equal(updated.account, agentB.accountId);
    assert.equal(updated.messages.at(-1)!.targetAgentId, agentB.id);
    assert.match(updated.messages.at(-1)!.text, new RegExp(`@${agentB.handle}`));
  } finally {
    await service.close();
    rmSync(root, { recursive: true, force: true });
  }
});
