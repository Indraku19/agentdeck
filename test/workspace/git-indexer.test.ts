import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { createWorkspaceService } from '../../src/server/http.ts';
import type { ContextPacket, ProjectIndexReport, TaskChanges, WorkspaceCommand, WorkspaceEnvelope } from '../../shared/types/commands.ts';

function makeTempRoot(prefix = 'agentdeck-m2-') {
  return realpathSync(mkdtempSync(join(tmpdir(), prefix)));
}

function git(cwd: string, args: string[]): string {
  return execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function createGitRepo(parent: string, name: string, withCommit = true): string {
  const dir = join(parent, name);
  mkdirSync(dir, { recursive: true });
  execFileSync('git', ['init', '-b', 'main', dir], { stdio: 'ignore' });
  if (withCommit) {
    writeFileSync(join(dir, 'README.md'), `# ${name}\n\nCheckout service repository.\n`);
    writeFileSync(join(dir, 'AGENTS.md'), 'Always keep changes scoped to this repo.\n');
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ name, version: '1.0.0', scripts: { test: 'node --test' }, dependencies: { zod: '^3.0.0' } }, null, 2),
    );
    mkdirSync(join(dir, 'src'), { recursive: true });
    writeFileSync(join(dir, 'src', 'index.ts'), 'export const ok = true;\n');
    git(dir, ['add', '.']);
    git(dir, ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', 'Initial commit']);
  }
  return realpathSync(dir);
}

async function startService(root: string, allowedRepoRoots?: string[]) {
  const service = createWorkspaceService({ root, allowedRepoRoots });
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
  async changes(taskId: string): Promise<TaskChanges> {
    const res = await fetch(`${this.origin}/api/tasks/${encodeURIComponent(taskId)}/changes`, {
      headers: { Cookie: this.cookie },
    });
    assert.equal(res.status, 200);
    return (await res.json()) as TaskChanges;
  }
  async projectIndex(projectId: string): Promise<ProjectIndexReport> {
    const res = await fetch(`${this.origin}/api/projects/${encodeURIComponent(projectId)}/index`, {
      headers: { Cookie: this.cookie },
    });
    assert.equal(res.status, 200);
    return (await res.json()) as ProjectIndexReport;
  }
  async context(id: string): Promise<ContextPacket> {
    const res = await fetch(`${this.origin}/api/context/${encodeURIComponent(id)}`, {
      headers: { Cookie: this.cookie },
    });
    assert.equal(res.status, 200);
    return (await res.json()) as ContextPacket;
  }
}

test('M2.1 project onboarding validates Git repos, persists across restart, and enforces guardrails', async () => {
  const root = makeTempRoot();
  const reposRoot = makeTempRoot('agentdeck-repos-');
  const outsideRoot = makeTempRoot('agentdeck-outside-');
  try {
    const repoPath = createGitRepo(reposRoot, 'service-api');
    const outsideRepo = createGitRepo(outsideRoot, 'outside-api');
    const notGitDir = join(reposRoot, 'plain-folder');
    mkdirSync(notGitDir, { recursive: true });

    const first = await startService(root, [reposRoot]);
    const client = new Client(first.origin);
    await client.login();
    let snap = await client.workspace();

    // Reject relative, non-git, and outside-allowed-root paths
    const relRes = await client.commandRaw(snap.version, {
      type: 'project.create',
      name: 'Rel',
      description: 'Relative test',
      repositories: [{ name: 'api', path: './relative' }],
    });
    assert.equal(relRes.status, 400);
    assert.equal((relRes.body as { code: string }).code, 'REPO_PATH_REJECTED');

    const nonGitRes = await client.commandRaw(snap.version, {
      type: 'project.create',
      name: 'Plain',
      description: 'Plain dir test',
      repositories: [{ name: 'api', path: notGitDir, kind: 'git' }],
    });
    assert.equal(nonGitRes.status, 400);
    assert.equal((nonGitRes.body as { code: string }).code, 'INVALID_GIT_REPO');

    const localDefaultRes = await client.commandRaw(snap.version, {
      type: 'project.create',
      name: 'PlainLocal',
      description: 'Plain dir default local test',
      repositories: [{ name: 'api', path: notGitDir }],
    });
    assert.equal(localDefaultRes.status, 200);
    snap = localDefaultRes.body as WorkspaceEnvelope;
    const localProj = snap.state.projects.find((p) => p.name === 'PlainLocal');
    assert.equal(localProj?.repositories[0]?.kind, 'local');

    const outsideRes = await client.commandRaw(snap.version, {
      type: 'project.create',
      name: 'Outside',
      description: 'Outside allowed root',
      repositories: [{ name: 'api', path: outsideRepo }],
    });
    assert.equal(outsideRes.status, 400);
    assert.equal((outsideRes.body as { code: string }).code, 'REPO_PATH_REJECTED');

    // Create real project with subdirectory path inside repo (normalized to repo root)
    snap = await client.command(snap.version, {
      type: 'project.create',
      name: 'Core Services',
      description: 'Real linked repositories',
      color: 'mint',
      repositories: [{ name: 'service-api', path: join(repoPath, 'src') }],
    });
    const createdProj = snap.state.projects.find((p) => p.name === 'Core Services')!;
    assert.ok(createdProj);
    assert.equal(createdProj.isSample, false);
    assert.equal(createdProj.repositories[0].path, repoPath);
    assert.equal(createdProj.repositories[0].defaultBranch, 'main');
    assert.equal(snap.state.contextRevisions[createdProj.id], 1);

    // Create task and verify removing repo still in use is rejected
    snap = await client.command(snap.version, {
      type: 'task.create',
      project: createdProj.id,
      title: 'Add health metric',
      repo: 'service-api',
      account: 'personal',
    });
    const removeRepoInUse = await client.commandRaw(snap.version, {
      type: 'project.update',
      projectId: createdProj.id,
      repositories: [{ name: 'other-repo', path: null }],
    });
    assert.equal(removeRepoInUse.status, 409);
    assert.equal((removeRepoInUse.body as { code: string }).code, 'REPO_IN_USE');

    await first.service.close();

    // Restart service and confirm project persists
    const second = await startService(root, [reposRoot]);
    try {
      const client2 = new Client(second.origin);
      await client2.login();
      const reloaded = await client2.workspace();
      const proj2 = reloaded.state.projects.find((p) => p.id === createdProj.id)!;
      assert.equal(proj2.repositories[0].path, repoPath);

      // Delete project cleanly
      const afterDelete = await client2.command(reloaded.version, {
        type: 'project.delete',
        projectId: createdProj.id,
      });
      assert.equal(afterDelete.state.projects.some((p) => p.id === createdProj.id), false);
      assert.equal(afterDelete.state.tasks.some((t) => t.project === createdProj.id), false);
    } finally {
      await second.service.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(reposRoot, { recursive: true, force: true });
    rmSync(outsideRoot, { recursive: true, force: true });
  }
});

test('SQLite schema v1 migrates cleanly to v2 without losing existing data', async () => {
  const root = makeTempRoot();
  try {
    // Seed a legacy schema v1 workspace.db directly
    const dbPath = join(root, 'workspace.db');
    const db = new DatabaseSync(dbPath);
    db.exec(`BEGIN IMMEDIATE;
      CREATE TABLE workspace_meta(id INTEGER PRIMARY KEY CHECK(id=1),version INTEGER NOT NULL,preferences TEXT NOT NULL);
      CREATE TABLE workspace_tasks(id TEXT PRIMARY KEY,project_id TEXT NOT NULL,data TEXT NOT NULL);
      CREATE TABLE workspace_messages(id TEXT PRIMARY KEY,task_id TEXT NOT NULL REFERENCES workspace_tasks(id) ON DELETE CASCADE,position INTEGER NOT NULL,data TEXT NOT NULL);
      CREATE TABLE workspace_activity(position INTEGER PRIMARY KEY,data TEXT NOT NULL);
      CREATE TABLE workspace_context_revisions(project_id TEXT PRIMARY KEY,revision INTEGER NOT NULL);
      CREATE TABLE workspace_context_packets(id TEXT PRIMARY KEY,task_id TEXT NOT NULL REFERENCES workspace_tasks(id) ON DELETE CASCADE,data TEXT NOT NULL);
      CREATE TABLE workspace_dispatches(id TEXT PRIMARY KEY,task_id TEXT NOT NULL REFERENCES workspace_tasks(id) ON DELETE CASCADE,account_id TEXT NOT NULL,context_id TEXT NOT NULL REFERENCES workspace_context_packets(id),state TEXT NOT NULL CHECK(state IN ('queued','cancelled')),data TEXT NOT NULL);
      CREATE TABLE workspace_commands(id TEXT PRIMARY KEY,request_hash TEXT NOT NULL,result_version INTEGER NOT NULL);
      INSERT INTO workspace_meta(id,version,preferences) VALUES(1,5,'{"compact":true,"notifications":false}');
      INSERT INTO workspace_context_revisions(project_id,revision) VALUES('commerce',15),('docs',2),('playground',1);
      INSERT INTO workspace_tasks(id,project_id,data) VALUES('AD-99','commerce','{"id":"AD-99","project":"commerce","title":"Legacy v1 task","description":"Migrated","status":"Backlog","priority":"High","repo":"storefront","account":null,"tags":[],"dependencies":[],"checks":0,"acceptance":["Keep"],"contextRevision":15}');
      PRAGMA user_version=1;
      COMMIT;`);
    db.close();

    const { service, origin } = await startService(root);
    try {
      const client = new Client(origin);
      await client.login();
      const snap = await client.workspace();
      assert.equal(snap.version, 5);
      assert.equal(snap.state.compact, true);
      assert.equal(snap.state.contextRevisions.commerce, 15);
      assert.equal(snap.state.projects.length, 3);
      assert.ok(snap.state.tasks.some((t) => t.id === 'AD-99' && t.title === 'Legacy v1 task'));
    } finally {
      await service.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('M2.2 & M2.3 task worktree isolation, dirty-removal protection, real diff inspection, and secret exclusion', async () => {
  const root = makeTempRoot();
  const reposRoot = makeTempRoot('agentdeck-wt-repos-');
  try {
    const repoPath = createGitRepo(reposRoot, 'checkout-repo', true);
    const unbornPath = createGitRepo(reposRoot, 'empty-repo', false);
    const { service, origin } = await startService(root, [reposRoot]);
    try {
      const client = new Client(origin);
      await client.login();
      let snap = await client.workspace();

      // Sample task without linked repo returns sample-fixture changes
      const sampleChanges = await client.changes('AD-24');
      assert.equal(sampleChanges.mode, 'sample-fixture');

      // Unborn repo worktree rejected
      snap = await client.command(snap.version, {
        type: 'project.create',
        name: 'Empty Repo Proj',
        description: 'No commits yet',
        repositories: [{ name: 'empty', path: unbornPath }],
      });
      const emptyProj = snap.state.projects.find((p) => p.name === 'Empty Repo Proj')!;
      snap = await client.command(snap.version, {
        type: 'task.create',
        project: emptyProj.id,
        title: 'First commit task',
        repo: 'empty',
        account: null,
      });
      const emptyTask = snap.state.tasks.find((t) => t.project === emptyProj.id)!;
      const unbornRes = await client.commandRaw(snap.version, { type: 'task.worktree.create', taskId: emptyTask.id });
      assert.equal(unbornRes.status, 409);
      assert.equal((unbornRes.body as { code: string }).code, 'GIT_NO_COMMITS');

      // Real repo project + task worktree creation
      snap = await client.command(snap.version, {
        type: 'project.create',
        name: 'Checkout Service',
        description: 'Real worktree test',
        repositories: [{ name: 'checkout', path: repoPath }],
      });
      const realProj = snap.state.projects.find((p) => p.name === 'Checkout Service')!;
      snap = await client.command(snap.version, {
        type: 'task.create',
        project: realProj.id,
        title: 'Validate order totals',
        repo: 'checkout',
        account: 'personal',
      });
      const task = snap.state.tasks.find((t) => t.project === realProj.id)!;

      snap = await client.command(snap.version, { type: 'task.worktree.create', taskId: task.id });
      const withWt = snap.state.tasks.find((t) => t.id === task.id)!;
      assert.ok(withWt.worktree);
      assert.equal(withWt.worktree.branch, `agentdeck/${task.id.toLowerCase()}`);
      assert.ok(existsSync(withWt.worktree.path));

      // Idempotent worktree create returns same path
      snap = await client.command(snap.version, { type: 'task.worktree.create', taskId: task.id });
      assert.equal(snap.state.tasks.find((t) => t.id === task.id)!.worktree!.path, withWt.worktree.path);

      // Modify tracked file with a secret literal, add untracked file, and add .env sensitive file in worktree
      writeFileSync(join(withWt.worktree.path, 'src', 'index.ts'), 'export const ok = true;\n// ghp_SecretTokenInsideDiff123456\nexport const total = 42;\n');
      writeFileSync(join(withWt.worktree.path, 'src', 'helper.ts'), 'export const helper = () => 1;\n');
      writeFileSync(join(withWt.worktree.path, '.env'), 'API_SECRET=do_not_expose_me\n');

      // Main repo checkout remains untouched on main
      assert.equal(readFileSync(join(repoPath, 'src', 'index.ts'), 'utf8'), 'export const ok = true;\n');
      assert.equal(git(repoPath, ['status', '--porcelain']), '');

      const changes = await client.changes(task.id);
      assert.equal(changes.mode, 'git-worktree');
      assert.equal(changes.merged, false);
      assert.equal(changes.dirty, true);
      assert.equal(changes.branch, `agentdeck/${task.id.toLowerCase()}`);
      const envEntry = changes.files.find((f) => f.path === '.env')!;
      assert.equal(envEntry.excluded, true);
      const idxEntry = changes.files.find((f) => f.path === 'src/index.ts')!;
      assert.equal(idxEntry.status, 'modified');
      assert.equal(idxEntry.additions, 2);
      assert.equal(changes.diffPreview.includes('do_not_expose_me'), false);
      assert.equal(changes.diffPreview.includes('ghp_SecretTokenInsideDiff123456'), false);
      assert.equal(changes.diffPreview.includes('[credential redacted]'), true);
      assert.equal(changes.diffPreview.includes('export const total = 42;'), true);

      // Dirty worktree removal refused without force
      const dirtyRemove = await client.commandRaw(snap.version, { type: 'task.worktree.remove', taskId: task.id });
      assert.equal(dirtyRemove.status, 409);
      assert.equal((dirtyRemove.body as { code: string }).code, 'WORKTREE_DIRTY');

      // Commit clean source changes and verify commitsAhead increments (remove .env first)
      rmSync(join(withWt.worktree.path, '.env'));
      git(withWt.worktree.path, ['add', 'src/index.ts', 'src/helper.ts']);
      git(withWt.worktree.path, ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', 'Add total helper']);
      const committedChanges = await client.changes(task.id);
      assert.equal(committedChanges.commitsAhead, 1);
      assert.equal(committedChanges.dirty, false);

      // Clean worktree removes cleanly
      snap = await client.command(snap.version, { type: 'task.worktree.remove', taskId: task.id });
      assert.equal(snap.state.tasks.find((t) => t.id === task.id)!.worktree, undefined);
      assert.equal(existsSync(withWt.worktree.path), false);
    } finally {
      await service.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(reposRoot, { recursive: true, force: true });
  }
});

test('M2.4 real context indexer reads safe files, skips secrets/symlinks, and freezes immutable ContextPackets', async () => {
  const root = makeTempRoot();
  const reposRoot = makeTempRoot('agentdeck-idx-repos-');
  const outsideSecret = join(makeTempRoot('agentdeck-outside-secret-'), 'secret.txt');
  writeFileSync(outsideSecret, 'OUTSIDE_SECRET_DO_NOT_READ\n');
  try {
    const repoPath = createGitRepo(reposRoot, 'indexed-app', true);
    writeFileSync(join(repoPath, '.env'), 'DATABASE_PASSWORD=super_secret_pw\n');
    writeFileSync(join(repoPath, 'cert.pem'), '-----BEGIN PRIVATE KEY-----\n');
    writeFileSync(join(repoPath, 'credentials.json'), '{"client_secret":"secret_json_val"}\n');
    symlinkSync(outsideSecret, join(repoPath, 'leak-link.txt'));

    const { service, origin } = await startService(root, [reposRoot]);
    try {
      const client = new Client(origin);
      await client.login();
      let snap = await client.workspace();

      // Sample project stays sample-fixture
      const sampleReport = await client.projectIndex('commerce');
      assert.equal(sampleReport.sourceStatus, 'sample-fixture');
      assert.equal(sampleReport.repositories.length, 0);

      // Linked project indexes real files and excludes sensitive ones
      snap = await client.command(snap.version, {
        type: 'project.create',
        name: 'Indexed App',
        description: 'App with real files',
        repositories: [{ name: 'indexed-app', path: repoPath }],
      });
      const proj = snap.state.projects.find((p) => p.name === 'Indexed App')!;
      const report = await client.projectIndex(proj.id);
      assert.equal(report.sourceStatus, 'indexed-repository');
      assert.equal(report.repositories.length, 1);
      const repoSummary = report.repositories[0];
      assert.equal(repoSummary.branch, 'main');
      assert.ok(repoSummary.headSha);
      assert.ok(repoSummary.files.includes('README.md'));
      assert.ok(repoSummary.files.includes('src/index.ts'));
      assert.equal(repoSummary.files.includes('.env'), false);
      assert.equal(repoSummary.files.includes('cert.pem'), false);
      assert.equal(repoSummary.files.includes('credentials.json'), false);
      assert.equal(repoSummary.files.includes('leak-link.txt'), false);
      assert.ok(repoSummary.skippedSensitiveCount >= 4);
      assert.ok(repoSummary.excerpts.some((e) => e.path === 'README.md' && e.content.includes('Checkout service repository')));
      assert.ok(repoSummary.excerpts.some((e) => e.path === 'package.json' && e.content.includes('"zod"')));

      // Queue an instruction -> captures immutable indexed ContextPacket
      snap = await client.command(snap.version, {
        type: 'task.create',
        project: proj.id,
        title: 'Inspect indexed context',
        repo: 'indexed-app',
        account: 'personal',
      });
      const task = snap.state.tasks.find((t) => t.project === proj.id)!;
      snap = await client.command(snap.version, {
        type: 'instruction.queue',
        taskId: task.id,
        text: 'Use the indexed repository context.',
      });
      const packetId = snap.state.tasks.find((t) => t.id === task.id)!.messages[0].contextId!;

      // Mutate README.md on disk after queuing
      writeFileSync(join(repoPath, 'README.md'), '# Modified later\nNew content on disk.\n');

      const packet = await client.context(packetId);
      assert.equal(packet.sourceStatus, 'indexed-repository');
      assert.ok(packet.indexedSources && packet.indexedSources.length === 1);
      const capturedReadme = packet.indexedSources[0].excerpts.find((e) => e.path === 'README.md')!;
      assert.ok(capturedReadme.content.includes('Checkout service repository'));
      assert.equal(capturedReadme.content.includes('Modified later'), false);

      const serialized = JSON.stringify({ report, packet });
      assert.equal(serialized.includes('super_secret_pw'), false);
      assert.equal(serialized.includes('secret_json_val'), false);
      assert.equal(serialized.includes('OUTSIDE_SECRET_DO_NOT_READ'), false);
    } finally {
      await service.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(reposRoot, { recursive: true, force: true });
    rmSync(join(outsideSecret, '..'), { recursive: true, force: true });
  }
});
