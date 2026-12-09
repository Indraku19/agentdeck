import { skillCatalog, readAssignedSkill, SKILL_TOOL } from "../skills.ts";
import { randomUUID } from 'node:crypto';
import { BaseChatModel } from '@langchain/core/language_models/chat_models';
import {
  AIMessage,
  HumanMessage,
  SystemMessage,
  isAIMessage,
  isHumanMessage,
  isSystemMessage,
  isToolMessage,
} from '@langchain/core/messages';
import type { BaseMessage } from '@langchain/core/messages';
import type { ChatResult } from '@langchain/core/outputs';
import { tool } from '@langchain/core/tools';
import { Annotation, END, MessagesAnnotation, START, StateGraph } from '@langchain/langgraph';
import { ToolNode } from '@langchain/langgraph/prebuilt';
import { readAccountApiKey } from '../../core/secrets.ts';
import { redactSecrets } from '../../server/validation.ts';
import type { AgyCapabilities, RunningTurnHandle, RuntimeAdapter, StartTurnInput } from './agy-adapter.ts';
import {
  ANTHROPIC_CODING_TOOLS,
  OPENAI_CODING_TOOLS,
  executeWorktreeTool,
} from './worktree-tools.ts';

const BUSINESS_TOOL = { type: 'function' as const, function: { name: 'propose_business_changes', description: 'Submit scoped local business record changes. Default policy requires owner approval; this never publishes or pays anything.', parameters: { type: 'object', properties: { summary: { type: 'string' }, changes: { type: 'array', maxItems: 20, items: { type: 'object', properties: { operation: { type: 'string', enum: ['create','update','archive','restore'] }, kind: { type: 'string' }, recordId: { type: 'string' }, expectedVersion: { type: 'integer' }, title: { type: 'string' }, status: { type: 'string' }, fields: { type: 'object' } }, required: ['operation','kind'], additionalProperties: false } } }, required: ['summary','changes'], additionalProperties: false } } };

const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000;
const MAX_TOOL_ROUNDS = 16;

type FetchLike = typeof fetch;
type HttpCompatProvider = 'openai-compat' | 'anthropic-compat';

class HttpProviderError extends Error {
  readonly kind: 'rate-limit' | 'error';

  constructor(kind: 'rate-limit' | 'error', message: string) {
    super(message);
    this.kind = kind;
  }
}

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

function asArgsRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function messageText(msg: BaseMessage): string {
  if (typeof msg.content === 'string') return msg.content;
  if (Array.isArray(msg.content)) {
    return msg.content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && 'text' in part && typeof part.text === 'string') return part.text;
        return '';
      })
      .filter(Boolean)
      .join('\n\n');
  }
  return '';
}

function toOpenAiMessages(messages: BaseMessage[]): Array<Record<string, unknown>> {
  return messages.map((msg) => {
    if (isSystemMessage(msg)) return { role: 'system', content: messageText(msg) };
    if (isHumanMessage(msg)) return { role: 'user', content: messageText(msg) };
    if (isToolMessage(msg)) {
      return {
        role: 'tool',
        tool_call_id: msg.tool_call_id,
        content: messageText(msg),
      };
    }
    if (isAIMessage(msg)) {
      const entry: Record<string, unknown> = { role: 'assistant', content: messageText(msg) };
      if (msg.tool_calls && msg.tool_calls.length > 0) {
        entry.tool_calls = msg.tool_calls.map((tc) => ({
          id: tc.id ?? randomUUID(),
          type: 'function',
          function: {
            name: tc.name,
            arguments: JSON.stringify(tc.args ?? {}),
          },
        }));
      }
      return entry;
    }
    return { role: 'user', content: messageText(msg) };
  });
}

function toAnthropicPayload(messages: BaseMessage[]): {
  system: string;
  messages: Array<Record<string, unknown>>;
} {
  const systemParts: string[] = [];
  const wireMessages: Array<Record<string, unknown>> = [];

  for (const msg of messages) {
    if (isSystemMessage(msg)) {
      const text = messageText(msg).trim();
      if (text) systemParts.push(text);
      continue;
    }
    if (isHumanMessage(msg)) {
      wireMessages.push({ role: 'user', content: messageText(msg) });
      continue;
    }
    if (isAIMessage(msg)) {
      const blocks: Array<Record<string, unknown>> = [];
      const text = messageText(msg).trim();
      if (text) blocks.push({ type: 'text', text });
      for (const tc of msg.tool_calls ?? []) {
        blocks.push({
          type: 'tool_use',
          id: tc.id ?? randomUUID(),
          name: tc.name,
          input: tc.args ?? {},
        });
      }
      wireMessages.push({
        role: 'assistant',
        content: blocks.length > 0 ? blocks : [{ type: 'text', text: '' }],
      });
      continue;
    }
    if (isToolMessage(msg)) {
      const item = {
        type: 'tool_result',
        tool_use_id: msg.tool_call_id,
        content: messageText(msg),
      };
      const prev = wireMessages.at(-1);
      if (prev && prev.role === 'user' && Array.isArray(prev.content)) {
        (prev.content as Array<Record<string, unknown>>).push(item);
      } else {
        wireMessages.push({ role: 'user', content: [item] });
      }
    }
  }

  return { system: systemParts.join('\n\n'), messages: wireMessages };
}

class CompatHttpChatModel extends BaseChatModel {
  private readonly provider: HttpCompatProvider;
  private readonly baseUrl: string;
  private readonly apiKey: string | null;
  private readonly model: string;
  private readonly enableCodingTools: boolean;
  private readonly businessTools: boolean;
  private readonly skillTools: boolean;
  private readonly fetchFn: FetchLike;
  private readonly signal: AbortSignal;

  constructor(options: {
    provider: HttpCompatProvider;
    baseUrl: string;
    apiKey: string | null;
    model: string;
    enableCodingTools: boolean;
    businessTools?: boolean;
    skillTools?: boolean;
    fetchFn: FetchLike;
    signal: AbortSignal;
  }) {
    super({ disableStreaming: true });
    this.provider = options.provider;
    this.baseUrl = options.baseUrl;
    this.apiKey = options.apiKey;
    this.model = options.model;
    this.enableCodingTools = options.enableCodingTools;
    this.businessTools = options.businessTools ?? false;
    this.skillTools = options.skillTools ?? false;
    this.fetchFn = options.fetchFn;
    this.signal = options.signal;
  }

  _llmType(): string {
    return this.provider;
  }

  async _generate(messages: BaseMessage[]): Promise<ChatResult> {
    if (this.provider === 'anthropic-compat') {
      return this.generateAnthropic(messages);
    }
    return this.generateOpenAi(messages);
  }

  private async postJson(endpoint: string, headers: Record<string, string>, body: Record<string, unknown>) {
    const response = await this.fetchFn(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: this.signal,
    });
    const rawBody = await response.text();
    if (response.status === 429) {
      throw new HttpProviderError(
        'rate-limit',
        redactWithKey(rawBody.slice(0, 300) || 'HTTP 429 rate limit exceeded.', this.apiKey),
      );
    }
    if (!response.ok) {
      throw new HttpProviderError(
        'error',
        redactWithKey(`HTTP ${response.status}: ${rawBody.slice(0, 400) || response.statusText}`, this.apiKey),
      );
    }
    return safeJsonParse(rawBody) as Record<string, unknown>;
  }

  private async generateOpenAi(messages: BaseMessage[]): Promise<ChatResult> {
    const endpoint = resolveOpenAiChatUrl(this.baseUrl);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.apiKey) headers.Authorization = `Bearer ${this.apiKey}`;
    const body: Record<string, unknown> = {
      model: this.model,
      messages: toOpenAiMessages(messages),
    };
    if (this.enableCodingTools) {
      body.tools = [...OPENAI_CODING_TOOLS, ...(this.businessTools ? [BUSINESS_TOOL] : [])];
      body.tool_choice = 'auto';
    }

    if (this.businessTools && !this.enableCodingTools) body.tools = [BUSINESS_TOOL];

    if (this.skillTools) {
      body.tools = [...(Array.isArray(body.tools) ? body.tools : []), SKILL_TOOL];
      body.tool_choice = 'auto';
    }
    const payload = await this.postJson(endpoint, headers, body);
    const resolvedModel = typeof payload.model === 'string' && payload.model.trim() ? payload.model.trim() : this.model;
    const u = payload.usage && typeof payload.usage === 'object' ? (payload.usage as Record<string, unknown>) : undefined;
    const promptDetails = u?.prompt_tokens_details && typeof u.prompt_tokens_details === 'object'
      ? (u.prompt_tokens_details as Record<string, unknown>)
      : undefined;
    const inputTokens = asNonNegInt(u?.prompt_tokens ?? u?.input_tokens);
    const outputTokens = asNonNegInt(u?.completion_tokens ?? u?.output_tokens);
    const cacheRead = asNonNegInt(promptDetails?.cached_tokens ?? u?.cache_read_input_tokens);

    const choices = Array.isArray(payload.choices) ? payload.choices : [];
    const first = choices[0] && typeof choices[0] === 'object' ? (choices[0] as Record<string, unknown>) : undefined;
    const msg = first?.message && typeof first.message === 'object' ? (first.message as Record<string, unknown>) : undefined;
    if (!msg) {
      throw new HttpProviderError('error', 'Provider returned an empty response.');
    }

    const textContent = typeof msg.content === 'string' ? msg.content.trim() : '';
    const rawToolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
    const toolCalls = (this.enableCodingTools || this.businessTools || this.skillTools)
      ? rawToolCalls
          .filter((tc): tc is Record<string, unknown> => Boolean(tc && typeof tc === 'object'))
          .map((call) => {
            const fn = call.function && typeof call.function === 'object'
              ? (call.function as Record<string, unknown>)
              : {};
            const parsedArgs = typeof fn.arguments === 'string' ? safeJsonParse(fn.arguments) : fn.arguments;
            return {
              id: typeof call.id === 'string' && call.id ? call.id : randomUUID(),
              name: typeof fn.name === 'string' ? fn.name : 'unknown',
              args: asArgsRecord(parsedArgs),
              type: 'tool_call' as const,
            };
          })
      : [];

    const aiMessage = new AIMessage({
      content: textContent,
      tool_calls: toolCalls,
      response_metadata: { model: resolvedModel },
      usage_metadata: {
        input_tokens: inputTokens,
        output_tokens: outputTokens,
        total_tokens: inputTokens + outputTokens,
        ...(cacheRead > 0 ? { input_token_details: { cache_read: cacheRead } } : {}),
      },
    });
    return { generations: [{ text: textContent, message: aiMessage }] };
  }

  private async generateAnthropic(messages: BaseMessage[]): Promise<ChatResult> {
    const endpoint = resolveAnthropicMessagesUrl(this.baseUrl);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'anthropic-version': '2023-06-01',
    };
    if (this.apiKey) headers['x-api-key'] = this.apiKey;
    const { system, messages: wireMessages } = toAnthropicPayload(messages);
    const body: Record<string, unknown> = {
      model: this.model,
      max_tokens: 4096,
      system,
      messages: wireMessages,
    };
    if (this.enableCodingTools) {
      body.tools = [...ANTHROPIC_CODING_TOOLS, ...(this.businessTools ? [{ name: BUSINESS_TOOL.function.name, description: BUSINESS_TOOL.function.description, input_schema: BUSINESS_TOOL.function.parameters }] : [])];
    }

    if (this.businessTools && !this.enableCodingTools) body.tools = [{ name: BUSINESS_TOOL.function.name, description: BUSINESS_TOOL.function.description, input_schema: BUSINESS_TOOL.function.parameters }];
    if (this.skillTools) body.tools = [...(Array.isArray(body.tools) ? body.tools : []), { name: SKILL_TOOL.function.name, description: SKILL_TOOL.function.description, input_schema: SKILL_TOOL.function.parameters }];
    const payload = await this.postJson(endpoint, headers, body);
    const resolvedModel = typeof payload.model === 'string' && payload.model.trim() ? payload.model.trim() : this.model;
    const u = payload.usage && typeof payload.usage === 'object' ? (payload.usage as Record<string, unknown>) : undefined;
    const inputTokens = asNonNegInt(u?.input_tokens);
    const outputTokens = asNonNegInt(u?.output_tokens);
    const cacheRead = asNonNegInt(u?.cache_read_input_tokens);

    const blocks = Array.isArray(payload.content) ? payload.content : [];
    const textBlocks: string[] = [];
    const toolCalls: Array<{ id: string; name: string; args: Record<string, unknown>; type: 'tool_call' }> = [];

    for (const block of blocks) {
      if (!block || typeof block !== 'object') continue;
      const b = block as Record<string, unknown>;
      if (b.type === 'text' && typeof b.text === 'string' && b.text.trim()) {
        textBlocks.push(b.text.trim());
      } else if ((this.enableCodingTools || this.businessTools || this.skillTools) && b.type === 'tool_use' && typeof b.name === 'string') {
        toolCalls.push({
          id: typeof b.id === 'string' && b.id ? b.id : randomUUID(),
          name: b.name,
          args: asArgsRecord(b.input),
          type: 'tool_call',
        });
      }
    }

    const textContent = textBlocks.join('\n\n');
    const aiMessage = new AIMessage({
      content: textContent,
      tool_calls: toolCalls,
      response_metadata: { model: resolvedModel },
      usage_metadata: {
        input_tokens: inputTokens,
        output_tokens: outputTokens,
        total_tokens: inputTokens + outputTokens,
        ...(cacheRead > 0 ? { input_token_details: { cache_read: cacheRead } } : {}),
      },
    });
    return { generations: [{ text: textContent, message: aiMessage }] };
  }
}

const AgentLoopState = Annotation.Root({
  ...MessagesAnnotation.spec,
  rounds: Annotation<number>({
    reducer: (_, next) => next,
    default: () => 0,
  }),
});

function buildLangChainWorktreeTools(cwd: string, onProgress: (summary: string) => void) {
  return OPENAI_CODING_TOOLS.map((spec) =>
    tool(
      async (args: Record<string, unknown>) => {
        onProgress(`Tool: ${spec.function.name}`);
        return executeWorktreeTool(cwd, spec.function.name, args);
      },
      {
        name: spec.function.name,
        description: spec.function.description,
        schema: spec.function.parameters as Record<string, unknown>,
      },
    ),
  );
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
    const provider: HttpCompatProvider = input.provider === 'anthropic-compat' ? 'anthropic-compat' : 'openai-compat';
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
          'You are an AI team member working on an assigned task inside an isolated workspace.',
          'Use the provided tools (list_files, read_file, write_file, edit_file, run_command) to inspect inputs, produce the requested files or project changes, and verify your work.',
          'Never fabricate tool results or claim files were edited without actually calling write_file or edit_file.',
        ].join(' ')
      : 'You are participating in a project planning and review discussion. Reply concisely and accurately.';

    const startedAt = Date.now();
    input.onEvent({ type: 'conversation', conversationId: input.conversationId ?? `http-${randomUUID()}` });
    input.onEvent({ type: 'progress', summary: `Calling ${provider} (${model})` });

    const chatModel = new CompatHttpChatModel({
      provider,
      baseUrl,
      apiKey,
      model,
      enableCodingTools,
      businessTools: Boolean(input.proposeBusinessChanges),
      skillTools: Boolean(input.skills?.length),
      fetchFn: this.fetchFn,
      signal,
    });

    const lcTools = enableCodingTools
      ? buildLangChainWorktreeTools(input.cwd, (summary) => input.onEvent({ type: 'progress', summary }))
      : [];

    if (input.skills?.length) lcTools.push(tool(async (args: Record<string, unknown>) => {
      if (signal.aborted) throw new Error('Turn stopped.');
      input.onEvent({ type: 'progress', summary: 'Reading an assigned skill' });
      return readAssignedSkill(input.skills!, args);
    }, { name: SKILL_TOOL.function.name, description: SKILL_TOOL.function.description, schema: SKILL_TOOL.function.parameters as Record<string, unknown> }));

    if(input.proposeBusinessChanges) lcTools.push(tool(async (args: Record<string, unknown>) => {
      if(signal.aborted) throw new Error('Turn stopped.');
      return JSON.stringify(input.proposeBusinessChanges!(args));
    }, {name: BUSINESS_TOOL.function.name, description: BUSINESS_TOOL.function.description, schema: BUSINESS_TOOL.function.parameters as Record<string, unknown>}));

    const workflow = new StateGraph(AgentLoopState)
      .addNode('model', async (state) => {
        const reply = await chatModel.invoke(state.messages, { signal, callbacks: [] });
        return { messages: [reply], rounds: state.rounds + 1 };
      })
      .addNode('tools', new ToolNode(lcTools))
      .addEdge(START, 'model')
      .addConditionalEdges('model', (state) => {
        const last = state.messages.at(-1);
        if (
          (enableCodingTools || Boolean(input.proposeBusinessChanges) || Boolean(input.skills?.length)) &&
          last &&
          isAIMessage(last) &&
          (last.tool_calls?.length ?? 0) > 0 &&
          state.rounds < MAX_TOOL_ROUNDS
        ) {
          return 'tools';
        }
        return END;
      })
      .addEdge('tools', 'model')
      .compile();

    let result: typeof AgentLoopState.State;
    try {
      result = await workflow.invoke(
        { messages: [new SystemMessage(systemPrompt), new HumanMessage(input.prompt + skillCatalog(input.skills ?? []))], rounds: 0 },
        { callbacks: [], recursionLimit: MAX_TOOL_ROUNDS * 2 + 4, signal },
      );
    } catch (error) {
      if (error instanceof HttpProviderError) {
        if (error.kind === 'rate-limit') {
          input.onEvent({ type: 'rate-limit', message: error.message, resetAt: null });
        } else {
          input.onEvent({ type: 'error', message: error.message });
        }
        return false;
      }
      throw error;
    }

    let totalIn = 0;
    let totalOut = 0;
    let totalCache = 0;
    let resolvedModel = model;
    const finalTextParts: string[] = [];

    for (const msg of result.messages) {
      if (!isAIMessage(msg)) continue;
      if (typeof msg.response_metadata?.model === 'string' && msg.response_metadata.model.trim()) {
        resolvedModel = msg.response_metadata.model.trim();
      }
      if (msg.usage_metadata) {
        totalIn += asNonNegInt(msg.usage_metadata.input_tokens);
        totalOut += asNonNegInt(msg.usage_metadata.output_tokens);
        totalCache += asNonNegInt(msg.usage_metadata.input_token_details?.cache_read);
      }
      const text = messageText(msg).trim();
      if (text && (msg.tool_calls?.length ?? 0) === 0) {
        finalTextParts.push(text);
      }
    }

    const assistantText = finalTextParts.join('\n\n').trim() || 'Completed worktree changes.';
    input.onEvent({ type: 'assistant', text: redactWithKey(assistantText, apiKey) });
    if (totalIn > 0 || totalOut > 0) {
      input.onEvent({
        type: 'usage',
        inputTokens: totalIn,
        outputTokens: totalOut,
        ...(totalCache > 0 ? { cacheReadTokens: totalCache } : {}),
        totalTokens: totalIn + totalOut,
        model: resolvedModel,
        durationMs: Date.now() - startedAt,
      });
    }
    return true;
  }
}
