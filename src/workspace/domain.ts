import { randomUUID } from 'node:crypto';
import { accounts, initialState, transitionError } from '../../shared/workspace.ts';
import type { Project, Repository, State, Task, TaskWorktree } from '../../shared/workspace.ts';
import type { ContextPacket, Dispatch, IndexedRepoSummary, ProjectRepoInput, WorkspaceCommand } from '../../shared/commands.ts';
import { DeckError } from '../errors.ts';

export type Effects = { contexts: ContextPacket[]; dispatches: Dispatch[]; cancelledDispatches?: string[]; reset?: boolean };
export type RuntimeContext = {
  validatedRepos?: Map<string, { repoRoot: string; defaultBranch: string }>;
  indexedSources?: IndexedRepoSummary[];
  worktree?: TaskWorktree;
};

export function buildContext(state: State, task: Task, indexedSources?: IndexedRepoSummary[]): ContextPacket {
  const p = state.projects.find(proj => proj.id === task.project);
  if (!p) throw new DeckError('PROJECT_NOT_FOUND', 'Project not found.');
  const hasIndexed = Boolean(indexedSources && indexedSources.length > 0);
  return {
    id: randomUUID(),
    project: p.id,
    taskId: task.id,
    revision: state.contextRevisions[p.id],
    sourceStatus: hasIndexed ? 'indexed-repository' : 'sample-fixture',
    brief: p.description,
    repositories: [...p.repos],
    ...(hasIndexed ? { indexedSources } : {}),
    rules: [
      'Work only in the assigned repository and worktree.',
      'Other agents’ changes are references until actually integrated.',
      'Model statements do not prove tests passed.',
      'Request approval for external actions; do not rotate accounts.',
    ],
    task: { title: task.title, description: task.description, acceptance: [...task.acceptance], repo: task.repo },
    dependencies: task.dependencies.map(id => {
      const d = state.tasks.find(t => t.id === id);
      return d ? { id: d.id, title: d.title, status: d.status } : { id, title: 'Unknown task', status: 'Backlog' as const };
    }),
    exclusions: ['Credential files', '.env files', 'Raw conversations from other tasks', 'Private notes', 'Unmerged file contents from other worktrees'],
    createdAt: new Date().toISOString(),
  };
}

function buildRepositories(inputs: ProjectRepoInput[], validatedRepos?: Map<string, { repoRoot: string; defaultBranch: string }>): Repository[] {
  return inputs.map(item => {
    if (item.path === null) return { name: item.name, path: null };
    const validated = validatedRepos?.get(item.name);
    if (!validated) throw new DeckError('INVALID_GIT_REPO', 'Repository could not be validated.');
    return { name: item.name, path: validated.repoRoot, defaultBranch: validated.defaultBranch };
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

export function applyCommand(source: State, command: WorkspaceCommand, commandId: string, runtimeContext?: RuntimeContext): { state: State; effects: Effects } {
  let state = structuredClone(source);
  const effects: Effects = { contexts: [], dispatches: [] };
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
  const requireRepoInProject = (proj: Project, repo: string) => {
    if (!proj.repos.includes(repo)) throw new DeckError('INVALID_COMMAND', 'Repository does not belong to this project.');
  };
  const activity = (title: string, detail: string) => {
    state.activity.unshift({ id: randomUUID(), title, detail, time: now });
    if (state.activity.length > 200) state.activity.length = 200;
  };
  const nextId = () => `AD-${Math.max(30, ...state.tasks.map(t => Number(t.id.split('-')[1]) || 0)) + 1}`;
  const newTask = (project: string, title: string, repo: string, account: Task['account']): Task => ({
    id: nextId(),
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
        isSample: false,
      };
      state.projects.push(project);
      state.contextRevisions[id] = 1;
      activity('Project added', `${project.name} · ${project.repos.length} ${project.repos.length === 1 ? 'repository' : 'repositories'}`);
      break;
    }
    case 'project.update': {
      const proj = requireProject(command.projectId);
      if (command.repositories) {
        const nextNames = new Set(command.repositories.map(r => r.name));
        if (state.tasks.some(t => t.project === proj.id && !nextNames.has(t.repo))) {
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
      activity('Project updated', proj.name);
      break;
    }
    case 'project.delete': {
      const proj = requireProject(command.projectId);
      if (state.projects.length <= 1) {
        throw new DeckError('LAST_PROJECT', 'At least one project must remain in the workspace.');
      }
      if (state.tasks.some(t => t.project === proj.id && (t.status === 'In progress' || t.messages.some(m => m.delivery === 'queued')))) {
        throw new DeckError('PROJECT_BUSY', 'Pause active tasks and cancel queued instructions before deleting this project.');
      }
      state.projects = state.projects.filter(p => p.id !== proj.id);
      state.tasks = state.tasks.filter(t => t.project !== proj.id);
      delete state.contextRevisions[proj.id];
      activity('Project removed', proj.name);
      break;
    }
    case 'task.create': {
      const proj = requireProject(command.project);
      requireRepoInProject(proj, command.repo);
      const task = newTask(command.project, command.title, command.repo, command.account);
      state.tasks.push(task);
      activity('Task added to backlog', `${task.id} · ${task.title}`);
      break;
    }
    case 'task.update': {
      const task = requireTask(command.taskId);
      if ('account' in command.patch && task.account !== command.patch.account) {
        if (task.status === 'Done') throw new DeckError('REOPEN_REQUIRED', 'Reopen a completed task before changing its assignment.');
        if (task.status === 'In progress' || task.messages.length) throw new DeckError('HANDOFF_REQUIRED', 'Use an explicit handoff to change the account of an active task or conversation.');
      }
      if ((command.patch.description || command.patch.acceptance) && task.status === 'Done') {
        throw new DeckError('REOPEN_REQUIRED', 'Reopen a completed task before changing its acceptance criteria.');
      }
      Object.assign(task, command.patch);
      activity('Task details updated', task.id);
      break;
    }
    case 'task.move': {
      const task = requireTask(command.taskId);
      const error = transitionError(task, command.status, state.tasks);
      if (error) throw new DeckError('TRANSITION_REJECTED', error);
      task.status = command.status;
      activity('Sample task status updated', `${task.id} · ${command.status} · No provider process was invoked`);
      break;
    }
    case 'task.blocker': {
      const task = requireTask(command.taskId);
      task.blocked = command.blocked ? 'Account limit' : undefined;
      activity(command.blocked ? 'Sample blocker reported' : 'Sample blocker cleared', task.id);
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
      if (task.blocked) throw new DeckError('TASK_BLOCKED', 'This task is blocked. Resolve it or review a handoff first.');
      const context = buildContext(state, task, runtimeContext?.indexedSources);
      effects.contexts.push(context);
      task.messages.push({ id: commandId, role: 'user', account: task.account, text: command.text, revision: context.revision, time: now, delivery: 'queued', contextId: context.id });
      task.contextRevision = context.revision;
      effects.dispatches.push({ id: commandId, taskId: task.id, account: task.account, contextId: context.id, state: 'queued', reason: 'runtime-unavailable', createdAt: now });
      activity('Instruction saved to queue', `${task.id} · ${accounts.find(a => a.id === task.account)!.name} · Runtime unavailable`);
      break;
    }
    case 'handoff.approve': {
      const task = requireTask(command.taskId);
      if (task.account === command.account) throw new DeckError('SAME_ACCOUNT', 'Choose a different account for this handoff.');
      if (task.status === 'Done') throw new DeckError('REOPEN_REQUIRED', 'Reopen the task before preparing a handoff.');
      if (task.messages.some(m => m.delivery === 'queued')) throw new DeckError('PENDING_INSTRUCTIONS', 'Cancel this task’s queued instructions before changing its account.');
      const context = buildContext(state, task, runtimeContext?.indexedSources);
      effects.contexts.push(context);
      task.messages.push({ id: commandId, role: 'system', account: command.account, text: `Handoff context approved for Gemini · ${accounts.find(a => a.id === command.account)!.name}. No provider session has been created or history transferred.\n\n${command.text}`, revision: context.revision, time: now, delivery: 'context-approved', contextId: context.id });
      task.account = command.account;
      task.blocked = undefined;
      task.contextRevision = context.revision;
      if (task.status !== 'Backlog') {
        task.status = task.dependencies.some(id => state.tasks.find(t => t.id === id)?.status !== 'Done') ? 'Backlog' : 'Ready';
      }
      activity('Handoff context approved', `${task.id} · Destination chosen explicitly; runtime unavailable`);
      break;
    }
    case 'context.publish': {
      requireProject(command.project);
      state.contextRevisions[command.project]++;
      activity('Project context revision published', `${command.project} · revision ${state.contextRevisions[command.project]} · Existing packets unchanged`);
      break;
    }
    case 'plan.approve': {
      const proj = requireProject(command.project);
      for (const draft of command.drafts) requireRepoInProject(proj, draft.repo);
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
      break;
    }
    case 'workspace.reset':
      state = structuredClone(initialState);
      effects.reset = true;
      activity('Sample workspace restored', 'Only the separate sample workspace database was reset. CLI profiles and real files are untouched.');
      break;
  }
  return { state, effects };
}
