import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  constants,
  openSync,
  closeSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { FileChange, TaskChanges } from '../../shared/types/commands.ts';
import type { Task, TaskWorktree } from '../../shared/types/workspace.ts';
import { DeckError } from '../core/errors.ts';
import { privateDirectory } from '../core/profiles.ts';
import { ACTION_FILE } from '../runtime/agent-protocol.ts';
import { redactSecrets } from '../server/validation.ts';
import { DANGEROUS_ROOTS, isSensitivePath, repoWorktreeSlug, validateGitRepo } from './git.ts';

const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  '.agentdeck',
  '.research',
  '.next',
  'dist',
  'build',
  'coverage',
]);
const MAX_SNAPSHOT_FILES = 5000;
const MAX_SNAPSHOT_FILE_BYTES = 16 * 1024 * 1024;
const MAX_DIFF_PREVIEW_CHARS = 32768;

type BaselineFile = { sha256: string; bytes: number };
type BaselineManifest = { files: Record<string, BaselineFile> };

function sha256Buffer(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

function runGit(cwd: string, args: string[]): string {
  return execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 4 * 1024 * 1024,
  });
}

function assertInsideAllowedRoots(target: string, allowedRoots?: string[]): void {
  if (!allowedRoots || allowedRoots.length === 0) return;
  const permitted = allowedRoots
    .filter((r) => r && existsSync(r))
    .map((r) => realpathSync(r));
  const insideAllowed = permitted.some(
    (root) => target === root || target.startsWith(root === '/' ? '/' : root + sep),
  );
  if (!insideAllowed) {
    throw new DeckError('REPO_PATH_REJECTED', 'Repository path is outside allowed directories.');
  }
}

/** Validates an existing local directory (with or without Git) as a safe project workspace root. */
export function validateLocalDirectory(
  inputPath: string,
  allowedRoots?: string[],
): { repoRoot: string; defaultBranch: string; kind: 'local' } {
  if (!inputPath || typeof inputPath !== 'string' || inputPath.includes('\0') || !isAbsolute(inputPath)) {
    throw new DeckError('REPO_PATH_REJECTED', 'Repository path must be an absolute path.');
  }
  let resolved: string;
  try {
    resolved = realpathSync(inputPath);
    if (!statSync(resolved).isDirectory()) {
      throw new DeckError('INVALID_GIT_REPO', 'Repository path is not a directory.');
    }
  } catch (error) {
    if (error instanceof DeckError) throw error;
    throw new DeckError('INVALID_GIT_REPO', 'Repository directory does not exist.');
  }
  if (DANGEROUS_ROOTS.has(resolved)) {
    throw new DeckError('REPO_PATH_REJECTED', 'System directories cannot be added as repositories.');
  }
  assertInsideAllowedRoots(resolved, allowedRoots);
  return { repoRoot: resolved, defaultBranch: 'local', kind: 'local' };
}

/** Initializes a local Git repository with an empty initial commit only when the directory has no user files. */
export function initLocalGitRepo(
  inputPath: string,
  allowedRoots?: string[],
): { repoRoot: string; defaultBranch: string; kind: 'git' } {
  const { repoRoot } = validateLocalDirectory(inputPath, allowedRoots);
  let insideGit = false;
  try {
    runGit(repoRoot, ['rev-parse', '--show-toplevel']);
    insideGit = true;
  } catch {
    insideGit = false;
  }

  if (insideGit) {
    try {
      runGit(repoRoot, ['rev-parse', '--verify', 'HEAD']);
      const validated = validateGitRepo(repoRoot, allowedRoots);
      return { ...validated, kind: 'git' };
    } catch {
      // Unborn Git repository; fall through to empty-directory check below.
    }
  }

  const userEntries = readdirSync(repoRoot).filter((name) => name !== '.git');
  if (userEntries.length > 0) {
    throw new DeckError(
      'INVALID_GIT_REPO',
      'Directory already contains files. Link it directly as a local folder without Git, or initialize and commit it in Git manually.',
    );
  }

  if (!insideGit) {
    runGit(repoRoot, ['init', '-b', 'main']);
  }
  runGit(repoRoot, [
    '-c',
    'user.name=AgentDeck',
    '-c',
    'user.email=agentdeck@localhost',
    'commit',
    '--allow-empty',
    '-m',
    'chore: initialize local repository',
  ]);
  const validated = validateGitRepo(repoRoot, allowedRoots);
  return { ...validated, kind: 'git' };
}

/** Resolves either a Git repository or a plain local folder depending on options and directory contents. */
export function resolveProjectFolder(
  input: { path: string; kind?: 'git' | 'local'; initGit?: boolean },
  allowedRoots?: string[],
): { repoRoot: string; defaultBranch: string; kind: 'git' | 'local' } {
  if (input.initGit) {
    return initLocalGitRepo(input.path, allowedRoots);
  }
  if (input.kind === 'git') {
    const validated = validateGitRepo(input.path, allowedRoots);
    return { ...validated, kind: 'git' };
  }
  if (input.kind === 'local') {
    return validateLocalDirectory(input.path, allowedRoots);
  }
  try {
    const validated = validateGitRepo(input.path, allowedRoots);
    return { ...validated, kind: 'git' };
  } catch (error) {
    if (
      error instanceof DeckError &&
      error.code === 'INVALID_GIT_REPO' &&
      error.message === 'Directory is not inside a Git repository.'
    ) {
      return validateLocalDirectory(input.path, allowedRoots);
    }
    throw error;
  }
}

function baselinePath(dataRoot: string, repoPath: string, taskId: string): string {
  const worktreesBase = privateDirectory(join(dataRoot, 'worktrees'));
  const repoDir = privateDirectory(join(worktreesBase, repoWorktreeSlug(repoPath)));
  const baselinesDir = privateDirectory(join(repoDir, '.baselines'));
  return join(baselinesDir, `${taskId.toLowerCase()}.json`);
}

function walkWorkspaceFiles(
  rootDir: string,
  options: { strictSymlinks: boolean; includeSensitive: boolean },
): Array<{ relPath: string; fullPath: string; bytes: number }> {
  const rootReal = realpathSync(rootDir);
  const collected: Array<{ relPath: string; fullPath: string; bytes: number }> = [];

  const visit = (dir: string) => {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      const fullPath = join(dir, entry.name);
      const relPath = relative(rootReal, fullPath).replaceAll('\\', '/');
      if (relPath === ACTION_FILE) continue;
      const stat = lstatSync(fullPath);
      if (stat.isSymbolicLink()) {
        if (options.strictSymlinks) {
          throw new Error(`Symlinks are not supported in local task workspaces: ${relPath}`);
        }
        continue;
      }
      if (stat.isDirectory()) {
        visit(fullPath);
        continue;
      }
      if (!stat.isFile()) continue;
      if (!options.includeSensitive && isSensitivePath(relPath)) continue;
      if (stat.size > MAX_SNAPSHOT_FILE_BYTES) {
        throw new Error(`File exceeds 16 MiB workspace snapshot limit: ${relPath}`);
      }
      collected.push({ relPath, fullPath, bytes: stat.size });
      if (collected.length > MAX_SNAPSHOT_FILES) {
        throw new Error(`Workspace snapshot exceeds ${MAX_SNAPSHOT_FILES} files.`);
      }
    }
  };

  visit(rootReal);
  return collected;
}

function readBaseline(file: string): BaselineManifest {
  if (!existsSync(file)) {
    throw new DeckError('WORKTREE_NOT_FOUND', 'Local task workspace baseline was not found.');
  }
  return JSON.parse(readFileSync(file, 'utf8')) as BaselineManifest;
}

/** Creates an isolated per-task directory copy of a non-Git project folder and records its baseline manifest. */
export function createLocalTaskWorkspace(options: {
  dataRoot: string;
  repoPath: string;
  taskId: string;
}): TaskWorktree {
  if (!/^[A-Za-z0-9-]+$/.test(options.taskId)) {
    throw new DeckError('INVALID_COMMAND', 'Invalid task ID for workspace.');
  }
  const repoPath = realpathSync(options.repoPath);
  const worktreesBase = privateDirectory(join(options.dataRoot, 'worktrees'));
  const repoDir = privateDirectory(join(worktreesBase, repoWorktreeSlug(repoPath)));
  const targetPath = join(repoDir, options.taskId.toLowerCase());
  const manifestFile = baselinePath(options.dataRoot, repoPath, options.taskId);
  const branch = `local/${options.taskId.toLowerCase()}`;

  if (existsSync(targetPath) && existsSync(manifestFile)) {
    return {
      kind: 'local',
      path: realpathSync(targetPath),
      branch,
      repoPath,
      createdAt: new Date().toISOString(),
    };
  }
  if (existsSync(targetPath)) {
    throw new DeckError('UNSAFE_WORKTREE', 'Local workspace directory already exists without a baseline.');
  }

  const snapshotFiles = walkWorkspaceFiles(repoPath, { strictSymlinks: false, includeSensitive: false });
  mkdirSync(targetPath, { recursive: true, mode: 0o700 });
  const manifest: BaselineManifest = { files: {} };

  try {
    for (const file of snapshotFiles) {
      const dest = join(targetPath, file.relPath);
      mkdirSync(dirname(dest), { recursive: true });
      copyFileSync(file.fullPath, dest);
      const buf = readFileSync(dest);
      manifest.files[file.relPath] = { sha256: sha256Buffer(buf), bytes: buf.length };
    }
    writeFileSync(manifestFile, JSON.stringify(manifest), { mode: 0o600 });
  } catch (error) {
    rmSync(targetPath, { recursive: true, force: true });
    rmSync(manifestFile, { force: true });
    throw error;
  }

  return {
    kind: 'local',
    path: realpathSync(targetPath),
    branch,
    repoPath,
    createdAt: new Date().toISOString(),
  };
}

function countLines(text: string): number {
  if (!text) return 0;
  return text.split(/\r?\n/).length;
}

function buildTextPreview(relPath: string, beforeBuf: Buffer | null, afterBuf: Buffer | null): {
  additions: number;
  deletions: number;
  diffChunk: string;
} {
  const isBinary = Boolean((beforeBuf && beforeBuf.includes(0)) || (afterBuf && afterBuf.includes(0)));
  if (isBinary) {
    return {
      additions: 0,
      deletions: 0,
      diffChunk: `Binary file ${relPath} changed\n`,
    };
  }
  if ((beforeBuf?.length ?? 0) > 16384 || (afterBuf?.length ?? 0) > 16384) {
    return {
      additions: afterBuf ? countLines(afterBuf.toString('utf8')) : 0,
      deletions: beforeBuf ? countLines(beforeBuf.toString('utf8')) : 0,
      diffChunk: `File ${relPath} exceeds inline diff preview limit.\n`,
    };
  }
  const beforeLines = beforeBuf ? beforeBuf.toString('utf8').split(/\r?\n/) : [];
  const afterLines = afterBuf ? afterBuf.toString('utf8').split(/\r?\n/) : [];

  if (!beforeBuf) {
    return {
      additions: afterLines.length,
      deletions: 0,
      diffChunk: `--- /dev/null\n+++ b/${relPath}\n${afterLines.map((l) => `+${l}`).join('\n')}\n`,
    };
  }
  if (!afterBuf) {
    return {
      additions: 0,
      deletions: beforeLines.length,
      diffChunk: `--- a/${relPath}\n+++ /dev/null\n${beforeLines.map((l) => `-${l}`).join('\n')}\n`,
    };
  }

  const deletedCount = beforeLines.filter((l, idx) => afterLines[idx] !== l).length;
  const addedCount = afterLines.filter((l, idx) => beforeLines[idx] !== l).length;
  const chunk = [
    `--- a/${relPath}`,
    `+++ b/${relPath}`,
    ...beforeLines.slice(0, 80).map((l) => `-${l}`),
    ...afterLines.slice(0, 80).map((l) => `+${l}`),
  ].join('\n');
  return { additions: addedCount, deletions: deletedCount, diffChunk: `${chunk}\n` };
}

/** Inspects file additions, modifications, and deletions inside a non-Git task workspace against its baseline. */
export function inspectLocalWorkspaceChanges(options: {
  dataRoot: string;
  taskId: string;
  worktreePath: string;
  repoPath: string;
}): TaskChanges {
  if (!existsSync(options.worktreePath)) {
    throw new DeckError('WORKTREE_NOT_FOUND', 'Task workspace directory does not exist on disk.');
  }
  const worktreePath = realpathSync(options.worktreePath);
  const repoPath = realpathSync(options.repoPath);
  const manifest = readBaseline(baselinePath(options.dataRoot, repoPath, options.taskId));

  const currentEntries = walkWorkspaceFiles(worktreePath, { strictSymlinks: false, includeSensitive: true });
  const currentMap = new Map(currentEntries.map((e) => [e.relPath, e]));

  const files: FileChange[] = [];
  let diffPreview = '';
  let truncated = false;
  const appendDiff = (chunk: string) => {
    if (!chunk || truncated) return;
    const redacted = redactSecrets(chunk);
    if (diffPreview.length + redacted.length > MAX_DIFF_PREVIEW_CHARS) {
      diffPreview += redacted.slice(0, Math.max(0, MAX_DIFF_PREVIEW_CHARS - diffPreview.length));
      truncated = true;
    } else {
      diffPreview += redacted;
    }
  };

  const allPaths = Array.from(new Set([...Object.keys(manifest.files), ...currentMap.keys()])).sort();
  for (const relPath of allPaths) {
    const baseEntry = manifest.files[relPath];
    const currEntry = currentMap.get(relPath);
    const sensitive = isSensitivePath(relPath);

    if (!baseEntry && currEntry) {
      if (sensitive) {
        files.push({ path: relPath, status: 'added', staged: false, additions: 0, deletions: 0, excluded: true });
        continue;
      }
      const afterBuf = readFileSync(currEntry.fullPath);
      const preview = buildTextPreview(relPath, null, afterBuf);
      files.push({ path: relPath, status: 'added', staged: false, additions: preview.additions, deletions: 0 });
      appendDiff(preview.diffChunk);
      continue;
    }

    if (baseEntry && !currEntry) {
      files.push({ path: relPath, status: 'deleted', staged: false, additions: 0, deletions: 1, ...(sensitive ? { excluded: true } : {}) });
      if (!sensitive) {
        appendDiff(`--- a/${relPath}\n+++ /dev/null\n-(deleted)\n`);
      }
      continue;
    }

    if (baseEntry && currEntry) {
      const afterBuf = readFileSync(currEntry.fullPath);
      if (sha256Buffer(afterBuf) !== baseEntry.sha256) {
        if (sensitive) {
          files.push({ path: relPath, status: 'modified', staged: false, additions: 0, deletions: 0, excluded: true });
          continue;
        }
        const origFull = join(repoPath, relPath);
        const beforeBuf = existsSync(origFull) && !lstatSync(origFull).isSymbolicLink() ? readFileSync(origFull) : null;
        const preview = buildTextPreview(relPath, beforeBuf, afterBuf);
        files.push({
          path: relPath,
          status: 'modified',
          staged: false,
          additions: preview.additions,
          deletions: preview.deletions,
        });
        appendDiff(preview.diffChunk);
      }
    }
  }

  return {
    taskId: options.taskId,
    mode: 'local-workspace',
    merged: false,
    branch: `local/${options.taskId.toLowerCase()}`,
    worktreePath,
    repoPath,
    commitsAhead: 0,
    dirty: files.length > 0,
    files,
    diffPreview: diffPreview.trimEnd(),
    truncated,
    inspectedAt: new Date().toISOString(),
  };
}

/** Computes a deterministic SHA-256 fingerprint of all files in a non-Git task workspace. */
export function localWorkspaceFingerprint(task: Task): string {
  if (!task.worktree) throw new Error('Review requires an isolated task workspace.');
  const cwd = realpathSync(task.worktree.path);
  const files = walkWorkspaceFiles(cwd, { strictSymlinks: true, includeSensitive: true });
  const hash = createHash('sha256').update('local-workspace-v1\0');
  for (const file of files) {
    if (isSensitivePath(file.relPath)) {
      throw new Error('Sensitive files cannot be included in automatic review.');
    }
    hash.update(file.relPath).update('\0').update(readFileSync(file.fullPath));
  }
  return hash.digest('hex');
}

function destinationStat(path: string) {
  try { return lstatSync(path); }
  catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) return undefined;
    throw error;
  }
}

function assertSafeDestinationPath(repoRoot: string, relPath: string, replacedFiles = new Set<string>()): string {
  if (!relPath || isAbsolute(relPath) || relPath.includes('\0')) throw new Error(`Unsafe target path in local integration: ${relPath}`);
  const dest = resolve(repoRoot, relPath), rel = relative(repoRoot, dest);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) throw new Error(`Target path escapes project folder: ${relPath}`);
  const parts = rel.split(sep);
  for (let index = 0; index < parts.length; index++) {
    const component = parts.slice(0, index + 1).join(sep);
    const stat = destinationStat(join(repoRoot, component));
    if (!stat) continue;
    if (stat.isSymbolicLink()) throw new Error(`Project folder has a symlink conflict at ${component}; integration paused.`);
    if (index < parts.length - 1 && !stat.isDirectory() && !replacedFiles.has(component)) throw new Error(`Target parent is not a directory: ${component}`);
    if (stat.isFile() && stat.nlink !== 1) throw new Error(`Project folder has a hard-link conflict at ${component}; integration paused.`);
  }
  return dest;
}

/** Syncs reviewed, conflict-free changes from an isolated local task workspace back into the project folder. */
export function integrateLocalTaskWorkspace(dataRoot: string, task: Task): string {
  const wt = task.worktree;
  if (!wt) throw new Error('Automatic integration requires an isolated task workspace.');
  const worktreePath = realpathSync(wt.path);
  const repoPath = realpathSync(wt.repoPath);
  const manifest = readBaseline(baselinePath(dataRoot, repoPath, task.id));

  const currentEntries = walkWorkspaceFiles(worktreePath, { strictSymlinks: true, includeSensitive: true });
  const currentMap = new Map(currentEntries.map((e) => [e.relPath, e]));

  const writes: Array<{ relPath: string; destPath: string; buf: Buffer; sha256: string }> = [];
  const deletes: Array<{ relPath: string; destPath: string }> = [];

  const replacedFiles = new Set(Object.keys(manifest.files).filter(path => !currentMap.has(path) && [...currentMap.keys()].some(next => next.startsWith(path + '/'))));
  const allPaths = Array.from(new Set([...Object.keys(manifest.files), ...currentMap.keys()])).sort();
  for (const relPath of allPaths) {
    if (isSensitivePath(relPath)) {
      if (!manifest.files[relPath] && currentMap.has(relPath)) {
        throw new Error('Review contains sensitive paths; integrate explicitly.');
      }
      continue;
    }

    const baseEntry = manifest.files[relPath];
    const currEntry = currentMap.get(relPath);
    const destPath = assertSafeDestinationPath(repoPath, relPath, replacedFiles);

    if (!baseEntry && currEntry) {
      const buf = readFileSync(currEntry.fullPath);
      const sha256 = sha256Buffer(buf);
      const destStat = destinationStat(destPath);
      if (destStat) {
        if (destStat.isSymbolicLink() || !destStat.isFile()) {
          throw new Error(`Project folder has non-file conflict at ${relPath}; integration paused.`);
        }
        const existingSha = sha256Buffer(readFileSync(destPath));
        if (existingSha !== sha256) {
          throw new Error(`Project folder already contains different ${relPath}; integration paused.`);
        }
      }
      writes.push({ relPath, destPath, buf, sha256 });
      continue;
    }

    if (baseEntry && currEntry) {
      const buf = readFileSync(currEntry.fullPath);
      const sha256 = sha256Buffer(buf);
      if (sha256 === baseEntry.sha256) continue;
      if (!existsSync(destPath)) {
        throw new Error(`Project folder missing baseline file ${relPath}; integration paused.`);
      }
      const destStat = lstatSync(destPath);
      if (destStat.isSymbolicLink() || !destStat.isFile()) {
        throw new Error(`Project folder has non-file conflict at ${relPath}; integration paused.`);
      }
      if (sha256Buffer(readFileSync(destPath)) !== baseEntry.sha256) {
        throw new Error(`Project folder has conflicting edits in ${relPath}; integration paused.`);
      }
      writes.push({ relPath, destPath, buf, sha256 });
      continue;
    }

    if (baseEntry && !currEntry) {
      const destStat = destinationStat(destPath);
      if (destStat) {
        if (destStat.isSymbolicLink() || !destStat.isFile()) {
          throw new Error(`Project folder has non-file conflict at ${relPath}; integration paused.`);
        }
        if (sha256Buffer(readFileSync(destPath)) !== baseEntry.sha256) {
          throw new Error(`Project folder has conflicting edits in ${relPath}; integration paused.`);
        }
        deletes.push({ relPath, destPath });
      }
    }
  }

  if (writes.length === 0 && deletes.length === 0) {
    throw new Error('No implementation changes found; refusing an empty integration.');
  }

  const receipt = createHash('sha256').update('local-sync-v1\0').update(task.id).update('\0');
  for (const d of deletes) {
    assertSafeDestinationPath(repoPath, d.relPath);
    unlinkSync(d.destPath);
    receipt.update('D').update(d.relPath).update('\0');
  }
  for (const w of writes) {
    assertSafeDestinationPath(repoPath, w.relPath);
    mkdirSync(dirname(w.destPath), { recursive: true });
    const fd = openSync(w.destPath, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW);
    try { writeFileSync(fd, w.buf); } finally { closeSync(fd); }
    receipt.update('W').update(w.relPath).update('\0').update(w.sha256);
  }
  return receipt.digest('hex');
}

/** Removes an isolated local task workspace safely, guarding uncommitted changes unless `force` is set. */
export function removeLocalTaskWorkspace(options: {
  dataRoot: string;
  taskId: string;
  repoPath: string;
  worktreePath: string;
  force?: boolean;
}): void {
  const worktreesBase = join(options.dataRoot, 'worktrees');
  const worktreesRoot = existsSync(worktreesBase) ? realpathSync(worktreesBase) : resolve(worktreesBase);
  const resolvedTarget = existsSync(options.worktreePath)
    ? realpathSync(options.worktreePath)
    : resolve(options.worktreePath);
  if (!resolvedTarget.startsWith(worktreesRoot + sep)) {
    throw new DeckError('UNSAFE_WORKTREE', 'Workspace path is outside AgentDeck managed worktrees.');
  }

  const manifestFile = existsSync(options.repoPath)
    ? baselinePath(options.dataRoot, realpathSync(options.repoPath), options.taskId)
    : null;

  if (!existsSync(resolvedTarget)) {
    if (manifestFile) rmSync(manifestFile, { force: true });
    return;
  }

  if (!options.force && existsSync(options.repoPath) && manifestFile && existsSync(manifestFile)) {
    const changes = inspectLocalWorkspaceChanges({
      dataRoot: options.dataRoot,
      taskId: options.taskId,
      worktreePath: resolvedTarget,
      repoPath: options.repoPath,
    });
    if (changes.dirty) {
      throw new DeckError(
        'WORKTREE_DIRTY',
        'Local workspace has unsynced changes. Review, discard, or pass force to remove it.',
      );
    }
  }

  rmSync(resolvedTarget, { recursive: true, force: true });
  if (manifestFile) rmSync(manifestFile, { force: true });
}
