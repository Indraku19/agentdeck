import { stageSkills } from "../skills.ts";
import { spawn } from 'node:child_process';
import { doctor, executable } from '../../core/doctor.ts';
import { DeckError } from '../../core/errors.ts';
import { candidateEnvironment, prepareProfile } from '../../core/profiles.ts';
import { redactSecrets } from '../../server/validation.ts';
import type { AgyCapabilities, RunningTurnHandle, RuntimeAdapter, StartTurnInput, TurnEvent } from './agy-adapter.ts';

const RATE_LIMIT_PATTERN = /\b429\b|rate[_ -]?limit|quota|overloaded|usage[_ -]?limit|limit reached/i;
const MAX_STDERR_BYTES = 8192;
const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000;

function asInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : undefined;
}

function mapClaudePermissionMode(mode: StartTurnInput['workflowMode']): 'plan' | 'acceptEdits' | 'auto' {
  if (mode === 'plan') return 'plan';
  if (mode === 'auto') return 'auto';
  return 'acceptEdits';
}

function extractTextAndToolsFromBlocks(content: unknown): { text: string; tools: string[] } {
  if (typeof content === 'string') return { text: content, tools: [] };
  if (!Array.isArray(content)) return { text: '', tools: [] };
  const textParts: string[] = [];
  const tools: string[] = [];
  for (const item of content) {
    if (typeof item === 'string') {
      textParts.push(item);
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const block = item as Record<string, unknown>;
    if (block.type === 'tool_use' && typeof block.name === 'string') {
      tools.push(block.name);
      continue;
    }
    if (typeof block.text === 'string') {
      textParts.push(block.text);
    }
  }
  return { text: textParts.join('\n'), tools };
}

export function parseClaudeStreamLine(line: string): TurnEvent[] {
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

  if (typeof obj.session_id === 'string' && obj.session_id.trim()) {
    events.push({ type: 'conversation', conversationId: obj.session_id.trim() });
  }

  const rawType = typeof obj.type === 'string' ? obj.type.toLowerCase() : '';
  if (rawType === 'assistant') {
    const msg =
      obj.message && typeof obj.message === 'object' && !Array.isArray(obj.message)
        ? (obj.message as Record<string, unknown>)
        : obj;
    const { text, tools } = extractTextAndToolsFromBlocks(msg.content);
    for (const toolName of tools) {
      events.push({ type: 'progress', summary: redactSecrets(`tool: ${toolName}`.slice(0, 240)) });
    }
    if (text.trim()) {
      events.push({ type: 'assistant', text: redactSecrets(text.trim()) });
    }
    return events;
  }

  if (rawType === 'result') {
    if (obj.usage && typeof obj.usage === 'object' && !Array.isArray(obj.usage)) {
      const u = obj.usage as Record<string, unknown>;
      const inputTokens = asInt(u.input_tokens) ?? 0;
      const outputTokens = asInt(u.output_tokens) ?? 0;
      const cacheReadTokens = asInt(u.cache_read_input_tokens ?? u.cache_creation_input_tokens);
      const totalTokens = inputTokens + outputTokens + (cacheReadTokens ?? 0);
      const durationMs = asInt(obj.duration_ms);
      const model =
        typeof obj.model === 'string'
          ? obj.model
          : obj.modelUsage && typeof obj.modelUsage === 'object' && !Array.isArray(obj.modelUsage)
            ? Object.keys(obj.modelUsage as Record<string, unknown>)[0]
            : undefined;
      if (inputTokens > 0 || outputTokens > 0 || totalTokens > 0) {
        events.push({
          type: 'usage',
          inputTokens,
          outputTokens,
          ...(cacheReadTokens !== undefined ? { cacheReadTokens } : {}),
          totalTokens,
          ...(model ? { model } : {}),
          ...(durationMs !== undefined ? { durationMs } : {}),
        });
      }
    }
    const isError = obj.is_error === true || (typeof obj.subtype === 'string' && obj.subtype.toLowerCase().includes('error'));
    if (isError) {
      const rawErr =
        typeof obj.result === 'string' && obj.result.trim()
          ? obj.result
          : Array.isArray(obj.errors) && obj.errors.length > 0
            ? String(obj.errors[0])
            : 'Claude Code reported an error.';
      const message = redactSecrets(rawErr.trim());
      if (RATE_LIMIT_PATTERN.test(message)) {
        events.push({ type: 'rate-limit', message, resetAt: null });
      } else {
        events.push({ type: 'error', message });
      }
      return events;
    }
    if (typeof obj.result === 'string' && obj.result.trim()) {
      events.push({ type: 'assistant', text: redactSecrets(obj.result.trim()) });
    }
    return events;
  }

  if (rawType === 'error') {
    const rawErr =
      obj.error && typeof obj.error === 'object' && typeof (obj.error as Record<string, unknown>).message === 'string'
        ? String((obj.error as Record<string, unknown>).message)
        : typeof obj.message === 'string'
          ? obj.message
          : 'Claude Code error occurred.';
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

export class ClaudePrintAdapter implements RuntimeAdapter {
  readonly mode = 'claude-print' as const;
  private readonly dataRoot: string;
  private readonly claudePath?: string | null;
  private readonly timeoutMs: number;
  private readonly doctorFn: typeof doctor;

  constructor(options: { dataRoot: string; claudePath?: string | null; timeoutMs?: number; doctorFn?: typeof doctor }) {
    this.dataRoot = options.dataRoot;
    this.claudePath = options.claudePath;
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
    const claudeBinary = this.claudePath === undefined ? executable('claude') : this.claudePath;
    if (!claudeBinary) {
      throw new DeckError('RUNTIME_UNAVAILABLE', 'Official claude CLI is not available on this machine.');
    }
    prepareProfile(this.dataRoot, input.profileId);
    const env = candidateEnvironment(this.dataRoot, input.profileId, process.env);
    const skills = stageSkills(this.dataRoot, input.skills);
    const args = [
      '-p',
      '--output-format',
      'stream-json',
      '--verbose',
      '--permission-mode',
      mapClaudePermissionMode(input.workflowMode),
    ];
    if (skills.directory) args.push('--add-dir', skills.directory);
    if (input.model?.trim()) {
      args.push('--model', input.model.trim());
    }
    if (input.conversationId) {
      args.push('--resume', input.conversationId);
    }

    const child = spawn(claudeBinary, args, {
      cwd: input.cwd,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdoutBuffer = '';
    let stderrBuffer = '';
    let sawTerminalError = false;
    let sawAssistantText = false;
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
      const parsed = parseClaudeStreamLine(line);
      const isResultLine = /"type"\s*:\s*"result"/.test(line);
      for (const evt of parsed) {
        if (evt.type === 'error' || evt.type === 'rate-limit') sawTerminalError = true;
        if (evt.type === 'assistant') {
          if (isResultLine && sawAssistantText) {
            continue;
          }
          sawAssistantText = true;
        }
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
      input.onEvent({ type: 'error', message: redactSecrets(err.message || 'Failed to start claude process.') });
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
          input.onEvent({ type: 'rate-limit', message: cleanedStderr || 'Claude rate limit encountered.', resetAt: null });
        } else {
          input.onEvent({ type: 'error', message: cleanedStderr || `Claude process exited with status ${code ?? signal ?? 'unknown'}.` });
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
