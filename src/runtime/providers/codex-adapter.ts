import { stageSkills } from "../skills.ts";
import { spawn } from 'node:child_process';
import { doctor, executable } from '../../core/doctor.ts';
import { DeckError } from '../../core/errors.ts';
import { candidateEnvironment, prepareProfile } from '../../core/profiles.ts';
import { redactSecrets } from '../../server/validation.ts';
import type { AgyCapabilities, RunningTurnHandle, RuntimeAdapter, StartTurnInput, TurnEvent } from './agy-adapter.ts';

const RATE_LIMIT_PATTERN = /\b429\b|rate[_ -]?limit|quota|usage[_ -]?limit|insufficient_quota|limit exceeded/i;
const MAX_STDERR_BYTES = 8192;
const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000;

function asInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : undefined;
}

function extractCodexItemText(item: Record<string, unknown>): string {
  if (typeof item.text === 'string') return item.text;
  if (typeof item.content === 'string') return item.content;
  if (Array.isArray(item.content)) {
    return item.content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && typeof (part as Record<string, unknown>).text === 'string') {
          return String((part as Record<string, unknown>).text);
        }
        return '';
      })
      .filter(Boolean)
      .join('\n');
  }
  return '';
}

export function parseCodexStreamLine(line: string): TurnEvent[] {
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
  const rawType = typeof obj.type === 'string' ? obj.type.toLowerCase() : '';
  const events: TurnEvent[] = [];

  if (rawType === 'thread.started' && typeof obj.thread_id === 'string' && obj.thread_id.trim()) {
    events.push({ type: 'conversation', conversationId: obj.thread_id.trim() });
    return events;
  }

  if (rawType === 'item.started' || rawType === 'item.completed') {
    const item =
      obj.item && typeof obj.item === 'object' && !Array.isArray(obj.item)
        ? (obj.item as Record<string, unknown>)
        : null;
    if (!item) return events;
    const itemType = typeof item.type === 'string' ? item.type.toLowerCase() : '';
    if (
      rawType === 'item.completed' &&
      (itemType === 'agent_message' || itemType === 'assistant_message' || itemType === 'message')
    ) {
      const text = extractCodexItemText(item).trim();
      if (text) {
        events.push({ type: 'assistant', text: redactSecrets(text) });
      }
      return events;
    }
    if (itemType === 'command_execution') {
      const cmd = typeof item.command === 'string' ? item.command : 'command';
      events.push({ type: 'progress', summary: redactSecrets(`tool: ${cmd}`.slice(0, 240)) });
      return events;
    }
    if (itemType === 'file_change' || itemType === 'mcp_tool_call' || itemType === 'reasoning') {
      events.push({ type: 'progress', summary: redactSecrets(itemType.replace(/_/g, ' ')) });
      return events;
    }
    return events;
  }

  if (rawType === 'turn.completed') {
    if (obj.usage && typeof obj.usage === 'object' && !Array.isArray(obj.usage)) {
      const u = obj.usage as Record<string, unknown>;
      const inputTokens = asInt(u.input_tokens) ?? 0;
      const outputTokens = asInt(u.output_tokens) ?? 0;
      const cacheReadTokens = asInt(u.cached_input_tokens);
      const totalTokens = asInt(u.total_tokens) ?? inputTokens + outputTokens;
      const model = typeof obj.model === 'string' ? obj.model : undefined;
      if (inputTokens > 0 || outputTokens > 0 || totalTokens > 0) {
        events.push({
          type: 'usage',
          inputTokens,
          outputTokens,
          ...(cacheReadTokens !== undefined ? { cacheReadTokens } : {}),
          totalTokens,
          ...(model ? { model } : {}),
        });
      }
    }
    return events;
  }

  if (rawType === 'turn.failed' || rawType === 'error') {
    const rawErr =
      obj.error && typeof obj.error === 'object' && typeof (obj.error as Record<string, unknown>).message === 'string'
        ? String((obj.error as Record<string, unknown>).message)
        : typeof obj.message === 'string'
          ? obj.message
          : 'Codex reported an error.';
    const message = redactSecrets(rawErr.trim());
    if (RATE_LIMIT_PATTERN.test(message)) {
      events.push({ type: 'rate-limit', message, resetAt: null });
    } else {
      events.push({ type: 'error', message });
    }
    return events;
  }

  return events;
}

export class CodexExecAdapter implements RuntimeAdapter {
  readonly mode = 'codex-exec' as const;
  private readonly dataRoot: string;
  private readonly codexPath?: string | null;
  private readonly timeoutMs: number;
  private readonly doctorFn: typeof doctor;

  constructor(options: { dataRoot: string; codexPath?: string | null; timeoutMs?: number; doctorFn?: typeof doctor }) {
    this.dataRoot = options.dataRoot;
    this.codexPath = options.codexPath;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.doctorFn = options.doctorFn ?? doctor;
  }

  capabilities(): AgyCapabilities {
    const info = this.doctorFn();
    return {
      agyAvailable: info.agy.path !== null,
      agyVersion: info.agy.version,
      acpSupported: info.agy.acpSupported,
      printSupported: info.agy.printSupported,
      cmuxAvailable: info.cmux.available,
      cmuxSocketReachable: info.cmux.socketReachable,
    };
  }

  startTurn(input: StartTurnInput): RunningTurnHandle {
    const codexBinary = this.codexPath === undefined ? executable('codex') : this.codexPath;
    if (!codexBinary) {
      throw new DeckError('RUNTIME_UNAVAILABLE', 'Official codex CLI is not available on this machine.');
    }
    prepareProfile(this.dataRoot, input.profileId);
    const env = candidateEnvironment(this.dataRoot, input.profileId, process.env);
    const skills = stageSkills(this.dataRoot, input.skills);

    const sandboxMode = input.workflowMode === 'plan' ? 'read-only' : 'workspace-write';
    const modelArgs = input.model?.trim() ? ['-m', input.model.trim()] : [];
    const args = input.conversationId
      ? ['exec', 'resume', '--json', '--skip-git-repo-check', ...modelArgs, input.conversationId, '-']
      : ['exec', '--json', '--skip-git-repo-check', ...modelArgs, '-C', input.cwd, '-s', sandboxMode, '-'];

    const child = spawn(codexBinary, args, {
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
      const parsed = parseCodexStreamLine(line);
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
      input.onEvent({ type: 'error', message: redactSecrets(err.message || 'Failed to start codex process.') });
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
          input.onEvent({ type: 'rate-limit', message: cleanedStderr || 'Codex rate limit encountered.', resetAt: null });
        } else {
          input.onEvent({ type: 'error', message: cleanedStderr || `Codex process exited with status ${code ?? signal ?? 'unknown'}.` });
        }
      }
      input.onEvent({ type: 'exit', code, signal });
    });

    child.stdin.on('error', () => {
      // Ignore EPIPE if process exited early.
    });
    child.stdin.write(input.prompt + skills.prompt);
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
