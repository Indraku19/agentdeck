import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Task } from '../../shared/types/workspace.ts';
import { isSensitivePath } from '../fs/git.ts';
import { integrateLocalTaskWorkspace, localWorkspaceFingerprint } from '../fs/local-workspace.ts';
import { ACTION_FILE } from './agent-protocol.ts';

/** Integrate only reviewed files; preserve dirty repositories/folders and abort on conflicts. */
export function integrateReviewedTask(task: Task, dataRoot?: string): string {
  const wt = task.worktree;
  if (!wt) throw new Error('Automatic integration requires an isolated task workspace.');
  if (wt.kind === 'local') {
    if (!dataRoot) throw new Error('Local workspace integration requires the workspace data root.');
    return integrateLocalTaskWorkspace(dataRoot, task);
  }
  const git = (cwd: string, args: string[]) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 4 * 1024 * 1024 }).trimEnd();
  if (git(wt.path, ['branch', '--show-current']) !== wt.branch || !wt.branch.startsWith('agentdeck/')) throw new Error('Task branch changed; integration paused.');
  if (git(wt.repoPath, ['status', '--porcelain'])) throw new Error('Linked repository has local changes; integration paused.');
  const entries = git(wt.path, ['status', '--porcelain=v1', '-z', '-uall']).split('\0').filter(Boolean);
  if (entries.some(line => /^[RC]/.test(line.slice(0, 2)))) throw new Error('Renamed paths require explicit integration.');
  const files = entries.map(line => line.slice(3));
  const base = git(wt.path, ['merge-base', 'HEAD', git(wt.repoPath, ['rev-parse', 'HEAD'])]);
  const committedFiles = git(wt.path, ['diff', '--name-only', '-z', base, 'HEAD']).split('\0').filter(Boolean);
  if ([...files, ...committedFiles].some(path => path === ACTION_FILE || isSensitivePath(path) || path.includes(' -> '))) throw new Error('Review contains sensitive or renamed paths; integrate explicitly.');
  if (files.length) {
    git(wt.path, ['add', '--', ...files]);
    git(wt.path, ['-c', 'user.name=AgentDeck', '-c', 'user.email=agentdeck@localhost', 'commit', '-m', `feat: ${task.id} ${task.title}`]);
  }
  const commit = git(wt.path, ['rev-parse', 'HEAD']);
  try {
    git(wt.repoPath, ['-c', 'user.name=AgentDeck', '-c', 'user.email=agentdeck@localhost', 'merge', '--no-ff', '--no-edit', wt.branch]);
  } catch {
    try { git(wt.repoPath, ['merge', '--abort']); } catch { /* A failed precondition may not start a merge. */ }
    throw new Error('Reviewed branch could not merge cleanly; integration paused.');
  }
  return commit;
}

/** Bind independent review and recorded checks to the exact workspace content. */
export function worktreeFingerprint(task: Task): string {
  if (!task.worktree) throw new Error('Review requires a task worktree.');
  if (task.worktree.kind === 'local') {
    return localWorkspaceFingerprint(task);
  }
  const cwd = task.worktree.path;
  const git = (...args: string[]) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024 });
  const hash = createHash('sha256').update(git('rev-parse', 'HEAD')).update(git('diff', 'HEAD', '--binary'));
  const untracked = git('ls-files', '--others', '--exclude-standard', '-z').split('\0').filter(p => p && p !== ACTION_FILE).sort();
  for (const path of untracked) {
    if (isSensitivePath(path)) throw new Error('Sensitive files cannot be included in automatic review.');
    const full = join(cwd, path), stat = lstatSync(full);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 16 * 1024 * 1024) throw new Error('Unsupported file in automatic review.');
    hash.update(path).update('\0').update(readFileSync(full));
  }
  return hash.digest('hex');
}
