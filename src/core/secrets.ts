import { chmodSync, existsSync, lstatSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DeckError } from './errors.ts';
import { privateDirectory } from './profiles.ts';

const ACCOUNT_ID_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;

function assertAccountId(accountId: string): void {
  if (!ACCOUNT_ID_RE.test(accountId)) {
    throw new DeckError('INVALID_COMMAND', 'Invalid account ID.');
  }
}

function secretFilePath(dataRoot: string, accountId: string): string {
  assertAccountId(accountId);
  const secretsDir = privateDirectory(join(dataRoot, 'secrets'));
  return join(secretsDir, `${accountId}.json`);
}

function assertNotSymlinkFile(path: string): void {
  try {
    const stat = lstatSync(path);
    if (stat.isSymbolicLink() || !stat.isFile()) {
      throw new DeckError('UNSAFE_DB', 'Unsafe account secret path.');
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
}

export function formatApiKeyHint(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (trimmed.length <= 8) {
    return `••••${trimmed.slice(-2)}`;
  }
  return `${trimmed.slice(0, 4)}…${trimmed.slice(-4)}`;
}

/**
 * Stores an account's API key outside workspace.db inside a private 0700/0600 file
 * and returns a non-secret masked hint for UI display.
 */
export function saveAccountApiKey(dataRoot: string, accountId: string, apiKey: string): string {
  const trimmed = apiKey.trim();
  if (!trimmed || trimmed.length > 512 || /[\0\r\n]/.test(trimmed)) {
    throw new DeckError('INVALID_COMMAND', 'Invalid API key.');
  }
  const target = secretFilePath(dataRoot, accountId);
  assertNotSymlinkFile(target);
  const tmp = `${target}.${randomUUID()}.tmp`;
  writeFileSync(
    tmp,
    JSON.stringify({ apiKey: trimmed, updatedAt: new Date().toISOString() }),
    { encoding: 'utf8', mode: 0o600 },
  );
  chmodSync(tmp, 0o600);
  renameSync(tmp, target);
  chmodSync(target, 0o600);
  return formatApiKeyHint(trimmed);
}

/** Reads an account's stored API key from private disk storage, or null if unset. */
export function readAccountApiKey(dataRoot: string, accountId: string): string | null {
  assertAccountId(accountId);
  const secretsDir = join(dataRoot, 'secrets');
  if (!existsSync(secretsDir)) return null;
  const target = join(secretsDir, `${accountId}.json`);
  if (!existsSync(target)) return null;
  assertNotSymlinkFile(target);
  try {
    const parsed = JSON.parse(readFileSync(target, 'utf8')) as { apiKey?: unknown };
    return typeof parsed.apiKey === 'string' && parsed.apiKey.trim() ? parsed.apiKey.trim() : null;
  } catch {
    return null;
  }
}

/** Deletes an account's stored API key file if it exists. */
export function deleteAccountApiKey(dataRoot: string, accountId: string): void {
  assertAccountId(accountId);
  const target = join(dataRoot, 'secrets', `${accountId}.json`);
  if (!existsSync(target)) return;
  assertNotSymlinkFile(target);
  rmSync(target, { force: true });
}
