import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { Cmux } from '../../src/cli/cmux.ts';
import type { Runner } from '../../src/cli/cmux.ts';
import { AgyPrintAdapter, parseAgyStreamLine } from '../../src/runtime/providers/agy-adapter.ts';
import type { RuntimeAdapter, StartTurnInput, TurnEvent } from '../../src/runtime/providers/agy-adapter.ts';
import { createWorkspaceService } from '../../src/server/http.ts';
import type { ActiveRunSummary, LoginLaunchResult, RuntimeStatus, WorkspaceCommand, WorkspaceEnvelope } from '../../shared/types/commands.ts';

function makeTempRoot(prefix = 'agentdeck-m3-') {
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

async function startService(
  root: string,
  options: { allowedRepoRoots?: string[]; runtimeAdapter?: RuntimeAdapter; cmuxFactory?: (bin: string) => Cmux } = {},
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
  async launchLogin(accountId: string): Promise<LoginLaunchResult> {
    const res = await fetch(`${this.origin}/api/accounts/${encodeURIComponent(accountId)}/login/launch`, {
      method: 'POST',
      headers: { Origin: this.origin, Cookie: this.cookie, 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(res.status, 200);
    return (await res.json()) as LoginLaunchResult;
  }
  async dispatchRaw(body: unknown) {
    const res = await fetch(`${this.origin}/api/runtime/dispatch`, {
      method: 'POST',
      headers: { Origin: this.origin, Cookie: this.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  }
  async dispatchParallelRaw(items: unknown[]) {
    const res = await fetch(`${this.origin}/api/runtime/dispatch-parallel`, {
      method: 'POST',
      headers: { Origin: this.origin, Cookie: this.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ items }),
    });
    return { status: res.status, body: await res.json() };
  }
  async stopRun(runId: string) {
    const res = await fetch(`${this.origin}/api/runtime/runs/${encodeURIComponent(runId)}/stop`, {
      method: 'POST',
      headers: { Origin: this.origin, Cookie: this.cookie, 'Content-Type': 'application/json' },
      body: '{}',
    });
    return { status: res.status, body: await res.json() };
  }
}

test('SQLite v2 migrates to v3, account creation makes private profiles, and login launcher stays isolated', async () => {
  const root = makeTempRoot();
  try {
    // Seed a v2 workspace.db
    const dbPath = join(root, 'workspace.db');
    const db = new DatabaseSync(dbPath);
    db.exec(`BEGIN IMMEDIATE;
      CREATE TABLE workspace_meta(id INTEGER PRIMARY KEY CHECK(id=1),version INTEGER NOT NULL,preferences TEXT NOT NULL);
      CREATE TABLE workspace_projects(id TEXT PRIMARY KEY,position INTEGER NOT NULL,data TEXT NOT NULL);
      CREATE TABLE workspace_tasks(id TEXT PRIMARY KEY,project_id TEXT NOT NULL,data TEXT NOT NULL);
      CREATE TABLE workspace_messages(id TEXT PRIMARY KEY,task_id TEXT NOT NULL REFERENCES workspace_tasks(id) ON DELETE CASCADE,position INTEGER NOT NULL,data TEXT NOT NULL);
      CREATE TABLE workspace_activity(position INTEGER PRIMARY KEY,data TEXT NOT NULL);
      CREATE TABLE workspace_context_revisions(project_id TEXT PRIMARY KEY,revision INTEGER NOT NULL);
      CREATE TABLE workspace_context_packets(id TEXT PRIMARY KEY,task_id TEXT NOT NULL REFERENCES workspace_tasks(id) ON DELETE CASCADE,data TEXT NOT NULL);
      CREATE TABLE workspace_dispatches(id TEXT PRIMARY KEY,task_id TEXT NOT NULL REFERENCES workspace_tasks(id) ON DELETE CASCADE,account_id TEXT NOT NULL,context_id TEXT NOT NULL REFERENCES workspace_context_packets(id),state TEXT NOT NULL CHECK(state IN ('queued','cancelled')),data TEXT NOT NULL);
      CREATE TABLE workspace_commands(id TEXT PRIMARY KEY,request_hash TEXT NOT NULL,result_version INTEGER NOT NULL);
      INSERT INTO workspace_meta(id,version,preferences) VALUES(1,4,'{"compact":false,"notifications":true}');
      INSERT INTO workspace_projects(id,position,data) VALUES('commerce',0,'{"id":"commerce","name":"Commerce","short":"C","color":"mint","repos":["app"],"repositories":[{"name":"app","path":null}],"description":"v2 proj"}');
      INSERT INTO workspace_context_revisions(project_id,revision) VALUES('commerce',7);
      INSERT INTO workspace_tasks(id,project_id,data) VALUES('AD-50','commerce','{"id":"AD-50","project":"commerce","title":"Migrated v2 task","description":"Keep","status":"Backlog","priority":"Medium","repo":"app","account":"personal","tags":[],"dependencies":[],"checks":0,"acceptance":["OK"],"contextRevision":7}');
      PRAGMA user_version=2;
      COMMIT;`);
    db.close();

    const cmuxCalls: string[][] = [];
    const mockRunner: Runner = (_bin, args) => {
      cmuxCalls.push(args);
      if (args[0] === 'ping') return { status: 0, stdout: 'PONG', stderr: '' };
      return {
        status: 0,
        stdout: JSON.stringify({
          workspace_id: '11111111-1111-4111-8111-111111111111',
          window_id: '22222222-2222-4222-8222-222222222222',
          surface_id: '33333333-3333-4333-8333-333333333333',
        }),
        stderr: '',
      };
    };

    const { service, origin } = await startService(root, {
      cmuxFactory: (bin) => new Cmux(bin, mockRunner),
    });
    try {
      const client = new Client(origin);
      await client.login();
      let snap = await client.workspace();
      assert.equal(snap.version, 4);
      assert.equal(snap.state.accounts.length, 2);
      assert.ok(snap.state.tasks.some((t) => t.id === 'AD-50'));

      snap = await client.command(snap.version, {
        type: 'account.create',
        name: 'Client C',
        label: 'Google AI Pro',
        tokenBudget: 150000,
      });
      const createdAcc = snap.state.accounts.find((a) => a.name === 'Client C')!;
      assert.equal(createdAcc.profileId, 'account-c');
      assert.equal(createdAcc.authState, 'unverified');
      assert.equal(createdAcc.tokenBudget, 150000);

      // Update account name, note/label, color, and clear budget; verify stale collision note clears on re-confirm
      snap = await client.command(snap.version, {
        type: 'account.update',
        accountId: createdAcc.id,
        name: 'Agent Alpha',
        label: 'alpha@example.com · Pro',
        color: 'purple',
        tokenBudget: null,
      });
      const updatedAcc = snap.state.accounts.find((a) => a.id === createdAcc.id)!;
      assert.equal(updatedAcc.name, 'Agent Alpha');
      assert.equal(updatedAcc.letter, 'A');
      assert.equal(updatedAcc.email, 'alpha@example.com · Pro');
      assert.equal(updatedAcc.color, 'purple');
      assert.equal(updatedAcc.tokenBudget, null);

      snap = await client.command(snap.version, {
        type: 'account.auth.set',
        accountId: createdAcc.id,
        authState: 'collision-detected',
        note: 'Identity collision reported by user',
      });
      assert.equal(snap.state.accounts.find((a) => a.id === createdAcc.id)!.quotaNote, 'Identity collision reported by user');
      snap = await client.command(snap.version, {
        type: 'account.auth.set',
        accountId: createdAcc.id,
        authState: 'user-confirmed',
        agyVersion: '1.5.18',
      });
      assert.equal(snap.state.accounts.find((a) => a.id === createdAcc.id)!.quotaNote, null);

      // Default unverified placeholder clears cleanly on confirmation
      snap = await client.command(snap.version, {
        type: 'account.create',
        name: 'Client D',
      });
      const defaultAcc = snap.state.accounts.find((a) => a.name === 'Client D')!;
      assert.equal(defaultAcc.email, 'account-d (unverified profile)');
      snap = await client.command(snap.version, {
        type: 'account.auth.set',
        accountId: defaultAcc.id,
        authState: 'user-confirmed',
      });
      assert.equal(snap.state.accounts.find((a) => a.id === defaultAcc.id)!.email, 'Signed-in profile');

      const launch = await client.launchLogin('personal');
      assert.equal(launch.launched, true);
      assert.equal(launch.mode, 'cmux');
      assert.ok(launch.command.includes('/usr/bin/env -i'));
      assert.ok(launch.command.includes('account-a'));
      assert.ok(cmuxCalls.some((c) => c[0] === 'ping'));
    } finally {
      await service.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('parallel 2-agent dispatch runs BE and FE concurrently, enforces gates/workdirs, and tracks tokens/limits', async () => {
  const root = makeTempRoot();
  const reposRoot = makeTempRoot('agentdeck-m3-repos-');
  try {
    const beRepo = createGitRepo(reposRoot, 'backend-api');
    const feRepo = createGitRepo(reposRoot, 'frontend-web');
    const adapter = new MockRuntimeAdapter();
    const { service, origin } = await startService(root, {
      allowedRepoRoots: [reposRoot],
      runtimeAdapter: adapter,
    });

    try {
      const client = new Client(origin);
      await client.login();
      let snap = await client.workspace();

      // Create project with BE + FE repos
      snap = await client.command(snap.version, {
        type: 'project.create',
        name: 'Fullstack App',
        description: 'Backend and Frontend parallel work',
        repositories: [
          { name: 'backend-api', path: beRepo },
          { name: 'frontend-web', path: feRepo },
        ],
      });
      const proj = snap.state.projects.find((p) => p.name === 'Fullstack App')!;

      // Create BE task (personal) and FE task (work) + worktrees
      snap = await client.command(snap.version, {
        type: 'task.create',
        project: proj.id,
        title: 'Build auth endpoint',
        repo: 'backend-api',
        account: 'personal',
      });
      const beTask = snap.state.tasks.find((t) => t.title === 'Build auth endpoint')!;
      snap = await client.command(snap.version, {
        type: 'task.create',
        project: proj.id,
        title: 'Build login form',
        repo: 'frontend-web',
        account: 'work',
      });
      const feTask = snap.state.tasks.find((t) => t.title === 'Build login form')!;

      // Also create a 3rd task sharing beRepo without separate worktree to verify WORKDIR_COLLISION
      snap = await client.command(snap.version, {
        type: 'task.create',
        project: proj.id,
        title: 'Second BE task same repo',
        repo: 'backend-api',
        account: 'work',
      });
      const sharedDirTask = snap.state.tasks.find((t) => t.title === 'Second BE task same repo')!;

      snap = await client.command(snap.version, { type: 'task.worktree.create', taskId: beTask.id });
      snap = await client.command(snap.version, { type: 'task.worktree.create', taskId: feTask.id });

      snap = await client.command(snap.version, {
        type: 'instruction.queue',
        taskId: beTask.id,
        text: 'Implement POST /login in backend-api',
      });
      snap = await client.command(snap.version, {
        type: 'instruction.queue',
        taskId: feTask.id,
        text: 'Build UI form in frontend-web',
      });
      snap = await client.command(snap.version, {
        type: 'instruction.queue',
        taskId: sharedDirTask.id,
        text: 'Also edit backend-api without worktree',
      });

      // Auth gate blocks unverified account
      const unauthDispatch = await client.dispatchRaw({ taskId: beTask.id });
      assert.equal(unauthDispatch.status, 409);
      assert.equal((unauthDispatch.body as { code: string }).code, 'AUTH_UNVERIFIED');

      // Collision state blocks dispatch
      snap = await client.command(snap.version, {
        type: 'account.auth.set',
        accountId: 'personal',
        authState: 'collision-detected',
      });
      const collisionDispatch = await client.dispatchRaw({ taskId: beTask.id });
      assert.equal(collisionDispatch.status, 409);
      assert.equal((collisionDispatch.body as { code: string }).code, 'AUTH_COLLISION');

      // Confirm both personal and work accounts, set soft budget 1000 on personal
      snap = await client.command(snap.version, {
        type: 'account.auth.set',
        accountId: 'personal',
        authState: 'user-confirmed',
        agyVersion: '1.5.18',
      });
      snap = await client.command(snap.version, {
        type: 'account.auth.set',
        accountId: 'work',
        authState: 'user-confirmed',
        agyVersion: '1.5.18',
      });
      snap = await client.command(snap.version, {
        type: 'account.update',
        accountId: 'personal',
        tokenBudget: 1000,
      });

      // Dispatch both BE and FE simultaneously
      const parallelRes = await client.dispatchParallelRaw([{ taskId: beTask.id }, { taskId: feTask.id }]);
      assert.equal(parallelRes.status, 200);
      const runs = (parallelRes.body as { runs: ActiveRunSummary[] }).runs;
      assert.equal(runs.length, 2);
      assert.equal(adapter.started.length, 2);
      assert.notEqual(adapter.started[0].input.cwd, adapter.started[1].input.cwd);
      assert.equal(adapter.started[0].input.profileId, 'account-a');
      assert.equal(adapter.started[1].input.profileId, 'account-b');

      const liveStatus = await client.runtimeStatus();
      assert.equal(liveStatus.connected, true);
      assert.equal(liveStatus.activeRuns.length, 2);

      // 3rd run rejected by CAPACITY
      const capRes = await client.dispatchRaw({ taskId: sharedDirTask.id });
      assert.equal(capRes.status, 409);
      assert.equal((capRes.body as { code: string }).code, 'CAPACITY');

      // Complete BE (900 tokens -> triggers 80% warning on personal) and FE (1200 tokens)
      adapter.started[0].finish([
        { type: 'conversation', conversationId: 'conv-be-1' },
        { type: 'assistant', text: 'Implemented backend auth endpoint.' },
        { type: 'usage', inputTokens: 600, outputTokens: 300, totalTokens: 900, model: 'gemini-3-pro' },
      ]);
      adapter.started[1].finish([
        { type: 'conversation', conversationId: 'conv-fe-1' },
        { type: 'assistant', text: 'Implemented frontend login form.' },
        { type: 'usage', inputTokens: 800, outputTokens: 400, totalTokens: 1200, model: 'gemini-3-flash' },
      ]);

      await new Promise((r) => setTimeout(r, 30));
      snap = await client.workspace();
      assert.equal(snap.runtime.activeRuns.length, 0);
      assert.equal(snap.runtime.usageByAccount.personal.totalTokens, 900);
      assert.equal(snap.runtime.usageByAccount.personal.turnsCompleted, 1);
      assert.equal(snap.runtime.usageByAccount.personal.lastModel, 'gemini-3-pro');
      assert.equal(snap.runtime.usageByAccount.work.totalTokens, 1200);
      assert.equal(snap.state.accounts.find((a) => a.id === 'personal')!.quotaStatus, 'warning');
      assert.equal(snap.state.tasks.find((t) => t.id === beTask.id)!.conversationId, 'conv-be-1');
      assert.equal(snap.state.tasks.find((t) => t.id === feTask.id)!.conversationId, 'conv-fe-1');

      // Verify shared cwd collision when running a second BE task on main repo while BE worktree isn't the same, wait:
      // Let's queue another task on main beRepo AND sharedDirTask -> same cwd triggers WORKDIR_COLLISION!
      snap = await client.command(snap.version, {
        type: 'task.create',
        project: proj.id,
        title: 'Third BE task same repo',
        repo: 'backend-api',
        account: 'personal',
      });
      const sharedDirTask2 = snap.state.tasks.find((t) => t.title === 'Third BE task same repo')!;
      snap = await client.command(snap.version, {
        type: 'instruction.queue',
        taskId: sharedDirTask2.id,
        text: 'Edit backend-api simultaneously without worktree',
      });
      const cwdCollision = await client.dispatchParallelRaw([{ taskId: sharedDirTask.id }, { taskId: sharedDirTask2.id }]);
      assert.equal(cwdCollision.status, 409);
      assert.equal((cwdCollision.body as { code: string }).code, 'WORKDIR_COLLISION');
      assert.equal(adapter.started.length, 2); // Neither was started!

      // Simulate rate limit on personal while work completes cleanly
      snap = await client.command(snap.version, {
        type: 'instruction.queue',
        taskId: beTask.id,
        text: 'Follow-up BE task',
      });
      const beFollowup = await client.dispatchRaw({ taskId: beTask.id });
      assert.equal(beFollowup.status, 200);
      adapter.started[2].finish([
        { type: 'rate-limit', message: '429 quota exceeded', resetAt: '2026-11-26T22:00:00Z' },
      ], 1);

      await new Promise((r) => setTimeout(r, 30));
      snap = await client.workspace();
      const personalAfter429 = snap.state.accounts.find((a) => a.id === 'personal')!;
      assert.equal(personalAfter429.quotaStatus, 'limited');
      assert.equal(personalAfter429.quotaResetAt, '2026-11-26T22:00:00Z');
      assert.equal(snap.runtime.usageByAccount.personal.rateLimitHits, 1);
      assert.equal(snap.state.tasks.find((t) => t.id === beTask.id)!.blocked, 'Account limit');

      // Dispatch on limited account is rejected (never auto-rotated)
      snap = await client.command(snap.version, { type: 'task.blocker', taskId: beTask.id, blocked: false });
      snap = await client.command(snap.version, { type: 'instruction.queue', taskId: beTask.id, text: 'Retry while limited' });
      const limitedRes = await client.dispatchRaw({ taskId: beTask.id });
      assert.equal(limitedRes.status, 409);
      assert.equal((limitedRes.body as { code: string }).code, 'ACCOUNT_LIMITED');

      // Explicit handoff clears conversationId so destination account never resumes source conversation
      const queuedId = snap.state.tasks.find((t) => t.id === beTask.id)!.messages.at(-1)!.id;
      snap = await client.command(snap.version, { type: 'instruction.cancel', instructionId: queuedId });
      snap = await client.command(snap.version, {
        type: 'handoff.approve',
        taskId: beTask.id,
        account: 'work',
        text: 'Continue BE auth on work account.',
      });
      assert.equal(snap.state.tasks.find((t) => t.id === beTask.id)!.conversationId, undefined);

      // Clear quota restores personal
      snap = await client.command(snap.version, { type: 'account.quota.clear', accountId: 'personal' });
      assert.equal(snap.state.accounts.find((a) => a.id === 'personal')!.quotaStatus, 'ok');
    } finally {
      await service.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(reposRoot, { recursive: true, force: true });
  }
});

test('parseAgyStreamLine and AgyPrintAdapter enforce env-i isolation, stdin prompt, redaction, and stop()', async () => {
  // Unit test parseAgyStreamLine
  const parsed = parseAgyStreamLine(
    JSON.stringify({
      type: 'result',
      conversation_id: 'conv-xyz',
      result: 'Done with ya29.secret_token_abc',
      model: 'gemini-3-pro',
      usage: { input_tokens: 120, output_tokens: 45, cache_read_input_tokens: 30, total_tokens: 165 },
      duration_ms: 850,
    }),
  );
  assert.ok(parsed.some((e) => e.type === 'conversation' && e.conversationId === 'conv-xyz'));
  assert.ok(parsed.some((e) => e.type === 'assistant' && e.text === 'Done with [credential redacted]'));
  assert.ok(parsed.some((e) => e.type === 'usage' && e.inputTokens === 120 && e.outputTokens === 45 && e.totalTokens === 165));

  const rlParsed = parseAgyStreamLine(JSON.stringify({ type: 'error', error: '429 rate_limit exceeded', reset_at: '10m' }));
  assert.deepEqual(rlParsed, [{ type: 'rate-limit', message: '429 rate_limit exceeded', resetAt: '10m' }]);
  assert.deepEqual(parseAgyStreamLine('not json at all'), []);

  // Unit test real agy >= 1.5 event-enveloped stream-json lines
  const agyResultParsed = parseAgyStreamLine(
    JSON.stringify({
      event: 'result',
      result: {
        conversation_id: 'agy-conv-1',
        status: 'SUCCESS',
        response: 'Hello with ya29.real_secret_abc',
        duration_seconds: 1.25,
        model: 'gemini-3-pro',
        usage: {
          input_tokens: 40,
          output_tokens: 15,
          cache_read_tokens: 10,
          total_tokens: 55,
        },
      },
    }),
  );
  assert.ok(agyResultParsed.some((e) => e.type === 'conversation' && e.conversationId === 'agy-conv-1'));
  assert.ok(agyResultParsed.some((e) => e.type === 'assistant' && e.text === 'Hello with [credential redacted]'));
  assert.ok(
    agyResultParsed.some(
      (e) => e.type === 'usage' && e.inputTokens === 40 && e.outputTokens === 15 && e.totalTokens === 55 && e.durationMs === 1250,
    ),
  );

  const agyErrorParsed = parseAgyStreamLine(
    JSON.stringify({
      event: 'result',
      result: {
        conversation_id: '',
        status: 'ERROR',
        response: '',
        error: '429 rate_limit exceeded',
        finished_reason: 'error',
      },
    }),
  );
  assert.deepEqual(agyErrorParsed, [{ type: 'rate-limit', message: '429 rate_limit exceeded', resetAt: null }]);

  // Subprocess test with AgyPrintAdapter
  const root = makeTempRoot();
  const stubDir = makeTempRoot('agentdeck-agy-stub-');
  const prevOpenAi = process.env.OPENAI_API_KEY;
  const prevGoogle = process.env.GOOGLE_API_KEY;
  process.env.OPENAI_API_KEY = 'sk-host_secret_must_not_leak';
  process.env.GOOGLE_API_KEY = 'AIzaSyHostSecretMustNotLeak123456';

  try {
    const stubJs = join(stubDir, 'stub.mjs');
    const stubBin = join(stubDir, 'agy-stub');
    writeFileSync(
      stubJs,
      `
      import { readFileSync } from 'node:fs';
      const args = process.argv.slice(2);
      const stdin = readFileSync(0, 'utf8');
      if (args.includes('--slow')) {
        setTimeout(() => process.exit(0), 10000);
      } else {
        const parsedStdin = JSON.parse(stdin.trim());
        console.log(JSON.stringify({
          event: 'result',
          result: {
            conversation_id: 'conv-real-subproc',
            status: 'SUCCESS',
            duration_seconds: 0.42,
            response: JSON.stringify({
              hasOpenAI: Boolean(process.env.OPENAI_API_KEY),
              hasGoogle: Boolean(process.env.GOOGLE_API_KEY),
              home: process.env.HOME,
              args,
              stdinEvent: parsedStdin.event,
              stdinText: parsedStdin.message?.content?.[0]?.text ?? '',
            }),
            usage: { input_tokens: 10, output_tokens: 20, total_tokens: 30 },
            model: 'gemini-3-pro'
          }
        }));
      }
      `,
    );
    writeFileSync(stubBin, `#!/bin/sh\nexec "${process.execPath}" "${stubJs}" "$@"\n`);
    chmodSync(stubBin, 0o755);

    const adapter = new AgyPrintAdapter({ dataRoot: root, agyPath: stubBin });
    const events: TurnEvent[] = [];
    await new Promise<void>((resolve) => {
      adapter.startTurn({
        runId: 'run-1',
        dispatchId: 'disp-1',
        taskId: 'AD-1',
        accountId: 'personal',
        profileId: 'account-a',
        cwd: root,
        prompt: 'Secret prompt should stay on stdin, not argv',
        workflowMode: 'accept-edits',
        conversationId: 'prev-conv',
        onEvent: (evt) => {
          events.push(evt);
          if (evt.type === 'exit') resolve();
        },
      });
    });

    const assistantEvt = events.find((e) => e.type === 'assistant') as Extract<TurnEvent, { type: 'assistant' }>;
    assert.ok(assistantEvt);
    const payload = JSON.parse(assistantEvt.text) as {
      hasOpenAI: boolean;
      hasGoogle: boolean;
      home: string;
      args: string[];
      stdinEvent: string;
      stdinText: string;
    };
    assert.equal(payload.hasOpenAI, false);
    assert.equal(payload.hasGoogle, false);
    assert.ok(payload.home.endsWith('/profiles/account-a'));
    assert.ok(payload.args.includes('--print='));
    assert.ok(payload.args.includes('--input-format=stream-json'));
    assert.ok(payload.args.includes('--output-format=stream-json'));
    assert.equal(payload.args[payload.args.indexOf('--add-dir') + 1], root);
    assert.ok(payload.args.includes('--sandbox'));
    assert.ok(payload.args.includes('--settings'));
    assert.deepEqual(JSON.parse(payload.args[payload.args.indexOf('--settings') + 1]), { toolPermission: 'proceed-in-sandbox' });
    assert.equal(payload.args.includes('--dangerously-skip-permissions'), false);
    assert.ok(payload.args.includes('--conversation'));
    assert.ok(payload.args.includes('prev-conv'));
    assert.equal(payload.args.some((a) => a.includes('stdin, not argv')), false);
    assert.equal(payload.stdinEvent, 'user');
    assert.equal(payload.stdinText, 'Secret prompt should stay on stdin, not argv');

    for (const workflowMode of ['plan', 'auto'] as const) {
      const modeEvents: TurnEvent[] = [];
      await new Promise<void>(resolve => {
        adapter.startTurn({ runId: `run-${workflowMode}`, dispatchId: `disp-${workflowMode}`, taskId: 'AA-1', accountId: 'personal', profileId: 'account-a', cwd: root, prompt: 'Mode check', workflowMode,
          onEvent: event => { modeEvents.push(event); if (event.type === 'exit') resolve(); },
        });
      });
      const response = modeEvents.find(event => event.type === 'assistant');
      assert.ok(response?.type === 'assistant');
      const modeArgs: string[] = JSON.parse(response.text).args;
      assert.equal(modeArgs[modeArgs.indexOf('--mode') + 1], workflowMode);
      assert.equal(modeArgs[modeArgs.indexOf('--add-dir') + 1], root);
      assert.equal(modeArgs.includes('--dangerously-skip-permissions'), false);
      assert.equal(modeArgs.includes('--settings'), workflowMode !== 'plan');
      assert.equal(modeArgs.includes('--sandbox'), workflowMode !== 'plan');
      if (workflowMode === 'auto') assert.deepEqual(JSON.parse(modeArgs[modeArgs.indexOf('--settings') + 1]), { toolPermission: 'proceed-in-sandbox' });
    }

    // Verify stop() terminates a long-running child process promptly
    const slowBin = join(stubDir, 'agy-slow');
    writeFileSync(slowBin, `#!/bin/sh\nexec "${process.execPath}" "${stubJs}" --slow "$@"\n`);
    chmodSync(slowBin, 0o755);
    const slowAdapter = new AgyPrintAdapter({ dataRoot: root, agyPath: slowBin });
    const stopEvents: TurnEvent[] = [];
    await new Promise<void>((resolve) => {
      const handle = slowAdapter.startTurn({
        runId: 'run-slow',
        dispatchId: 'disp-slow',
        taskId: 'AD-1',
        accountId: 'personal',
        profileId: 'account-a',
        cwd: root,
        prompt: 'slow test',
        workflowMode: 'accept-edits',
        onEvent: (evt) => {
          stopEvents.push(evt);
          if (evt.type === 'exit') resolve();
        },
      });
      setTimeout(() => handle.stop(), 40);
    });
    assert.ok(stopEvents.some((e) => e.type === 'exit' && e.signal === 'SIGTERM'));
  } finally {
    if (prevOpenAi === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = prevOpenAi;
    if (prevGoogle === undefined) delete process.env.GOOGLE_API_KEY;
    else process.env.GOOGLE_API_KEY = prevGoogle;
    rmSync(root, { recursive: true, force: true });
    rmSync(stubDir, { recursive: true, force: true });
  }
});

test('Gemini headless permission denials are failures even when its result status says SUCCESS', () => {
  const denied = parseAgyStreamLine(JSON.stringify({ event: 'result', result: { status: 'SUCCESS', response: '', denied_actions: [{ action: 'command' }] } }));
  assert.ok(denied.some(e => e.type === 'error' && /denied required tool permissions \(command\)/i.test(e.message)));
  assert.ok(denied.some(e => e.type === 'error' && /headless run cannot answer approval prompts/.test(e.message)));
  const privateTarget = parseAgyStreamLine(JSON.stringify({ event: 'result', result: { status: 'SUCCESS', denied_actions: [{ action: 'read_file(/private/synthetic-secret.txt)' }, { action: 'mcp' }] } }));
  const diagnostic = privateTarget.find(e => e.type === 'error');
  assert.ok(diagnostic?.type === 'error' && /read_file, mcp/.test(diagnostic.message));
  assert.ok(diagnostic?.type === 'error' && !diagnostic.message.includes('synthetic-secret'));
  const tool = parseAgyStreamLine(JSON.stringify({ event: 'step_update', step_update: { step_type: 'tool', state: 'ERROR', tool_info: { error: { message: 'user denied permission to run command' } } } }));
  assert.ok(tool.some(e => e.type === 'error'));
  const progress = parseAgyStreamLine(JSON.stringify({ event: 'step_update', step_update: { step_type: 'tool', state: 'ACTIVE', tool_name: 'write_file' } }));
  assert.ok(progress.some(e => e.type === 'progress' && e.summary === 'tool: write_file'));
});
