import { parseSkill } from "./skills.ts";
import { parseStudioCommand } from './studio.ts';
import { isMaxConcurrency, MAX_CONFIGURABLE_CONCURRENCY } from "../../shared/domain/concurrency.ts";
import { DeckError } from '../core/errors.ts';
import { accountProviders, agentRoles, columns, workflowModes } from '../../shared/types/workspace.ts';
import type { AccountId, AccountProvider, AgentRole, AuthGateState, AuthMode, WorkflowMode } from '../../shared/types/workspace.ts';
import type { LoginMethod, ProjectRepoInput, TaskPatch, WorkspaceCommand } from '../../shared/types/commands.ts';

export function invalid(message = 'Invalid workspace command.'): never { throw new DeckError('INVALID_COMMAND', message); }
export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
  return value as Record<string, unknown>;
}
export function keys(value: Record<string, unknown>, allowed: string[]) {
  if (Object.keys(value).some(key => !allowed.includes(key))) invalid('Unexpected command fields.');
}
export function redactSecrets(value: string): string {
  return value
    .replace(/\b(?:ya29\.[\w.-]+|gh[pousr]_[\w]+|github_pat_[\w]+|GOCSPX-[\w-]+|AIza[0-9A-Za-z_-]{20,}|sk-[A-Za-z0-9_-]{16,})\b/g, '[credential redacted]')
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, '[credential redacted]')
    .replace(/\bBearer\s+[^\s"'<>]+/gi, 'Bearer [redacted]')
    .replace(/(["']?\b(?:access_token|refresh_token|id_token|authorization_code|client_secret|authorization code|api_key|password)\b["']?\s*[:=]\s*["']?)[^\s"',}<>]+/gi, '$1[redacted]')
    .replace(/https?:\/\/(?:accounts\.google\.com|antigravity\.google|claude\.com|claude\.ai|platform\.claude\.com|console\.anthropic\.com|auth\.openai\.com)\/[^\s<>"']*(?:oauth|auth)[^\s<>"']*/gi, '[authorization URL redacted]')
    .replace(/([?&](?:code|access_token|refresh_token|id_token|client_secret)=)[^&#\s"'<>]+/gi, '$1[redacted]');
}
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}
export function text(value: unknown, max = 8000): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max || value.includes('\0')) invalid('Text is missing or exceeds its allowed size.');
  return redactSecrets(value.trim());
}
export function account(value: unknown, nullable = false): AccountId | null {
  if (nullable && value === null) return null;
  if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9-]{0,31}$/.test(value)) invalid('Invalid account ID.');
  return value;
}
function parseAgentId(value: unknown, nullable = false): string | null {
  if (nullable && value === null) return null;
  if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,31}$/.test(value)) invalid('Invalid agent ID.');
  return value;
}
function parseAgentHandle(value: unknown): string {
  if (typeof value !== 'string') invalid('Invalid agent handle.');
  const normalized = value.trim().replace(/^@/, '').toLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]{0,23}$/.test(normalized) || normalized === 'all') {
    invalid('Agent handle must be 1–24 lowercase letters, digits, - or _, and cannot be "all".');
  }
  return normalized;
}
function parseAgentRole(value: unknown): AgentRole {
  if (typeof value !== 'string' || !agentRoles.includes(value as AgentRole)) invalid('Unknown agent role.');
  return value as AgentRole;
}
function parseAgentModel(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== 'string') invalid('Invalid agent model.');
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (!/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,119}$/.test(trimmed)) {
    invalid('Model ID must be 1–120 alphanumeric characters (with ., _, :, /, or -).');
  }
  return trimmed;
}
export function projectId(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(value)) invalid('Invalid project ID.');
  return value;
}
function repoName(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9._-]{1,80}$/.test(value)) invalid('Invalid repository name.');
  return value;
}
function repoPath(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== 'string' || !value.trim() || value.length > 1024 || value.includes('\0')) invalid('Invalid repository path.');
  return value.trim();
}
function parseCheckCommand(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== 'string') invalid('Check command must be a string or null.');
  if (/[\0\r\n]/.test(value)) invalid('Check command cannot contain newlines or null bytes.');
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 500) invalid('Check command must be 1–500 characters.');
  return trimmed;
}
function parseDependencies(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 20) invalid('Dependencies must be an array of up to 20 task IDs.');
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || !/^[A-Za-z0-9-]{1,80}$/.test(item)) invalid('Invalid dependency task ID.');
    if (!seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}
function parseWorkflowMode(value: unknown): WorkflowMode {
  if (typeof value !== 'string' || !workflowModes.includes(value as WorkflowMode)) invalid('Unknown workflow mode.');
  return value as WorkflowMode;
}
function parseRepositories(value: unknown): ProjectRepoInput[] {
  if (!Array.isArray(value) || value.length > 12) invalid('Provide up to 12 repositories.');
  const seen = new Set<string>();
  return value.map(item => {
    const r = object(item);
    keys(r, ['name', 'path', 'checkCommand', 'kind', 'initGit']);
    const name = repoName(r.name);
    if (seen.has(name)) invalid('Duplicate repository name.');
    seen.add(name);
    if ('kind' in r && r.kind !== undefined && r.kind !== 'git' && r.kind !== 'local') {
      invalid('Unknown repository kind.');
    }
    if ('initGit' in r && r.initGit !== undefined && typeof r.initGit !== 'boolean') {
      invalid('Invalid initGit flag.');
    }
    return {
      name,
      path: repoPath(r.path),
      ...('checkCommand' in r ? { checkCommand: parseCheckCommand(r.checkCommand) } : {}),
      ...(r.kind !== undefined ? { kind: r.kind as 'git' | 'local' } : {}),
      ...(r.initGit !== undefined ? { initGit: r.initGit as boolean } : {}),
    };
  });
}
export function parsePickFolderBody(input: unknown): { defaultPath?: string } {
  const data = object(input);
  keys(data, ['defaultPath']);
  if ('defaultPath' in data && data.defaultPath !== undefined && data.defaultPath !== null) {
    if (
      typeof data.defaultPath !== 'string' ||
      data.defaultPath.length > 1024 ||
      data.defaultPath.includes('\0')
    ) {
      invalid('Default folder path is invalid.');
    }
    const trimmed = data.defaultPath.trim();
    if (trimmed) return { defaultPath: trimmed };
  }
  return {};
}
export function parseCheckRunBody(input: unknown): { command?: string } {
  const data = object(input);
  keys(data, ['command']);
  if ('command' in data) {
    const parsed = parseCheckCommand(data.command);
    if (!parsed) invalid('Check command cannot be empty.');
    return { command: parsed };
  }
  return {};
}
export function parseRoomMessageBody(input: unknown): { text: string; autoDelegate?: boolean } {
  const data = object(input);
  keys(data, ['text', 'autoDelegate']);
  if ('autoDelegate' in data && typeof data.autoDelegate !== 'boolean') {
    invalid('Invalid autoDelegate flag.');
  }
  return {
    text: text(data.text, 8000),
    ...(typeof data.autoDelegate === 'boolean' ? { autoDelegate: data.autoDelegate } : {}),
  };
}
export function parseInterruptBody(input: unknown): { text: string } {
  const data = object(input);
  keys(data, ['text']);
  return { text: text(data.text, 16000) };
}
export function parseRoomDelegateBody(input: unknown): { goal: string; autoDelegate?: boolean } {
  const data = object(input);
  keys(data, ['goal', 'autoDelegate']);
  if ('autoDelegate' in data && typeof data.autoDelegate !== 'boolean') {
    invalid('Invalid autoDelegate flag.');
  }
  return {
    goal: text(data.goal, 4000),
    ...(typeof data.autoDelegate === 'boolean' ? { autoDelegate: data.autoDelegate } : {}),
  };
}
function parseTokenBudget(value: unknown): number | null {
  if (value === null) return null;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1000 || value > 100_000_000) {
    invalid('Token budget must be null or an integer between 1,000 and 100,000,000.');
  }
  return value;
}
function parseWindowLimit(value: unknown, max: number, label: string): number | null {
  if (value === null) return null;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1000 || value > max) {
    invalid(`${label} must be null or an integer between 1,000 and ${max.toLocaleString()}.`);
  }
  return value;
}
function parseIsoDateOnly(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== 'string') invalid('Pro expiration date must be a YYYY-MM-DD string or null.');
  const trimmed = value.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) invalid('Pro expiration date must use YYYY-MM-DD format.');
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() + 1 !== month ||
    utc.getUTCDate() !== day
  ) {
    invalid('Pro expiration date is not a valid calendar date.');
  }
  return trimmed;
}
export function parseDispatchItem(input: unknown): { taskId?: string; dispatchId?: string; workflowMode?: 'plan' | 'accept-edits' | 'auto' } {
  const data = object(input);
  keys(data, ['taskId', 'dispatchId', 'workflowMode']);
  const result: { taskId?: string; dispatchId?: string; workflowMode?: 'plan' | 'accept-edits' | 'auto' } = {};
  if ('taskId' in data) result.taskId = text(data.taskId, 80);
  if ('dispatchId' in data) result.dispatchId = text(data.dispatchId, 80);
  if (!result.taskId && !result.dispatchId) invalid('Provide taskId or dispatchId.');
  if ('workflowMode' in data) {
    if (!['plan', 'accept-edits', 'auto'].includes(data.workflowMode as string)) invalid('Unknown workflow mode.');
    result.workflowMode = data.workflowMode as 'plan' | 'accept-edits' | 'auto';
  }
  return result;
}
export function parseDispatchParallelBody(input: unknown): Array<{ taskId?: string; dispatchId?: string; workflowMode?: 'plan' | 'accept-edits' | 'auto' }> {
  const data = object(input);
  keys(data, ['items']);
  if (!Array.isArray(data.items) || data.items.length < 1 || data.items.length > MAX_CONFIGURABLE_CONCURRENCY) {
    invalid(`Provide 1 to ${MAX_CONFIGURABLE_CONCURRENCY} items to run in parallel.`);
  }
  return data.items.map(parseDispatchItem);
}
export function parseProvider(value: unknown): AccountProvider {
  if (typeof value !== 'string' || !accountProviders.includes(value as AccountProvider)) {
    invalid('Unknown account provider. Choose antigravity, claude, codex, openai-compat, or anthropic-compat.');
  }
  return value as AccountProvider;
}
function parseAuthMode(value: unknown): AuthMode {
  if (value !== 'subscription' && value !== 'api-key') {
    invalid('Auth mode must be subscription or api-key.');
  }
  return value;
}
export function parseBaseUrl(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== 'string') invalid('Base URL must be a string or null.');
  const trimmed = value.trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  if (trimmed.length > 240 || /[\0\r\n\s]/.test(trimmed)) {
    invalid('Base URL must be a valid URL up to 240 characters without spaces.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    invalid('Base URL must be a valid http:// or https:// URL.');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    invalid('Base URL must use http:// or https://.');
  }
  if (parsed.username || parsed.password) {
    invalid('Base URL cannot embed credentials.');
  }
  return trimmed;
}
export function parseAvailableModels(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 100) {
    invalid('Available models must be an array of up to 100 model IDs.');
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') invalid('Model ID must be a string.');
    const trimmed = item.trim();
    if (!trimmed) continue;
    if (!/^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,119}$/.test(trimmed)) {
      invalid('Model ID must be 1–120 valid model characters.');
    }
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out;
}
export function parseApiKey(value: unknown): string {
  if (typeof value !== 'string') invalid('API key must be a string.');
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 512 || /[\0\r\n]/.test(trimmed)) {
    invalid('API key must be 1–512 characters without newlines or control characters.');
  }
  return trimmed;
}
export function parseAccountApiKeyBody(input: unknown): {
  apiKey?: string;
  baseUrl?: string | null;
  availableModels?: string[];
  verify?: boolean;
} {
  const data = object(input);
  keys(data, ['apiKey', 'baseUrl', 'availableModels', 'verify']);
  const out: {
    apiKey?: string;
    baseUrl?: string | null;
    availableModels?: string[];
    verify?: boolean;
  } = {};
  if ('apiKey' in data && data.apiKey !== undefined && data.apiKey !== null && String(data.apiKey).trim() !== '') {
    out.apiKey = parseApiKey(data.apiKey);
  }
  if ('baseUrl' in data) out.baseUrl = parseBaseUrl(data.baseUrl);
  if ('availableModels' in data && data.availableModels !== undefined) {
    out.availableModels = parseAvailableModels(data.availableModels);
  }
  if ('verify' in data) {
    if (typeof data.verify !== 'boolean') invalid('Invalid verify flag.');
    out.verify = data.verify;
  }
  if (!out.apiKey && out.baseUrl === undefined && out.availableModels === undefined) {
    invalid('Provide an API key, base URL, or models to update.');
  }
  return out;
}
export function parseProbeModelsBody(input: unknown): {
  provider: AccountProvider;
  baseUrl: string;
  apiKey?: string;
  accountId?: string;
} {
  const data = object(input);
  keys(data, ['provider', 'baseUrl', 'apiKey', 'accountId']);
  const provider = parseProvider(data.provider);
  const baseUrl = parseBaseUrl(data.baseUrl);
  if (!baseUrl) invalid('Base URL is required to fetch models.');
  const out: { provider: AccountProvider; baseUrl: string; apiKey?: string; accountId?: string } = {
    provider,
    baseUrl,
  };
  if ('apiKey' in data && typeof data.apiKey === 'string' && data.apiKey.trim()) {
    out.apiKey = parseApiKey(data.apiKey);
  }
  if ('accountId' in data && data.accountId !== undefined && data.accountId !== null) {
    out.accountId = account(data.accountId)!;
  }
  return out;
}
function parseLoginMethod(value: unknown): LoginMethod {
  if (value !== 'browser' && value !== 'device-code') {
    invalid('Unknown login method.');
  }
  return value;
}
export function parseLoginStartBody(input: unknown): { provider?: AccountProvider; method?: LoginMethod } {
  const data = object(input);
  keys(data, ['provider', 'method']);
  const out: { provider?: AccountProvider; method?: LoginMethod } = {};
  if ('provider' in data && data.provider !== undefined) out.provider = parseProvider(data.provider);
  if ('method' in data && data.method !== undefined) out.method = parseLoginMethod(data.method);
  return out;
}
export function parseLoginLaunchBody(input: unknown): { provider?: AccountProvider; method?: LoginMethod } {
  const data = object(input);
  keys(data, ['provider', 'method']);
  const out: { provider?: AccountProvider; method?: LoginMethod } = {};
  if ('provider' in data && data.provider !== undefined) out.provider = parseProvider(data.provider);
  if ('method' in data && data.method !== undefined) out.method = parseLoginMethod(data.method);
  return out;
}
export function parseLoginCompleteBody(input: unknown): { flowId: string; answer: string } {
  const data = object(input);
  keys(data, ['flowId', 'answer']);
  if (typeof data.flowId !== 'string' || !/^[a-zA-Z0-9-]{16,80}$/.test(data.flowId)) {
    invalid('Invalid login flow ID.');
  }
  if (typeof data.answer !== 'string' || !data.answer.trim() || data.answer.length > 16384 || data.answer.includes('\0')) {
    invalid('Verification code or callback URL is invalid.');
  }
  return { flowId: data.flowId, answer: data.answer };
}
export function parseLoginCancelBody(input: unknown): { flowId?: string } {
  const data = object(input);
  keys(data, ['flowId']);
  if ('flowId' in data) {
    if (typeof data.flowId !== 'string' || !/^[a-zA-Z0-9-]{16,80}$/.test(data.flowId)) {
      invalid('Invalid login flow ID.');
    }
    return { flowId: data.flowId };
  }
  return {};
}
function parseTags(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 16) invalid('Provide at most 16 tags.');
  return [...new Set(value.map(v => text(v, 40)))];
}
function roomId(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(value)) invalid('Invalid room ID.');
  return value;
}
function memberIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 100) invalid('Provide at most 100 room members.');
  const ids = value.map(v => parseAgentId(v)!);
  if (new Set(ids).size !== ids.length) invalid('Duplicate room member.');
  return ids;
}
export function parseCommand(input: unknown): WorkspaceCommand {
  const data = object(input);
  const type = data.type;
  if (typeof type === 'string' && type.startsWith('studio.')) return parseStudioCommand(data);
  switch (type) {
    case 'skill.import': keys(data, ['type', 'skill']); return { type, skill: parseSkill(data.skill) };
    case 'skill.delete': keys(data, ['type', 'skillId']); return { type, skillId: text(data.skillId, 96) };
    case 'room.create': {
      keys(data, ['type', 'projectId', 'name', 'purpose', 'memberIds', 'coordinatorId', 'reviewerId']);
      return { type, projectId: projectId(data.projectId), name: text(data.name, 80), purpose: text(data.purpose, 1000), memberIds: memberIds(data.memberIds), coordinatorId: parseAgentId(data.coordinatorId, true), reviewerId: parseAgentId(data.reviewerId, true) };
    }
    case 'room.update': {
      keys(data, ['type', 'projectId', 'roomId', 'name', 'purpose', 'memberIds', 'coordinatorId', 'reviewerId']);
      const result: Extract<WorkspaceCommand, { type: 'room.update' }> = { type, projectId: projectId(data.projectId), roomId: roomId(data.roomId) };
      if ('name' in data) result.name = text(data.name, 80);
      if ('purpose' in data) result.purpose = text(data.purpose, 1000);
      if ('memberIds' in data) result.memberIds = memberIds(data.memberIds);
      if ('coordinatorId' in data) result.coordinatorId = parseAgentId(data.coordinatorId, true);
      if ('reviewerId' in data) result.reviewerId = parseAgentId(data.reviewerId, true);
      if (Object.keys(result).length === 3) invalid();
      return result;
    }
    case 'room.archive':
      keys(data, ['type', 'projectId', 'roomId', 'archived']);
      if (typeof data.archived !== 'boolean') invalid('Invalid archive flag.');
      return { type, projectId: projectId(data.projectId), roomId: roomId(data.roomId), archived: data.archived };
    case 'account.reorder': {
      keys(data, ['type', 'accountIds']);
      if (!Array.isArray(data.accountIds) || data.accountIds.length === 0) invalid('Provide the complete account order.');
      const accountIds = data.accountIds.map(id => account(id)!);
      if (new Set(accountIds).size !== accountIds.length) invalid('Account order must not contain duplicates.');
      return { type, accountIds };
    }
    case 'account.create': {
      keys(data, ['type', 'id', 'name', 'label', 'color', 'provider', 'authMode', 'baseUrl', 'apiKeyHint', 'availableModels', 'tokenBudget', 'limit5hTokens', 'limitWeeklyTokens', 'proExpiresAt']);
      const color = data.color;
      if (color !== undefined && !['mint', 'blue', 'purple'].includes(color as string)) invalid('Unknown account color.');
      return {
        type,
        ...(data.id !== undefined ? { id: account(data.id)! } : {}),
        name: text(data.name, 60),
        ...(data.label !== undefined ? { label: text(data.label, 120) } : {}),
        ...(color ? { color: color as 'mint' | 'blue' | 'purple' } : {}),
        ...(data.provider !== undefined ? { provider: parseProvider(data.provider) } : {}),
        ...(data.authMode !== undefined ? { authMode: parseAuthMode(data.authMode) } : {}),
        ...(data.baseUrl !== undefined ? { baseUrl: parseBaseUrl(data.baseUrl) } : {}),
        ...(data.apiKeyHint !== undefined ? { apiKeyHint: data.apiKeyHint === null ? null : text(data.apiKeyHint, 40) } : {}),
        ...(data.availableModels !== undefined ? { availableModels: parseAvailableModels(data.availableModels) } : {}),
        ...(data.tokenBudget !== undefined ? { tokenBudget: parseTokenBudget(data.tokenBudget) } : {}),
        ...(data.limit5hTokens !== undefined ? { limit5hTokens: parseWindowLimit(data.limit5hTokens, 100_000_000, '5-hour token limit') } : {}),
        ...(data.limitWeeklyTokens !== undefined ? { limitWeeklyTokens: parseWindowLimit(data.limitWeeklyTokens, 1_000_000_000, 'Weekly token limit') } : {}),
        ...(data.proExpiresAt !== undefined ? { proExpiresAt: parseIsoDateOnly(data.proExpiresAt) } : {}),
      };
    }
    case 'account.update': {
      keys(data, ['type', 'accountId', 'name', 'label', 'color', 'provider', 'authMode', 'baseUrl', 'apiKeyHint', 'availableModels', 'tokenBudget', 'limit5hTokens', 'limitWeeklyTokens', 'proExpiresAt']);
      const result: Extract<WorkspaceCommand, { type: 'account.update' }> = {
        type,
        accountId: account(data.accountId)!,
      };
      if ('name' in data) result.name = text(data.name, 60);
      if ('label' in data) result.label = text(data.label, 120);
      if ('color' in data) {
        if (!['mint', 'blue', 'purple'].includes(data.color as string)) invalid('Unknown account color.');
        result.color = data.color as 'mint' | 'blue' | 'purple';
      }
      if ('provider' in data && data.provider !== undefined) result.provider = parseProvider(data.provider);
      if ('authMode' in data && data.authMode !== undefined) result.authMode = parseAuthMode(data.authMode);
      if ('baseUrl' in data) result.baseUrl = parseBaseUrl(data.baseUrl);
      if ('apiKeyHint' in data) result.apiKeyHint = data.apiKeyHint === null ? null : text(data.apiKeyHint, 40);
      if ('availableModels' in data && data.availableModels !== undefined) {
        result.availableModels = parseAvailableModels(data.availableModels);
      }
      if ('tokenBudget' in data) result.tokenBudget = parseTokenBudget(data.tokenBudget);
      if ('limit5hTokens' in data) result.limit5hTokens = parseWindowLimit(data.limit5hTokens, 100_000_000, '5-hour token limit');
      if ('limitWeeklyTokens' in data) result.limitWeeklyTokens = parseWindowLimit(data.limitWeeklyTokens, 1_000_000_000, 'Weekly token limit');
      if ('proExpiresAt' in data) result.proExpiresAt = parseIsoDateOnly(data.proExpiresAt);
      if (Object.keys(result).length === 2) invalid();
      return result;
    }
    case 'account.auth.set': {
      keys(data, ['type', 'accountId', 'authState', 'provider', 'agyVersion', 'cliVersion', 'note']);
      if (!['unverified', 'user-confirmed', 'collision-detected'].includes(data.authState as string)) invalid('Unknown auth state.');
      return {
        type,
        accountId: account(data.accountId)!,
        authState: data.authState as AuthGateState,
        ...(data.provider !== undefined ? { provider: parseProvider(data.provider) } : {}),
        ...(data.agyVersion !== undefined ? { agyVersion: text(data.agyVersion, 40) } : {}),
        ...(data.cliVersion !== undefined ? { cliVersion: text(data.cliVersion, 40) } : {}),
        ...(data.note !== undefined ? { note: text(data.note, 240) } : {}),
      };
    }
    case 'account.quota.clear':
      keys(data, ['type', 'accountId']);
      return { type, accountId: account(data.accountId)! };
    case 'account.delete':
      keys(data, ['type', 'accountId']);
      return { type, accountId: account(data.accountId)! };
    case 'agent.create': {
      keys(data, ['type', 'id', 'handle', 'name', 'role', 'accountId', 'model', 'jobRole', 'tags', 'skillIds', 'specialty', 'systemPrompt', 'color', 'active']);
      const color = data.color;
      if (color !== undefined && !['mint', 'blue', 'purple'].includes(color as string)) invalid('Unknown agent color.');
      if (data.active !== undefined && typeof data.active !== 'boolean') invalid('Invalid active flag.');
      return {
        type,
        ...(data.id !== undefined ? { id: parseAgentId(data.id)! } : {}),
        handle: parseAgentHandle(data.handle),
        ...(data.skillIds !== undefined ? { skillIds: parseSkillIds(data.skillIds) } : {}),
        name: text(data.name, 60),
        role: parseAgentRole(data.role),
        ...(data.jobRole !== undefined ? { jobRole: text(data.jobRole, 80) } : {}),
        ...(data.tags !== undefined ? { tags: parseTags(data.tags) } : {}),
        accountId: account(data.accountId)!,
        ...(data.model !== undefined ? { model: parseAgentModel(data.model) } : {}),
        ...(data.specialty !== undefined ? { specialty: typeof data.specialty === 'string' ? redactSecrets(data.specialty.trim()).slice(0, 240) : invalid() } : {}),
        ...(data.systemPrompt !== undefined ? { systemPrompt: typeof data.systemPrompt === 'string' ? data.systemPrompt.length <= 4000 && !data.systemPrompt.includes('\0') ? redactSecrets(data.systemPrompt.trim()) : invalid('Additional instructions must be at most 4,000 characters.') : invalid() } : {}),
        ...(color ? { color: color as 'mint' | 'blue' | 'purple' } : {}),
        ...(typeof data.active === 'boolean' ? { active: data.active } : {}),
      };
    }
    case 'agent.update': {
      keys(data, ['type', 'agentId', 'handle', 'name', 'role', 'accountId', 'model', 'jobRole', 'tags', 'skillIds', 'specialty', 'systemPrompt', 'color', 'active']);
      const result: Extract<WorkspaceCommand, { type: 'agent.update' }> = {
        type,
        agentId: parseAgentId(data.agentId)!,
      };
      if ('handle' in data) result.handle = parseAgentHandle(data.handle);
      if ('name' in data) result.name = text(data.name, 60);
      if ('role' in data) result.role = parseAgentRole(data.role);
      if ('skillIds' in data) result.skillIds = parseSkillIds(data.skillIds);
      if ('jobRole' in data) result.jobRole = text(data.jobRole, 80);
      if ('tags' in data) result.tags = parseTags(data.tags);
      if ('accountId' in data) result.accountId = account(data.accountId)!;
      if ('model' in data) result.model = parseAgentModel(data.model);
      if ('specialty' in data) {
        if (typeof data.specialty !== 'string' || data.specialty.length > 240 || data.specialty.includes('\0')) invalid('Invalid specialty.');
        result.specialty = redactSecrets(data.specialty.trim());
      }
      if ('systemPrompt' in data) {
        if (typeof data.systemPrompt !== 'string' || data.systemPrompt.length > 4000 || data.systemPrompt.includes('\0')) invalid('Invalid system prompt.');
        result.systemPrompt = redactSecrets(data.systemPrompt.trim());
      }
      if ('color' in data) {
        if (!['mint', 'blue', 'purple'].includes(data.color as string)) invalid('Unknown agent color.');
        result.color = data.color as 'mint' | 'blue' | 'purple';
      }
      if ('active' in data) {
        if (typeof data.active !== 'boolean') invalid('Invalid active flag.');
        result.active = data.active;
      }
      if (Object.keys(result).length === 2) invalid();
      return result;
    }
    case 'agent.delete':
      keys(data, ['type', 'agentId']);
      return { type, agentId: parseAgentId(data.agentId)! };
    case 'project.create': {
      keys(data, ['type', 'id', 'name', 'description', 'color', 'workflowMode', 'repositories']);
      const color = data.color === undefined ? undefined : data.color;
      if (color !== undefined && !['mint', 'blue', 'purple'].includes(color as string)) invalid('Unknown project color.');
      return {
        type,
        ...(data.id !== undefined ? { id: projectId(data.id) } : {}),
        name: text(data.name, 80),
        description: text(data.description, 500),
        ...(color ? { color: color as 'mint' | 'blue' | 'purple' } : {}),
        ...(data.workflowMode !== undefined ? { workflowMode: parseWorkflowMode(data.workflowMode) } : {}),
        repositories: parseRepositories(data.repositories),
      };
    }
    case 'project.update': {
      keys(data, ['type', 'projectId', 'name', 'description', 'workflowMode', 'repositories']);
      const result: Extract<WorkspaceCommand, { type: 'project.update' }> = {
        type,
        projectId: projectId(data.projectId),
      };
      if ('name' in data) result.name = text(data.name, 80);
      if ('description' in data) result.description = text(data.description, 500);
      if ('workflowMode' in data) result.workflowMode = parseWorkflowMode(data.workflowMode);
      if ('repositories' in data) result.repositories = parseRepositories(data.repositories);
      if (Object.keys(result).length === 2) invalid();
      return result;
    }
    case 'project.delete':
      keys(data, ['type', 'projectId']);
      return { type, projectId: projectId(data.projectId) };
    case 'workflow.mode.set':
      keys(data, ['type', 'projectId', 'mode']);
      return { type, projectId: projectId(data.projectId), mode: parseWorkflowMode(data.mode) };
    case 'artifact.submit':
      keys(data, ['type', 'taskId']);
      return { type, taskId: text(data.taskId, 80) };
    case 'task.create': {
      if (data.kind !== undefined && data.kind !== 'coding' && data.kind !== 'artifact') invalid('Unknown task kind.');
      keys(data, ['type', 'project', 'title', 'repo', 'account', 'agentId', 'dependencies', 'roomId', 'kind', 'reviewerAgentId', 'initiativeId', 'description', 'acceptance']);
      return {
        type,
        project: projectId(data.project),
        ...(data.kind !== undefined ? { kind: data.kind as 'coding' | 'artifact' } : {}),
        ...(data.reviewerAgentId !== undefined ? { reviewerAgentId: parseAgentId(data.reviewerAgentId)! } : {}),
        ...(data.roomId !== undefined ? { roomId: roomId(data.roomId) } : {}),
        ...(data.initiativeId !== undefined ? { initiativeId: roomId(data.initiativeId) } : {}),
        title: text(data.title, 160),
        ...('description' in data ? {description:text(data.description,8000)} : {}),
        ...('acceptance' in data ? {acceptance:(()=>{if(!Array.isArray(data.acceptance)||data.acceptance.length<1||data.acceptance.length>12)invalid('Provide 1–12 acceptance criteria.');return (data.acceptance as unknown[]).map(value=>text(value,1000));})()} : {}),
        repo: repoName(data.repo),
        account: account(data.account, true),
        ...('agentId' in data ? { agentId: parseAgentId(data.agentId, true) } : {}),
        ...('dependencies' in data ? { dependencies: parseDependencies(data.dependencies) } : {}),
      };
    }
    case 'task.update': {
      keys(data, ['type', 'taskId', 'patch']);
      const patch = object(data.patch);
      keys(patch, ['description', 'acceptance', 'priority', 'account', 'agentId', 'dependencies']);
      if (!Object.keys(patch).length) invalid();
      const result: TaskPatch = {};
      if ('description' in patch) result.description = text(patch.description);
      if ('acceptance' in patch) {
        if (!Array.isArray(patch.acceptance) || patch.acceptance.length < 1 || patch.acceptance.length > 30) invalid('Provide 1–30 acceptance criteria.');
        result.acceptance = patch.acceptance.map(v => text(v, 1000));
      }
      if ('priority' in patch) {
        if (!['High', 'Medium', 'Low'].includes(patch.priority as string)) invalid();
        result.priority = patch.priority as TaskPatch['priority'];
      }
      if ('account' in patch) result.account = account(patch.account, true);
      if ('agentId' in patch) result.agentId = parseAgentId(patch.agentId, true);
      if ('dependencies' in patch) result.dependencies = parseDependencies(patch.dependencies);
      return { type, taskId: text(data.taskId, 80), patch: result };
    }
    case 'task.move':
      keys(data, ['type', 'taskId', 'status']);
      if (!columns.includes(data.status as never)) invalid();
      return { type, taskId: text(data.taskId, 80), status: data.status as import('../../shared/types/workspace.ts').Status };
    case 'task.delete': {
      keys(data, ['type', 'taskId', 'removeWorktree', 'forceWorktree']);
      if ('removeWorktree' in data && typeof data.removeWorktree !== 'boolean') invalid();
      if ('forceWorktree' in data && typeof data.forceWorktree !== 'boolean') invalid();
      if (data.forceWorktree === true && !data.removeWorktree) {
        invalid('forceWorktree requires removeWorktree.');
      }
      return {
        type,
        taskId: text(data.taskId, 80),
        ...(typeof data.removeWorktree === 'boolean' ? { removeWorktree: data.removeWorktree } : {}),
        ...(typeof data.forceWorktree === 'boolean' ? { forceWorktree: data.forceWorktree } : {}),
      };
    }
    case 'task.blocker':
      keys(data, ['type', 'taskId', 'blocked']);
      if (typeof data.blocked !== 'boolean') invalid();
      return { type, taskId: text(data.taskId, 80), blocked: data.blocked };
    case 'task.worktree.create':
      keys(data, ['type', 'taskId']);
      return { type, taskId: text(data.taskId, 80) };
    case 'task.worktree.remove': {
      keys(data, ['type', 'taskId', 'force']);
      if ('force' in data && typeof data.force !== 'boolean') invalid();
      return { type, taskId: text(data.taskId, 80), ...(typeof data.force === 'boolean' ? { force: data.force } : {}) };
    }
    case 'instruction.cancel':
      keys(data, ['type', 'instructionId']);
      return { type, instructionId: text(data.instructionId, 80) };
    case 'instruction.queue':
      keys(data, ['type', 'taskId', 'text']);
      return { type, taskId: text(data.taskId, 80), text: text(data.text, 32000) };
    case 'handoff.approve': {
      keys(data, ['type', 'taskId', 'text', 'account', 'agentId']);
      const destAccount = data.account !== undefined && data.account !== null ? account(data.account)! : undefined;
      const destAgentId = data.agentId !== undefined && data.agentId !== null ? parseAgentId(data.agentId)! : undefined;
      if (!destAccount && !destAgentId) invalid('Provide a destination agent or account for handoff.');
      return {
        type,
        taskId: text(data.taskId, 80),
        text: text(data.text, 32000),
        ...(destAccount ? { account: destAccount } : {}),
        ...(destAgentId ? { agentId: destAgentId } : {}),
      };
    }
    case 'context.publish':
      keys(data, ['type', 'project']);
      return { type, project: projectId(data.project) };
    case 'context.update': {
      keys(data, ['type', 'project', 'brief', 'workingRules', 'architectureDecisions', 'exclusions', 'publishRevision']);
      if (typeof data.architectureDecisions !== 'string' || data.architectureDecisions.length > 4000 || data.architectureDecisions.includes('\0')) {
        invalid('Architecture decisions must be a string up to 4,000 characters.');
      }
      if (!Array.isArray(data.workingRules) || data.workingRules.length > 24) {
        invalid('Working rules must be an array of up to 24 items.');
      }
      if (!Array.isArray(data.exclusions) || data.exclusions.length > 24) {
        invalid('Exclusions must be an array of up to 24 items.');
      }
      if ('publishRevision' in data && typeof data.publishRevision !== 'boolean') {
        invalid('Invalid publishRevision flag.');
      }
      const workingRules = data.workingRules.map((item) => text(item, 400));
      const exclusions = data.exclusions.map((item) => text(item, 200));
      return {
        type,
        project: projectId(data.project),
        brief: text(data.brief, 4000),
        workingRules,
        architectureDecisions: redactSecrets(data.architectureDecisions.trim()),
        exclusions,
        ...(typeof data.publishRevision === 'boolean' ? { publishRevision: data.publishRevision } : {}),
      };
    }
    case 'plan.approve': {
      keys(data, ['type', 'project', 'goal', 'mode', 'drafts']);
      if (!['Plan & approve', 'Manual workflow', 'Automatic'].includes(data.mode as string)) invalid('Unknown workflow mode.');
      if (!Array.isArray(data.drafts) || data.drafts.length < 1 || data.drafts.length > 30) invalid('A plan needs 1–30 tasks.');
      return {
        type,
        project: projectId(data.project),
        goal: text(data.goal, 1000),
        mode: data.mode as 'Plan & approve' | 'Manual workflow' | 'Automatic',
        drafts: data.drafts.map(value => {
          const d = object(value);
          keys(d, ['title', 'repo', 'account', 'depends']);
          if (typeof d.depends !== 'boolean') invalid();
          return { title: text(d.title, 160), repo: repoName(d.repo), account: account(d.account)!, depends: d.depends };
        }),
      };
    }
    case 'preferences.update': {
      keys(data, ['type', 'compact', 'notifications', 'maxConcurrency']);
      const result: WorkspaceCommand = { type };
      for (const key of ['compact', 'notifications'] as const) {
        if (key in data) {
          if (typeof data[key] !== 'boolean') invalid();
          result[key] = data[key];
        }
      }
      if ('maxConcurrency' in data) {
        if (!isMaxConcurrency(data.maxConcurrency)) invalid(`Concurrency must be an integer between 1 and ${MAX_CONFIGURABLE_CONCURRENCY}.`);
        result.maxConcurrency = data.maxConcurrency;
      }
      if (Object.keys(result).length === 1) invalid();
      return result;
    }
    case 'workspace.reset':
      keys(data, ['type']);
      return { type };
    default:
      return invalid('Unknown command type.');
  }
}

function parseSkillIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 8 || value.some(id => typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,95}$/.test(id)) || new Set(value).size !== value.length) invalid('Choose up to eight distinct skills.');
  return value as string[];
}
