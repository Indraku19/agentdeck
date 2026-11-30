import { spawn } from 'node:child_process';
import type { LiveAccountQuota, ProviderQuotaBucket, ProviderQuotaGroup } from '../../../shared/types/commands.ts';
import type { AccountProvider } from '../../../shared/types/workspace.ts';
import { executable } from '../../core/doctor.ts';
import { candidateEnvironment, prepareProfile } from '../../core/profiles.ts';
import { redactSecrets } from '../../server/validation.ts';

const DEFAULT_QUOTA_TIMEOUT_MS = 15_000;
const MAX_OUTPUT_BYTES = 131_072;
const AUTH_ERROR_RE = /sign.?in|oauth|not logged|unauthenticated|login required|authenticate/i;

function normalizeResetTime(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const ms = Date.parse(raw);
  if (Number.isNaN(ms) || ms <= 0) return null;
  return new Date(ms).toISOString();
}

function clampFraction(raw: unknown): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
  return Math.max(0, Math.min(1, raw));
}

function parseTabResponseFallback(responseText: string): ProviderQuotaGroup[] | null {
  const byGroup = new Map<string, ProviderQuotaBucket[]>();
  for (const rawLine of responseText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || !line.includes('\t')) continue;
    const [groupName, bucketName, pctRaw, resetRaw] = line.split('\t').map((s) => s.trim());
    const pctMatch = /^(\d{1,3})%$/.exec(pctRaw ?? '');
    if (!groupName || !bucketName || !pctMatch) continue;
    const pct = Math.max(0, Math.min(100, Number(pctMatch[1])));
    const is5h = /5[- ]?hour|5h|five hour/i.test(bucketName);
    const isWeekly = /weekly/i.test(bucketName);
    const windowType = is5h ? '5h' : isWeekly ? 'weekly' : 'other';
    const list = byGroup.get(groupName) ?? [];
    list.push({
      id: `${groupName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${windowType}`,
      name: bucketName,
      window: windowType,
      remainingFraction: pct / 100,
      remainingPercent: pct,
      resetTime: normalizeResetTime(resetRaw),
    });
    byGroup.set(groupName, list);
  }
  if (byGroup.size === 0) return null;
  return Array.from(byGroup.entries()).map(([name, buckets]) => ({ name, buckets }));
}

/** Parses `agy -p /usage --output-format json` stdout into structured quota groups. */
export function parseAgyUsageOutput(stdout: string): ProviderQuotaGroup[] | null {
  const trimmed = stdout.trim();
  if (!trimmed) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const root = parsed as Record<string, unknown>;
  const cmd =
    root.command && typeof root.command === 'object' && !Array.isArray(root.command)
      ? (root.command as Record<string, unknown>)
      : null;
  const data =
    cmd?.data && typeof cmd.data === 'object' && !Array.isArray(cmd.data)
      ? (cmd.data as Record<string, unknown>)
      : null;
  const rawGroups = Array.isArray(data?.groups) ? data.groups : null;

  if (rawGroups && rawGroups.length > 0) {
    const groups: ProviderQuotaGroup[] = [];
    for (const item of rawGroups) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const g = item as Record<string, unknown>;
      const name = typeof g.name === 'string' && g.name.trim() ? g.name.trim() : null;
      if (!name || !Array.isArray(g.buckets)) continue;
      const buckets: ProviderQuotaBucket[] = [];
      for (const bRaw of g.buckets) {
        if (!bRaw || typeof bRaw !== 'object' || Array.isArray(bRaw)) continue;
        const b = bRaw as Record<string, unknown>;
        const fraction = clampFraction(b.remaining_fraction ?? b.remainingFraction);
        if (fraction === null) continue;
        const bName = typeof b.name === 'string' ? b.name.trim() : '';
        const windowVal =
          typeof b.window === 'string' && b.window.trim()
            ? b.window.trim()
            : /5[- ]?hour|5h|five hour/i.test(bName)
              ? '5h'
              : /weekly/i.test(bName)
                ? 'weekly'
                : 'other';
        buckets.push({
          id: typeof b.id === 'string' && b.id.trim() ? b.id.trim() : `${name}-${windowVal}`,
          name: bName || windowVal,
          window: windowVal,
          remainingFraction: fraction,
          remainingPercent: Math.round(fraction * 100),
          resetTime: normalizeResetTime(b.reset_time ?? b.resetTime),
          ...(typeof b.description === 'string' && b.description.trim()
            ? { description: b.description.trim() }
            : {}),
        });
      }
      if (buckets.length > 0) {
        groups.push({
          name,
          ...(typeof g.description === 'string' && g.description.trim()
            ? { description: g.description.trim() }
            : {}),
          buckets,
        });
      }
    }
    if (groups.length > 0) return groups;
  }

  if (typeof root.response === 'string' && root.response.trim()) {
    return parseTabResponseFallback(root.response);
  }
  return null;
}

export type QuotaFetcher = (input: {
  dataRoot: string;
  accountId: string;
  profileId: string;
  provider?: AccountProvider;
  agyPath?: string | null;
  claudePath?: string | null;
  codexPath?: string | null;
  timeoutMs?: number;
}) => Promise<LiveAccountQuota>;

function runShortStatusCheck(
  binary: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
): Promise<{ code: number | null; stdout: string; stderr: string; timedOut: boolean; error?: string }> {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    const child = spawn(binary, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    const finish = (res: { code: number | null; stdout: string; stderr: string; timedOut: boolean; error?: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutTimer);
      if (killTimer) clearTimeout(killTimer);
      resolve(res);
    };
    const timeoutTimer = setTimeout(() => {
      try { child.kill('SIGTERM'); } catch {}
      killTimer = setTimeout(() => {
        try { child.kill('SIGKILL'); } catch {}
      }, 2000);
      killTimer.unref();
      finish({ code: null, stdout, stderr, timedOut: true });
    }, timeoutMs);
    timeoutTimer.unref();
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      if (stdout.length < MAX_OUTPUT_BYTES) stdout += chunk.slice(0, MAX_OUTPUT_BYTES - stdout.length);
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      if (stderr.length < MAX_OUTPUT_BYTES) stderr += chunk.slice(0, MAX_OUTPUT_BYTES - stderr.length);
    });
    child.on('error', (err) => {
      finish({ code: null, stdout, stderr, timedOut: false, error: redactSecrets(err.message) });
    });
    child.on('close', (code) => {
      finish({ code, stdout, stderr, timedOut: false });
    });
  });
}

/** Queries live 5h & weekly quota for Antigravity, or verifies isolated CLI login status for Claude/Codex. */
export const fetchLiveAccountQuota: QuotaFetcher = async (input) => {
  const fetchedAt = new Date().toISOString();
  const provider = input.provider ?? 'antigravity';
  const timeoutMs = input.timeoutMs ?? DEFAULT_QUOTA_TIMEOUT_MS;

  if (provider === 'openai-compat' || provider === 'anthropic-compat') {
    return {
      accountId: input.accountId,
      profileId: input.profileId,
      status: 'unsupported',
      fetchedAt,
      groups: [],
      error: 'API key account; token usage is tracked locally per request.',
    };
  }

  if (provider === 'claude') {
    const claudeBinary = input.claudePath === undefined ? executable('claude') : input.claudePath;
    if (!claudeBinary) {
      return {
        accountId: input.accountId,
        profileId: input.profileId,
        status: 'error',
        fetchedAt,
        groups: [],
        error: 'Official claude CLI is not available on this machine.',
      };
    }
    const paths = prepareProfile(input.dataRoot, input.profileId);
    const env = candidateEnvironment(input.dataRoot, input.profileId, process.env);
    const res = await runShortStatusCheck(claudeBinary, ['auth', 'status', '--json'], paths.workspace, env, timeoutMs);
    const doneAt = new Date().toISOString();
    if (res.error || res.timedOut) {
      return {
        accountId: input.accountId,
        profileId: input.profileId,
        status: 'error',
        fetchedAt: doneAt,
        groups: [],
        error: res.timedOut ? 'Timed out checking Claude auth status.' : res.error,
      };
    }
    try {
      const parsed = JSON.parse(res.stdout.trim()) as { loggedIn?: unknown };
      if (parsed.loggedIn === true) {
        return {
          accountId: input.accountId,
          profileId: input.profileId,
          status: 'unsupported',
          fetchedAt: doneAt,
          groups: [],
          error: 'Claude CLI signed in. Live quota sync is not exposed by Claude CLI; usage is tracked locally.',
        };
      }
      return {
        accountId: input.accountId,
        profileId: input.profileId,
        status: 'unauthenticated',
        fetchedAt: doneAt,
        groups: [],
        error: 'Claude profile is not signed in. Run Sign in with Claude.',
      };
    } catch {
      return {
        accountId: input.accountId,
        profileId: input.profileId,
        status: 'error',
        fetchedAt: doneAt,
        groups: [],
        error: redactSecrets(`${res.stderr}\n${res.stdout}`.trim()).slice(0, 200) || 'Unable to parse Claude auth status.',
      };
    }
  }

  if (provider === 'codex') {
    const codexBinary = input.codexPath === undefined ? executable('codex') : input.codexPath;
    if (!codexBinary) {
      return {
        accountId: input.accountId,
        profileId: input.profileId,
        status: 'error',
        fetchedAt,
        groups: [],
        error: 'Official codex CLI is not available on this machine.',
      };
    }
    const paths = prepareProfile(input.dataRoot, input.profileId);
    const env = candidateEnvironment(input.dataRoot, input.profileId, process.env);
    const res = await runShortStatusCheck(codexBinary, ['login', 'status'], paths.workspace, env, timeoutMs);
    const doneAt = new Date().toISOString();
    if (res.error || res.timedOut) {
      return {
        accountId: input.accountId,
        profileId: input.profileId,
        status: 'error',
        fetchedAt: doneAt,
        groups: [],
        error: res.timedOut ? 'Timed out checking Codex login status.' : res.error,
      };
    }
    const combined = `${res.stdout}\n${res.stderr}`.trim();
    if (res.code === 0 && !/not logged in/i.test(combined)) {
      return {
        accountId: input.accountId,
        profileId: input.profileId,
        status: 'unsupported',
        fetchedAt: doneAt,
        groups: [],
        error: 'Codex CLI signed in. Live quota sync is not exposed by Codex CLI; usage is tracked locally.',
      };
    }
    return {
      accountId: input.accountId,
      profileId: input.profileId,
      status: 'unauthenticated',
      fetchedAt: doneAt,
      groups: [],
      error: 'Codex profile is not signed in. Run Sign in with Codex.',
    };
  }

  const agyBinary = input.agyPath === undefined ? executable('agy') : input.agyPath;
  if (!agyBinary) {
    return {
      accountId: input.accountId,
      profileId: input.profileId,
      status: 'error',
      fetchedAt,
      groups: [],
      error: 'Official agy CLI is not available on this machine.',
    };
  }

  const paths = prepareProfile(input.dataRoot, input.profileId);
  const env = candidateEnvironment(input.dataRoot, input.profileId, process.env);

  return new Promise<LiveAccountQuota>((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    let killTimer: ReturnType<typeof setTimeout> | undefined;

    const child = spawn(agyBinary, ['-p', '/usage', '--output-format', 'json'], {
      cwd: paths.workspace,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const finish = (result: LiveAccountQuota) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutTimer);
      if (killTimer) clearTimeout(killTimer);
      resolve(result);
    };

    const timeoutTimer = setTimeout(() => {
      try {
        child.kill('SIGTERM');
      } catch {
        // Ignore already-exited child.
      }
      killTimer = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // Ignore already-exited child.
        }
      }, 2000);
      killTimer.unref();
      finish({
        accountId: input.accountId,
        profileId: input.profileId,
        status: 'error',
        fetchedAt: new Date().toISOString(),
        groups: [],
        error: 'Timed out reading live quota from agy.',
      });
    }, timeoutMs);
    timeoutTimer.unref();

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      if (stdout.length < MAX_OUTPUT_BYTES) {
        stdout += chunk.slice(0, MAX_OUTPUT_BYTES - stdout.length);
      }
    });

    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      if (stderr.length < MAX_OUTPUT_BYTES) {
        stderr += chunk.slice(0, MAX_OUTPUT_BYTES - stderr.length);
      }
    });

    child.on('error', (err) => {
      finish({
        accountId: input.accountId,
        profileId: input.profileId,
        status: 'error',
        fetchedAt: new Date().toISOString(),
        groups: [],
        error: redactSecrets(err.message || 'Failed to launch agy /usage.').slice(0, 200),
      });
    });

    child.on('close', (code) => {
      const doneAt = new Date().toISOString();
      const groups = parseAgyUsageOutput(stdout);
      if (groups && groups.length > 0) {
        finish({
          accountId: input.accountId,
          profileId: input.profileId,
          status: 'ok',
          fetchedAt: doneAt,
          groups,
        });
        return;
      }

      const combined = redactSecrets(`${stderr}\n${stdout}`.replace(/\s+/g, ' ').trim());
      if (AUTH_ERROR_RE.test(combined)) {
        finish({
          accountId: input.accountId,
          profileId: input.profileId,
          status: 'unauthenticated',
          fetchedAt: doneAt,
          groups: [],
          error: 'Antigravity profile is not signed in. Re-run Sign in with Google.',
        });
        return;
      }

      finish({
        accountId: input.accountId,
        profileId: input.profileId,
        status: 'error',
        fetchedAt: doneAt,
        groups: [],
        error:
          combined.slice(0, 200) ||
          `Unable to read live quota (exit ${code ?? 'unknown'}).`,
      });
    });
  });
};
