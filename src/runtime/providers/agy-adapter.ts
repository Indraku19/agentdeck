import type { AgentSkill } from "../../../shared/types/skills.ts";
import { stageSkills } from "../skills.ts";
import { spawn } from 'node:child_process';
import type { ContextPacket, ProviderCapability } from '../../../shared/types/commands.ts';
import type { AccountProvider } from '../../../shared/types/workspace.ts';
import { doctor, executable } from '../../core/doctor.ts';
import { DeckError } from '../../core/errors.ts';
import { candidateEnvironment, prepareProfile } from '../../core/profiles.ts';
import { redactSecrets } from '../../server/validation.ts';

export type AgyCapabilities = {
  agyAvailable: boolean;
  agyVersion: string | null;
  acpSupported: boolean;
  printSupported: boolean;
  cmuxAvailable: boolean;
  cmuxSocketReachable: boolean;
};

export type TurnEvent =
  | { type: 'conversation'; conversationId: string }
  | { type: 'progress'; summary: string }
  | { type: 'assistant'; text: string }
  | { type: 'usage'; inputTokens: number; outputTokens: number; cacheReadTokens?: number; totalTokens?: number; model?: string; durationMs?: number }
  | { type: 'rate-limit'; message: string; resetAt?: string | null }
  | { type: 'error'; message: string }
  | { type: 'exit'; code: number | null; signal: string | null };

export type StartTurnInput = {
  skills?: AgentSkill[];
  proposeBusinessChanges?: (input: unknown) => unknown;
  runId: string;
  dispatchId: string;
  taskId: string;
  accountId: string;
  profileId: string;
  provider?: AccountProvider;
  baseUrl?: string | null;
  model?: string;
  cwd: string;
  prompt: string;
  workflowMode: 'plan' | 'accept-edits' | 'auto';
  conversationId?: string;
  onEvent: (event: TurnEvent) => void;
};

export type RunningTurnHandle = {
  stop: () => void;
};

export interface RuntimeAdapter {
  readonly mode: 'agy-print' | 'claude-print' | 'codex-exec' | 'http-api' | 'multi-provider' | 'cmux';
  capabilities(): AgyCapabilities;
  providerCapabilities?(): Record<AccountProvider, ProviderCapability>;
  startTurn(input: StartTurnInput): RunningTurnHandle;
}

const RATE_LIMIT_PATTERN = /\b429\b|rate[_ -]?limit|quota|resource_exhausted|limit exceeded/i;
const MAX_STDERR_BYTES = 8192;
const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000;

function extractTextFromValue(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (typeof item === 'string') return item;
        if (item && typeof item === 'object') {
          const obj = item as Record<string, unknown>;
          if (typeof obj.text === 'string') return obj.text;
          if (typeof obj.content === 'string') return obj.content;
        }
        return '';
      })
      .filter(Boolean)
      .join('\n');
  }
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (typeof obj.content === 'string' || Array.isArray(obj.content)) {
      return extractTextFromValue(obj.content);
    }
    if (typeof obj.text === 'string') return obj.text;
  }
  return '';
}

function asInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : undefined;
}

export function formatAgyStreamInput(prompt: string): string {
  return `${JSON.stringify({
    event: 'user',
    message: { role: 'user', content: [{ type: 'text', text: prompt }] },
  })}\n`;
}

function extractUsage(
  usageSource: Record<string, unknown>,
  meta: Record<string, unknown>,
): Extract<TurnEvent, { type: 'usage' }> | null {
  const inputTokens = asInt(usageSource.input_tokens ?? usageSource.prompt_tokens ?? usageSource.inputTokens) ?? 0;
  const outputTokens = asInt(usageSource.output_tokens ?? usageSource.completion_tokens ?? usageSource.outputTokens) ?? 0;
  const cacheReadTokens = asInt(usageSource.cache_read_input_tokens ?? usageSource.cache_read_tokens ?? usageSource.cacheReadTokens);
  const totalTokens = asInt(usageSource.total_tokens ?? usageSource.totalTokens) ?? inputTokens + outputTokens;
  const model = typeof meta.model === 'string' ? meta.model : typeof usageSource.model === 'string' ? usageSource.model : undefined;
  const durationMs =
    typeof meta.duration_seconds === 'number' && Number.isFinite(meta.duration_seconds) && meta.duration_seconds >= 0
      ? Math.round(meta.duration_seconds * 1000)
      : asInt(meta.duration_ms ?? meta.durationMs ?? usageSource.duration_ms);
  if (inputTokens > 0 || outputTokens > 0 || totalTokens > 0) {
    return {
      type: 'usage',
      inputTokens,
      outputTokens,
      ...(cacheReadTokens !== undefined ? { cacheReadTokens } : {}),
      totalTokens,
      ...(model ? { model } : {}),
      ...(durationMs !== undefined ? { durationMs } : {}),
    };
  }
  return null;
}

export function parseAgyStreamLine(line: string): TurnEvent[] {
  const trimmed = line.trim();
  if (!trimmed.startsWith('{')) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return [];
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
  const obj = parsed as Record<string, unknown>;
  const events: TurnEvent[] = [];

  const convId = obj.conversation_id ?? obj.session_id ?? obj.conversationId;
  if (typeof convId === 'string' && convId.trim()) {
    events.push({ type: 'conversation', conversationId: convId.trim() });
  }

  // Real agy >= 1.1.15 --output-format=stream-json envelope: { event: '...', ... }
  if (typeof obj.event === 'string') {
    const eventName = obj.event.toLowerCase();
    if (eventName === 'result' && obj.result && typeof obj.result === 'object' && !Array.isArray(obj.result)) {
      const res = obj.result as Record<string, unknown>;
      const resConvId = res.conversation_id ?? res.session_id ?? res.conversationId;
      if (typeof resConvId === 'string' && resConvId.trim()) {
        events.push({ type: 'conversation', conversationId: resConvId.trim() });
      }
      if (res.usage && typeof res.usage === 'object' && !Array.isArray(res.usage)) {
        const usageEvent = extractUsage(res.usage as Record<string, unknown>, { ...obj, ...res });
        if (usageEvent) events.push(usageEvent);
      }
      if (Array.isArray(res.denied_actions) && res.denied_actions.length > 0) {
        const actions = [...new Set(res.denied_actions.flatMap(value => {
          const action = typeof value === 'string' ? value
            : value && typeof value === 'object' ? (value as Record<string, unknown>).action : undefined;
          const name = typeof action === 'string' ? /^([a-z_]+)(?:\(|$)/i.exec(action)?.[1] : undefined;
          return name && ['command', 'unsandboxed', 'read_file', 'write_file', 'read_url', 'execute_url', 'mcp'].includes(name) ? [name] : [];
        }))].slice(0, 8);
        events.push({ type: 'error', message: `Provider denied required tool permissions${actions.length ? ` (${actions.join(', ')})` : ''}. This headless run cannot answer approval prompts. Check explicit Ask/Deny rules and sandbox availability; actions outside the task workspace, network access and MCP tools require explicit provider permissions.` });
        return events;
      }
      const statusUpper = typeof res.status === 'string' ? res.status.toUpperCase() : '';
      const hasErrorStatus = statusUpper !== '' && statusUpper !== 'SUCCESS' && statusUpper !== 'OK';
      if (hasErrorStatus || Boolean(res.error) || res.finished_reason === 'error') {
        const rawErr =
          typeof res.error === 'string' && res.error.trim()
            ? res.error
            : typeof res.response === 'string' && res.response.trim()
              ? res.response
              : 'Antigravity reported an error.';
        const message = redactSecrets(rawErr.trim());
        const resetRaw = res.reset_at ?? obj.reset_at ?? res.retry_after;
        const resetAt = typeof resetRaw === 'string' ? resetRaw : typeof resetRaw === 'number' ? `${resetRaw}s` : null;
        if (RATE_LIMIT_PATTERN.test(message)) {
          events.push({ type: 'rate-limit', message, resetAt });
        } else {
          events.push({ type: 'error', message });
        }
        return events;
      }
      if (typeof res.response === 'string' && res.response.trim()) {
        events.push({ type: 'assistant', text: redactSecrets(res.response.trim()) });
      }
      return events;
    }

    if (eventName === 'step_update' && obj.step_update && typeof obj.step_update === 'object') {
      const step = obj.step_update as Record<string, unknown>;
      if (step.step_type === 'tool') {
        const tool = step.tool_info as Record<string, unknown> | undefined;
        const error = tool?.error as Record<string, unknown> | undefined;
        if (step.state === 'ERROR' && typeof error?.message === 'string' && /permission|denied|not authorized/i.test(error.message)) events.push({ type: 'error', message: redactSecrets(error.message).slice(0, 1000) });
        else events.push({ type: 'progress', summary: `tool: ${String(step.tool_name ?? 'working').slice(0, 120)}` });
        return events;
      }
    }

    if (eventName === 'error') {
      const rawErr =
        typeof obj.error === 'string'
          ? obj.error
          : obj.error && typeof obj.error === 'object' && typeof (obj.error as Record<string, unknown>).message === 'string'
            ? String((obj.error as Record<string, unknown>).message)
            : typeof obj.message === 'string'
              ? obj.message
              : typeof obj.result === 'string'
                ? obj.result
                : 'Provider error occurred.';
      const message = redactSecrets(rawErr.trim() || 'Provider error occurred.');
      const resetRaw = obj.reset_at ?? obj.resetAt ?? obj.retry_after;
      const resetAt = typeof resetRaw === 'string' ? resetRaw : typeof resetRaw === 'number' ? `${resetRaw}s` : null;
      if (RATE_LIMIT_PATTERN.test(message)) {
        events.push({ type: 'rate-limit', message, resetAt });
      } else {
        events.push({ type: 'error', message });
      }
      return events;
    }

    const summaryRaw =
      typeof obj.tool_name === 'string'
        ? `tool: ${obj.tool_name}`
        : typeof obj.status === 'string'
          ? obj.status
          : eventName;
    if (summaryRaw.trim()) {
      events.push({ type: 'progress', summary: redactSecrets(summaryRaw.trim().slice(0, 240)) });
    }
    return events;
  }

  const rawType = typeof obj.type === 'string' ? obj.type.toLowerCase() : '';
  const usageSource =
    obj.usage && typeof obj.usage === 'object' && !Array.isArray(obj.usage)
      ? (obj.usage as Record<string, unknown>)
      : obj.metrics && typeof obj.metrics === 'object' && !Array.isArray(obj.metrics)
        ? (obj.metrics as Record<string, unknown>)
        : null;

  if (usageSource) {
    const usageEvent = extractUsage(usageSource, obj);
    if (usageEvent) events.push(usageEvent);
  }

  const isError = rawType === 'error' || obj.is_error === true || Boolean(obj.error);
  if (isError) {
    const errRaw =
      typeof obj.error === 'string'
        ? obj.error
        : obj.error && typeof obj.error === 'object' && typeof (obj.error as Record<string, unknown>).message === 'string'
          ? String((obj.error as Record<string, unknown>).message)
          : typeof obj.message === 'string'
            ? obj.message
            : typeof obj.result === 'string'
              ? obj.result
              : 'Provider error occurred.';
    const message = redactSecrets(errRaw.trim() || 'Provider error occurred.');
    const resetRaw = obj.reset_at ?? obj.resetAt ?? obj.retry_after;
    const resetAt = typeof resetRaw === 'string' ? resetRaw : typeof resetRaw === 'number' ? `${resetRaw}s` : null;
    if (RATE_LIMIT_PATTERN.test(message)) {
      events.push({ type: 'rate-limit', message, resetAt });
    } else {
      events.push({ type: 'error', message });
    }
    return events;
  }

  if (rawType === 'progress' || rawType === 'tool_use' || rawType === 'status') {
    const summaryRaw =
      typeof obj.tool_name === 'string'
        ? `tool: ${obj.tool_name}`
        : typeof obj.name === 'string'
          ? obj.name
          : typeof obj.status === 'string'
            ? obj.status
            : extractTextFromValue(obj.message ?? obj.text);
    if (summaryRaw.trim()) {
      events.push({ type: 'progress', summary: redactSecrets(summaryRaw.trim().slice(0, 240)) });
    }
  }

  const isAssistant =
    rawType === 'assistant' ||
    rawType === 'message' ||
    rawType === 'result' ||
    (rawType === '' && (typeof obj.result === 'string' || typeof obj.text === 'string'));
  if (isAssistant) {
    const text = extractTextFromValue(obj.result ?? obj.text ?? obj.message ?? obj.content).trim();
    if (text) {
      if (RATE_LIMIT_PATTERN.test(text) && rawType === 'result' && obj.subtype === 'error') {
        events.push({ type: 'rate-limit', message: redactSecrets(text), resetAt: null });
      } else {
        events.push({ type: 'assistant', text: redactSecrets(text) });
      }
    }
  }

  return events;
}

export function formatTurnPrompt(packet: ContextPacket, instruction: string): string {
  const sections: string[] = [
    `# AgentDeck Task Context (Project: ${packet.project} · Revision ${packet.revision})`,
    `Task: ${packet.taskId} — ${packet.task.title}`,
    `Assigned repository: ${packet.task.repo}`,
    `Project brief: ${packet.brief}`,
    '',
    '## Task description',
    packet.task.description,
    '',
    '## Acceptance criteria',
    ...packet.task.acceptance.map((item) => `- ${item}`),
  ];
  if (packet.dependencies.length > 0) {
    sections.push('', '## Dependencies', ...packet.dependencies.map((d) => `- ${d.id}: ${d.title} (${d.status})`));
  }
  sections.push('', '## Working rules', ...packet.rules.map((r) => `- ${r}`));
  if (packet.architectureDecisions) {
    sections.push('', '## Architecture decisions', packet.architectureDecisions);
  }
  sections.push('', '## Excluded by default', ...packet.exclusions.map((e) => `- ${e}`));
  if (packet.indexedSources && packet.indexedSources.length > 0) {
    sections.push('', '## Indexed repository snapshots');
    for (const src of packet.indexedSources) {
      sections.push(`### ${src.repo} (${src.branch} · ${src.headSha ?? 'unborn'})`);
      sections.push(`Sample files: ${src.files.slice(0, 20).join(', ')}`);
      for (const excerpt of src.excerpts) {
        sections.push(`#### ${excerpt.path}\n\`\`\`\n${excerpt.content}\n\`\`\``);
      }
    }
  }
  sections.push('', '## User instruction', instruction);
  return sections.join('\n');
}

export class AgyPrintAdapter implements RuntimeAdapter {
  readonly mode = 'agy-print' as const;
  private readonly dataRoot: string;
  private readonly agyPath?: string | null;
  private readonly timeoutMs: number;
  private readonly doctorFn: typeof doctor;
  private cachedCaps?: { value: AgyCapabilities; expiresAt: number };

  constructor(options: { dataRoot: string; agyPath?: string | null; timeoutMs?: number; doctorFn?: typeof doctor }) {
    this.dataRoot = options.dataRoot;
    this.agyPath = options.agyPath;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.doctorFn = options.doctorFn ?? doctor;
  }

  capabilities(): AgyCapabilities {
    if (this.cachedCaps && Date.now() < this.cachedCaps.expiresAt) {
      return this.cachedCaps.value;
    }
    const info = this.doctorFn();
    const resolvedPath = this.agyPath === undefined ? info.agy.path ?? executable('agy') : this.agyPath;
    const value: AgyCapabilities = {
      agyAvailable: Boolean(resolvedPath),
      agyVersion: info.agy.version,
      acpSupported: info.agy.acpSupported,
      printSupported: resolvedPath ? (this.agyPath !== undefined ? true : info.agy.printSupported) : false,
      cmuxAvailable: info.cmux.available,
      cmuxSocketReachable: info.cmux.socketReachable,
    };
    this.cachedCaps = { value, expiresAt: Date.now() + 30_000 };
    return value;
  }

  startTurn(input: StartTurnInput): RunningTurnHandle {
    const agyBinary = this.agyPath === undefined ? executable('agy') : this.agyPath;
    if (!agyBinary) {
      throw new DeckError('RUNTIME_UNAVAILABLE', 'Official agy CLI is not available on this machine.');
    }
    prepareProfile(this.dataRoot, input.profileId);
    const env = candidateEnvironment(this.dataRoot, input.profileId, process.env);
    const skills = stageSkills(this.dataRoot, input.skills);
    const args = ['--print=', '--input-format=stream-json', '--output-format=stream-json', '--mode', input.workflowMode];
    // Register the dispatched worktree even when resuming an existing provider session.
    // Keep sandbox-first defaults, including when provider auto mode is unavailable.
    args.push('--add-dir', input.cwd);
    if (skills.directory) args.push('--add-dir', skills.directory);
    if (input.workflowMode !== 'plan') args.push('--sandbox', '--settings', JSON.stringify({ toolPermission: 'proceed-in-sandbox' }));
    if (input.model?.trim()) {
      args.push('--model', input.model.trim());
    }
    if (input.conversationId) {
      args.push('--conversation', input.conversationId);
    }

    const child = spawn(agyBinary, args, {
      cwd: input.cwd,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdoutBuffer = '';
    let stderrBuffer = '';
    let sawTerminalError = false;
    let finished = false;
    let killTimer: ReturnType<typeof setTimeout> | undefined;

    const timeoutTimer = setTimeout(() => {
      if (finished) return;
      sawTerminalError = true;
      input.onEvent({ type: 'error', message: 'Turn timed out before completing.' });
      child.kill('SIGTERM');
      killTimer = setTimeout(() => {
        if (!finished) child.kill('SIGKILL');
      }, 3000);
      killTimer.unref();
    }, this.timeoutMs);
    timeoutTimer.unref();

    const emitLine = (line: string) => {
      const parsed = parseAgyStreamLine(line);
      for (const evt of parsed) {
        if (evt.type === 'error' || evt.type === 'rate-limit') sawTerminalError = true;
        input.onEvent(evt);
      }
    };

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdoutBuffer += chunk;
      let idx = stdoutBuffer.indexOf('\n');
      while (idx !== -1) {
        const line = stdoutBuffer.slice(0, idx);
        stdoutBuffer = stdoutBuffer.slice(idx + 1);
        emitLine(line);
        idx = stdoutBuffer.indexOf('\n');
      }
    });

    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      if (stderrBuffer.length < MAX_STDERR_BYTES) {
        stderrBuffer += chunk.slice(0, MAX_STDERR_BYTES - stderrBuffer.length);
      }
    });

    child.on('error', (err) => {
      if (finished) return;
      finished = true;
      clearTimeout(timeoutTimer);
      if (killTimer) clearTimeout(killTimer);
      input.onEvent({ type: 'error', message: redactSecrets(err.message || 'Failed to start agy process.') });
      input.onEvent({ type: 'exit', code: 1, signal: null });
    });

    child.on('close', (code, signal) => {
      if (finished) return;
      finished = true;
      clearTimeout(timeoutTimer);
      if (killTimer) clearTimeout(killTimer);
      if (stdoutBuffer.trim()) {
        emitLine(stdoutBuffer);
        stdoutBuffer = '';
      }
      if (code !== 0 && !sawTerminalError) {
        const cleanedStderr = redactSecrets(stderrBuffer.trim());
        if (RATE_LIMIT_PATTERN.test(cleanedStderr)) {
          input.onEvent({ type: 'rate-limit', message: cleanedStderr || 'Provider rate limit encountered.', resetAt: null });
        } else {
          input.onEvent({ type: 'error', message: cleanedStderr || `Provider process exited with status ${code ?? signal ?? 'unknown'}.` });
        }
      }
      input.onEvent({ type: 'exit', code, signal });
    });

    child.stdin.on('error', () => {
      // Ignore EPIPE if process exited early.
    });
    child.stdin.write(formatAgyStreamInput(input.prompt + skills.prompt));
    child.stdin.end();

    return {
      stop: () => {
        if (finished) return;
        child.kill('SIGTERM');
        killTimer = setTimeout(() => {
          if (!finished) child.kill('SIGKILL');
        }, 3000);
        killTimer.unref();
      },
    };
  }
}
