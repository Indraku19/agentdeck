import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { join, sep } from 'node:path';
import type { Project } from '../../shared/types/workspace.ts';
import type { IndexedRepoSummary, ProjectIndexReport } from '../../shared/types/commands.ts';
import { DeckError } from '../core/errors.ts';
import { isSensitivePath } from './git.ts';
import { redactSecrets } from '../server/validation.ts';

const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  '.next',
  'target',
  'vendor',
  '.venv',
  'venv',
  '__pycache__',
  '.agentdeck',
  '.research',
  '.cache',
  'coverage',
]);
const PRIORITY_EXCERPTS = [
  'README.md',
  'AGENTS.md',
  'CLAUDE.md',
  'CONTRIBUTING.md',
  'docs/architecture.md',
  'package.json',
  'Cargo.toml',
  'pyproject.toml',
  'go.mod',
];
const MAX_DEPTH = 5;
const MAX_SCANNED_ENTRIES = 2000;
const MAX_LISTED_FILES = 40;
const MAX_SINGLE_FILE_BYTES = 65536;
const MAX_TOTAL_EXCERPT_CHARS = 16384;

function runGitSafe(cwd: string, args: string[]): string | null {
  try {
    return execFileSync('git', ['-C', cwd, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  } catch {
    return null;
  }
}

function readSafeExcerpt(repoRoot: string, relPath: string): string | null {
  if (isSensitivePath(relPath)) return null;
  const full = join(repoRoot, relPath);
  if (!existsSync(full)) return null;
  let stat;
  try {
    stat = lstatSync(full);
  } catch {
    return null;
  }
  if (stat.isSymbolicLink() || !stat.isFile() || stat.size > MAX_SINGLE_FILE_BYTES) return null;
  const realFull = realpathSync(full);
  if (!realFull.startsWith(repoRoot + sep)) return null;
  const buf = readFileSync(realFull);
  if (buf.includes(0)) return null;
  const raw = buf.toString('utf8');
  if (relPath === 'package.json') {
    try {
      const pkg = JSON.parse(raw) as Record<string, unknown>;
      const safePkg = {
        name: typeof pkg.name === 'string' ? pkg.name : undefined,
        engines: pkg.engines,
        scripts: pkg.scripts && typeof pkg.scripts === 'object' ? Object.keys(pkg.scripts as Record<string, unknown>) : [],
        dependencies: pkg.dependencies && typeof pkg.dependencies === 'object' ? Object.keys(pkg.dependencies as Record<string, unknown>) : [],
        devDependencies: pkg.devDependencies && typeof pkg.devDependencies === 'object' ? Object.keys(pkg.devDependencies as Record<string, unknown>) : [],
      };
      return redactSecrets(JSON.stringify(safePkg, null, 2));
    } catch {
      return null;
    }
  }
  return redactSecrets(raw);
}

export function indexRepository(repoName: string, rawRepoPath: string): IndexedRepoSummary {
  if (!existsSync(rawRepoPath)) {
    throw new DeckError('INVALID_GIT_REPO', 'Linked repository directory does not exist.');
  }
  const repoPath = realpathSync(rawRepoPath);
  const branch = runGitSafe(repoPath, ['symbolic-ref', '--short', 'HEAD']) ?? 'HEAD';
  const headSha = runGitSafe(repoPath, ['rev-parse', '--short', 'HEAD']);

  const files: string[] = [];
  let scanned = 0;
  let skippedSensitiveCount = 0;
  let truncated = false;

  const walk = (dir: string, relPrefix: string, depth: number) => {
    if (depth > MAX_DEPTH || scanned >= MAX_SCANNED_ENTRIES) {
      truncated = true;
      return;
    }
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    } catch {
      return;
    }
    for (const entry of entries) {
      if (scanned >= MAX_SCANNED_ENTRIES) {
        truncated = true;
        return;
      }
      scanned++;
      const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      const full = join(dir, entry.name);
      let stat;
      try {
        stat = lstatSync(full);
      } catch {
        continue;
      }
      if (stat.isSymbolicLink()) {
        skippedSensitiveCount++;
        continue;
      }
      if (stat.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name)) continue;
        walk(full, rel, depth + 1);
        continue;
      }
      if (!stat.isFile()) continue;
      if (isSensitivePath(rel)) {
        skippedSensitiveCount++;
        continue;
      }
      if (files.length < MAX_LISTED_FILES) {
        files.push(rel);
      } else {
        truncated = true;
      }
    }
  };

  walk(repoPath, '', 0);

  const excerpts: { path: string; content: string }[] = [];
  let totalChars = 0;
  for (const candidate of PRIORITY_EXCERPTS) {
    if (totalChars >= MAX_TOTAL_EXCERPT_CHARS) {
      truncated = true;
      break;
    }
    const content = readSafeExcerpt(repoPath, candidate);
    if (!content) continue;
    const remaining = MAX_TOTAL_EXCERPT_CHARS - totalChars;
    if (content.length > remaining) {
      excerpts.push({ path: candidate, content: content.slice(0, remaining) });
      totalChars = MAX_TOTAL_EXCERPT_CHARS;
      truncated = true;
      break;
    }
    excerpts.push({ path: candidate, content });
    totalChars += content.length;
  }

  return {
    repo: repoName,
    repoPath,
    branch,
    headSha,
    files,
    excerpts,
    skippedSensitiveCount,
    truncated,
  };
}

export function indexProjectRepositories(project: Project): ProjectIndexReport {
  const linked = project.repositories.filter((r): r is { name: string; path: string; defaultBranch?: string } => typeof r.path === 'string' && r.path.length > 0);
  const indexedAt = new Date().toISOString();
  if (linked.length === 0) {
    return {
      projectId: project.id,
      sourceStatus: 'sample-fixture',
      repositories: [],
      indexedAt,
    };
  }
  return {
    projectId: project.id,
    sourceStatus: 'indexed-repository',
    repositories: linked.map((r) => indexRepository(r.name, r.path)),
    indexedAt,
  };
}
