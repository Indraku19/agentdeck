import { spawnSync } from 'node:child_process';
import { accessSync, constants } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

export function executable(name: string, path?: string): string | null {
  const useFallback = path === undefined;
  const searchPath = path ?? process.env.PATH ?? '';
  for (const dir of searchPath.split(':').filter(Boolean)) {
    const candidate = resolve(dir, name);
    try { accessSync(candidate, constants.X_OK); return candidate; } catch { /* next */ }
  }
  if (useFallback && (name === 'agy' || name === 'claude' || name === 'codex')) {
    const fallbacks = [
      join(homedir(), '.local', 'bin', name),
      `/opt/homebrew/bin/${name}`,
      `/usr/local/bin/${name}`,
    ];
    for (const candidate of fallbacks) {
      try { accessSync(candidate, constants.X_OK); return candidate; } catch { /* next */ }
    }
  }
  if (name === 'cmux') {
    const candidate = '/Applications/cmux.app/Contents/Resources/bin/cmux';
    try { accessSync(candidate, constants.X_OK); return candidate; } catch { /* unavailable */ }
  }
  return null;
}

export function doctor() {
  const agy = executable('agy');
  const claude = executable('claude');
  const codex = executable('codex');
  const cmux = executable('cmux');
  const version = agy ? spawnSync(agy, ['--version'], { encoding: 'utf8', timeout: 5000 }) : null;
  const help = agy ? spawnSync(agy, ['--help'], { encoding: 'utf8', timeout: 5000 }) : null;
  const helpText = help?.status === 0 ? `${help.stdout ?? ''}\n${help.stderr ?? ''}` : '';
  const claudeVersion = claude ? spawnSync(claude, ['--version'], { encoding: 'utf8', timeout: 5000 }) : null;
  const codexVersion = codex ? spawnSync(codex, ['--version'], { encoding: 'utf8', timeout: 5000 }) : null;
  const cmuxVersion = cmux ? spawnSync(cmux, ['--version'], { encoding: 'utf8', timeout: 5000 }) : null;
  const cmuxPing = cmux ? spawnSync(cmux, ['ping'], { encoding: 'utf8', timeout: 5000 }) : null;
  const cleanVersion = (value?: string) => value?.trim().match(/(\d+\.\d+\.\d+(?:[-+][\w.]+)?)/)?.[1] ?? null;
  return {
    platform: process.platform, arch: process.arch, node: process.version,
    agy: { path: agy, version: cleanVersion(version?.stdout), printSupported: /--print\s/.test(helpText), acpSupported: /\bacp\s/.test(helpText) },
    claude: {
      path: claude,
      available: Boolean(claude),
      version: claudeVersion?.status === 0 ? cleanVersion(claudeVersion.stdout) : null,
    },
    codex: {
      path: codex,
      available: Boolean(codex),
      version: codexVersion?.status === 0 ? cleanVersion(codexVersion.stdout) : null,
    },
    cmux: {
      path: cmux, available: cmuxVersion?.status === 0,
      version: cmuxVersion?.stdout?.trim().match(/^cmux ([\d.]+)/)?.[1] ?? null,
      socketReachable: cmuxPing?.status === 0,
      restrictedToCmuxChildren: /only processes started inside cmux/i.test(cmuxPing?.stderr ?? ''),
    },
    twoAccountAuthentication: 'UNVERIFIED',
    blockers: [
      ...(process.platform !== 'darwin' || process.arch !== 'arm64' ? ['Target macOS ARM64 not present'] : []),
      ...(!agy ? ['agy not found'] : []), ...(!cmux ? ['cmux not found'] : []),
      ...(cmux && cmuxPing?.status !== 0 ? ['cmux socket unavailable to this process; use an authorized cmux terminal, do not weaken socket access'] : []),
      'Two distinct identities, parallel execution, refresh and restart have not been verified',
    ],
  };
}
