import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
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

test('account.reorder persists a complete permutation without changing identities and rejects invalid or stale orders', async () => {
  const root = makeTempRoot();
  let { service, origin } = await startService(root);
  try {
    const client = new Client(origin);
    await client.login();
    const before = await client.workspace();
    const accountIds = before.state.accounts.map(account => account.id).reverse();
    const id = randomUUID();
    const action: WorkspaceCommand = { type: 'account.reorder', accountIds };
    const reordered = await client.command(before.version, action, id);
    assert.deepEqual(reordered.state.accounts, [...before.state.accounts].reverse());
    assert.deepEqual({ ...reordered.state, accounts: [] }, { ...before.state, accounts: [] });
    const duplicate = await client.command(before.version, action, id);
    assert.equal(duplicate.version, reordered.version);

    const invalidOrders: unknown[] = [[], [accountIds[0], accountIds[0]], accountIds.slice(1), [...accountIds, 'missing'], ['missing', ...accountIds.slice(1)], null, 'personal', [42], ['../private']];
    for (const invalidOrder of invalidOrders) {
      const result = await client.commandRaw(reordered.version, { type: 'account.reorder', accountIds: invalidOrder } as WorkspaceCommand);
      assert.equal(result.status, 400);
      assert.equal(result.body.code, 'INVALID_COMMAND');
      assert.deepEqual((await client.workspace()).state, reordered.state);
    }
    const stale = await client.commandRaw(before.version, action);
    assert.equal(stale.status, 409);
    assert.equal(stale.body.code, 'VERSION_CONFLICT');

    // A newly registered account appends without disturbing the chosen order.
    const added = await client.command(reordered.version, { type: 'account.create', name: 'Extra account' });
    assert.deepEqual(added.state.accounts.slice(0, -1), reordered.state.accounts);
    await service.close();
    ({ service, origin } = await startService(root));
    const restartedClient = new Client(origin);
    await restartedClient.login();
    assert.deepEqual((await restartedClient.workspace()).state.accounts, added.state.accounts);
  } finally {
    await service.close();
    rmSync(root, { recursive: true, force: true });
  }
});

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

    // Active In progress task blocks agent.delete and running dispatch blocks task.move
    for (const activeTask of snap.state.tasks.filter((t) => t.status === 'In progress')) {
      snap = await client.command(snap.version, { type: 'task.move', taskId: activeTask.id, status: 'Ready' });
    }
    snap = await client.command(snap.version, { type: 'account.auth.set', accountId: agentB.accountId, authState: 'user-confirmed' });
    snap = await client.command(snap.version, { type: 'task.move', taskId: updated.id, status: 'Ready' });
    snap = await client.command(snap.version, { type: 'task.move', taskId: updated.id, status: 'In progress' });
    const busyAgentDel = await client.commandRaw(snap.version, { type: 'agent.delete', agentId: agentB.id });
    assert.equal(busyAgentDel.status, 409);
    assert.equal(busyAgentDel.body.code, 'ACCOUNT_IN_USE');

    snap = await client.command(snap.version, { type: 'instruction.queue', taskId: updated.id, text: 'Run check' });
    const msgId = snap.state.tasks.find((t) => t.id === updated.id)!.messages.at(-1)!.id;
    service.store.markDispatchRunning(msgId, updated.id, new Date().toISOString());
    const runningSnap = service.store.snapshot();
    const moveRunning = await client.commandRaw(runningSnap.version, { type: 'task.move', taskId: updated.id, status: 'Ready' });
    assert.equal(moveRunning.status, 409);
    assert.equal(moveRunning.body.code, 'TASK_BUSY');
  } finally {
    await service.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('task.delete optionally removes clean or dirty worktrees safely and validates flags', async () => {
  const root = makeTempRoot('agentdeck-delete-wt-');
  const repoDir = join(root, 'repo');
  const dataRoot = join(root, 'data');
  mkdirSync(repoDir, { recursive: true });
  execFileSync('git', ['init'], { cwd: repoDir });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repoDir });
  execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: repoDir });
  writeFileSync(join(repoDir, 'README.md'), '# Repo\n');
  execFileSync('git', ['add', 'README.md'], { cwd: repoDir });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: repoDir });

  let { service, origin } = await startService(dataRoot);
  try {
    const client = new Client(origin);
    await client.login();
    let snap = await client.workspace();

    snap = await client.command(snap.version, {
      type: 'project.create',
      name: 'Delete Test Project',
      description: 'Test worktree cleanup on delete',
      repositories: [{ name: 'app', path: repoDir, checkCommand: 'npm test' }],
    });
    const proj = snap.state.projects.find((item) => item.name === 'Delete Test Project')!;

    // 1. Validation rejects forceWorktree without removeWorktree
    snap = await client.command(snap.version, {
      type: 'task.create',
      project: proj.id,
      title: 'Dirty worktree task',
      repo: 'app',
      account: 'personal',
    });
    const dirtyTask = snap.state.tasks.find((t) => t.title === 'Dirty worktree task')!;
    const invalidFlagRes = await client.commandRaw(snap.version, {
      type: 'task.delete',
      taskId: dirtyTask.id,
      forceWorktree: true,
    });
    assert.equal(invalidFlagRes.status, 400);
    assert.equal(invalidFlagRes.body.code, 'INVALID_COMMAND');

    // Create worktree for dirtyTask and make an uncommitted change
    snap = await client.command(snap.version, { type: 'task.worktree.create', taskId: dirtyTask.id });
    const dirtyWtPath = snap.state.tasks.find((t) => t.id === dirtyTask.id)!.worktree!.path;
    assert.equal(existsSync(dirtyWtPath), true);
    writeFileSync(join(dirtyWtPath, 'uncommitted.txt'), 'wip\n');

    // Dependent task referencing dirtyTask
    snap = await client.command(snap.version, {
      type: 'task.create',
      project: proj.id,
      title: 'Dependent after dirty task',
      repo: 'app',
      account: 'personal',
      dependencies: [dirtyTask.id],
    });
    const depTask = snap.state.tasks.find((t) => t.title === 'Dependent after dirty task')!;

    // 2. Delete without removeWorktree -> 409 WORKTREE_ACTIVE
    const activeWtRes = await client.commandRaw(snap.version, {
      type: 'task.delete',
      taskId: dirtyTask.id,
    });
    assert.equal(activeWtRes.status, 409);
    assert.equal(activeWtRes.body.code, 'WORKTREE_ACTIVE');

    // 3. Delete with removeWorktree: true on dirty worktree -> 409 WORKTREE_DIRTY (task & worktree preserved)
    const dirtyRes = await client.commandRaw(snap.version, {
      type: 'task.delete',
      taskId: dirtyTask.id,
      removeWorktree: true,
    });
    assert.equal(dirtyRes.status, 409);
    assert.equal(dirtyRes.body.code, 'WORKTREE_DIRTY');
    assert.equal(existsSync(dirtyWtPath), true);

    // 4. Delete with removeWorktree: true, forceWorktree: true -> removes worktree + task + dependency
    snap = await client.command(snap.version, {
      type: 'task.delete',
      taskId: dirtyTask.id,
      removeWorktree: true,
      forceWorktree: true,
    });
    assert.equal(existsSync(dirtyWtPath), false);
    assert.equal(snap.state.tasks.some((t) => t.id === dirtyTask.id), false);
    assert.deepEqual(snap.state.tasks.find((t) => t.id === depTask.id)!.dependencies, []);

    // 5. Clean worktree task deletes cleanly with removeWorktree: true (no forceWorktree needed)
    snap = await client.command(snap.version, {
      type: 'task.create',
      project: proj.id,
      title: 'Clean worktree task',
      repo: 'app',
      account: 'personal',
    });
    const cleanTask = snap.state.tasks.find((t) => t.title === 'Clean worktree task')!;
    snap = await client.command(snap.version, { type: 'task.worktree.create', taskId: cleanTask.id });
    const cleanWtPath = snap.state.tasks.find((t) => t.id === cleanTask.id)!.worktree!.path;
    assert.equal(existsSync(cleanWtPath), true);

    snap = await client.command(snap.version, {
      type: 'task.delete',
      taskId: cleanTask.id,
      removeWorktree: true,
    });
    assert.equal(existsSync(cleanWtPath), false);
    assert.equal(snap.state.tasks.some((t) => t.id === cleanTask.id), false);

    // Verify persistence across service restart
    await service.close();
    ({ service, origin } = await startService(dataRoot));
    const client2 = new Client(origin);
    await client2.login();
    const restarted = await client2.workspace();
    assert.equal(restarted.state.tasks.some((t) => t.id === dirtyTask.id), false);
    assert.equal(restarted.state.tasks.some((t) => t.id === cleanTask.id), false);
  } finally {
    await service.close();
    rmSync(root, { recursive: true, force: true });
  }
});
