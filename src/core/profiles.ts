import { chmodSync, lstatSync, mkdirSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

export type ProfileId = string;
export const profileIds: ProfileId[] = ['account-a', 'account-b'];

export function profilePaths(root: string, id: ProfileId) {
  if (!/^[a-z][a-z0-9-]{0,31}$/.test(id)) throw new Error('Invalid profile ID');
  const home = join(resolve(root), 'profiles', id);
  return {
    id,
    home,
    gemini: join(home, '.gemini'),
    claude: join(home, '.claude'),
    codex: join(home, '.codex'),
    config: join(home, '.config'),
    cache: join(home, '.cache'),
    workspace: join(resolve(root), 'workspaces', id),
  };
}

// Refuse symlinks at every existing component before creating/chmodding private data.
export function privateDirectory(path: string) {
  const target = resolve(path);
  let current = '/';
  for (const part of target.split('/').filter(Boolean)) {
    current = join(current, part);
    try {
      const stat = lstatSync(current);
      if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('Unsafe data directory');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      mkdirSync(current, { mode: 0o700 });
    }
  }
  chmodSync(target, 0o700);
  return realpathSync(target);
}

export function prepare(root: string) {
  return profileIds.map(id => prepareProfile(root, id));
}

export function prepareProfile(root: string, id: ProfileId) {
  const paths = profilePaths(root, id);
  privateDirectory(root);
  for (const parent of ['profiles', 'workspaces']) privateDirectory(join(root, parent));
  for (const path of [paths.home, paths.gemini, paths.claude, paths.codex, paths.config, paths.cache, paths.workspace]) privateDirectory(path);
  return paths;
}

// HOME changes filesystem discovery only. It is NOT a macOS Keychain sandbox.
// Do not inherit LS addresses, credentials, API keys, hooks, proxies, or NODE_OPTIONS.
export function candidateEnvironment(root: string, id: ProfileId, parent: NodeJS.ProcessEnv) {
  const p = profilePaths(root, id);
  const hostHome = parent.HOME || homedir();
  return {
    PATH: `${p.home}/.local/bin:${hostHome}/.local/bin:/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin`,
    TERM: parent.TERM ?? 'xterm-256color',
    LANG: 'en_US.UTF-8',
    HOME: p.home,
    GEMINI_HOME: p.gemini,
    CLAUDE_CONFIG_DIR: p.claude,
    CODEX_HOME: p.codex,
    XDG_CONFIG_HOME: p.config,
    XDG_CACHE_HOME: p.cache,
    AGY_CLI_DISABLE_AUTO_UPDATE: 'true',
    DISABLE_AUTOUPDATER: '1',
  };
}
