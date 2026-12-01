import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AccountModelsResponse, ProviderModelOption } from '../../../shared/types/commands.ts';
import type { AccountProvider } from '../../../shared/types/workspace.ts';
import { executable } from '../../core/doctor.ts';
import { candidateEnvironment, prepareProfile } from '../../core/profiles.ts';
import { redactSecrets } from '../../server/validation.ts';

const DEFAULT_MODELS_TIMEOUT_MS = 12_000;
const MAX_OUTPUT_BYTES = 262_144;

export const PRESET_MODELS_BY_PROVIDER: Record<AccountProvider, ProviderModelOption[]> = {
  antigravity: [
    { id: 'gemini-4-neon-xhigh', label: 'Gemini 4 Neon (XHigh)', source: 'preset' },
    { id: 'gemini-4-neon-medium', label: 'Gemini 4 Neon (Medium)', source: 'preset' },
    { id: 'gemini-4-carbon-high', label: 'Gemini 4 Carbon (High)', source: 'preset' },
    { id: 'gemini-4-argon-high', label: 'Gemini 4 Argon (High)', source: 'preset' },
    { id: 'gemini-3.8-flash-high', label: 'Gemini 3.8 Flash (High)', source: 'preset' },
    { id: 'claude-opus-5-5-high', label: 'Claude Opus 5.5 (High)', source: 'preset' },
    { id: 'claude-sonnet-5-5-high', label: 'Claude Sonnet 5.5 (High)', source: 'preset' },
    { id: 'gpt-oss-120b-medium', label: 'GPT-OSS 120B (Medium)', source: 'preset' },
  ],
  claude: [
    { id: 'fable', label: 'Claude Fable (latest)', source: 'preset' },
    { id: 'sonnet', label: 'Claude Sonnet (latest)', source: 'preset' },
    { id: 'opus', label: 'Claude Opus (latest)', source: 'preset' },
    { id: 'haiku', label: 'Claude Haiku (latest)', source: 'preset' },
  ],
  codex: [
    { id: 'gpt-6.2-sol', label: 'GPT-6.2-Sol', source: 'preset' },
    { id: 'gpt-6.2-astra', label: 'GPT-6.2-Astra', source: 'preset' },
    { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra', source: 'preset' },
    { id: 'gpt-6.1-sol', label: 'GPT-6.1-Sol', source: 'preset' },
    { id: 'gpt-6-astra', label: 'GPT-6-Astra', source: 'preset' },
    { id: 'gpt-6-sol', label: 'GPT-6-Sol', source: 'preset' },
    { id: 'gpt-6-luna', label: 'GPT-6-Luna', source: 'preset' },
    { id: 'gpt-5.6-sol', label: 'GPT-5.6-Sol', source: 'preset' },
    { id: 'gpt-5.6-terra', label: 'GPT-5.6-Terra', source: 'preset' },
    { id: 'gpt-5.6-luna', label: 'GPT-5.6-Luna', source: 'preset' },
  ],
  'openai-compat': [
    { id: 'gpt-4o', label: 'GPT-4o', source: 'preset' },
    { id: 'gpt-4o-mini', label: 'GPT-4o mini', source: 'preset' },
    { id: 'deepseek-chat', label: 'DeepSeek Chat', source: 'preset' },
    { id: 'deepseek-reasoner', label: 'DeepSeek Reasoner', source: 'preset' },
    { id: 'anthropic/claude-sonnet-4', label: 'Claude Sonnet 4 (OpenRouter)', source: 'preset' },
    { id: 'google/gemini-2.5-pro', label: 'Gemini 2.5 Pro (OpenRouter)', source: 'preset' },
  ],
  'anthropic-compat': [
    { id: 'claude-sonnet-4-5', label: 'Claude Sonnet 4.5', source: 'preset' },
    { id: 'claude-opus-4-1', label: 'Claude Opus 4.1', source: 'preset' },
    { id: 'claude-haiku-3-5', label: 'Claude Haiku 3.5', source: 'preset' },
  ],
};

function stripAnsi(raw: string): string {
  return raw
    .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '');
}

/** Parses `agy models` stdout (including spinner CR frames) into structured model options. */
export function parseAgyModelsOutput(stdout: string): ProviderModelOption[] {
  const cleaned = stripAnsi(stdout);
  const seen = new Set<string>();
  const models: ProviderModelOption[] = [];

  for (const rawLine of cleaned.split(/[\r\n]+/)) {
    const line = rawLine.trim();
    if (!line || /fetching available models/i.test(line)) continue;
    const match = /^([A-Za-z0-9][A-Za-z0-9._:/-]{1,119})\s{2,}(.+)$/.exec(line);
    if (!match) continue;
    const id = match[1].trim();
    const label = match[2].trim();
    if (!id || !label || seen.has(id)) continue;
    seen.add(id);
    models.push({ id, label, source: 'cli' });
  }
  return models;
}

/** Parses Codex `app-server` JSON-RPC `model/list` result into structured model options. */
export function parseCodexModelsList(result: unknown): ProviderModelOption[] {
  if (!result || typeof result !== 'object' || Array.isArray(result)) return [];
  const data = (result as { data?: unknown }).data;
  if (!Array.isArray(data)) return [];
  const seen = new Set<string>();
  const models: ProviderModelOption[] = [];

  for (const item of data) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    if (obj.hidden === true) continue;
    const rawId = typeof obj.model === 'string' ? obj.model : typeof obj.id === 'string' ? obj.id : '';
    const id = rawId.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const displayName =
      typeof obj.displayName === 'string' && obj.displayName.trim() ? obj.displayName.trim() : id;
    const label = obj.isDefault === true ? `${displayName} (default)` : displayName;
    models.push({ id, label, source: 'cli' });
  }
  return models;
}

/** Parses `$CODEX_HOME/models_cache.json` fallback into structured model options. */
export function parseCodexModelsCache(rawJson: string): ProviderModelOption[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return [];
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
  const list = (parsed as { models?: unknown }).models;
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const models: ProviderModelOption[] = [];

  for (const item of list) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    if (obj.visibility === 'hide') continue;
    const id = typeof obj.slug === 'string' ? obj.slug.trim() : '';
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const label =
      typeof obj.display_name === 'string' && obj.display_name.trim() ? obj.display_name.trim() : id;
    models.push({ id, label, source: 'cli' });
  }
  return models;
}

async function fetchCodexModelsViaAppServer(
  codexBinary: string,
  cwd: string,
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
): Promise<ProviderModelOption[]> {
  return new Promise<ProviderModelOption[]>((resolve) => {
    let buffer = '';
    let settled = false;
    let initAcked = false;
    let killTimer: ReturnType<typeof setTimeout> | undefined;

    const child = spawn(codexBinary, ['app-server'], {
      cwd,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    child.stdin.on('error', () => {
      // Ignore EPIPE when child exits early.
    });

    const terminate = () => {
      try { child.stdin.end(); } catch {}
      try { child.kill('SIGTERM'); } catch { return; }
      killTimer = setTimeout(() => {
        try { child.kill('SIGKILL'); } catch {}
      }, 1500);
      killTimer.unref();
    };

    const finish = (models: ProviderModelOption[]) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutTimer);
      terminate();
      resolve(models);
    };

    const timeoutTimer = setTimeout(() => finish([]), timeoutMs);
    timeoutTimer.unref();

    const handleLine = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed.startsWith('{')) return;
      let msg: unknown;
      try {
        msg = JSON.parse(trimmed);
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return;
      const obj = msg as Record<string, unknown>;
      if (obj.id === 1 && !initAcked) {
        initAcked = true;
        try {
          child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'initialized' })}\n`);
          child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'model/list', params: {} })}\n`);
        } catch {
          finish([]);
        }
        return;
      }
      if (obj.id === 2) {
        finish(parseCodexModelsList(obj.result));
      }
    };

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      if (buffer.length < MAX_OUTPUT_BYTES) {
        buffer += chunk.slice(0, MAX_OUTPUT_BYTES - buffer.length);
      }
      let idx = buffer.indexOf('\n');
      while (idx !== -1) {
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 1);
        handleLine(line);
        idx = buffer.indexOf('\n');
      }
    });

    child.on('error', () => finish([]));
    child.on('close', () => {
      if (buffer.trim()) handleLine(buffer);
      finish([]);
    });

    try {
      child.stdin.write(
        `${JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: { clientInfo: { name: 'agentdeck', version: '0.1.0' }, capabilities: {} },
        })}\n`,
      );
    } catch {
      finish([]);
    }
  });
}

export type ModelFetcher = (input: {
  dataRoot: string;
  accountId: string;
  profileId: string;
  provider: AccountProvider;
  baseUrl?: string | null;
  apiKey?: string | null;
  availableModels?: string[];
  agyPath?: string | null;
  codexPath?: string | null;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}) => Promise<AccountModelsResponse>;

/** Fetches available model IDs from an OpenAI-compatible or Anthropic-compatible HTTP endpoint. */
export async function fetchHttpProviderModels(input: {
  provider: AccountProvider;
  baseUrl: string;
  apiKey?: string | null;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}): Promise<ProviderModelOption[]> {
  const fetchImpl = input.fetchFn ?? fetch;
  const clean = input.baseUrl.trim().replace(/\/+$/, '');
  const url =
    input.provider === 'anthropic-compat'
      ? (/\/v\d+$/.test(clean) ? `${clean}/models` : `${clean}/v1/models`)
      : (clean.endsWith('/models') ? clean : `${clean}/models`);

  const headers: Record<string, string> = {};
  if (input.apiKey) {
    if (input.provider === 'anthropic-compat') {
      headers['x-api-key'] = input.apiKey;
      headers['anthropic-version'] = '2023-06-01';
    } else {
      headers.Authorization = `Bearer ${input.apiKey}`;
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), input.timeoutMs ?? DEFAULT_MODELS_TIMEOUT_MS);
  timer.unref();
  try {
    const res = await fetchImpl(url, { method: 'GET', headers, signal: controller.signal });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      const cleanBody = body ? redactSecrets(body.slice(0, 200)) : '';
      const safeBody = input.apiKey && cleanBody ? cleanBody.split(input.apiKey).join('[REDACTED]') : cleanBody;
      throw new Error(`HTTP ${res.status}${safeBody ? `: ${safeBody}` : ''}`);
    }
    const parsed = (await res.json()) as { data?: unknown; models?: unknown };
    const list = Array.isArray(parsed.data) ? parsed.data : Array.isArray(parsed.models) ? parsed.models : [];
    const seen = new Set<string>();
    const out: ProviderModelOption[] = [];
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const rawId = typeof obj.id === 'string' ? obj.id : typeof obj.name === 'string' ? obj.name : '';
      const id = rawId.trim().replace(/^models\//, '');
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const display =
        typeof obj.display_name === 'string' && obj.display_name.trim()
          ? obj.display_name.trim()
          : typeof obj.name === 'string' && obj.name.trim() && obj.name.trim() !== id
            ? obj.name.trim()
            : id;
      out.push({ id, label: display, source: 'api' });
      if (out.length >= 100) break;
    }
    return out;
  } finally {
    clearTimeout(timer);
  }
}

export const fetchAccountModels: ModelFetcher = async (input) => {
  const fetchedAt = new Date().toISOString();
  const timeoutMs = input.timeoutMs ?? DEFAULT_MODELS_TIMEOUT_MS;

  if (input.provider === 'openai-compat' || input.provider === 'anthropic-compat') {
    if (input.availableModels && input.availableModels.length > 0) {
      return {
        accountId: input.accountId,
        provider: input.provider,
        models: input.availableModels.map((id) => ({ id, label: id, source: 'custom' as const })),
        fetchedAt,
      };
    }
    if (input.baseUrl) {
      try {
        const fetched = await fetchHttpProviderModels({
          provider: input.provider,
          baseUrl: input.baseUrl,
          apiKey: input.apiKey,
          timeoutMs,
          fetchFn: input.fetchFn,
        });
        if (fetched.length > 0) {
          return {
            accountId: input.accountId,
            provider: input.provider,
            models: fetched,
            fetchedAt: new Date().toISOString(),
          };
        }
      } catch {
        // Fall back to provider presets when /models is unreachable or unsupported.
      }
    }
    return {
      accountId: input.accountId,
      provider: input.provider,
      models: PRESET_MODELS_BY_PROVIDER[input.provider],
      fetchedAt,
    };
  }

  if (input.provider === 'claude') {
    return {
      accountId: input.accountId,
      provider: input.provider,
      models: PRESET_MODELS_BY_PROVIDER.claude,
      fetchedAt,
    };
  }

  if (input.provider === 'codex') {
    const paths = prepareProfile(input.dataRoot, input.profileId);
    const env = candidateEnvironment(input.dataRoot, input.profileId, process.env);
    const codexBinary = input.codexPath === undefined ? executable('codex') : input.codexPath;

    let models: ProviderModelOption[] = [];
    if (codexBinary) {
      models = await fetchCodexModelsViaAppServer(codexBinary, paths.workspace, env, timeoutMs);
    }
    if (models.length === 0) {
      const cachePath = join(paths.codex, 'models_cache.json');
      if (existsSync(cachePath)) {
        try {
          models = parseCodexModelsCache(readFileSync(cachePath, 'utf8'));
        } catch {
          models = [];
        }
      }
    }
    return {
      accountId: input.accountId,
      provider: input.provider,
      models: models.length > 0 ? models : PRESET_MODELS_BY_PROVIDER.codex,
      fetchedAt: new Date().toISOString(),
    };
  }

  const agyBinary = input.agyPath === undefined ? executable('agy') : input.agyPath;
  if (!agyBinary) {
    return {
      accountId: input.accountId,
      provider: input.provider,
      models: PRESET_MODELS_BY_PROVIDER.antigravity,
      fetchedAt,
    };
  }

  const paths = prepareProfile(input.dataRoot, input.profileId);
  const env = candidateEnvironment(input.dataRoot, input.profileId, process.env);

  return new Promise<AccountModelsResponse>((resolve) => {
    let stdout = '';
    let settled = false;
    let killTimer: ReturnType<typeof setTimeout> | undefined;

    const child = spawn(agyBinary, ['models'], {
      cwd: paths.workspace,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const finish = (models: ProviderModelOption[]) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutTimer);
      if (killTimer) clearTimeout(killTimer);
      resolve({
        accountId: input.accountId,
        provider: input.provider,
        models: models.length > 0 ? models : PRESET_MODELS_BY_PROVIDER.antigravity,
        fetchedAt: new Date().toISOString(),
      });
    };

    const timeoutTimer = setTimeout(() => {
      try { child.kill('SIGTERM'); } catch {}
      killTimer = setTimeout(() => {
        try { child.kill('SIGKILL'); } catch {}
      }, 2000);
      killTimer.unref();
      finish(PRESET_MODELS_BY_PROVIDER.antigravity);
    }, timeoutMs);
    timeoutTimer.unref();

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      if (stdout.length < MAX_OUTPUT_BYTES) {
        stdout += chunk.slice(0, MAX_OUTPUT_BYTES - stdout.length);
      }
    });
    child.on('error', () => finish(PRESET_MODELS_BY_PROVIDER.antigravity));
    child.on('close', () => {
      finish(parseAgyModelsOutput(stdout));
    });
  });
};
