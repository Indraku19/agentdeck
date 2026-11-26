import { DeckError } from '../errors.ts';
import { accounts, columns } from '../../shared/workspace.ts';
import type { AccountId } from '../../shared/workspace.ts';
import type { ProjectRepoInput, TaskPatch, WorkspaceCommand } from '../../shared/commands.ts';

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
    .replace(/https?:\/\/(?:accounts\.google\.com|antigravity\.google)\/[^\s<>"']*(?:oauth|auth)[^\s<>"']*/gi, '[authorization URL redacted]')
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
  if (!accounts.some(a => a.id === value)) invalid('Unknown account.');
  return value as AccountId;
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
function parseRepositories(value: unknown): ProjectRepoInput[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 12) invalid('Provide 1–12 repositories.');
  const seen = new Set<string>();
  return value.map(item => {
    const r = object(item);
    keys(r, ['name', 'path']);
    const name = repoName(r.name);
    if (seen.has(name)) invalid('Duplicate repository name.');
    seen.add(name);
    return { name, path: repoPath(r.path) };
  });
}
export function parseCommand(input: unknown): WorkspaceCommand {
  const data = object(input);
  const type = data.type;
  switch (type) {
    case 'project.create': {
      keys(data, ['type', 'id', 'name', 'description', 'color', 'repositories']);
      const color = data.color === undefined ? undefined : data.color;
      if (color !== undefined && !['mint', 'blue', 'purple'].includes(color as string)) invalid('Unknown project color.');
      return {
        type,
        ...(data.id !== undefined ? { id: projectId(data.id) } : {}),
        name: text(data.name, 80),
        description: text(data.description, 500),
        ...(color ? { color: color as 'mint' | 'blue' | 'purple' } : {}),
        repositories: parseRepositories(data.repositories),
      };
    }
    case 'project.update': {
      keys(data, ['type', 'projectId', 'name', 'description', 'repositories']);
      const result: Extract<WorkspaceCommand, { type: 'project.update' }> = {
        type,
        projectId: projectId(data.projectId),
      };
      if ('name' in data) result.name = text(data.name, 80);
      if ('description' in data) result.description = text(data.description, 500);
      if ('repositories' in data) result.repositories = parseRepositories(data.repositories);
      if (Object.keys(result).length === 2) invalid();
      return result;
    }
    case 'project.delete':
      keys(data, ['type', 'projectId']);
      return { type, projectId: projectId(data.projectId) };
    case 'task.create': {
      keys(data, ['type', 'project', 'title', 'repo', 'account']);
      return { type, project: projectId(data.project), title: text(data.title, 160), repo: repoName(data.repo), account: account(data.account, true) };
    }
    case 'task.update': {
      keys(data, ['type', 'taskId', 'patch']);
      const patch = object(data.patch);
      keys(patch, ['description', 'acceptance', 'priority', 'account']);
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
      return { type, taskId: text(data.taskId, 80), patch: result };
    }
    case 'task.move':
      keys(data, ['type', 'taskId', 'status']);
      if (!columns.includes(data.status as never)) invalid();
      return { type, taskId: text(data.taskId, 80), status: data.status as import('../../shared/workspace.ts').Status };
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
    case 'handoff.approve':
      keys(data, ['type', 'taskId', 'text', 'account']);
      return { type, taskId: text(data.taskId, 80), text: text(data.text, 32000), account: account(data.account)! };
    case 'context.publish':
      keys(data, ['type', 'project']);
      return { type, project: projectId(data.project) };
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
      keys(data, ['type', 'compact', 'notifications']);
      const result: WorkspaceCommand = { type };
      for (const key of ['compact', 'notifications'] as const) {
        if (key in data) {
          if (typeof data[key] !== 'boolean') invalid();
          result[key] = data[key];
        }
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
