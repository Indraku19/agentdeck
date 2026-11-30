import { randomUUID } from 'node:crypto';
import { readAccountApiKey } from '../../core/secrets.ts';
import { redactSecrets } from '../../server/validation.ts';
import type { AgyCapabilities, RunningTurnHandle, RuntimeAdapter, StartTurnInput } from './agy-adapter.ts';
import {
  ANTHROPIC_CODING_TOOLS,
  OPENAI_CODING_TOOLS,
  executeWorktreeTool,
} from './worktree-tools.ts';

const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000;
const MAX_TOOL_ROUNDS = 16;

type FetchLike = typeof fetch;

function isLoopbackBaseUrl(baseUrl: string): boolean {
  try {
    const parsed = new URL(baseUrl);
    return ['127.0.0.1', 'localhost', '::1'].includes(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function redactWithKey(text: string, apiKey: string | null): string {
  const base = redactSecrets(text);
  if (!apiKey || apiKey.length < 6) return base;
  return base.split(apiKey).join('[credential redacted]');
}

function resolveOpenAiChatUrl(baseUrl: string): string {
  const clean = baseUrl.replace(/\/+$/, '');
  if (clean.endsWith('/chat/completions')) return clean;
  return `${clean}/chat/completions`;
}

function resolveAnthropicMessagesUrl(baseUrl: string): string {
  const clean = baseUrl.replace(/\/+$/, '');
  if (clean.endsWith('/messages')) return clean;
  if (/\/v\d+$/.test(clean)) return `${clean}/messages`;
  return `${clean}/v1/messages`;
}

function asNonNegInt(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : 0;
}

function safeJsonParse(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

export class HttpApiAdapter implements RuntimeAdapter {
  readonly mode = 'http-api' as const;
  private readonly dataRoot: string;
  private readonly timeoutMs: number;
  private readonly fetchFn: FetchLike;

  constructor(options: {
    dataRoot: string;
    timeoutMs?: number;
    fetchFn?: FetchLike;
  }) {
    this.dataRoot = options.dataRoot;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  capabilities(): AgyCapabilities {
    return {
      agyAvailable: false,
      agyVersion: null,
      acpSupported: false,
      printSupported: false,
      cmuxAvailable: false,
      cmuxSocketReachable: false,
    };
  }

  startTurn(input: StartTurnInput): RunningTurnHandle {
    const controller = new AbortController();
    let stopped = false;
    const timeoutTimer = setTimeout(() => {
      controller.abort();
    }, this.timeoutMs);
    timeoutTimer.unref();

    const finish = (code: number | null, signal: string | null = null) => {
      clearTimeout(timeoutTimer);
      input.onEvent({ type: 'exit', code, signal });
    };

    void this.executeTurn(input, controller.signal)
      .then((ok) => {
        finish(stopped ? null : ok ? 0 : 1, stopped ? 'SIGTERM' : null);
      })
      .catch((error) => {
        if (stopped || controller.signal.aborted) {
          finish(null, 'SIGTERM');
          return;
        }
        const msg = error instanceof Error ? error.message : String(error);
        input.onEvent({ type: 'error', message: redactSecrets(msg) });
        finish(1, null);
      });

    return {
      stop: () => {
        stopped = true;
        controller.abort();
      },
    };
  }

  private async executeTurn(input: StartTurnInput, signal: AbortSignal): Promise<boolean> {
    const provider = input.provider === 'anthropic-compat' ? 'anthropic-compat' : 'openai-compat';
    const defaultBaseUrl =
      provider === 'anthropic-compat' ? 'https://api.anthropic.com' : 'https://api.openai.com/v1';
    const baseUrl = (input.baseUrl ?? '').trim() || defaultBaseUrl;
    const apiKey = readAccountApiKey(this.dataRoot, input.accountId);

    if (!apiKey && !isLoopbackBaseUrl(baseUrl)) {
      input.onEvent({
        type: 'error',
        message: 'API key is not configured for this account. Open Accounts -> Edit to set an API key.',
      });
      return false;
    }

    const enableCodingTools = input.workflowMode !== 'plan';
    const model = input.model?.trim() || (provider === 'anthropic-compat' ? 'claude-sonnet-4-5' : 'gpt-4o-mini');
    const systemPrompt = enableCodingTools
      ? [
          'You are an AI software engineering agent working inside an isolated Git worktree.',
          'Use the provided tools (list_files, read_file, write_file, edit_file, run_command) to inspect the codebase, make the required code edits directly in the worktree, and verify your changes.',
          'Never fabricate tool results or claim files were edited without actually calling write_file or edit_file.',
        ].join(' ')
      : 'You are participating in a project planning and review discussion. Reply concisely and accurately.';

    const startedAt = Date.now();
    input.onEvent({ type: 'conversation', conversationId: input.conversationId ?? `http-${randomUUID()}` });
    input.onEvent({ type: 'progress', summary: `Calling ${provider} (${model})` });

    if (provider === 'anthropic-compat') {
      return this.runAnthropicLoop({
        baseUrl,
        apiKey,
        model,
        systemPrompt,
        enableCodingTools,
        input,
        signal,
        startedAt,
      });
    }

    return this.runOpenAiLoop({
      baseUrl,
      apiKey,
      model,
      systemPrompt,
      enableCodingTools,
      input,
      signal,
      startedAt,
    });
  }

  private async runOpenAiLoop(params: {
    baseUrl: string;
    apiKey: string | null;
    model: string;
    systemPrompt: string;
    enableCodingTools: boolean;
    input: StartTurnInput;
    signal: AbortSignal;
    startedAt: number;
  }): Promise<boolean> {
    const endpoint = resolveOpenAiChatUrl(params.baseUrl);
    const messages: Array<Record<string, unknown>> = [
      { role: 'system', content: params.systemPrompt },
      { role: 'user', content: params.input.prompt },
    ];
    let totalIn = 0;
    let totalOut = 0;
    let totalCache = 0;
    let resolvedModel = params.model;
    const finalTextParts: string[] = [];

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (params.apiKey) {
        headers.Authorization = `Bearer ${params.apiKey}`;
      }
      const body: Record<string, unknown> = {
        model: params.model,
        messages,
      };
      if (params.enableCodingTools) {
        body.tools = OPENAI_CODING_TOOLS;
        body.tool_choice = 'auto';
      }

      const response = await this.fetchFn(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: params.signal,
      });

      const rawBody = await response.text();
      if (response.status === 429) {
        params.input.onEvent({
          type: 'rate-limit',
          message: redactWithKey(rawBody.slice(0, 300) || 'HTTP 429 rate limit exceeded.', params.apiKey),
          resetAt: null,
        });
        return false;
      }
      if (!response.ok) {
        params.input.onEvent({
          type: 'error',
          message: redactWithKey(`HTTP ${response.status}: ${rawBody.slice(0, 400) || response.statusText}`, params.apiKey),
        });
        return false;
      }

      const payload = safeJsonParse(rawBody) as Record<string, unknown>;
      if (typeof payload.model === 'string' && payload.model.trim()) {
        resolvedModel = payload.model.trim();
      }
      if (payload.usage && typeof payload.usage === 'object') {
        const u = payload.usage as Record<string, unknown>;
        totalIn += asNonNegInt(u.prompt_tokens ?? u.input_tokens);
        totalOut += asNonNegInt(u.completion_tokens ?? u.output_tokens);
        const promptDetails =
          u.prompt_tokens_details && typeof u.prompt_tokens_details === 'object'
            ? (u.prompt_tokens_details as Record<string, unknown>)
            : undefined;
        totalCache += asNonNegInt(promptDetails?.cached_tokens ?? u.cache_read_input_tokens);
      }

      const choices = Array.isArray(payload.choices) ? payload.choices : [];
      const first = choices[0] && typeof choices[0] === 'object' ? (choices[0] as Record<string, unknown>) : undefined;
      const msg = first?.message && typeof first.message === 'object' ? (first.message as Record<string, unknown>) : undefined;
      if (!msg) {
        params.input.onEvent({ type: 'error', message: 'Provider returned an empty response.' });
        return false;
      }

      const textContent = typeof msg.content === 'string' ? msg.content.trim() : '';
      const toolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];

      if (textContent && toolCalls.length === 0) {
        finalTextParts.push(textContent);
      }

      if (!params.enableCodingTools || toolCalls.length === 0) {
        break;
      }

      messages.push({
        role: 'assistant',
        content: typeof msg.content === 'string' ? msg.content : '',
        tool_calls: toolCalls,
      });

      for (const tc of toolCalls) {
        if (!tc || typeof tc !== 'object') continue;
        const call = tc as Record<string, unknown>;
        const callId = typeof call.id === 'string' && call.id ? call.id : randomUUID();
        const fn = call.function && typeof call.function === 'object' ? (call.function as Record<string, unknown>) : {};
        const toolName = typeof fn.name === 'string' ? fn.name : 'unknown';
        const rawArgs = typeof fn.arguments === 'string' ? safeJsonParse(fn.arguments) : fn.arguments;

        params.input.onEvent({ type: 'progress', summary: `Tool: ${toolName}` });
        const result = await executeWorktreeTool(params.input.cwd, toolName, rawArgs);
        messages.push({
          role: 'tool',
          tool_call_id: callId,
          content: result,
        });
      }
    }

    const assistantText = finalTextParts.join('\n\n').trim() || 'Completed worktree changes.';
    params.input.onEvent({ type: 'assistant', text: redactWithKey(assistantText, params.apiKey) });
    if (totalIn > 0 || totalOut > 0) {
      params.input.onEvent({
        type: 'usage',
        inputTokens: totalIn,
        outputTokens: totalOut,
        ...(totalCache > 0 ? { cacheReadTokens: totalCache } : {}),
        totalTokens: totalIn + totalOut,
        model: resolvedModel,
        durationMs: Date.now() - params.startedAt,
      });
    }
    return true;
  }

  private async runAnthropicLoop(params: {
    baseUrl: string;
    apiKey: string | null;
    model: string;
    systemPrompt: string;
    enableCodingTools: boolean;
    input: StartTurnInput;
    signal: AbortSignal;
    startedAt: number;
  }): Promise<boolean> {
    const endpoint = resolveAnthropicMessagesUrl(params.baseUrl);
    const messages: Array<Record<string, unknown>> = [
      { role: 'user', content: params.input.prompt },
    ];
    let totalIn = 0;
    let totalOut = 0;
    let totalCache = 0;
    let resolvedModel = params.model;
    const finalTextParts: string[] = [];

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'anthropic-version': '2023-06-01',
      };
      if (params.apiKey) {
        headers['x-api-key'] = params.apiKey;
      }
      const body: Record<string, unknown> = {
        model: params.model,
        max_tokens: 4096,
        system: params.systemPrompt,
        messages,
      };
      if (params.enableCodingTools) {
        body.tools = ANTHROPIC_CODING_TOOLS;
      }

      const response = await this.fetchFn(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: params.signal,
      });

      const rawBody = await response.text();
      if (response.status === 429) {
        params.input.onEvent({
          type: 'rate-limit',
          message: redactWithKey(rawBody.slice(0, 300) || 'HTTP 429 rate limit exceeded.', params.apiKey),
          resetAt: null,
        });
        return false;
      }
      if (!response.ok) {
        params.input.onEvent({
          type: 'error',
          message: redactWithKey(`HTTP ${response.status}: ${rawBody.slice(0, 400) || response.statusText}`, params.apiKey),
        });
        return false;
      }

      const payload = safeJsonParse(rawBody) as Record<string, unknown>;
      if (typeof payload.model === 'string' && payload.model.trim()) {
        resolvedModel = payload.model.trim();
      }
      if (payload.usage && typeof payload.usage === 'object') {
        const u = payload.usage as Record<string, unknown>;
        totalIn += asNonNegInt(u.input_tokens);
        totalOut += asNonNegInt(u.output_tokens);
        totalCache += asNonNegInt(u.cache_read_input_tokens);
      }

      const blocks = Array.isArray(payload.content) ? payload.content : [];
      const textBlocks: string[] = [];
      const toolUses: Array<{ id: string; name: string; input: unknown }> = [];

      for (const block of blocks) {
        if (!block || typeof block !== 'object') continue;
        const b = block as Record<string, unknown>;
        if (b.type === 'text' && typeof b.text === 'string' && b.text.trim()) {
          textBlocks.push(b.text.trim());
        } else if (b.type === 'tool_use' && typeof b.name === 'string') {
          toolUses.push({
            id: typeof b.id === 'string' && b.id ? b.id : randomUUID(),
            name: b.name,
            input: b.input,
          });
        }
      }

      if (textBlocks.length > 0 && toolUses.length === 0) {
        finalTextParts.push(textBlocks.join('\n\n'));
      }

      if (!params.enableCodingTools || toolUses.length === 0) {
        break;
      }

      messages.push({ role: 'assistant', content: blocks });
      const toolResults: Array<Record<string, unknown>> = [];
      for (const tu of toolUses) {
        params.input.onEvent({ type: 'progress', summary: `Tool: ${tu.name}` });
        const result = await executeWorktreeTool(params.input.cwd, tu.name, tu.input);
        toolResults.push({
          type: 'tool_result',
          tool_use_id: tu.id,
          content: result,
        });
      }
      messages.push({ role: 'user', content: toolResults });
    }

    const assistantText = finalTextParts.join('\n\n').trim() || 'Completed worktree changes.';
    params.input.onEvent({ type: 'assistant', text: redactWithKey(assistantText, params.apiKey) });
    if (totalIn > 0 || totalOut > 0) {
      params.input.onEvent({
        type: 'usage',
        inputTokens: totalIn,
        outputTokens: totalOut,
        ...(totalCache > 0 ? { cacheReadTokens: totalCache } : {}),
        totalTokens: totalIn + totalOut,
        model: resolvedModel,
        durationMs: Date.now() - params.startedAt,
      });
    }
    return true;
  }
}
