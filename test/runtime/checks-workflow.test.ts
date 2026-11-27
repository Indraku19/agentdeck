import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { RuntimeAdapter, StartTurnInput, TurnEvent } from '../../src/runtime/providers/agy-adapter.ts';
import { createWorkspaceService } from '../../src/server/http.ts';
import type { CheckRun, RuntimeStatus, WorkflowStepResult, WorkspaceCommand, WorkspaceEnvelope } from '../../shared/types/commands.ts';

function makeTempRoot(prefix = 'agentdeck-m4-') {
  return realpathSync(mkdtempSync(join(tmpdir(), prefix)));
}

function createGitRepo(parent: string, name: string): string {
  const dir = join(parent, name);
  mkdirSync(dir, { recursive: true });
  execFileSync('git', ['init', '-b', 'main', dir], { stdio: 'ignore' });
  writeFileSync(join(dir, 'README.md'), `# ${name}\n`);
  execFileSync('git', ['-C', dir, 'add', '.'], { stdio: 'ignore' });
  execFileSync('git', ['-C', dir, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', 'init'], {
    stdio: 'ignore',
  });
  return realpathSync(dir);
}

class MockRuntimeAdapter implements RuntimeAdapter {
  readonly mode = 'agy-print' as const;
  readonly started: Array<{ input: StartTurnInput; finish: (events: TurnEvent[], code?: number) => void }> = [];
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

async function startService(
  root: string,
  options: { allowedRepoRoots?: string[]; runtimeAdapter?: RuntimeAdapter; checkTimeoutMs?: number } = {},
) {
  const service = createWorkspaceService({ root, ...options });
  await new Promise<void>((resolve) => service.server.listen(0, '127.0.0.1', resolve));
  const { port } = service.server.address() as AddressInfo;
  return { service, port, origin: `http://127.0.0.1:${port}` };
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
  async runtimeStatus(): Promise<RuntimeStatus> {
    const res = await fetch(`${this.origin}/api/runtime/status`, { headers: { Cookie: this.cookie } });
    assert.equal(res.status, 200);
    return (await res.json()) as RuntimeStatus;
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
  async taskChecks(taskId: string): Promise<CheckRun[]> {
    const res = await fetch(`${this.origin}/api/tasks/${encodeURIComponent(taskId)}/checks`, {
      headers: { Cookie: this.cookie },
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { checks: CheckRun[] };
    return body.checks;
  }
  async runCheckRaw(taskId: string, command?: string) {
    const res = await fetch(`${this.origin}/api/tasks/${encodeURIComponent(taskId)}/checks/run`, {
      method: 'POST',
      headers: { Origin: this.origin, Cookie: this.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(command !== undefined ? { command } : {}),
    });
    return { status: res.status, body: await res.json() };
  }
  async stopCheck(checkId: string) {
    const res = await fetch(`${this.origin}/api/runtime/checks/${encodeURIComponent(checkId)}/stop`, {
      method: 'POST',
      headers: { Origin: this.origin, Cookie: this.cookie, 'Content-Type': 'application/json' },
      body: '{}',
    });
    return { status: res.status, body: await res.json() };
  }
  async workflowStep(projectId: string): Promise<WorkflowStepResult> {
    const res = await fetch(`${this.origin}/api/projects/${encodeURIComponent(projectId)}/workflow/step`, {
      method: 'POST',
      headers: { Origin: this.origin, Cookie: this.cookie, 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(res.status, 200);
    return ((await res.json()) as { result: WorkflowStepResult }).result;
  }
  async startScheduler(projectId: string): Promise<WorkflowStepResult> {
    const res = await fetch(`${this.origin}/api/projects/${encodeURIComponent(projectId)}/workflow/start`, {
      method: 'POST',
      headers: { Origin: this.origin, Cookie: this.cookie, 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(res.status, 200);
    return ((await res.json()) as { result: WorkflowStepResult }).result;
  }
  async pauseScheduler(projectId: string) {
    const res = await fetch(`${this.origin}/api/projects/${encodeURIComponent(projectId)}/workflow/pause`, {
      method: 'POST',
      headers: { Origin: this.origin, Cookie: this.cookie, 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(res.status, 200);
  }
}

test('SQLite v3 migrates non-destructively to v4 and workspace.reset preserves confirmed accounts', async () => {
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
      CREATE TABLE workspace_commands(id TEXT PRIMARY KEY,request_hash TEXT NOT NULL,result_version INTEGER NOT NULL);
      INSERT INTO workspace_meta(id,version,preferences) VALUES(1,12,'{"compact":false,"notifications":true}');
      INSERT INTO workspace_accounts(id,position,data) VALUES('personal',0,'{"id":"personal","profileId":"account-a","name":"PM","email":"pm@example.com","letter":"P","color":"mint","provider":"antigravity","authState":"user-confirmed","tokenBudget":null,"quotaStatus":"ok","quotaResetAt":null,"quotaNote":null,"agyVersion":"1.5.18"}');
      INSERT INTO workspace_accounts(id,position,data) VALUES('work',1,'{"id":"work","profileId":"account-b","name":"Backend","email":"be@example.com","letter":"B","color":"blue","provider":"antigravity","authState":"user-confirmed","tokenBudget":null,"quotaStatus":"ok","quotaResetAt":null,"quotaNote":null,"agyVersion":"1.5.18"}');
      INSERT INTO workspace_accounts(id,position,data) VALUES('client-c',2,'{"id":"client-c","profileId":"account-c","name":"Client C","email":"client-c@example.com","letter":"C","color":"purple","provider":"antigravity","authState":"user-confirmed","tokenBudget":null,"quotaStatus":"ok","quotaResetAt":null,"quotaNote":null,"agyVersion":"1.5.18"}');
      INSERT INTO workspace_projects(id,position,data) VALUES('commerce',0,'{"id":"commerce","name":"Commerce","short":"C","color":"mint","repos":["app"],"repositories":[{"name":"app","path":null}],"description":"v3 proj"}');
      INSERT INTO workspace_context_revisions(project_id,revision) VALUES('commerce',4);
      INSERT INTO workspace_tasks(id,project_id,data) VALUES('AD-90','commerce','{"id":"AD-90","project":"commerce","title":"Keep v3 task","description":"Preserved","status":"Backlog","priority":"Medium","repo":"app","account":"client-c","tags":[],"dependencies":[],"checks":0,"acceptance":["OK"],"contextRevision":4}');
      INSERT INTO workspace_usage_ledger(id,account_id,task_id,dispatch_id,input_tokens,output_tokens,cache_read_tokens,total_tokens,model,duration_ms,outcome,created_at) VALUES('u1','work','AD-90','d1',10,20,0,30,'gemini-3-pro',500,'completed','2026-11-27T00:00:00.000Z');
      PRAGMA user_version=3;
      COMMIT;`);
    db.close();

    const { service, origin } = await startService(root);
    try {
      const userVersion = Number((service.store.db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version);
      assert.ok(userVersion >= 4);

      const client = new Client(origin);
      await client.login();
      let snap = await client.workspace();
      assert.equal(snap.version, 12);
      assert.equal(snap.state.accounts.length, 3);
      assert.equal(snap.state.accounts[2].id, 'client-c');
      assert.equal(snap.state.accounts[2].authState, 'user-confirmed');
      assert.equal(snap.runtime.usageByAccount.work.totalTokens, 30);
      assert.ok(snap.state.tasks.some((t) => t.id === 'AD-90'));

      // Reset sample workspace must preserve all 3 confirmed accounts & ledger
      snap = await client.command(snap.version, { type: 'workspace.reset' });
      assert.equal(snap.state.accounts.length, 3);
      assert.deepEqual(
        snap.state.accounts.map((a) => [a.id, a.authState, a.email]),
        [
          ['personal', 'user-confirmed', 'pm@example.com'],
          ['work', 'user-confirmed', 'be@example.com'],
          ['client-c', 'user-confirmed', 'client-c@example.com'],
        ],
      );
      assert.equal(snap.runtime.usageByAccount.work.totalTokens, 30);
      assert.equal(snap.state.tasks.some((t) => t.id === 'AD-90'), false);
    } finally {
      await service.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('real check runner records passed/failed/cancelled checks, redacts secrets, isolates env, and unlocks Review -> Done', async () => {
  const root = makeTempRoot();
  const reposRoot = makeTempRoot('agentdeck-m4-repos-');
  const prevOpenAi = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = 'sk-host_secret_must_never_reach_check';
  try {
    const repoPath = createGitRepo(reposRoot, 'app-repo');
    const { service, origin } = await startService(root, { allowedRepoRoots: [reposRoot] });
    try {
      const client = new Client(origin);
      await client.login();
      let snap = await client.workspace();

      // Unlinked sample task rejects check run with NO_LINKED_REPO
      const sampleRes = await client.runCheckRaw('AD-21', 'echo hi');
      assert.equal(sampleRes.status, 409);
      assert.equal((sampleRes.body as { code: string }).code, 'NO_LINKED_REPO');

      snap = await client.command(snap.version, {
        type: 'project.create',
        name: 'Check Project',
        description: 'Run real shell checks',
        repositories: [{ name: 'app-repo', path: repoPath, checkCommand: 'echo default-ok' }],
      });
      const proj = snap.state.projects.find((p) => p.name === 'Check Project')!;
      snap = await client.command(snap.version, {
        type: 'task.create',
        project: proj.id,
        title: 'Verify build',
        repo: 'app-repo',
        account: 'personal',
      });
      const task = snap.state.tasks.find((t) => t.title === 'Verify build')!;
      snap = await client.command(snap.version, { type: 'task.move', taskId: 'AD-24', status: 'Ready' });
      snap = await client.command(snap.version, { type: 'task.move', taskId: task.id, status: 'Ready' });
      snap = await client.command(snap.version, { type: 'task.move', taskId: task.id, status: 'In progress' });
      snap = await client.command(snap.version, { type: 'task.move', taskId: task.id, status: 'Review' });

      // Cannot move Review -> Done with 0 checks
      const blockedDone = await client.commandRaw(snap.version, { type: 'task.move', taskId: task.id, status: 'Done' });
      assert.equal(blockedDone.status, 409);

      const waitForCheck = async (checkId: string, expectedStatus: CheckRun['status']) => {
        for (let i = 0; i < 40; i++) {
          const list = await client.taskChecks(task.id);
          const found = list.find((c) => c.id === checkId);
          if (found && found.status === expectedStatus) return list;
          await new Promise((r) => setTimeout(r, 50));
        }
        return client.taskChecks(task.id);
      };

      // Run failing check that emits a fake secret and checks env isolation
      const failRun = await client.runCheckRaw(
        task.id,
        'node -e "console.error(\'OPENAI=\'+Boolean(process.env.OPENAI_API_KEY)+\' token=\'+\'ya29.\'+\'check_secret_leak_123\'); process.exit(2)"',
      );
      assert.equal(failRun.status, 200);
      const failCheckId = (failRun.body as { check: CheckRun }).check.id;

      let checks = await waitForCheck(failCheckId, 'failed');
      assert.equal(checks.length, 1);
      assert.equal(checks[0].status, 'failed');
      assert.equal(checks[0].exitCode, 2);
      assert.ok(checks[0].outputPreview.includes('OPENAI=false'));
      assert.equal(checks[0].outputPreview.includes('ya29.check_secret_leak_123'), false);
      assert.ok(checks[0].outputPreview.includes('[credential redacted]'));
      assert.equal(readFileSync(join(root, 'workspace.db'), 'utf8').includes('ya29.check_secret_leak_123'), false);

      // Passing check using repo default checkCommand increments task.checks and unlocks Done
      const passRun = await client.runCheckRaw(task.id);
      assert.equal(passRun.status, 200);
      const passCheckId = (passRun.body as { check: CheckRun }).check.id;

      checks = await waitForCheck(passCheckId, 'passed');
      assert.equal(checks[0].status, 'passed');
      snap = await client.workspace();
      assert.equal(snap.state.tasks.find((t) => t.id === task.id)!.checks, 1);

      snap = await client.command(snap.version, { type: 'task.move', taskId: task.id, status: 'Done' });
      assert.equal(snap.state.tasks.find((t) => t.id === task.id)!.status, 'Done');

      // Stop a long-running check -> cancelled
      snap = await client.command(snap.version, { type: 'task.move', taskId: task.id, status: 'Backlog' });
      const slowRun = await client.runCheckRaw(task.id, 'sleep 10');
      assert.equal(slowRun.status, 200);
      const checkId = (slowRun.body as { check: CheckRun }).check.id;
      const stopped = await client.stopCheck(checkId);
      assert.equal(stopped.status, 200);
      checks = await waitForCheck(checkId, 'cancelled');
      assert.equal(checks.find((c) => c.id === checkId)!.status, 'cancelled');
    } finally {
      await service.close();
    }
  } finally {
    if (prevOpenAi === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = prevOpenAi;
    rmSync(root, { recursive: true, force: true });
    rmSync(reposRoot, { recursive: true, force: true });
  }
});

test('DAG workflow rejects cycles, runs ready batches in Plan & approve, and automates dependencies + checks in Automatic mode', async () => {
  const root = makeTempRoot();
  const reposRoot = makeTempRoot('agentdeck-m4-dag-');
  try {
    const beRepo = createGitRepo(reposRoot, 'backend');
    const feRepo = createGitRepo(reposRoot, 'frontend');
    const adapter = new MockRuntimeAdapter();
    const { service, origin } = await startService(root, {
      allowedRepoRoots: [reposRoot],
      runtimeAdapter: adapter,
    });
    try {
      const client = new Client(origin);
      await client.login();
      let snap = await client.workspace();

      snap = await client.command(snap.version, { type: 'account.auth.set', accountId: 'personal', authState: 'user-confirmed' });
      snap = await client.command(snap.version, { type: 'account.auth.set', accountId: 'work', authState: 'user-confirmed' });
      snap = await client.command(snap.version, { type: 'account.create', name: 'Unverified C' });
      const unverifiedAcc = snap.state.accounts.find((a) => a.name === 'Unverified C')!;

      snap = await client.command(snap.version, {
        type: 'project.create',
        name: 'DAG App',
        description: 'Automated DAG pipeline',
        workflowMode: 'Plan & approve',
        repositories: [
          { name: 'backend', path: beRepo, checkCommand: 'echo be-check-ok' },
          { name: 'frontend', path: feRepo, checkCommand: 'echo fe-check-ok' },
        ],
      });
      const proj = snap.state.projects.find((p) => p.name === 'DAG App')!;

      // Create Task A (root), Task B (depends on A), Task C (unverified account)
      snap = await client.command(snap.version, {
        type: 'task.create',
        project: proj.id,
        title: 'Task A API',
        repo: 'backend',
        account: 'personal',
      });
      const taskA = snap.state.tasks.find((t) => t.title === 'Task A API')!;
      snap = await client.command(snap.version, {
        type: 'task.create',
        project: proj.id,
        title: 'Task B UI',
        repo: 'frontend',
        account: 'work',
        dependencies: [taskA.id],
      });
      const taskB = snap.state.tasks.find((t) => t.title === 'Task B UI')!;
      snap = await client.command(snap.version, {
        type: 'task.create',
        project: proj.id,
        title: 'Task C Unverified',
        repo: 'frontend',
        account: unverifiedAcc.id,
      });
      const taskC = snap.state.tasks.find((t) => t.title === 'Task C Unverified')!;

      // Cycle detection rejects A -> B -> A
      const cycleRes = await client.commandRaw(snap.version, {
        type: 'task.update',
        taskId: taskA.id,
        patch: { dependencies: [taskB.id] },
      });
      assert.equal(cycleRes.status, 409);
      assert.equal((cycleRes.body as { code: string }).code, 'DEPENDENCY_CYCLE');

      // Plan & approve step dispatches Task A only (B waiting on A, C unverified)
      const step = await client.workflowStep(proj.id);
      assert.deepEqual(step.promotedTaskIds, [taskA.id]);
      assert.deepEqual(step.worktreesCreated, [taskA.id]);
      assert.deepEqual(step.queuedTaskIds, [taskA.id]);
      assert.equal(step.dispatchedRuns.length, 1);
      assert.equal(step.dispatchedRuns[0].taskId, taskA.id);
      assert.ok(step.skipped.some((s) => s.taskId === taskB.id && s.reason.includes('dependencies')));
      assert.ok(step.skipped.some((s) => s.taskId === taskC.id && s.reason.includes('unverified')));

      snap = await client.workspace();
      assert.equal(snap.state.tasks.find((t) => t.id === taskA.id)!.status, 'In progress');

      // Switch to Automatic mode & start scheduler
      snap = await client.command(snap.version, { type: 'workflow.mode.set', projectId: proj.id, mode: 'Automatic' });
      await client.startScheduler(proj.id);

      // Complete Task A turn -> transitions to Review and auto-runs backend checkCommand
      adapter.started[0].finish([{ type: 'assistant', text: 'API done' }]);
      await new Promise((r) => setTimeout(r, 300));

      snap = await client.workspace();
      const afterA = snap.state.tasks.find((t) => t.id === taskA.id)!;
      assert.equal(afterA.status, 'Review');
      assert.equal(afterA.checks, 1);

      // Human accepts Task A (Review -> Done) -> Automatic scheduler immediately promotes & dispatches Task B!
      snap = await client.command(snap.version, { type: 'task.move', taskId: taskA.id, status: 'Done' });
      await new Promise((r) => setTimeout(r, 250));

      assert.equal(adapter.started.length, 2);
      assert.equal(adapter.started[1].input.taskId, taskB.id);
      assert.equal(adapter.started[1].input.accountId, 'work');

      snap = await client.workspace();
      assert.equal(snap.state.tasks.find((t) => t.id === taskB.id)!.status, 'In progress');

      // Pause scheduler
      await client.pauseScheduler(proj.id);
      const status = await client.runtimeStatus();
      assert.equal(status.scheduler.activeProjectIds.includes(proj.id), false);
    } finally {
      await service.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(reposRoot, { recursive: true, force: true });
  }
});
