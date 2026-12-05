import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { parseMentions } from '../../shared/index.ts';
import { createWorkspaceService } from '../../src/server/http.ts';
import type { WorkspaceCommand, WorkspaceEnvelope } from '../../shared/types/commands.ts';

function makeTempRoot(prefix = 'agentdeck-bab1-') {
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
    return { status: res.status, body: await res.json() };
  }
  async command(baseVersion: number, action: WorkspaceCommand, id = randomUUID()): Promise<WorkspaceEnvelope> {
    const res = await this.commandRaw(baseVersion, action, id);
    assert.equal(res.status, 200, `Command ${action.type} failed (${res.status}): ${JSON.stringify(res.body)}`);
    return res.body as WorkspaceEnvelope;
  }
}

test('parseMentions extracts deduplicated lowercase @handles and ignores emails', () => {
  assert.deepEqual(parseMentions('Halo semua!'), []);
  assert.deepEqual(
    parseMentions('Contact user@gmail.com or @Backend, @frontend and @backend! (@PM)'),
    ['backend', 'frontend', 'pm'],
  );
  assert.deepEqual(parseMentions('@all please report status'), ['all']);
});

test('SQLite v4 migrates non-destructively to v8 and seeds default multi-agent team on existing accounts', async () => {
  const root = makeTempRoot();
  try {
    const dbPath = join(root, 'workspace.db');
    const db = new DatabaseSync(dbPath);
    db.exec(`BEGIN IMMEDIATE;
      CREATE TABLE workspace_meta(id INTEGER PRIMARY KEY CHECK(id=1),version INTEGER NOT NULL,preferences TEXT NOT NULL);
      CREATE TABLE workspace_accounts(id TEXT PRIMARY KEY,position INTEGER NOT NULL,data TEXT NOT NULL);
      CREATE TABLE workspace_projects(id TEXT PRIMARY KEY,position INTEGER NOT NULL,data TEXT NOT NULL);
      CREATE TABLE workspace_tasks(id TEXT PRIMARY KEY,project_id TEXT NOT NULL,data TEXT NOT NULL);
      CREATE TABLE workspace_messages(id TEXT PRIMARY KEY,task_id TEXT NOT NULL REFERENCES workspace_tasks(id) ON DELETE CASCADE,position INTEGER NOT NULL,data TEXT NOT NULL);
      CREATE TABLE workspace_activity(position INTEGER PRIMARY KEY,data TEXT NOT NULL);
      CREATE TABLE workspace_context_revisions(project_id TEXT PRIMARY KEY,revision INTEGER NOT NULL);
      CREATE TABLE workspace_context_packets(id TEXT PRIMARY KEY,task_id TEXT NOT NULL REFERENCES workspace_tasks(id) ON DELETE CASCADE,data TEXT NOT NULL);
      CREATE TABLE workspace_dispatches(id TEXT PRIMARY KEY,task_id TEXT NOT NULL REFERENCES workspace_tasks(id) ON DELETE CASCADE,account_id TEXT NOT NULL,context_id TEXT NOT NULL REFERENCES workspace_context_packets(id),state TEXT NOT NULL CHECK(state IN ('queued','dispatching','running','completed','failed','rate-limited','cancelled','unknown')),data TEXT NOT NULL);
      CREATE TABLE workspace_usage_ledger(id TEXT PRIMARY KEY,account_id TEXT NOT NULL,task_id TEXT NOT NULL,dispatch_id TEXT NOT NULL,input_tokens INTEGER NOT NULL,output_tokens INTEGER NOT NULL,cache_read_tokens INTEGER NOT NULL,total_tokens INTEGER NOT NULL,model TEXT,duration_ms INTEGER,outcome TEXT NOT NULL,created_at TEXT NOT NULL);
      CREATE TABLE workspace_check_runs(id TEXT PRIMARY KEY,task_id TEXT NOT NULL REFERENCES workspace_tasks(id) ON DELETE CASCADE,project_id TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('running','passed','failed','cancelled','timed-out')),data TEXT NOT NULL,created_at TEXT NOT NULL);
      CREATE TABLE workspace_commands(id TEXT PRIMARY KEY,request_hash TEXT NOT NULL,result_version INTEGER NOT NULL);
      INSERT INTO workspace_meta(id,version,preferences) VALUES(1,15,'{"compact":false,"notifications":true}');
      INSERT INTO workspace_accounts(id,position,data) VALUES('acc-one',0,'{"id":"acc-one","profileId":"account-a","name":"Pro A","email":"a@example.com","letter":"A","color":"mint","provider":"antigravity","authState":"user-confirmed","tokenBudget":null,"quotaStatus":"ok","quotaResetAt":null,"quotaNote":null}');
      INSERT INTO workspace_accounts(id,position,data) VALUES('acc-two',1,'{"id":"acc-two","profileId":"account-b","name":"Pro B","email":"b@example.com","letter":"B","color":"blue","provider":"antigravity","authState":"user-confirmed","tokenBudget":null,"quotaStatus":"ok","quotaResetAt":null,"quotaNote":null}');
      INSERT INTO workspace_accounts(id,position,data) VALUES('acc-three',2,'{"id":"acc-three","profileId":"account-c","name":"Pro C","email":"c@example.com","letter":"C","color":"purple","provider":"antigravity","authState":"unverified","tokenBudget":null,"quotaStatus":"unknown","quotaResetAt":null,"quotaNote":null}');
      INSERT INTO workspace_projects(id,position,data) VALUES('commerce',0,'{"id":"commerce","name":"Commerce","short":"C","color":"mint","repos":["app"],"repositories":[{"name":"app","path":null}],"description":"v4 proj"}');
      INSERT INTO workspace_context_revisions(project_id,revision) VALUES('commerce',3);
      INSERT INTO workspace_tasks(id,project_id,data) VALUES('AD-40','commerce','{"id":"AD-40","project":"commerce","title":"Preserved v4 task","description":"Keep me","status":"Review","priority":"High","repo":"app","account":"acc-two","tags":[],"dependencies":[],"checks":1,"acceptance":["OK"],"contextRevision":3}');
      INSERT INTO workspace_usage_ledger(id,account_id,task_id,dispatch_id,input_tokens,output_tokens,cache_read_tokens,total_tokens,model,duration_ms,outcome,created_at) VALUES('u1','acc-one','AD-40','d1',50,25,0,75,'gemini-3-pro',300,'completed','2026-11-27T00:00:00.000Z');
      INSERT INTO workspace_check_runs(id,task_id,project_id,status,data,created_at) VALUES('c1','AD-40','commerce','passed','{"id":"c1","taskId":"AD-40","projectId":"commerce","repo":"app","command":"npm test","cwd":"/tmp","status":"passed","exitCode":0,"durationMs":120,"outputPreview":"ok","truncated":false,"startedAt":"2026-11-27T00:00:00.000Z","finishedAt":"2026-11-27T00:00:01.000Z"}','2026-11-27T00:00:00.000Z');
      PRAGMA user_version=4;
      COMMIT;`);
    db.close();

    const { service, origin } = await startService(root);
    try {
      const userVersion = Number((service.store.db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version);
      assert.equal(userVersion, 8);

      const client = new Client(origin);
      await client.login();
      const snap = await client.workspace();
      assert.equal(snap.version, 15);
      assert.equal(snap.state.accounts.length, 3);
      assert.equal(snap.state.accounts[0].id, 'acc-one');
      assert.equal(snap.state.accounts[2].id, 'acc-three');
      assert.equal(snap.runtime.usageByAccount['acc-one'].totalTokens, 75);
      assert.ok(snap.state.tasks.some((t) => t.id === 'AD-40' && t.checks === 1));

      // Default 4 agents seeded onto custom account IDs without failing isState
      assert.equal(snap.state.agents.length, 4);
      assert.equal(snap.state.agents.find((a) => a.handle === 'pm')!.accountId, 'acc-one');
      assert.equal(snap.state.agents.find((a) => a.handle === 'reviewer')!.accountId, 'acc-one');
      assert.equal(snap.state.agents.find((a) => a.handle === 'backend')!.accountId, 'acc-two');
      assert.equal(snap.state.agents.find((a) => a.handle === 'frontend')!.accountId, 'acc-two');
    } finally {
      await service.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('multi-agent CRUD allows multiple agents per Gemini account, enforces unique handles, syncs tasks, and survives reset', async () => {
  const root = makeTempRoot();
  const { service, origin } = await startService(root);
  try {
    const client = new Client(origin);
    await client.login();
    let snap = await client.workspace();

    // Create a 3rd agent on personal (account-a) alongside pm & reviewer with its own distinct model
    snap = await client.command(snap.version, {
      type: 'agent.create',
      handle: 'mobile',
      name: 'Mobile Dev',
      role: 'developer',
      accountId: 'personal',
      model: 'gemini-3.8-flash-high',
      specialty: 'iOS & responsive UI',
    });
    const personalAgents = snap.state.agents.filter((a) => a.accountId === 'personal');
    assert.equal(personalAgents.length, 3);
    assert.equal(personalAgents.find((a) => a.handle === 'mobile')!.model, 'gemini-3.8-flash-high');

    // Invalid model ID starting with '-' or containing whitespace is rejected (400 INVALID_COMMAND)
    const badModel = await client.commandRaw(snap.version, {
      type: 'agent.create',
      handle: 'badmodel',
      name: 'Bad Model',
      role: 'developer',
      accountId: 'personal',
      model: '--dangerously-skip',
    });
    assert.equal(badModel.status, 400);

    // Update pm on the SAME account to a different model, and clear mobile's model to null
    snap = await client.command(snap.version, {
      type: 'agent.update',
      agentId: 'pm',
      model: 'gemini-4-neon-xhigh',
    });
    assert.equal(snap.state.agents.find((a) => a.id === 'pm')!.model, 'gemini-4-neon-xhigh');
    assert.equal(snap.state.agents.find((a) => a.handle === 'mobile')!.model, 'gemini-3.8-flash-high');

    // Duplicate handle rejected (409 AGENT_HANDLE_EXISTS)
    const dupHandle = await client.commandRaw(snap.version, {
      type: 'agent.create',
      handle: 'mobile',
      name: 'Mobile 2',
      role: 'developer',
      accountId: 'work',
    });
    assert.equal(dupHandle.status, 409);
    assert.equal((dupHandle.body as { code: string }).code, 'AGENT_HANDLE_EXISTS');

    // Reserved @all rejected (400 INVALID_COMMAND)
    const reservedAll = await client.commandRaw(snap.version, {
      type: 'agent.create',
      handle: 'all',
      name: 'Broadcast',
      role: 'custom',
      accountId: 'work',
    });
    assert.equal(reservedAll.status, 400);

    // Update agent binding from personal -> work
    const mobile = snap.state.agents.find((a) => a.handle === 'mobile')!;
    snap = await client.command(snap.version, {
      type: 'agent.update',
      agentId: mobile.id,
      accountId: 'work',
      name: 'Mobile & QA',
    });
    assert.equal(snap.state.agents.find((a) => a.id === mobile.id)!.accountId, 'work');

    // Task creation with agentId automatically binds task.account to agent's accountId
    snap = await client.command(snap.version, {
      type: 'task.create',
      project: 'commerce',
      title: 'Test mobile checkout',
      repo: 'storefront',
      account: null,
      agentId: mobile.id,
    });
    const createdTask = snap.state.tasks.find((t) => t.title === 'Test mobile checkout')!;
    assert.equal(createdTask.agentId, mobile.id);
    assert.equal(createdTask.account, 'work');

    // Delete agent clears task.agentId cleanly
    snap = await client.command(snap.version, { type: 'agent.delete', agentId: mobile.id });
    assert.equal(snap.state.agents.some((a) => a.id === mobile.id), false);
    assert.equal(snap.state.tasks.find((t) => t.id === createdTask.id)!.agentId, null);

    // Cannot delete the last remaining agent (409 LAST_AGENT)
    for (const ag of snap.state.agents.slice(1)) {
      snap = await client.command(snap.version, { type: 'agent.delete', agentId: ag.id });
    }
    assert.equal(snap.state.agents.length, 1);
    const lastDel = await client.commandRaw(snap.version, {
      type: 'agent.delete',
      agentId: snap.state.agents[0].id,
    });
    assert.equal(lastDel.status, 409);
    assert.equal((lastDel.body as { code: string }).code, 'LAST_AGENT');

    // Add an extra custom agent with a model and verify workspace.reset preserves custom accounts, agents, and models
    snap = await client.command(snap.version, {
      type: 'agent.create',
      handle: 'architect',
      name: 'System Architect',
      role: 'custom',
      accountId: 'work',
      model: 'claude-opus-5-5-high',
    });
    snap = await client.command(snap.version, { type: 'workspace.reset' });
    assert.ok(
      snap.state.agents.some(
        (a) => a.handle === 'architect' && a.accountId === 'work' && a.model === 'claude-opus-5-5-high',
      ),
    );
  } finally {
    await service.close();
    rmSync(root, { recursive: true, force: true });
  }
});
