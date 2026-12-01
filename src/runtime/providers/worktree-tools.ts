import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { isSensitivePath } from '../../fs/git.ts';
import { redactSecrets } from '../../server/validation.ts';

const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', '.next', '.agentdeck', 'coverage']);
const MAX_LIST_FILES = 200;
const MAX_READ_BYTES = 32 * 1024;
const MAX_WRITE_BYTES = 256 * 1024;
const MAX_CMD_OUTPUT = 16 * 1024;
const CMD_TIMEOUT_MS = 30_000;

export const OPENAI_CODING_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'list_files',
      description: 'List files inside the task working directory (skips .git and node_modules).',
      parameters: {
        type: 'object',
        properties: {
          dir: { type: 'string', description: 'Optional relative subdirectory (default ".")' },
          max_depth: { type: 'integer', description: 'Maximum directory depth (default 4)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: 'Read a UTF-8 file inside the task working directory.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative path inside the working directory' },
          start_line: { type: 'integer', description: 'Optional 1-based start line' },
          end_line: { type: 'integer', description: 'Optional 1-based end line' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description: 'Create or overwrite a file inside the task working directory.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative path inside the working directory' },
          content: { type: 'string', description: 'Full file content' },
        },
        required: ['path', 'content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'edit_file',
      description: 'Replace an exact text match inside a file in the task working directory.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative path inside the working directory' },
          old_text: { type: 'string', description: 'Exact existing text to replace' },
          new_text: { type: 'string', description: 'Replacement text' },
        },
        required: ['path', 'old_text', 'new_text'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_command',
      description: 'Run a shell command (e.g., tests, lint, build) inside the task working directory.',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'Shell command to run' },
        },
        required: ['command'],
      },
    },
  },
];

export const ANTHROPIC_CODING_TOOLS = OPENAI_CODING_TOOLS.map((t) => ({
  name: t.function.name,
  description: t.function.description,
  input_schema: t.function.parameters,
}));

function isSensitiveRelPath(relPath: string): boolean {
  const parts = relPath.split(/[\\/]/).filter(Boolean);
  if (parts.includes('.git')) return true;
  return isSensitivePath(relPath);
}

/**
 * Resolves a relative path strictly inside `cwd`, rejecting absolute paths,
 * `..` escapes, symlinks pointing outside `cwd`, and sensitive files.
 */
export function resolveSafeWorktreePath(cwd: string, rawPath: string): string {
  if (!rawPath || typeof rawPath !== 'string' || rawPath.includes('\0')) {
    throw new Error('Invalid file path.');
  }
  const trimmed = rawPath.trim();
  if (isAbsolute(trimmed)) {
    throw new Error('Absolute paths are not allowed; use a path relative to the working directory.');
  }
  const rootReal = realpathSync(cwd);
  const resolved = resolve(rootReal, trimmed);
  const rel = relative(rootReal, resolved);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    if (resolved !== rootReal) {
      throw new Error(`Path escapes working directory: ${rawPath}`);
    }
  }
  if (rel && isSensitiveRelPath(rel)) {
    throw new Error(`Access to sensitive file is blocked: ${rel}`);
  }
  if (existsSync(resolved)) {
    const targetReal = realpathSync(resolved);
    if (targetReal !== rootReal && !targetReal.startsWith(rootReal + sep)) {
      throw new Error(`Symlink escapes working directory: ${rawPath}`);
    }
    const realRel = relative(rootReal, targetReal);
    if (realRel && isSensitiveRelPath(realRel)) {
      throw new Error(`Access to sensitive file is blocked: ${realRel}`);
    }
    return targetReal;
  }
  // Walk up to nearest existing ancestor and confirm it stays inside rootReal
  let ancestor = dirname(resolved);
  while (!existsSync(ancestor) && ancestor !== rootReal && ancestor !== dirname(ancestor)) {
    ancestor = dirname(ancestor);
  }
  if (existsSync(ancestor)) {
    const ancestorReal = realpathSync(ancestor);
    if (ancestorReal !== rootReal && !ancestorReal.startsWith(rootReal + sep)) {
      throw new Error(`Path escapes working directory: ${rawPath}`);
    }
    const tail = relative(ancestor, resolved);
    const mapped = tail ? resolve(ancestorReal, tail) : ancestorReal;
    const mappedRel = relative(rootReal, mapped);
    if (mappedRel && isSensitiveRelPath(mappedRel)) {
      throw new Error(`Access to sensitive file is blocked: ${mappedRel}`);
    }
    return mapped;
  }
  return resolved;
}

function listFilesInDir(cwd: string, rawDir: string, maxDepth: number): string {
  const rootReal = realpathSync(cwd);
  const startDir = rawDir === '.' ? rootReal : resolveSafeWorktreePath(rootReal, rawDir);
  if (!existsSync(startDir)) return 'Directory does not exist.';
  const files: string[] = [];

  const walk = (dir: string, depth: number) => {
    if (depth > maxDepth || files.length >= MAX_LIST_FILES) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    } catch {
      return;
    }
    for (const entry of entries) {
      if (files.length >= MAX_LIST_FILES) break;
      if (entry.isSymbolicLink()) continue;
      if (SKIP_DIRS.has(entry.name)) continue;
      const full = join(dir, entry.name);
      const rel = relative(rootReal, full).replace(/\\/g, '/');
      if (isSensitiveRelPath(rel)) continue;
      if (entry.isDirectory()) {
        walk(full, depth + 1);
      } else if (entry.isFile()) {
        files.push(rel);
      }
    }
  };

  walk(startDir, 0);
  if (files.length === 0) return '(no files found)';
  const truncated = files.length >= MAX_LIST_FILES ? `\n…(truncated at ${MAX_LIST_FILES} files)` : '';
  return files.join('\n') + truncated;
}

function runShellCommand(cwd: string, command: string): Promise<string> {
  if (!command || typeof command !== 'string' || command.includes('\0')) {
    return Promise.resolve('Error: invalid command.');
  }
  return new Promise((resolveCmd) => {
    const child = spawn('/bin/sh', ['-c', command], {
      cwd,
      detached: true,
      env: {
        PATH: process.env.PATH ?? '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin',
        HOME: cwd,
        LANG: 'en_US.UTF-8',
        LC_ALL: 'en_US.UTF-8',
        TMPDIR: process.env.TMPDIR ?? '/tmp',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    let settled = false;
    const append = (chunk: string) => {
      if (output.length < MAX_CMD_OUTPUT) {
        output += chunk.slice(0, MAX_CMD_OUTPUT - output.length);
      }
    };
    const killGroup = (signal: NodeJS.Signals) => {
      if (child.pid) {
        try {
          process.kill(-child.pid, signal);
          return;
        } catch {}
      }
      try { child.kill(signal); } catch {}
    };
    const timer = setTimeout(() => {
      killGroup('SIGTERM');
      const killTimer = setTimeout(() => killGroup('SIGKILL'), 1500);
      killTimer.unref();
      if (!settled) {
        settled = true;
        resolveCmd(`Command timed out after ${CMD_TIMEOUT_MS / 1000}s.\n${redactSecrets(output)}`);
      }
    }, CMD_TIMEOUT_MS);
    timer.unref();
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', append);
    child.stderr.on('data', append);
    child.on('error', (err) => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        resolveCmd(`Command error: ${redactSecrets(err.message)}`);
      }
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        const clean = redactSecrets(output).trim();
        resolveCmd(`Exit code: ${code ?? 'unknown'}${clean ? `\n${clean}` : ''}`);
      }
    });
  });
}

/** Executes a single sandboxed worktree tool call and returns a string tool result. */
export async function executeWorktreeTool(
  cwd: string,
  name: string,
  rawArgs: unknown,
): Promise<string> {
  const args = (rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs)
    ? rawArgs
    : {}) as Record<string, unknown>;

  try {
    switch (name) {
      case 'list_files': {
        const dir = typeof args.dir === 'string' && args.dir.trim() ? args.dir.trim() : '.';
        const depth =
          typeof args.max_depth === 'number' && Number.isInteger(args.max_depth) && args.max_depth > 0
            ? Math.min(args.max_depth, 8)
            : 4;
        return listFilesInDir(cwd, dir, depth);
      }
      case 'read_file': {
        const target = resolveSafeWorktreePath(cwd, String(args.path ?? ''));
        if (!existsSync(target)) return `Error: file not found: ${String(args.path ?? '')}`;
        const raw = readFileSync(target, 'utf8');
        const lines = raw.split('\n');
        const start = typeof args.start_line === 'number' && args.start_line > 0 ? Math.floor(args.start_line) : 1;
        const end =
          typeof args.end_line === 'number' && args.end_line >= start
            ? Math.floor(args.end_line)
            : lines.length;
        const slice = redactSecrets(lines.slice(start - 1, end).join('\n'));
        if (slice.length > MAX_READ_BYTES) {
          return `${slice.slice(0, MAX_READ_BYTES)}\n…(truncated at 32 KiB)`;
        }
        return slice;
      }
      case 'write_file': {
        const target = resolveSafeWorktreePath(cwd, String(args.path ?? ''));
        const content = typeof args.content === 'string' ? args.content : '';
        if (Buffer.byteLength(content, 'utf8') > MAX_WRITE_BYTES) {
          return 'Error: file content exceeds 256 KiB limit.';
        }
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, content, 'utf8');
        return `Wrote ${String(args.path ?? '')} (${Buffer.byteLength(content, 'utf8')} bytes).`;
      }
      case 'edit_file': {
        const target = resolveSafeWorktreePath(cwd, String(args.path ?? ''));
        if (!existsSync(target)) return `Error: file not found: ${String(args.path ?? '')}`;
        const oldText = typeof args.old_text === 'string' ? args.old_text : '';
        const newText = typeof args.new_text === 'string' ? args.new_text : '';
        if (!oldText) return 'Error: old_text must be non-empty.';
        const current = readFileSync(target, 'utf8');
        const idx = current.indexOf(oldText);
        if (idx === -1) return `Error: old_text was not found in ${String(args.path ?? '')}.`;
        const updated = current.slice(0, idx) + newText + current.slice(idx + oldText.length);
        if (Buffer.byteLength(updated, 'utf8') > MAX_WRITE_BYTES) {
          return 'Error: resulting file exceeds 256 KiB limit.';
        }
        writeFileSync(target, updated, 'utf8');
        return `Updated ${String(args.path ?? '')}.`;
      }
      case 'run_command': {
        return await runShellCommand(cwd, String(args.command ?? ''));
      }
      default:
        return `Error: unknown tool "${name}".`;
    }
  } catch (error) {
    return `Error: ${redactSecrets(error instanceof Error ? error.message : String(error))}`;
  }
}
