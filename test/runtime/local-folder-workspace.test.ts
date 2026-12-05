import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WorkspaceCommand, WorkspaceEnvelope } from '../../shared/types/commands.ts';
import { inspectPickedFolder } from '../../src/fs/picker.ts';
import { ACTION_FILE } from '../../src/runtime/agent-protocol.ts';
import type { RuntimeAdapter, StartTurnInput } from '../../src/runtime/providers/agy-adapter.ts';
import { WorkspaceRuntime } from '../../src/runtime/runtime.ts';
import { createWorkspaceService } from '../../src/server/http.ts';
import { WorkspaceStore } from '../../src/server/store.ts';

class SyntheticAdapter implements RuntimeAdapter {
  readonly mode = 'agy-print' as const;
  readonly turns: Array<{ input: StartTurnInput; finish: (text?: string, code?: number) => void }> = [];

  capabilities() {
    return {
      agyAvailable: true,
      agyVersion: 'synthetic',
      acpSupported: true,
      printSupported: true,
      cmuxAvailable: false,
      cmuxSocketReachable: false,
    };
  }

  startTurn(input: StartTurnInput) {
    let ended = false;
    const turn = {
      input,
      finish: (text = '', code = 0) => {
        if (ended) return;
        ended = true;
        if (text) input.onEvent({ type: 'assistant', text });
        input.onEvent({ type: 'exit', code, signal: null });
      },
    };
    this.turns.push(turn);
    return { stop: () => turn.finish('', 1) };
  }
}

const envelope = (value: unknown) => 'Plan\n```agentdeck\n' + JSON.stringify(value) + '\n```';

async function until(check: () => boolean, label: string, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.fail(`Timed out waiting for: ${label}`);
}

function decision(turn: SyntheticAdapter['turns'][number], action: string, summary = 'Verified work') {
  const generation = Number(/"generation":(\d+)/.exec(turn.input.prompt)?.[1]);
  writeFileSync(join(turn.input.cwd, ACTION_FILE), JSON.stringify({ action, generation, summary }));
  turn.finish(summary);
}

test('plain local folder without Git supports parallel isolated workspaces, secret exclusion, review, check, and sync', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'agentdeck-local-ws-')));
  const localDir = join(root, 'plain-app');
  mkdirSync(join(localDir, 'src'), { recursive: true });
  writeFileSync(join(localDir, 'package.json'), '{"type":"module","scripts":{"test":"node --test"}}\n');
  writeFileSync(join(localDir, 'src', 'math.js'), 'export const add = (a, b) => a + b;\n');
  writeFileSync(
    join(localDir, 'src', 'math.test.js'),
    'import { test } from "node:test"; import assert from "node:assert/strict"; import { add } from "./math.js"; test("add", () => assert.equal(add(1, 2), 3));\n',
  );
  // Secrets inside the user folder must never be copied into task snapshot workspaces.
  writeFileSync(join(localDir, '.env'), 'API_KEY=super-secret\n');

  const dataRoot = join(root, 'data');
  const store = new WorkspaceStore(dataRoot);
  const command = (action: WorkspaceCommand) =>
    store.command({ id: randomUUID(), baseVersion: store.snapshot().version, action });

  command({ type: 'account.auth.set', accountId: 'personal', authState: 'user-confirmed' });
  command({ type: 'account.auth.set', accountId: 'work', authState: 'user-confirmed' });
  const created = command({
    type: 'project.create',
    id: 'local-proj',
    name: 'Plain Local App',
    description: 'Build without Git',
    workflowMode: 'Plan & approve',
    repositories: [{ name: 'app', path: localDir, checkCommand: 'node --test src/math.test.js' }],
  });
  const project = created.state.projects.find((p) => p.id === 'local-proj')!;
  assert.equal(project.repositories[0]?.kind, 'local');
  assert.equal(existsSync(join(localDir, '.git')), false);

  const picked = inspectPickedFolder(localDir);
  assert.equal(picked.isGitRepo, false);
  assert.equal(picked.isValidDirectory, true);

  const adapter = new SyntheticAdapter();
  const runtime = new WorkspaceRuntime({ store, adapter });

  try {
    await runtime.delegateViaPmInRoom('local-proj', 'Implement math multiply and a separate draft', true);
    assert.equal(adapter.turns.length, 1);
    adapter.turns[0].finish(
      envelope({
        tasks: [
          {
            key: 'mul',
            title: 'Add multiply helper',
            agent: 'backend',
            repo: 'app',
            description: 'Implement mul and update tests.',
            acceptance: ['mul works'],
            dependsOn: [],
          },
          {
            key: 'draft',
            title: 'Separate draft task',
            agent: 'frontend',
            repo: 'app',
            description: 'Separate draft task.',
            acceptance: ['draft stays isolated'],
            dependsOn: [],
          },
        ],
      }),
    );
    await until(
      () => Boolean(store.roomMessages('local-proj').find((m) => m.senderHandle === 'pm' && m.delivery === 'completed')),
      'PM plan completed',
    );
    const pmMsg = store.roomMessages('local-proj').find((m) => m.senderHandle === 'pm' && m.delivery === 'completed')!;
    const approved = await runtime.createTasksFromRoomMessage('local-proj', pmMsg.id);
    const t1 = approved.createdTasks[0];
    const t2 = approved.createdTasks[1];

    const wt1Snap = command({ type: 'task.worktree.create', taskId: t1.id });
    const wt2Snap = command({ type: 'task.worktree.create', taskId: t2.id });
    const wt1 = wt1Snap.state.tasks.find((t) => t.id === t1.id)!.worktree!;
    const wt2 = wt2Snap.state.tasks.find((t) => t.id === t2.id)!.worktree!;

    assert.equal(wt1.kind, 'local');
    assert.equal(wt2.kind, 'local');
    assert.notEqual(wt1.path, wt2.path);
    assert.notEqual(wt1.path, localDir);
    assert.equal(existsSync(join(wt1.path, '.env')), false);
    assert.equal(existsSync(join(wt2.path, '.env')), false);

    // Edit in task 1 and verify isolation from task 2 and original folder before sync.
    writeFileSync(
      join(wt1.path, 'src', 'math.js'),
      'export const add = (a, b) => a + b;\nexport const mul = (a, b) => a * b;\n',
    );
    writeFileSync(
      join(wt1.path, 'src', 'math.test.js'),
      'import { test } from "node:test"; import assert from "node:assert/strict"; import { add, mul } from "./math.js"; test("math", () => { assert.equal(add(1, 2), 3); assert.equal(mul(3, 4), 12); });\n',
    );
    assert.equal(readFileSync(join(wt2.path, 'src', 'math.js'), 'utf8').includes('mul'), false);
    assert.equal(readFileSync(join(localDir, 'src', 'math.js'), 'utf8').includes('mul'), false);

    const beforeSync = store.taskChanges(t1.id);
    assert.equal(beforeSync.mode, 'local-workspace');
    assert.equal(beforeSync.merged, false);
    assert.ok(beforeSync.files.some((f) => f.path === 'src/math.js' && f.status === 'modified'));

    command({ type: 'instruction.queue', taskId: t1.id, text: 'Implement mul and update tests.' });
    runtime.dispatch({ taskId: t1.id });
    await until(() => adapter.turns.length === 2, 'developer turn started');
    assert.equal(adapter.turns[1].input.cwd, wt1.path);
    decision(adapter.turns[1], 'review', 'Implemented multiply');

    await until(
      () => store.snapshot().state.tasks.find((t) => t.id === t1.id)?.automation?.phase === 'reviewing',
      'waiting for reviewer',
    );
    runtime.dispatch({ taskId: t1.id });
    await until(() => adapter.turns.length === 3, 'reviewer turn started');
    decision(adapter.turns[2], 'approve', 'Looks good');

    await until(() => store.snapshot().state.tasks.find((t) => t.id === t1.id)?.status === 'Done', 'synced and done');
    const doneTask = store.snapshot().state.tasks.find((t) => t.id === t1.id)!;
    assert.match(doneTask.automation?.integratedCommit ?? '', /^[a-f0-9]{64}$/);
    assert.equal(readFileSync(join(localDir, 'src', 'math.js'), 'utf8').includes('mul'), true);
    assert.equal(readFileSync(join(localDir, '.env'), 'utf8'), 'API_KEY=super-secret\n');
    assert.equal(existsSync(join(localDir, '.git')), false);

    const afterSync = store.taskChanges(t1.id);
    assert.equal(afterSync.mode, 'local-workspace');
    assert.equal(afterSync.merged, true);
  } finally {
    await runtime.close();
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('local workspace detects external user edits as conflicts and invalidates fingerprint if reviewer edits files', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'agentdeck-local-conflict-')));
  const localDir = join(root, 'app');
  mkdirSync(localDir);
  writeFileSync(join(localDir, 'app.js'), 'export const value = "baseline";\n');

  const dataRoot = join(root, 'data');
  const store = new WorkspaceStore(dataRoot);
  const command = (action: WorkspaceCommand) =>
    store.command({ id: randomUUID(), baseVersion: store.snapshot().version, action });

  command({ type: 'account.auth.set', accountId: 'personal', authState: 'user-confirmed' });
  command({ type: 'account.auth.set', accountId: 'work', authState: 'user-confirmed' });
  command({
    type: 'project.create',
    id: 'conflict-proj',
    name: 'Conflict Guard',
    description: 'Protect external edits and review fingerprint',
    workflowMode: 'Plan & approve',
    repositories: [{ name: 'app', path: localDir, checkCommand: 'node -e "process.exit(0)"' }],
  });

  const adapter = new SyntheticAdapter();
  const runtime = new WorkspaceRuntime({ store, adapter });

  try {
    await runtime.delegateViaPmInRoom('conflict-proj', 'Plan two conflict/fingerprint guard tasks', true);
    assert.equal(adapter.turns.length, 1);
    adapter.turns[0].finish(
      envelope({
        tasks: [
          {
            key: 'rev',
            title: 'Fingerprint guard task',
            agent: 'backend',
            repo: 'app',
            description: 'Modify app.js cleanly',
            acceptance: ['review detects tampering'],
            dependsOn: [],
          },
          {
            key: 'conf',
            title: 'External conflict task',
            agent: 'frontend',
            repo: 'app',
            description: 'Update app.js',
            acceptance: ['conflict pauses sync'],
            dependsOn: [],
          },
        ],
      }),
    );
    await until(
      () => Boolean(store.roomMessages('conflict-proj').find((m) => m.senderHandle === 'pm' && m.delivery === 'completed')),
      'conflict PM plan completed',
    );
    const pmMsg = store.roomMessages('conflict-proj').find((m) => m.senderHandle === 'pm' && m.delivery === 'completed')!;
    const approved = await runtime.createTasksFromRoomMessage('conflict-proj', pmMsg.id);
    const tReview = approved.createdTasks[0];
    const tConflict = approved.createdTasks[1];

    // 1. Reviewer edits workspace during review -> fingerprint mismatch invalidates approval and hands back to developer.
    command({ type: 'task.worktree.create', taskId: tReview.id });
    command({ type: 'instruction.queue', taskId: tReview.id, text: 'Modify app.js cleanly' });
    runtime.dispatch({ taskId: tReview.id });
    await until(() => adapter.turns.length === 2, 'dev turn 1');
    writeFileSync(join(adapter.turns[1].input.cwd, 'app.js'), 'export const value = "dev-v1";\n');
    decision(adapter.turns[1], 'review', 'Ready for review');

    await until(
      () => store.snapshot().state.tasks.find((t) => t.id === tReview.id)?.automation?.phase === 'reviewing',
      'waiting for reviewer 1',
    );
    runtime.dispatch({ taskId: tReview.id });
    await until(() => adapter.turns.length === 3, 'reviewer turn 1');
    // Reviewer illegally mutates workspace before approving.
    writeFileSync(join(adapter.turns[2].input.cwd, 'app.js'), 'export const value = "reviewer-tampered";\n');
    decision(adapter.turns[2], 'approve', 'Tampered approval');

    await until(
      () => store.snapshot().state.tasks.find((t) => t.id === tReview.id)?.automation?.phase === 'blocked',
      'fingerprint mismatch blocks tampered approval',
    );
    assert.equal(readFileSync(join(localDir, 'app.js'), 'utf8'), 'export const value = "baseline";\n');

    // 2. External user edits same file in source folder -> integration fails without overwriting user file.
    command({ type: 'task.worktree.create', taskId: tConflict.id });
    command({ type: 'instruction.queue', taskId: tConflict.id, text: 'Update app.js' });
    runtime.dispatch({ taskId: tConflict.id });
    await until(() => adapter.turns.length === 4, 'conflict dev turn');
    const conflictDev = adapter.turns[3];
    writeFileSync(join(conflictDev.input.cwd, 'app.js'), 'export const value = "agent-change";\n');

    // User modifies the local folder independently while agent worked.
    writeFileSync(join(localDir, 'app.js'), 'export const value = "user-manual-edit";\n');
    decision(conflictDev, 'review', 'Ready');

    await until(
      () => store.snapshot().state.tasks.find((t) => t.id === tConflict.id)?.automation?.phase === 'reviewing',
      'conflict waiting for reviewer',
    );
    runtime.dispatch({ taskId: tConflict.id });
    await until(() => adapter.turns.length === 5, 'conflict reviewer turn');
    decision(adapter.turns[4], 'approve', 'Approved');

    await until(
      () => store.snapshot().state.tasks.find((t) => t.id === tConflict.id)?.automation?.phase === 'blocked',
      'external change blocks integration',
    );
    assert.equal(readFileSync(join(localDir, 'app.js'), 'utf8'), 'export const value = "user-manual-edit";\n');
    const ops = store.operations(tConflict.id);
    assert.ok(ops.some((op) => op.kind === 'integration' && op.state === 'failed'));
  } finally {
    await runtime.close();
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('Automatic mode runs end-to-end on an initially empty local folder with package.json test script fallback', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'agentdeck-empty-local-')));
  const emptyDir = join(root, 'brand-new-ecommerce');
  mkdirSync(emptyDir);

  const dataRoot = join(root, 'data');
  const store = new WorkspaceStore(dataRoot);
  const command = (action: WorkspaceCommand) =>
    store.command({ id: randomUUID(), baseVersion: store.snapshot().version, action });

  command({ type: 'account.auth.set', accountId: 'personal', authState: 'user-confirmed' });
  command({ type: 'account.auth.set', accountId: 'work', authState: 'user-confirmed' });
  command({
    type: 'project.create',
    id: 'auto-empty',
    name: 'E-Commerce',
    description: 'Build simple catalog without Git',
    workflowMode: 'Automatic',
    // No checkCommand provided initially; runtime falls back to package.json scripts.test once created.
    repositories: [{ name: 'shop', path: emptyDir }],
  });

  const adapter = new SyntheticAdapter();
  const runtime = new WorkspaceRuntime({ store, adapter });

  try {
    await runtime.delegateViaPmInRoom('auto-empty', 'Create initial catalog module with test', true);
    assert.equal(adapter.turns.length, 1);
    adapter.turns[0].finish(
      envelope({
        tasks: [
          {
            key: 'catalog',
            title: 'Create catalog module',
            agent: 'backend',
            repo: 'shop',
            description: 'Create package.json, catalog.js, and catalog.test.js.',
            acceptance: ['catalog test passes'],
            dependsOn: [],
          },
        ],
      }),
    );

    await until(() => adapter.turns.length === 2, 'developer auto-dispatched');
    const devTurn = adapter.turns[1];
    writeFileSync(join(devTurn.input.cwd, 'package.json'), '{"type":"module","scripts":{"test":"node --test"}}\n');
    writeFileSync(join(devTurn.input.cwd, 'catalog.js'), 'export const items = ["shirt", "shoes"];\n');
    writeFileSync(
      join(devTurn.input.cwd, 'catalog.test.js'),
      'import { test } from "node:test"; import assert from "node:assert/strict"; import { items } from "./catalog.js"; test("catalog", () => assert.equal(items.length, 2));\n',
    );
    decision(devTurn, 'review', 'Catalog implemented');

    await until(() => adapter.turns.length === 3, 'reviewer auto-dispatched');
    decision(adapter.turns[2], 'approve', 'Tests and code verified');

    await until(
      () => store.snapshot().state.tasks.some((t) => t.project === 'auto-empty' && t.status === 'Done'),
      'auto task verified via package.json fallback and synced',
    );
    assert.equal(existsSync(join(emptyDir, '.git')), false);
    assert.equal(existsSync(join(emptyDir, 'catalog.js')), true);
    assert.equal(existsSync(join(emptyDir, 'package.json')), true);
  } finally {
    await runtime.close();
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('initGit initializes empty folders as Git repos and rejects non-empty folders', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'agentdeck-initgit-')));
  const emptyDir = join(root, 'empty-repo');
  const nonEmptyDir = join(root, 'existing-files');
  mkdirSync(emptyDir);
  mkdirSync(nonEmptyDir);
  writeFileSync(join(nonEmptyDir, 'notes.txt'), 'keep me untouched\n');

  const dataRoot = join(root, 'data');
  const service = createWorkspaceService({ root: dataRoot, allowedRepoRoots: [root] });
  await new Promise<void>((resolve) => service.server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${(service.server.address() as AddressInfo).port}`;

  try {
    const sessionRes = await fetch(`${origin}/api/session`, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: '{}',
    });
    const cookie = sessionRes.headers.get('set-cookie')!.split(';')[0];
    const snapRes = await fetch(`${origin}/api/workspace`, { headers: { Cookie: cookie } });
    const snap = (await snapRes.json()) as WorkspaceEnvelope;

    const nonEmptyRes = await fetch(`${origin}/api/commands`, {
      method: 'POST',
      headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: randomUUID(),
        baseVersion: snap.version,
        action: {
          type: 'project.create',
          name: 'RejectInit',
          description: 'Non-empty initGit blocked',
          repositories: [{ name: 'app', path: nonEmptyDir, initGit: true }],
        },
      }),
    });
    assert.equal(nonEmptyRes.status, 400);
    assert.equal(((await nonEmptyRes.json()) as { code: string }).code, 'INVALID_GIT_REPO');
    assert.equal(existsSync(join(nonEmptyDir, '.git')), false);

    const initRes = await fetch(`${origin}/api/commands`, {
      method: 'POST',
      headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: randomUUID(),
        baseVersion: snap.version,
        action: {
          type: 'project.create',
          id: 'git-inited',
          name: 'GitInited',
          description: 'Empty folder initialized with Git',
          repositories: [{ name: 'app', path: emptyDir, initGit: true }],
        },
      }),
    });
    assert.equal(initRes.status, 200);
    const createdEnv = (await initRes.json()) as WorkspaceEnvelope;
    const proj = createdEnv.state.projects.find((p) => p.id === 'git-inited')!;
    assert.equal(proj.repositories[0]?.kind, 'git');
    assert.equal(existsSync(join(emptyDir, '.git')), true);
    const branch = execFileSync('git', ['-C', emptyDir, 'rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8' }).trim();
    assert.equal(branch, 'main');

    const taskRes = await fetch(`${origin}/api/commands`, {
      method: 'POST',
      headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: randomUUID(),
        baseVersion: createdEnv.version,
        action: { type: 'task.create', project: 'git-inited', title: 'Test worktree', repo: 'app', account: null },
      }),
    });
    const taskEnv = (await taskRes.json()) as WorkspaceEnvelope;
    const createdTask = taskEnv.state.tasks.at(-1)!;
    const wtRes = await fetch(`${origin}/api/commands`, {
      method: 'POST',
      headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: randomUUID(),
        baseVersion: taskEnv.version,
        action: { type: 'task.worktree.create', taskId: createdTask.id },
      }),
    });
    assert.equal(wtRes.status, 200);
    const wtEnv = (await wtRes.json()) as WorkspaceEnvelope;
    const taskWithWt = wtEnv.state.tasks.find((t) => t.id === createdTask.id)!;
    assert.equal(taskWithWt.worktree?.kind ?? 'git', 'git');
    assert.equal(existsSync(join(taskWithWt.worktree!.path, '.git')), true);
  } finally {
    await service.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('local folder validation rejects relative paths, dangerous roots, and paths outside allowedRepoRoots', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'agentdeck-local-sec-')));
  const allowedDir = join(root, 'allowed');
  const outsideDir = realpathSync(mkdtempSync(join(tmpdir(), 'agentdeck-local-outside-')));
  mkdirSync(allowedDir);

  const service = createWorkspaceService({ root: join(root, 'data'), allowedRepoRoots: [allowedDir] });
  await new Promise<void>((resolve) => service.server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${(service.server.address() as AddressInfo).port}`;

  try {
    const sessionRes = await fetch(`${origin}/api/session`, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: '{}',
    });
    const cookie = sessionRes.headers.get('set-cookie')!.split(';')[0];
    const snapRes = await fetch(`${origin}/api/workspace`, { headers: { Cookie: cookie } });
    const snap = (await snapRes.json()) as WorkspaceEnvelope;

    for (const badPath of ['relative/folder', homedir(), outsideDir]) {
      const res = await fetch(`${origin}/api/commands`, {
        method: 'POST',
        headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: randomUUID(),
          baseVersion: snap.version,
          action: {
            type: 'project.create',
            name: 'Unsafe',
            description: 'Security test',
            repositories: [{ name: 'app', path: badPath }],
          },
        }),
      });
      assert.equal(res.status, 400);
      assert.equal(((await res.json()) as { code: string }).code, 'REPO_PATH_REJECTED');
    }
  } finally {
    await service.close();
    rmSync(root, { recursive: true, force: true });
    rmSync(outsideDir, { recursive: true, force: true });
  }
});
