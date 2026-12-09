import { skillLibrary } from "../../shared/domain/skills.ts";
import { applyStudioCommand } from './studio.ts';
import { contextLayers } from '../../shared/domain/studio.ts';
import type { StudioAction } from '../../shared/types/studio.ts';
import { generalRoom, generalRoomId } from '../../shared/domain/rooms.ts';
import { randomUUID } from 'node:crypto';
import { buildDefaultAgentsForAccounts, getMaxConcurrency, hasDependencyCycle, initialState, isApiKeyProvider, providerDisplayName, resolveProjectContext, transitionError } from '../../shared/index.ts';
import type { Artifact, AccountProfile, Project, Repository, State, Task, TaskWorktree, WorkspaceAgent } from '../../shared/types/workspace.ts';
import type { ContextPacket, Dispatch, IndexedRepoSummary, ProjectRepoInput, WorkspaceCommand } from '../../shared/types/commands.ts';
import { DeckError } from '../core/errors.ts';

export type Effects = {
  contexts: ContextPacket[];
  dispatches: Dispatch[];
  cancelledDispatches?: string[];
  createdProfileId?: string;
  reset?: boolean;
};
export type RuntimeContext = {
  validatedRepos?: Map<string, { repoRoot: string; defaultBranch: string; kind: 'git' | 'local' }>;
  indexedSources?: IndexedRepoSummary[];
  artifact?: Artifact;
  worktree?: TaskWorktree;
  worktreeRemoved?: boolean;
};

export function buildContext(state: State, task: Task, indexedSources?: IndexedRepoSummary[]): ContextPacket {
  const p = state.projects.find(proj => proj.id === task.project);
  if (!p) throw new DeckError('PROJECT_NOT_FOUND', 'Project not found.');
  const ctx = resolveProjectContext(p);
  const hasIndexed = Boolean(indexedSources && indexedSources.length > 0);
  return {
    id: randomUUID(),
    project: p.id,
    taskId: task.id,
    revision: state.contextRevisions[p.id],
    sourceStatus: task.kind === 'artifact' ? 'project-context' : hasIndexed ? 'indexed-repository' : 'sample-fixture',
    brief: ctx.brief + contextLayers(state, p.id, task.roomId, task.initiativeId).map(l => `\n\n${l.scope} (revision ${l.revision})\n${l.content}`).join(''),
    ...(contextLayers(state, p.id, task.roomId, task.initiativeId).length ? {layers:contextLayers(state, p.id, task.roomId, task.initiativeId)} : {}),
    repositories: [...p.repos],
    ...(hasIndexed ? { indexedSources } : {}),
    rules: [...ctx.workingRules],
    ...(ctx.architectureDecisions ? { architectureDecisions: ctx.architectureDecisions } : {}),
    task: { title: task.title, description: task.description, acceptance: [...task.acceptance], repo: task.repo },
    dependencies: task.dependencies.map(id => {
      const d = state.tasks.find(t => t.id === id);
      return d ? { id: d.id, title: d.title, status: d.status } : { id, title: 'Unknown task', status: 'Backlog' as const };
    }),
    exclusions: [...ctx.exclusions],
    createdAt: new Date().toISOString(),
  };
}

function buildRepositories(inputs: ProjectRepoInput[], validatedRepos?: Map<string, { repoRoot: string; defaultBranch: string; kind: 'git' | 'local' }>): Repository[] {
  return inputs.map(item => {
    const check = item.checkCommand !== undefined ? { checkCommand: item.checkCommand } : {};
    if (item.path === null) return { name: item.name, path: null, ...check };
    const validated = validatedRepos?.get(item.name);
    if (!validated) throw new DeckError('INVALID_GIT_REPO', 'Repository could not be validated.');
    return { name: item.name, kind: validated.kind, path: validated.repoRoot, defaultBranch: validated.defaultBranch, ...check };
  });
}

function generateProjectId(name: string, existing: Project[], explicit?: string): string {
  if (explicit) {
    if (existing.some(p => p.id === explicit)) throw new DeckError('PROJECT_EXISTS', 'A project with this ID already exists.');
    return explicit;
  }
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'project';
  let candidate = base;
  let suffix = 2;
  while (existing.some(p => p.id === candidate)) {
    candidate = `${base.slice(0, 34)}-${suffix++}`;
  }
  return candidate;
}

function generateAccountIds(name: string, existing: AccountProfile[], explicitId?: string): { id: string; profileId: string } {
  let id: string;
  if (explicitId) {
    if (existing.some(a => a.id === explicitId)) throw new DeckError('ACCOUNT_EXISTS', 'An account with this ID already exists.');
    id = explicitId;
  } else {
    const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'account';
    id = base;
    let suffix = 2;
    while (existing.some(a => a.id === id)) {
      id = `${base.slice(0, 20)}-${suffix++}`;
    }
  }
  const usedProfiles = new Set(existing.map(a => a.profileId));
  let idx = existing.length;
  let profileId = '';
  while (!profileId || usedProfiles.has(profileId)) {
    profileId = idx < 26 ? `account-${String.fromCharCode(97 + idx)}` : `account-${idx + 1}`;
    idx++;
  }
  return { id, profileId };
}

function generateAgentId(handle: string, existing: WorkspaceAgent[], explicitId?: string): string {
  if (explicitId) {
    if (existing.some(a => a.id === explicitId)) throw new DeckError('AGENT_EXISTS', 'An agent with this ID already exists.');
    return explicitId;
  }
  const base = handle.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'agent';
  let candidate = base;
  let suffix = 2;
  while (existing.some(a => a.id === candidate)) {
    candidate = `${base.slice(0, 20)}-${suffix++}`;
  }
  return candidate;
}

export function applyCommand(source: State, command: WorkspaceCommand, commandId: string, runtimeContext?: RuntimeContext): { state: State; effects: Effects } {
  let state = structuredClone(source);
  state.rooms ??= state.projects.map(p => generalRoom(p.id, state.agents));
  const effects: Effects = { contexts: [], dispatches: [] };
  if (command.type.startsWith('studio.')) { applyStudioCommand(state, command as StudioAction); return { state, effects }; }
  const now = new Date().toISOString();
  const requireTask = (taskId: string) => {
    const task = state.tasks.find(t => t.id === taskId);
    if (!task) throw new DeckError('TASK_NOT_FOUND', 'Task not found.');
    return task;
  };
  const requireProject = (projectId: string) => {
    const proj = state.projects.find(p => p.id === projectId);
    if (!proj) throw new DeckError('PROJECT_NOT_FOUND', 'Project not found.');
    return proj;
  };
  const requireAccount = (accountId: string) => {
    const acc = state.accounts.find(a => a.id === accountId);
    if (!acc) throw new DeckError('ACCOUNT_NOT_FOUND', 'Account not found.');
    return acc;
  };
  const requireAgent = (agentId: string) => {
    const ag = state.agents.find(a => a.id === agentId);
    if (!ag) throw new DeckError('AGENT_NOT_FOUND', 'Agent not found.');
    return ag;
  };
  const requireRepoInProject = (proj: Project, repo: string) => {
    if (!proj.repos.includes(repo)) throw new DeckError('INVALID_COMMAND', 'Repository does not belong to this project.');
  };
  const activity = (title: string, detail: string) => {
    state.activity.unshift({ id: randomUUID(), title, detail, time: now });
    if (state.activity.length > 200) state.activity.length = 200;
  };
  const allocateProjectCode = () => {
    const used = new Set(['AD', ...state.projects.flatMap(p => p.taskCode ? [p.taskCode] : [])]);
    for (const task of state.tasks) {
      const code = /^([A-Z]{2,})-\d+$/.exec(task.id)?.[1];
      if (code) used.add(code);
    }
    let index = Math.max(26, state.projectCodeSequence ?? 26);
    for (;;) {
      let value = index + 1;
      if (!Number.isSafeInteger(value)) throw new DeckError('INVALID_COMMAND', 'Project codes are exhausted.');
      let code = '';
      while (value > 0) {
        value--;
        code = String.fromCharCode(65 + value % 26) + code;
        value = Math.floor(value / 26);
      }
      index++;
      if (!used.has(code)) {
        state.projectCodeSequence = index;
        return code;
      }
    }
  };
  const nextId = (projectId: string) => {
    const project = requireProject(projectId);
    project.taskCode ??= allocateProjectCode();
    const prefix = `${project.taskCode}-`;
    let sequence = project.taskSequence ?? 0;
    for (const task of state.tasks) {
      if (task.project !== projectId) continue;
      // Bootstrap old workspaces without renaming IDs used by dependencies or history.
      const legacyPrefix = `AD-${project.id.toUpperCase()}-`;
      const suffix = task.id.startsWith(prefix) ? task.id.slice(prefix.length)
        : task.id.startsWith(legacyPrefix) ? task.id.slice(legacyPrefix.length) : /^AD-(\d+)$/.exec(task.id)?.[1];
      if (suffix && /^\d+$/.test(suffix)) {
        const number = Number(suffix);
        if (Number.isSafeInteger(number)) sequence = Math.max(sequence, number);
      }
    }
    let id: string;
    do {
      sequence++;
      if (!Number.isSafeInteger(sequence)) throw new DeckError('INVALID_COMMAND', 'Project task numbering is exhausted.');
      id = `${prefix}${sequence}`;
    } while (state.tasks.some(task => task.id === id));
    // Persist the high-water mark so deleting tasks never reuses their IDs.
    project.taskSequence = sequence;
    return id;
  };
  const newTask = (project: string, title: string, repo: string, account: Task['account']): Task => ({
    id: nextId(project),
    project,
    title,
    repo,
    account,
    description: 'Describe the expected behavior and scope before starting.',
    status: 'Backlog',
    priority: 'Medium',
    dependencies: [],
    tags: ['New task'],
    checks: 0,
    acceptance: ['Define acceptance criteria for this task.'],
    messages: [],
    contextRevision: state.contextRevisions[project],
  });

  switch (command.type) {
    case 'account.reorder': {
      const byId = new Map(state.accounts.map(account => [account.id, account]));
      if (command.accountIds.length !== byId.size || new Set(command.accountIds).size !== byId.size || command.accountIds.some(id => !byId.has(id))) {
        throw new DeckError('INVALID_COMMAND', 'Account order must include every existing account exactly once.');
      }
      state.accounts = command.accountIds.map(id => byId.get(id)!);
      break;
    }
    case 'account.create': {
      const { id, profileId } = generateAccountIds(command.name, state.accounts, command.id);
      const colors: Array<'mint' | 'blue' | 'purple'> = ['mint', 'blue', 'purple'];
      const letter = command.name.trim()[0]?.toUpperCase() || String.fromCharCode(65 + (state.accounts.length % 26));
      const provider = command.provider ?? 'antigravity';
      const authMode = command.authMode ?? (isApiKeyProvider(provider) ? 'api-key' : 'subscription');
      const newAccount: AccountProfile = {
        id,
        profileId,
        name: command.name,
        email: command.label ?? (authMode === 'api-key' ? `${command.baseUrl ?? 'Custom API'} (API key pending)` : `${profileId} (unverified profile)`),
        letter,
        color: command.color ?? colors[state.accounts.length % colors.length],
        provider,
        authMode,
        ...(command.baseUrl !== undefined ? { baseUrl: command.baseUrl } : {}),
        ...(command.apiKeyHint !== undefined ? { apiKeyHint: command.apiKeyHint } : {}),
        ...(command.availableModels !== undefined ? { availableModels: command.availableModels } : {}),
        authState: 'unverified',
        tokenBudget: command.tokenBudget ?? null,
        limit5hTokens: command.limit5hTokens ?? null,
        limitWeeklyTokens: command.limitWeeklyTokens ?? null,
        proExpiresAt: command.proExpiresAt ?? null,
        quotaStatus: 'unknown',
        quotaResetAt: null,
        quotaNote: null,
      };
      state.accounts.push(newAccount);
      effects.createdProfileId = profileId;
      activity('Account profile registered', `${newAccount.name} (${profileId}) · ${providerDisplayName(newAccount.provider)} · auth unverified`);
      break;
    }
    case 'account.update': {
      const acc = requireAccount(command.accountId);
      if (command.name !== undefined) {
        acc.name = command.name;
        acc.letter = command.name.trim()[0]?.toUpperCase() || acc.letter;
      }
      if (command.label !== undefined) acc.email = command.label;
      if (command.color !== undefined) acc.color = command.color;
      if (command.provider !== undefined && command.provider !== acc.provider) {
        acc.provider = command.provider;
        acc.authMode = command.authMode ?? (isApiKeyProvider(command.provider) ? 'api-key' : 'subscription');
        acc.authState = 'unverified';
        acc.verifiedAt = undefined;
        acc.cliVersion = undefined;
        acc.quotaStatus = 'unknown';
        acc.quotaResetAt = null;
        acc.quotaNote = null;
      } else if (command.authMode !== undefined) {
        acc.authMode = command.authMode;
      }
      if (command.baseUrl !== undefined) acc.baseUrl = command.baseUrl;
      if (command.apiKeyHint !== undefined) acc.apiKeyHint = command.apiKeyHint;
      if (command.availableModels !== undefined) acc.availableModels = command.availableModels;
      if (command.tokenBudget !== undefined) acc.tokenBudget = command.tokenBudget;
      if (command.limit5hTokens !== undefined) acc.limit5hTokens = command.limit5hTokens;
      if (command.limitWeeklyTokens !== undefined) acc.limitWeeklyTokens = command.limitWeeklyTokens;
      if (command.proExpiresAt !== undefined) acc.proExpiresAt = command.proExpiresAt;
      activity('Account settings updated', acc.name);
      break;
    }
    case 'account.auth.set': {
      const acc = requireAccount(command.accountId);
      if (command.provider !== undefined) {
        acc.provider = command.provider;
      }
      acc.authState = command.authState;
      if (command.authState === 'user-confirmed') {
        acc.verifiedAt = now;
        if (command.agyVersion) {
          acc.agyVersion = command.agyVersion;
          acc.cliVersion = command.agyVersion;
        }
        if (command.cliVersion) {
          acc.cliVersion = command.cliVersion;
          if (acc.provider === 'antigravity' && !command.agyVersion) {
            acc.agyVersion = command.cliVersion;
          }
        }
        if (acc.quotaStatus === 'unknown') acc.quotaStatus = 'ok';
        if (!command.note && acc.quotaStatus !== 'limited') {
          acc.quotaNote = null;
        }
        if (acc.email === `${acc.profileId} (unverified profile)`) {
          acc.email = 'Signed-in profile';
        }
      } else {
        acc.verifiedAt = undefined;
      }
      if (command.note) acc.quotaNote = command.note;
      activity(
        command.authState === 'user-confirmed'
          ? 'Account login confirmed by user'
          : command.authState === 'collision-detected'
            ? 'Account identity collision reported'
            : 'Account auth reset to unverified',
        `${acc.name} (${acc.profileId}) · ${providerDisplayName(acc.provider)}`,
      );
      break;
    }
    case 'account.quota.clear': {
      const acc = requireAccount(command.accountId);
      acc.quotaStatus = 'ok';
      acc.quotaResetAt = null;
      acc.quotaNote = null;
      for (const t of state.tasks) {
        if (t.account === acc.id && t.blocked === 'Account limit') {
          t.blocked = undefined;
        }
      }
      activity('Account limit cleared', `${acc.name} (${acc.profileId})`);
      break;
    }
    case 'account.delete': {
      const acc = requireAccount(command.accountId);
      if (state.accounts.length <= 1) {
        throw new DeckError('LAST_ACCOUNT', 'At least one account must remain in the workspace.');
      }
      if (state.agents.some(ag => ag.accountId === acc.id)) {
        throw new DeckError('ACCOUNT_IN_USE', 'Reassign or remove agents hosted on this account before deleting it.');
      }
      if (
        state.tasks.some(
          t =>
            t.account === acc.id &&
            (t.status === 'In progress' || t.messages.some(m => m.delivery === 'queued' || m.delivery === 'running')),
        )
      ) {
        throw new DeckError('ACCOUNT_BUSY', 'Finish or hand off active tasks on this account before deleting it.');
      }
      state.accounts = state.accounts.filter(a => a.id !== acc.id);
      for (const t of state.tasks) {
        if (t.account === acc.id) t.account = null;
        for (const m of t.messages) {
          if (m.account === acc.id) m.account = null;
        }
      }
      activity('Account removed', `${acc.name} (${acc.profileId})`);
      break;
    }
    case 'room.create':
    case 'room.update':
    case 'room.archive': {
      const project = requireProject(command.projectId);
      const existing = command.type === 'room.create' ? undefined : state.rooms.find(r => r.id === command.roomId && r.projectId === project.id);
      if (command.type !== 'room.create' && !existing) throw new DeckError('NOT_FOUND', 'Room not found in this project.');
      const room = existing ?? { id: randomUUID(), projectId: project.id, name: '', purpose: '', members: [], coordinatorId: null, reviewerId: null, archived: false };
      if (command.type === 'room.archive') {
        if (room.id === generalRoomId(project.id) && command.archived) throw new DeckError('INVALID_COMMAND', 'General must remain available for legacy integrations.');
        room.archived = command.archived;
      } else {
        if (command.name !== undefined) room.name = command.name;
        if (command.purpose !== undefined) room.purpose = command.purpose;
        if (command.memberIds !== undefined) room.members = command.memberIds.map(agentId => { requireAgent(agentId); return { agentId }; });
        if (command.coordinatorId !== undefined) room.coordinatorId = command.coordinatorId;
        if (command.reviewerId !== undefined) room.reviewerId = command.reviewerId;
        for (const [id, role] of [[room.coordinatorId, 'orchestrator'], [room.reviewerId, 'reviewer']] as const) {
          if (id && (!room.members.some(m => m.agentId === id) || requireAgent(id).role !== role)) throw new DeckError('INVALID_COMMAND', 'Coordinator and reviewer must be room members with the corresponding system role.');
        }
        if (state.rooms.some(r => r.id !== room.id && r.projectId === project.id && r.name.toLowerCase() === room.name.toLowerCase())) throw new DeckError('INVALID_COMMAND', 'A room with this name already exists.');
      }
      if (!existing) state.rooms.push(room);
      activity('Room updated', `${project.name} · ${room.name}`);
      break;
    }
    case 'skill.import': {
      if (skillLibrary(state).some(skill => skill.id === command.skill.id)) throw new DeckError('SKILL_EXISTS', 'This version is already in your skill library.');
      if ((state.skills ?? []).length >= 32) throw new DeckError('SKILL_LIMIT', 'Your library can hold up to 32 imported skills.');
      state.skills = [...(state.skills ?? []), command.skill];
      activity('Skill added', command.skill.name);
      break;
    }
    case 'skill.delete': {
      if (state.agents.some(agent => agent.skillIds?.includes(command.skillId))) throw new DeckError('SKILL_IN_USE', 'Remove this skill from its agents before deleting it.');
      if (!(state.skills ?? []).some(skill => skill.id === command.skillId)) throw new DeckError('NOT_FOUND', 'Imported skill not found.');
      state.skills = state.skills!.filter(skill => skill.id !== command.skillId);
      activity('Skill removed', command.skillId);
      break;
    }
    case 'agent.create': {
      const acc = requireAccount(command.accountId);
      if (command.skillIds?.some(id => !skillLibrary(state).some(skill => skill.id === id))) throw new DeckError('NOT_FOUND', 'Choose skills from your library.');
      if (state.agents.some(a => a.handle === command.handle)) {
        throw new DeckError('AGENT_HANDLE_EXISTS', `Handle @${command.handle} is already used by another agent.`);
      }
      const id = generateAgentId(command.handle, state.agents, command.id);
      const colors: Array<'mint' | 'blue' | 'purple'> = ['mint', 'blue', 'purple'];
      const newAgent: WorkspaceAgent = {
        id,
        handle: command.handle,
        skillIds: command.skillIds ?? [],
        name: command.name,
        role: command.role,
        jobRole: command.jobRole ?? command.role,
        tags: command.tags ?? [],
        accountId: acc.id,
        ...(command.model ? { model: command.model } : {}),
        specialty: command.specialty ?? `${command.role} agent on ${acc.name}`,
        systemPrompt:
          command.systemPrompt ??
          `You are ${command.name} (@${command.handle}), a ${command.role} agent running on ${providerDisplayName(acc.provider)} account ${acc.name}.`,
        color: command.color ?? colors[state.agents.length % colors.length],
        active: command.active ?? true,
      };
      state.agents.push(newAgent);
      for (const room of state.rooms.filter(r => r.id === generalRoomId(r.projectId))) room.members.push({ agentId: newAgent.id });
      activity('Agent created', `${newAgent.name} (@${newAgent.handle}) · ${acc.name}`);
      break;
    }
    case 'agent.update': {
      const ag = requireAgent(command.agentId);
      if (command.handle !== undefined && command.handle !== ag.handle) {
        if (state.agents.some(a => a.id !== ag.id && a.handle === command.handle)) {
          throw new DeckError('AGENT_HANDLE_EXISTS', `Handle @${command.handle} is already used by another agent.`);
        }
        ag.handle = command.handle;
      }
      if (command.accountId !== undefined && command.accountId !== ag.accountId) {
        requireAccount(command.accountId);
        const busyWithAgent = state.tasks.some(
          t => t.agentId === ag.id && (t.status === 'In progress' || t.messages.some(m => m.delivery === 'queued' || m.delivery === 'running')),
        );
        if (busyWithAgent) {
          throw new DeckError('ACCOUNT_BUSY', 'Cannot change an agent’s host account while it has active or queued tasks.');
        }
        const hasConversingTask = state.tasks.some(t => t.status !== 'Done' && t.agentId === ag.id && (t.messages.length > 0 || Boolean(t.automation)));
        if (hasConversingTask) {
          throw new DeckError('HANDOFF_REQUIRED', 'Hand off active conversations or autonomous tasks before changing this agent’s host account.');
        }
        ag.accountId = command.accountId;
        for (const t of state.tasks) {
          if (t.status !== 'Done' && t.agentId === ag.id) {
            t.account = command.accountId;
          }
        }
      }
      if (command.skillIds !== undefined) {
        if (command.skillIds.some(id => !skillLibrary(state).some(skill => skill.id === id))) throw new DeckError('NOT_FOUND', 'Choose skills from your library.');
        ag.skillIds = command.skillIds;
      }
      if (command.jobRole !== undefined) ag.jobRole = command.jobRole;
      if (command.tags !== undefined) ag.tags = command.tags;
      if (command.role !== undefined && state.rooms.some(r => (r.coordinatorId === ag.id && command.role !== "orchestrator") || (r.reviewerId === ag.id && command.role !== "reviewer"))) throw new DeckError("AGENT_IN_USE", "Reassign room coordination or review before changing this system role.");
      if (command.name !== undefined) ag.name = command.name;
      if (command.role !== undefined) ag.role = command.role;
      if ('model' in command) ag.model = command.model ?? null;
      if (command.specialty !== undefined) ag.specialty = command.specialty;
      if (command.systemPrompt !== undefined) ag.systemPrompt = command.systemPrompt;
      if (command.color !== undefined) ag.color = command.color;
      if (command.active !== undefined) ag.active = command.active;
      activity('Agent updated', `${ag.name} (@${ag.handle})`);
      break;
    }
    case 'agent.delete': {
      const ag = requireAgent(command.agentId);
      if (state.agents.length <= 1) {
        throw new DeckError('LAST_AGENT', 'At least one agent must remain in the workspace.');
      }
      const inUse = state.tasks.some(
        t =>
          (t.agentId === ag.id &&
            (t.status === 'In progress' || t.messages.some(m => m.delivery === 'queued' || m.delivery === 'running'))) ||
          (t.status !== 'Done' &&
            (t.automation?.developerAgentId === ag.id || t.automation?.reviewerAgentId === ag.id)),
      );
      if (inUse) {
        throw new DeckError('ACCOUNT_IN_USE', 'Reassign or stop active/autonomous tasks using this agent before removing it.');
      }
      state.agents = state.agents.filter(a => a.id !== ag.id);
      for (const room of state.rooms) {
        room.members = room.members.filter(m => m.agentId !== ag.id);
        if (room.coordinatorId === ag.id) room.coordinatorId = null;
        if (room.reviewerId === ag.id) room.reviewerId = null;
      }
      for (const t of state.tasks) {
        if (t.agentId === ag.id) t.agentId = null;
      }
      activity('Agent removed', `${ag.name} (@${ag.handle})`);
      break;
    }
    case 'project.create': {
      const id = generateProjectId(command.name, state.projects, command.id);
      const repositories = buildRepositories(command.repositories, runtimeContext?.validatedRepos);
      const project: Project = {
        id,
        name: command.name,
        short: command.name.trim()[0]?.toUpperCase() || 'P',
        color: command.color ?? 'mint',
        repos: repositories.map(r => r.name),
        repositories,
        description: command.description,
        workflowMode: command.workflowMode ?? 'Plan & approve',
        isSample: false,
        taskCode: allocateProjectCode(),
      };
      state.projects.push(project);
      state.rooms.push(generalRoom(project.id, state.agents));
      state.contextRevisions[id] = 1;
      activity('Project added', `${project.name} · ${project.repos.length} ${project.repos.length === 1 ? 'repository' : 'repositories'}`);
      break;
    }
    case 'project.update': {
      const proj = requireProject(command.projectId);
      if (command.repositories) {
        const nextNames = new Set(command.repositories.map(r => r.name));
        if (state.tasks.some(t => t.project === proj.id && t.kind !== 'artifact' && !nextNames.has(t.repo))) {
          throw new DeckError('REPO_IN_USE', 'Cannot remove a repository that still has tasks assigned to it.');
        }
        const repositories = buildRepositories(command.repositories, runtimeContext?.validatedRepos);
        proj.repositories = repositories;
        proj.repos = repositories.map(r => r.name);
        if (repositories.some(r => r.path !== null)) proj.isSample = false;
      }
      if (command.name !== undefined) {
        proj.name = command.name;
        proj.short = command.name.trim()[0]?.toUpperCase() || proj.short;
      }
      if (command.description !== undefined) proj.description = command.description;
      if (command.workflowMode !== undefined) proj.workflowMode = command.workflowMode;
      activity('Project updated', proj.name);
      break;
    }
    case 'project.delete': {
      const proj = requireProject(command.projectId);
      if (state.projects.length <= 1) {
        throw new DeckError('LAST_PROJECT', 'At least one project must remain in the workspace.');
      }
      if (state.tasks.some(t => t.project === proj.id && (t.status === 'In progress' || t.messages.some(m => m.delivery === 'queued' || m.delivery === 'running')))) {
        throw new DeckError('PROJECT_BUSY', 'Pause active tasks and cancel queued instructions before deleting this project.');
      }
      state.projects = state.projects.filter(p => p.id !== proj.id);
      state.rooms = state.rooms.filter(r => r.projectId !== proj.id);
      state.tasks = state.tasks.filter(t => t.project !== proj.id);
      delete state.contextRevisions[proj.id];
      activity('Project removed', proj.name);
      break;
    }
    case 'workflow.mode.set': {
      const proj = requireProject(command.projectId);
      proj.workflowMode = command.mode;
      activity('Workflow mode updated', `${proj.name} · ${command.mode}`);
      break;
    }
    case 'task.create': {
      const proj = requireProject(command.project);
      if (command.kind !== 'artifact') requireRepoInProject(proj, command.repo);
      let resolvedAccount = command.account;
      let resolvedAgentId: string | null | undefined;
      if (command.agentId !== undefined) {
        if (command.agentId === null) {
          resolvedAgentId = null;
        } else {
          const ag = requireAgent(command.agentId);
          resolvedAgentId = ag.id;
          resolvedAccount = ag.accountId;
        }
      }
      if (resolvedAccount !== null) requireAccount(resolvedAccount);
      const task = newTask(command.project, command.title, command.kind === 'artifact' ? 'artifacts' : command.repo, resolvedAccount);
      if (command.kind) task.kind = command.kind;
      if(command.description!==undefined)task.description=command.description;
      if(command.acceptance!==undefined)task.acceptance=command.acceptance;
      if (command.roomId) {
        const room = state.rooms.find(r => r.id === command.roomId && r.projectId === proj.id && !r.archived);
        if (!room) throw new DeckError('INVALID_COMMAND', 'Choose an active room in this project.');
        if (resolvedAgentId && !room.members.some(m => m.agentId === resolvedAgentId)) throw new DeckError('INVALID_COMMAND', 'Task agent must belong to its room.');
        task.roomId = room.id;
      }
      if(command.initiativeId){const binding=state.studio?.bindings.find(b=>b.projectId===proj.id&&b.roomId===(task.roomId??generalRoomId(proj.id)));const initiative=state.studio?.initiatives.find(i=>i.id===command.initiativeId&&i.projectId===proj.id&&i.divisionIds.includes(binding?.divisionId??'')&&i.status!=='Archived');if(!initiative)throw new DeckError('INVALID_COMMAND','Initiative is not available in this division.');task.initiativeId=initiative.id;}
      if (resolvedAgentId !== undefined) task.agentId = resolvedAgentId;
      if (command.dependencies?.length) {
        for (const depId of command.dependencies) {
          requireTask(depId);
        }
        task.dependencies = [...command.dependencies];
      }
      if (task.kind === 'artifact') {
        const room = state.rooms.find(r => r.id === (task.roomId ?? generalRoomId(proj.id)) && !r.archived);
        const author = state.agents.find(a => a.id === task.agentId && a.active && ['developer', 'custom'].includes(a.role));
        const reviewer = state.agents.find(a => a.id === (command.reviewerAgentId ?? room?.reviewerId) && a.active && a.role === 'reviewer');
        if (!room || !author || !reviewer || author.id === reviewer.id || !room.members.some(m => m.agentId === author.id) || !room.members.some(m => m.agentId === reviewer.id)) throw new DeckError('INVALID_COMMAND', 'Artifact tasks need an assigned author and an independent reviewer from their room.');
        task.roomId = room.id;
        task.artifacts = [];
        task.automation = { engine: 'langgraph', definitionVersion: 1, developerAgentId: author.id, reviewerAgentId: reviewer.id, generation: 1, round: 0, phase: 'implementing' };
      }
      state.tasks.push(task);
      activity('Task added to backlog', `${task.id} · ${task.title}`);
      break;
    }
    case 'artifact.submit': {
      const task = requireTask(command.taskId);
      if (task.kind !== 'artifact' || !task.automation || !runtimeContext?.artifact || task.agentId !== task.automation.developerAgentId || !['implementing', 'revising'].includes(task.automation.phase)) throw new DeckError('INVALID_COMMAND', 'Only the assigned artifact author can submit current work.');
      if (task.dependencies.some(id => requireTask(id).status !== 'Done')) throw new DeckError('TRANSITION_REJECTED', 'Complete dependencies before submitting artifacts.');
      if (task.messages.some(m => ['queued', 'dispatching', 'running'].includes(m.delivery ?? ''))) throw new DeckError('TASK_BUSY', 'Finish or stop the current instruction before submitting artifacts.');
      const author = task.agentId ? requireAgent(task.agentId) : undefined;
      if (!author?.active || !['developer', 'custom'].includes(author.role) || author.accountId !== task.account) throw new DeckError('INVALID_COMMAND', 'Artifact submission requires the active assigned author.');
      const artifact = runtimeContext.artifact;
      task.artifacts ??= [];
      if (!task.artifacts.some(a => a.id === artifact.id)) task.artifacts.push(artifact);
      task.automation = { ...task.automation, phase: 'checking', verdict: undefined, worktreeFingerprint: artifact.digest, summary: 'Artifact files submitted for independent review.' };
      task.checks = 0; task.blocked = undefined; task.status = 'Review';
      activity('Artifact submitted', `${task.id} · version ${artifact.version}`);
      break;
    }
    case 'task.update': {
      const task = requireTask(command.taskId);
      const patch = { ...command.patch };
      if (task.kind === 'artifact' && task.artifacts?.at(-1)?.generation === task.automation?.generation && (patch.description !== undefined || patch.acceptance !== undefined || patch.dependencies !== undefined)) throw new DeckError('REOPEN_REQUIRED', 'Send replacement instructions or reopen the artifact task before changing submitted acceptance criteria.');
      if ('agentId' in patch && patch.agentId !== undefined && patch.agentId !== task.agentId) {
        if (task.status === 'Done') throw new DeckError('REOPEN_REQUIRED', 'Reopen a completed task before changing its assignment.');
        if (task.automation || task.status === 'In progress' || task.messages.length) throw new DeckError('HANDOFF_REQUIRED', 'Use an explicit handoff to change the agent of an active task or conversation.');
      }
      if ('agentId' in patch) {
        if (patch.agentId === null) {
          patch.agentId = null;
        } else if (patch.agentId !== undefined) {
          const ag = requireAgent(patch.agentId);
          patch.account = ag.accountId;
        }
      }
      if ('account' in patch && patch.account !== undefined && patch.account !== null) {
        requireAccount(patch.account);
      }
      if ('account' in patch && task.account !== patch.account) {
        if (task.status === 'Done') throw new DeckError('REOPEN_REQUIRED', 'Reopen a completed task before changing its assignment.');
        if (task.automation || task.status === 'In progress' || task.messages.length) throw new DeckError('HANDOFF_REQUIRED', 'Use an explicit handoff to change the account of an active task or conversation.');
        if (!('agentId' in patch)) {
          patch.agentId = null;
        }
      }
      if ((patch.description || patch.acceptance || patch.dependencies !== undefined) && task.status === 'Done') {
        throw new DeckError('REOPEN_REQUIRED', 'Reopen a completed task before changing its acceptance criteria.');
      }
      if ('dependencies' in patch && patch.dependencies !== undefined) {
        for (const depId of patch.dependencies) {
          requireTask(depId);
        }
        if (hasDependencyCycle(state.tasks, task.id, patch.dependencies)) {
          throw new DeckError('DEPENDENCY_CYCLE', 'Task dependencies cannot form a cycle.');
        }
      }
      Object.assign(task, patch);
      activity('Task details updated', task.id);
      break;
    }
    case 'task.move': {
      const task = requireTask(command.taskId);
      if (task.messages.some(m => m.delivery === 'running')) {
        throw new DeckError('TASK_BUSY', 'Stop the running turn before changing this task’s status.');
      }
      if (command.status === 'Done' && task.kind === 'artifact') {
        const artifact = task.artifacts?.at(-1);
        if (!artifact || artifact.generation !== task.automation?.generation || artifact.review?.digest !== artifact.digest || artifact.review.reviewerAgentId !== task.automation.reviewerAgentId || artifact.authorAgentId === artifact.review.reviewerAgentId) throw new DeckError('TRANSITION_REJECTED', 'Artifact acceptance requires independent review of the current version.');
      }
      const prevStatus = task.status;
      const error = transitionError(task, command.status, state.tasks, getMaxConcurrency(state));
      if (error) throw new DeckError('TRANSITION_REJECTED', error);
      task.status = command.status;
      if (prevStatus === 'Done' && command.status === 'Backlog' && task.automation) {
        const dev = state.agents.find(a => a.id === task.automation!.developerAgentId && a.active && ['developer', 'custom'].includes(a.role));
        task.automation = {
          ...task.automation,
          generation: task.automation.generation + 1,
          round: 0,
          phase: 'implementing',
          verdict: undefined,
          integratedCommit: undefined,
          worktreeFingerprint: undefined,
        };
        task.checks = 0;
        task.conversationId = undefined;
        if (dev) {
          task.agentId = dev.id;
          task.account = dev.accountId;
        }
      }
      activity('Task status updated', `${task.id} · ${command.status}`);
      break;
    }
    case 'task.delete': {
      const task = requireTask(command.taskId);
      if (
        task.status === 'In progress' ||
        task.messages.some(m => m.delivery === 'queued' || m.delivery === 'running')
      ) {
        throw new DeckError(
          'TASK_BUSY',
          'Move the task out of In progress and cancel queued instructions before deleting it.',
        );
      }
      if (task.worktree?.path && !runtimeContext?.worktreeRemoved) {
        throw new DeckError('WORKTREE_ACTIVE', 'Remove the task worktree before deleting this task.');
      }
      state.tasks = state.tasks.filter(t => t.id !== task.id);
      for (const other of state.tasks) {
        if (other.dependencies.includes(task.id)) {
          other.dependencies = other.dependencies.filter(dep => dep !== task.id);
        }
      }
      activity('Task removed', `${task.id} · ${task.title}`);
      break;
    }
    case 'task.blocker': {
      const task = requireTask(command.taskId);
      task.blocked = command.blocked ? 'Account limit' : undefined;
      activity(command.blocked ? 'Blocker reported' : 'Blocker cleared', task.id);
      break;
    }
    case 'task.worktree.create': {
      const task = requireTask(command.taskId);
      if (!runtimeContext?.worktree) throw new DeckError('NO_LINKED_REPO', 'Link a local Git repository to this project before creating a worktree.');
      task.worktree = runtimeContext.worktree;
      activity('Task worktree ready', `${task.id} · ${runtimeContext.worktree.branch}`);
      break;
    }
    case 'task.worktree.remove': {
      const task = requireTask(command.taskId);
      if (!task.worktree) throw new DeckError('WORKTREE_NOT_FOUND', 'Task does not have an active worktree.');
      task.worktree = undefined;
      activity('Task worktree removed', task.id);
      break;
    }
    case 'instruction.cancel': {
      const task = state.tasks.find(t => t.messages.some(m => m.id === command.instructionId));
      const message = task?.messages.find(m => m.id === command.instructionId);
      if (!task || !message || message.delivery !== 'queued') throw new DeckError('NOT_QUEUED', 'Instruction is not queued.');
      message.delivery = 'cancelled';
      effects.cancelledDispatches = [message.id];
      activity('Queued instruction cancelled', task.id);
      break;
    }
    case 'instruction.queue': {
      const task = requireTask(command.taskId);
      if (task.status === 'Done') throw new DeckError('REOPEN_REQUIRED', 'Reopen a completed task before queuing an instruction.');
      if (!task.account) throw new DeckError('ACCOUNT_REQUIRED', 'Assign an account before queuing an instruction.');
      const acc = requireAccount(task.account);
      if (task.blocked) throw new DeckError('TASK_BLOCKED', 'This task is blocked. Resolve it or review a handoff first.');
      const context = buildContext(state, task, runtimeContext?.indexedSources);
      effects.contexts.push(context);
      task.messages.push({
        id: commandId,
        role: 'user',
        account: task.account,
        text: command.text,
        revision: context.revision,
        time: now,
        delivery: 'queued',
        contextId: context.id,
        ...(task.agentId ? { targetAgentId: task.agentId } : {}),
      });
      task.contextRevision = context.revision;
      effects.dispatches.push({ id: commandId, taskId: task.id, account: task.account, contextId: context.id, state: 'queued', reason: 'runtime-unavailable', createdAt: now });
      activity('Instruction saved to queue', `${task.id} · ${acc.name}`);
      break;
    }
    case 'handoff.approve': {
      const task = requireTask(command.taskId);
      if (task.status === 'Done') throw new DeckError('REOPEN_REQUIRED', 'Reopen the task before preparing a handoff.');
      if (task.messages.some(m => m.delivery === 'queued' || m.delivery === 'running')) {
        throw new DeckError('PENDING_INSTRUCTIONS', 'Cancel or wait for this task’s active/queued instructions before handing off.');
      }

      const destAgent = command.agentId ? requireAgent(command.agentId) : null;
      const destAccId = destAgent ? destAgent.accountId : command.account;
      if (!destAccId) throw new DeckError('ACCOUNT_REQUIRED', 'Destination agent or account is required.');
      const destAcc = requireAccount(destAccId);

      if (destAgent) {
        if (task.agentId === destAgent.id) {
          throw new DeckError('SAME_ACCOUNT', 'Choose a different agent for this handoff.');
        }
      } else if (task.account === destAcc.id) {
        throw new DeckError('SAME_ACCOUNT', 'Choose a different account for this handoff.');
      }

      if (task.automation) {
        if (!destAgent || !destAgent.active || destAgent.role === 'orchestrator') {
          throw new DeckError('HANDOFF_REQUIRED', 'Autonomous tasks must be handed off to an active developer or reviewer agent.');
        }
        if (destAgent.role === 'reviewer') {
          if (destAgent.id === task.automation.developerAgentId) {
            throw new DeckError('INVALID_COMMAND', 'Review handoff requires an independent active reviewer different from the developer.');
          }
          task.automation = {
            ...task.automation,
            reviewerAgentId: destAgent.id,
            generation: task.automation.generation + 1,
            phase: 'reviewing',
            verdict: undefined,
          };
        } else {
          if (!['developer', 'custom'].includes(destAgent.role) || destAgent.id === task.automation.reviewerAgentId) {
            throw new DeckError('INVALID_COMMAND', 'Implementation handoff requires an active developer different from the independent reviewer.');
          }
          task.automation = {
            ...task.automation,
            developerAgentId: destAgent.id,
            generation: task.automation.generation + 1,
            round: 0,
            phase: 'implementing',
            verdict: undefined,
            worktreeFingerprint: undefined,
          };
          task.checks = 0;
        }
      }

      const context = buildContext(state, task, runtimeContext?.indexedSources);
      effects.contexts.push(context);
      const targetLabel = destAgent
        ? `@${destAgent.handle} (${destAgent.name} · ${providerDisplayName(destAcc.provider)} · ${destAcc.name})`
        : `${providerDisplayName(destAcc.provider)} · ${destAcc.name}`;
      task.messages.push({
        id: commandId,
        role: 'system',
        account: destAcc.id,
        text: `Handoff context approved for ${targetLabel}. A fresh conversation will start on this ${destAgent ? 'agent' : 'account'} without copying native history.\n\n${command.text}`,
        revision: context.revision,
        time: now,
        delivery: 'context-approved',
        contextId: context.id,
        ...(destAgent ? { targetAgentId: destAgent.id } : {}),
      });
      task.account = destAcc.id;
      task.agentId = destAgent ? destAgent.id : null;
      task.blocked = undefined;
      task.conversationId = undefined;
      task.contextRevision = context.revision;
      if (task.status !== 'Backlog') {
        task.status = task.dependencies.some(id => state.tasks.find(t => t.id === id)?.status !== 'Done') ? 'Backlog' : 'Ready';
      }
      activity('Handoff context approved', `${task.id} · ${destAgent ? `@${destAgent.handle}` : destAcc.name}`);
      break;
    }
    case 'context.publish': {
      requireProject(command.project);
      state.contextRevisions[command.project]++;
      activity('Project context revision published', `${command.project} · revision ${state.contextRevisions[command.project]} · Existing packets unchanged`);
      break;
    }
    case 'context.update': {
      const proj = requireProject(command.project);
      proj.context = {
        brief: command.brief,
        workingRules: [...command.workingRules],
        architectureDecisions: command.architectureDecisions,
        exclusions: [...command.exclusions],
      };
      if (command.publishRevision === true) {
        state.contextRevisions[command.project]++;
        activity(
          'Project context updated & published',
          `${proj.name} · revision ${state.contextRevisions[command.project]}`,
        );
      } else {
        activity('Project context updated', proj.name);
      }
      break;
    }
    case 'plan.approve': {
      const proj = requireProject(command.project);
      proj.workflowMode = command.mode;
      for (const draft of command.drafts) {
        requireRepoInProject(proj, draft.repo);
        requireAccount(draft.account);
      }
      let firstId = '';
      for (const [index, draft] of command.drafts.entries()) {
        const task = newTask(command.project, draft.title, draft.repo, draft.account);
        if (index === 0) firstId = task.id;
        task.description = `Approved planning draft: ${command.goal}. Scope changes to ${draft.repo}.`;
        task.tags = ['Orchestrated'];
        task.acceptance = ['Implement the agreed behavior.', 'Record relevant test evidence.', 'Summarize changes and remaining work.'];
        task.dependencies = index > 0 && draft.depends ? [firstId] : [];
        state.tasks.push(task);
      }
      activity('Backlog plan approved', `${command.drafts.length} tasks · ${command.mode} · No tasks dispatched`);
      break;
    }
    case 'preferences.update': {
      if (command.compact !== undefined) state.compact = command.compact;
      if (command.notifications !== undefined) state.notifications = command.notifications;
      if (command.maxConcurrency !== undefined) state.maxConcurrency = command.maxConcurrency;
      break;
    }
    case 'workspace.reset': {
      const maxConcurrency = getMaxConcurrency(state);
      const preservedAccounts = structuredClone(state.accounts);
      const preservedAgents = structuredClone(state.agents);
      const preservedSkills = structuredClone(state.skills ?? []);
      state = structuredClone(initialState);
      state.maxConcurrency = maxConcurrency;
      state.skills = preservedSkills;
      if (preservedAccounts.length > 0) {
        state.accounts = preservedAccounts;
        const validIds = new Set(preservedAccounts.map(a => a.id));
        const fallbackPrimary = preservedAccounts[0].id;
        const fallbackSecondary = preservedAccounts[1]?.id ?? fallbackPrimary;
        const remapAccount = (accId: string | null | undefined): string | null => {
          if (accId === null || accId === undefined) return accId ?? null;
          if (validIds.has(accId)) return accId;
          return accId === 'work' ? fallbackSecondary : fallbackPrimary;
        };
        if (preservedAgents.length > 0) {
          state.agents = preservedAgents.map(ag => ({
            ...ag,
            accountId: validIds.has(ag.accountId) ? ag.accountId : fallbackPrimary,
          }));
        } else {
          state.agents = buildDefaultAgentsForAccounts(preservedAccounts);
        }
        for (const t of state.tasks) {
          t.account = remapAccount(t.account);
          for (const m of t.messages) {
            if (m.account !== undefined && m.account !== null) {
              m.account = remapAccount(m.account);
            }
          }
        }
      }
      effects.reset = true;
      activity('Sample workspace restored', 'Sample projects, tasks, and queues were reset. Accounts, agents, CLI profiles, and real files are preserved.');
      break;
    }
  }
  return { state, effects };
}
