import { spawn } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { FolderPickResult } from '../../shared/types/commands.ts';
import { DeckError } from '../core/errors.ts';
import { validateGitRepo } from './git.ts';
import { validateLocalDirectory } from './local-workspace.ts';

const FINDER_PICKER_TIMEOUT_MS = 120_000;
const FINDER_APPLESCRIPT = [
  'on run argv',
  '  if (count of argv) > 0 then',
  '    set startDir to POSIX file (item 1 of argv)',
  '    return POSIX path of (choose folder with prompt "Select a local project or Git repository folder" default location startDir)',
  '  else',
  '    return POSIX path of (choose folder with prompt "Select a local project or Git repository folder")',
  '  end if',
  'end run',
].join('\n');

function sanitizeRepoAlias(folderName: string): string {
  const cleaned = folderName.trim().replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
  return cleaned || 'app';
}

function toProjectTitle(folderName: string): string {
  const words = folderName
    .trim()
    .split(/[-_.\s]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1));
  return (words.join(' ') || folderName.trim() || 'New Project').slice(0, 80);
}

function detectSuggestedCheckCommand(repoRoot: string): string | null {
  const pkgPath = join(repoRoot, 'package.json');
  if (!existsSync(pkgPath)) return null;
  try {
    const raw = JSON.parse(readFileSync(pkgPath, 'utf8')) as {
      scripts?: Record<string, unknown>;
    };
    const testScript = typeof raw.scripts?.test === 'string' ? raw.scripts.test.trim() : '';
    if (testScript && !/no test specified/i.test(testScript)) {
      return 'npm test';
    }
  } catch {
    // Ignore malformed package.json.
  }
  return null;
}

/** Inspects a selected local directory and validates whether it is a Git repository. */
export function inspectPickedFolder(
  rawPath: string,
  allowedRepoRoots?: string[],
): Exclude<FolderPickResult, { cancelled: true }> {
  const trimmed = rawPath.trim();
  const normalized = trimmed.length > 1 ? trimmed.replace(/\/+$/, '') : trimmed;
  const folderName = basename(normalized) || 'app';
  const suggestedName = sanitizeRepoAlias(folderName);
  const suggestedProjectName = toProjectTitle(folderName);

  try {
    const { repoRoot, defaultBranch } = validateGitRepo(normalized, allowedRepoRoots);
    return {
      cancelled: false,
      path: repoRoot,
      suggestedName,
      suggestedProjectName,
      isGitRepo: true,
      isValidDirectory: true,
      defaultBranch,
      suggestedCheckCommand: detectSuggestedCheckCommand(repoRoot),
    };
  } catch (err) {
    if (
      err instanceof DeckError &&
      err.code === 'INVALID_GIT_REPO' &&
      err.message === 'Directory is not inside a Git repository.'
    ) {
      try {
        const { repoRoot } = validateLocalDirectory(normalized, allowedRepoRoots);
        return {
          cancelled: false,
          path: repoRoot,
          suggestedName,
          suggestedProjectName,
          isGitRepo: false,
          isValidDirectory: true,
          suggestedCheckCommand: detectSuggestedCheckCommand(repoRoot),
          warning: 'No Git repository detected. AgentDeck will run tasks in isolated local workspaces, or enable Initialize Git.',
        };
      } catch (localErr) {
        return {
          cancelled: false,
          path: normalized,
          suggestedName,
          suggestedProjectName,
          isGitRepo: false,
          isValidDirectory: false,
          suggestedCheckCommand: null,
          warning:
            localErr instanceof DeckError
              ? localErr.message
              : 'Selected folder could not be validated.',
        };
      }
    }
    return {
      cancelled: false,
      path: normalized,
      suggestedName,
      suggestedProjectName,
      isGitRepo: false,
      isValidDirectory: false,
      suggestedCheckCommand: null,
      warning:
        err instanceof DeckError
          ? err.message
          : 'Selected folder is not a valid Git repository.',
    };
  }
}

export type FolderPicker = (options?: {
  defaultPath?: string;
  allowedRepoRoots?: string[];
}) => Promise<FolderPickResult>;

/** Opens the native macOS Finder folder chooser via osascript and validates the chosen folder. */
export const pickFolderFromFinder: FolderPicker = async (options) => {
  if (process.platform !== 'darwin') {
    throw new DeckError(
      'UNSUPPORTED_PLATFORM',
      'Native Finder folder picker is available on macOS only.',
    );
  }

  const args = ['-e', FINDER_APPLESCRIPT];
  const candidate = options?.defaultPath?.trim();
  if (candidate) {
    try {
      if (existsSync(candidate) && statSync(candidate).isDirectory()) {
        args.push('--', candidate);
      }
    } catch {
      // Ignore inaccessible defaultPath and let Finder open default location.
    }
  }

  return new Promise<FolderPickResult>((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    let settled = false;

    const child = spawn('/usr/bin/osascript', args, {
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const timer = setTimeout(() => {
      try {
        child.kill('SIGTERM');
      } catch {
        // Ignore already exited child.
      }
      if (!settled) {
        settled = true;
        reject(new DeckError('PICKER_TIMEOUT', 'Finder folder picker timed out.'));
      }
    }, FINDER_PICKER_TIMEOUT_MS);
    timer.unref();

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      if (stdout.length < 4096) stdout += chunk;
    });

    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      if (stderr.length < 4096) stderr += chunk;
    });

    child.on('error', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new DeckError('PICKER_FAILED', 'Could not open Finder folder picker.'));
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);

      const trimmedOut = stdout.trim();
      if (code === 0 && trimmedOut) {
        resolve(inspectPickedFolder(trimmedOut, options?.allowedRepoRoots));
        return;
      }
      if (/user canceled|-128/i.test(stderr)) {
        resolve({ cancelled: true });
        return;
      }
      reject(new DeckError('PICKER_FAILED', 'Could not open Finder folder picker.'));
    });
  });
};
