import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, isAbsolute, join, resolve, sep } from 'node:path';
import type { TaskWorktree } from '../../shared/types/workspace.ts';
import type { FileChange, TaskChanges } from '../../shared/types/commands.ts';
import { DeckError } from '../core/errors.ts';
import { privateDirectory } from '../core/profiles.ts';
import { redactSecrets } from '../server/validation.ts';

export const DANGEROUS_ROOTS = new Set(['/', '/etc', '/usr', '/System', '/bin', '/sbin', '/var', '/private/etc', '/private/var']);
const SENSITIVE_BASENAME_EXACT = new Set([
  '.env',
  '.npmrc',
  '.netrc',
  '.pypirc',
  'auth.json',
  'credentials.json',
]);
const SENSITIVE_EXTS = new Set(['.pem', '.key', '.p12', '.pfx', '.jks', '.keystore', '.sqlite', '.db']);
const MAX_DIFF_PREVIEW_CHARS = 32768;

export function isSensitivePath(relativePath: string): boolean {
  const normalized = relativePath.replaceAll('\\', '/');
  const parts = normalized.split('/').filter(Boolean);
  const name = parts.at(-1) ?? '';
  const lower = name.toLowerCase();
  if (parts.some((p) => p === '.env' || p.startsWith('.env.'))) return true;
  if (SENSITIVE_BASENAME_EXACT.has(lower)) return true;
  if (lower.startsWith('id_rsa') || lower.startsWith('id_ed25519')) return true;
  for (const ext of SENSITIVE_EXTS) {
    if (lower.endsWith(ext)) return true;
  }
  if (/^(?:.*secret.*|.*credentials.*|cookies.*|token.*)\.(json|ya?ml|txt|ini|conf|toml)$/i.test(lower)) {
    return true;
  }
  return false;
}

function runGit(cwd: string, args: string[]): string {
  return execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 4 * 1024 * 1024,
  });
}

export function validateGitRepo(inputPath: string, allowedRoots?: string[]): { repoRoot: string; defaultBranch: string } {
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

  let topLevel: string;
  try {
    topLevel = runGit(resolved, ['rev-parse', '--show-toplevel']).trim();
  } catch {
    throw new DeckError('INVALID_GIT_REPO', 'Directory is not inside a Git repository.');
  }
  const repoRoot = realpathSync(topLevel);
  if (DANGEROUS_ROOTS.has(repoRoot)) {
    throw new DeckError('REPO_PATH_REJECTED', 'System directories cannot be added as repositories.');
  }

  if (allowedRoots && allowedRoots.length > 0) {
    const permitted = allowedRoots
      .filter((r) => r && existsSync(r))
      .map((r) => realpathSync(r));
    const insideAllowed = permitted.some((root) => repoRoot === root || repoRoot.startsWith(root === '/' ? '/' : root + sep));
    if (!insideAllowed) {
      throw new DeckError('REPO_PATH_REJECTED', 'Repository path is outside allowed directories.');
    }
  }

  let defaultBranch = 'HEAD';
  try {
    const branch = runGit(repoRoot, ['symbolic-ref', '--short', 'HEAD']).trim();
    if (branch) defaultBranch = branch;
  } catch {
    // Detached HEAD or unborn branch falls back to HEAD.
  }

  return { repoRoot, defaultBranch };
}

export function repoWorktreeSlug(repoPath: string): string {
  const base = basename(repoPath).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '') || 'repo';
  const hash = createHash('sha256').update(repoPath).digest('hex').slice(0, 8);
  return `${base.slice(0, 24)}-${hash}`;
}

function parseWorktreeList(repoPath: string): Set<string> {
  const out = runGit(repoPath, ['worktree', 'list', '--porcelain']);
  const paths = new Set<string>();
  for (const line of out.split(/\r?\n/)) {
    if (line.startsWith('worktree ')) {
      const rawPath = line.slice('worktree '.length).trim();
      try {
        paths.add(realpathSync(rawPath));
      } catch {
        paths.add(resolve(rawPath));
      }
    }
  }
  return paths;
}

export function createTaskWorktree(options: { dataRoot: string; repoPath: string; taskId: string }): TaskWorktree {
  if (!/^[A-Za-z0-9-]+$/.test(options.taskId)) {
    throw new DeckError('INVALID_COMMAND', 'Invalid task ID for worktree.');
  }
  const repoPath = realpathSync(options.repoPath);
  try {
    runGit(repoPath, ['rev-parse', '--verify', 'HEAD']);
  } catch {
    throw new DeckError('GIT_NO_COMMITS', 'Repository needs at least one commit before creating a worktree.');
  }

  const worktreesBase = privateDirectory(join(options.dataRoot, 'worktrees'));
  const repoDir = privateDirectory(join(worktreesBase, repoWorktreeSlug(repoPath)));
  const targetPath = join(repoDir, options.taskId.toLowerCase());
  const branch = `agentdeck/${options.taskId.toLowerCase()}`;

  const registered = parseWorktreeList(repoPath);
  if (existsSync(targetPath)) {
    const realTarget = realpathSync(targetPath);
    if (registered.has(realTarget)) {
      return {
        path: realTarget,
        branch,
        repoPath,
        createdAt: new Date().toISOString(),
      };
    }
    throw new DeckError('UNSAFE_WORKTREE', 'Worktree target directory already exists outside Git worktree registry.');
  }

  let branchExists = false;
  try {
    runGit(repoPath, ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`]);
    branchExists = true;
  } catch {
    branchExists = false;
  }

  if (branchExists) {
    runGit(repoPath, ['worktree', 'add', targetPath, branch]);
  } else {
    runGit(repoPath, ['worktree', 'add', '-b', branch, targetPath, 'HEAD']);
  }

  return {
    path: realpathSync(targetPath),
    branch,
    repoPath,
    createdAt: new Date().toISOString(),
  };
}

export function removeTaskWorktree(options: { dataRoot: string; repoPath: string; worktreePath: string; force?: boolean }): void {
  const worktreesBase = join(options.dataRoot, 'worktrees');
  const worktreesRoot = existsSync(worktreesBase) ? realpathSync(worktreesBase) : resolve(worktreesBase);
  const resolvedTarget = existsSync(options.worktreePath) ? realpathSync(options.worktreePath) : resolve(options.worktreePath);
  if (!resolvedTarget.startsWith(worktreesRoot + sep)) {
    throw new DeckError('UNSAFE_WORKTREE', 'Worktree path is outside AgentDeck managed worktrees.');
  }

  if (!existsSync(resolvedTarget)) {
    if (existsSync(options.repoPath)) {
      runGit(realpathSync(options.repoPath), ['worktree', 'prune']);
    }
    return;
  }

  const repoPath = realpathSync(options.repoPath);

  if (!options.force) {
    const status = runGit(resolvedTarget, ['status', '--porcelain=v1']);
    if (status.trim().length > 0) {
      throw new DeckError('WORKTREE_DIRTY', 'Worktree has uncommitted changes. Commit, discard, or pass force to remove it.');
    }
  }

  runGit(repoPath, ['worktree', 'remove', ...(options.force ? ['--force'] : []), resolvedTarget]);
  runGit(repoPath, ['worktree', 'prune']);
}

function parseNumstat(raw: string): Map<string, { additions: number; deletions: number }> {
  const map = new Map<string, { additions: number; deletions: number }>();
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parts = line.split('\t');
    if (parts.length < 3) continue;
    const add = parts[0] === '-' ? 0 : Number.parseInt(parts[0], 10) || 0;
    const del = parts[1] === '-' ? 0 : Number.parseInt(parts[1], 10) || 0;
    const filePath = parts.slice(2).join('\t');
    const prev = map.get(filePath) ?? { additions: 0, deletions: 0 };
    map.set(filePath, { additions: prev.additions + add, deletions: prev.deletions + del });
  }
  return map;
}

function mapGitStatus(xy: string): FileChange['status'] {
  if (xy === '??') return 'untracked';
  if (xy.includes('R')) return 'renamed';
  if (xy.includes('D')) return 'deleted';
  if (xy.includes('A')) return 'added';
  return 'modified';
}

export function inspectWorktreeChanges(options: { taskId: string; worktreePath: string; repoPath: string; baseBranch?: string }): TaskChanges {
  if (!existsSync(options.worktreePath)) {
    throw new DeckError('WORKTREE_NOT_FOUND', 'Task worktree directory does not exist on disk.');
  }
  const worktreePath = realpathSync(options.worktreePath);
  const repoPath = realpathSync(options.repoPath);

  const statusOut = runGit(worktreePath, ['status', '--porcelain=v1', '-uall']);
  const unstagedStats = parseNumstat(runGit(worktreePath, ['diff', '--numstat']));
  const stagedStats = parseNumstat(runGit(worktreePath, ['diff', '--cached', '--numstat']));

  const files: FileChange[] = [];
  for (const line of statusOut.split(/\r?\n/)) {
    if (!line || line.length < 4) continue;
    const xy = line.slice(0, 2);
    let filePath = line.slice(3);
    if (xy.includes('R') && filePath.includes(' -> ')) {
      filePath = filePath.split(' -> ').at(-1)!;
    }
    const sensitive = isSensitivePath(filePath);
    const u = unstagedStats.get(filePath);
    const s = stagedStats.get(filePath);
    files.push({
      path: filePath,
      status: mapGitStatus(xy),
      staged: xy[0] !== ' ' && xy[0] !== '?',
      additions: (u?.additions ?? 0) + (s?.additions ?? 0),
      deletions: (u?.deletions ?? 0) + (s?.deletions ?? 0),
      ...(sensitive ? { excluded: true } : {}),
    });
  }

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

  for (const file of files) {
    if (file.excluded || truncated) continue;
    if (file.status === 'untracked') {
      try {
        const full = join(worktreePath, file.path);
        const stat = lstatSync(full);
        if (!stat.isSymbolicLink() && stat.isFile() && stat.size <= 16384) {
          const buf = readFileSync(full);
          if (!buf.includes(0)) {
            appendDiff(`--- /dev/null\n+++ b/${file.path}\n${buf.toString('utf8').split(/\r?\n/).map((l) => `+${l}`).join('\n')}\n`);
          }
        }
      } catch {
        // Ignore unreadable untracked file preview.
      }
      continue;
    }
    try {
      const stagedDiff = runGit(worktreePath, ['diff', '--cached', '--', file.path]);
      appendDiff(stagedDiff);
      const unstagedDiff = runGit(worktreePath, ['diff', '--', file.path]);
      appendDiff(unstagedDiff);
    } catch {
      // Ignore per-file diff errors.
    }
  }

  let branch = 'HEAD';
  try {
    branch = runGit(worktreePath, ['rev-parse', '--abbrev-ref', 'HEAD']).trim() || 'HEAD';
  } catch {}

  let commitsAhead = 0;
  if (options.baseBranch && options.baseBranch !== 'HEAD') {
    try {
      commitsAhead = Number.parseInt(runGit(worktreePath, ['rev-list', '--count', `${options.baseBranch}..HEAD`]).trim(), 10) || 0;
    } catch {
      commitsAhead = 0;
    }
  }

  return {
    taskId: options.taskId,
    mode: 'git-worktree',
    merged: false,
    branch,
    worktreePath,
    repoPath,
    commitsAhead,
    dirty: files.length > 0,
    files,
    diffPreview: diffPreview.trimEnd(),
    truncated,
    inspectedAt: new Date().toISOString(),
  };
}
