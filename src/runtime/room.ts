import { assignedSkills, agentFocus, skillLibrary } from "../../shared/domain/skills.ts";
import { readAgentEnvelope } from './agent-protocol.ts';
import { DurableWorkflowEngine } from './workflow-engine.ts';
import type { WorkflowEvent } from '../../shared/types/commands.ts';
import { ExecutionService } from './execution-service.ts';
import { generalRoomId, roomAgents } from '../../shared/domain/rooms.ts';
import { getMaxConcurrency } from "../../shared/domain/concurrency.ts";
import { randomUUID } from 'node:crypto';
import type { ActiveRoomTurnSummary, ProviderCapability, RoomMessage } from '../../shared/types/commands.ts';
import { parseMentions, providerDisplayName, resolveProjectContext } from '../../shared/index.ts';
import type { AccountProvider, Project, Task, WorkspaceAgent } from '../../shared/types/workspace.ts';
import { DeckError } from '../core/errors.ts';
import { join } from 'node:path';
import { privateDirectory } from '../core/profiles.ts';
import { prepareProfile } from '../core/profiles.ts';
import type { RunningTurnHandle, RuntimeAdapter } from './providers/agy-adapter.ts';
import type { WorkspaceStore } from '../server/store.ts';

const MAX_ROOM_HISTORY_IN_PROMPT = 20;

export function resolveTargetAgents(
  agents: WorkspaceAgent[],
  text: string,
  explicitHandles?: string[],
): WorkspaceAgent[] {
  const active = agents.filter((a) => a.active);
  const mentions = explicitHandles
    ? explicitHandles.map((h) => h.trim().replace(/^@/, '').toLowerCase()).filter(Boolean)
    : parseMentions(text);
  if (mentions.length === 0 || mentions.includes('all')) {
    return active;
  }
  const byHandle = new Map(active.map((a) => [a.handle, a]));
  const targets: WorkspaceAgent[] = [];
  const seen = new Set<string>();
  for (const handle of mentions) {
    const match = byHandle.get(handle);
    if (match && !seen.has(match.id)) {
      seen.add(match.id);
      targets.push(match);
    }
  }
  return targets;
}

export function formatRoomTurnPrompt(params: {
  project: Project;
  skills?: import("../../shared/types/skills.ts").AgentSkill[];
  agent: WorkspaceAgent;
  roster: WorkspaceAgent[];
  history: RoomMessage[];
  triggerMessage: RoomMessage;
  extraDirective?: string;
  tasks?: Task[];
  purpose?: string;
}): string {
  const { project, agent, roster, history, triggerMessage, extraDirective } = params;
  const ctx = resolveProjectContext(project);
  const recent = history.slice(-MAX_ROOM_HISTORY_IN_PROMPT);
  const lines: string[] = [
    `# AgentDeck Team Group Chat (${project.name})`,
    `You are ${agent.name} (@${agent.handle}).`,
    `Role: ${agent.role}`,
    `Job role: ${agent.jobRole ?? agent.role}`,
    `Tags: ${(agent.tags ?? []).join(", ")}`,
    `Specialty: ${agentFocus(agent, params.skills)}`,
    '',
    '## Your instructions',
    agent.systemPrompt,
    '',
    `## Project context`,
    `Project: ${project.name}`,
    ...(params.purpose ? [`Room purpose: ${params.purpose}`] : []),
    `Brief: ${ctx.brief}`,
    `Repositories: ${project.repos.join(', ')}`,
    ...(ctx.architectureDecisions ? [`Architecture decisions: ${ctx.architectureDecisions}`] : []),
    ...(ctx.workingRules.length > 0 ? ['Working rules:', ...ctx.workingRules.map((r) => `- ${r}`)] : []),
    '',
    '## Active team members in this group room',
    ...roster
      .filter((member) => member.active)
      .map((member) => `- @${member.handle} — ${member.name} (${member.role}): ${agentFocus(member, params.skills)}`),
    '',
    '## Recent group chat transcript',
    ...(recent.length > 0
      ? recent.map((m) => `[${m.senderHandle ? `@${m.senderHandle}` : m.senderName}]: ${m.text}`)
      : ['(No prior messages in this room yet.)']),
    '',
    '## Current message to reply to',
    `[${triggerMessage.senderHandle ? `@${triggerMessage.senderHandle}` : triggerMessage.senderName}]: ${triggerMessage.text}`,
    '',
    '## Response guidelines',
    '- Reply naturally and concisely in the same language as the user.',
    '- Stay in character for your role and specialty; do not claim to have run tools or tests you did not execute.',
    '- Handles identify agents; roles authorize actions; account names identify provider sessions. A mention is not a Board assignment or approval. Team room replies do not perform task review. Only the assigned independent reviewer may approve in the task worktree; developers submit with action review.',
  ];

  if (agent.role === 'orchestrator') {
    lines.push(
      '## Division planning',
      project.workflowMode === 'Automatic' ? 'Validated plans may be applied and dispatched automatically.' : project.workflowMode === 'Plan & approve' ? 'Return the structured proposal for human approval. Work dispatch remains explicit after approval.' : 'Return proposals. The human chooses tasks and explicitly starts execution.',
      'When the human requests a build, you own the complete implementation prompts and acceptance criteria. Return a concise human-readable plan with @handles, followed by exactly one ```agentdeck JSON block.',
      'Schema: {"tasks":[{"key":"catalog","title":"Build catalog","agent":"<developer-handle>","repo":"<repository-name>","description":"Complete executable implementation instructions, APIs and file ownership","acceptance":["Concrete verification"],"dependsOn":[]}]}',
      'For non-coding work, use kind: "artifact" with repo: "artifacts" and require real local Markdown, HTML, text, CSV, JSON or SVG outputs. Artifact tasks do not require a Git repository. For coding work use kind: "coding" and an actual repository.',
      'Replace schema placeholders with actual repository names and active developer handles from the roster. Select the developer whose specialty matches the task and its file ownership; do not default every task to the same handle. Each task key is unique. dependsOn contains task keys. Include all necessary module contracts in descriptions. Parallel tasks must own separate files. Dependencies are integrated before downstream worktrees are created.',
      'Assign implementation tasks only to developer/custom roles. Reviewers independently review each implementation; do not assign them their own implementation. Do not create a separate reviewer task. The project workflow mode determines plan approval and dispatch. Developer submissions require independent review before acceptance.',
      'For changing existing work, use one ```agentdeck JSON block with {"updates":[{"taskId":"<existing-task-id>","instruction":"Complete replacement direction for this task","agent":"<developer-handle>","priority":"High"}]}. The optional agent field must be an active developer/custom handle and explicitly changes implementation ownership, returning the task to implementation even during review. Omit agent to keep the current recipient. Mentioning a handle in prose does not change Board ownership. Keep prose and structured assignments consistent. Do not create duplicate tasks. For progress summaries/questions omit control blocks.',
    );
  }
  lines.push(
    '## Current Board assignments',
    'The recipient is the agent currently assigned on the Board. The implementation developer remains recorded separately during review. Only the independent reviewer can approve. Prose mentions do not change these assignments.',
    ...(params.tasks ?? []).map(t => {
      const label = (id: string | null | undefined) => {
        const member = roster.find(a => a.id === id);
        return member ? `@${member.handle}` : 'unassigned';
      };
      return `${t.id}: ${t.title} (${t.status}, recipient: ${label(t.agentId)}${t.automation ? `, developer: ${label(t.automation.developerAgentId)}, reviewer: ${label(t.automation.reviewerAgentId)}, phase: ${t.automation.phase}` : ''}) — ${t.description}`;
    }),
  );
  if (agent.role === 'orchestrator') {
    lines.push(
      '- When breaking down or delegating tasks to developers/reviewers, tag each assignee explicitly with their @handle (for example: `- @backend [repo]: Task title`).',
    );
  }
  if (extraDirective) {
    lines.push(`- ${extraDirective}`);
  }

  return lines.join('\n');
}

export type ExtractedDelegationItem = {
  agentId: string;
  handle: string;
  accountId: string;
  title: string;
  repo: string;
};

export function extractDelegationItems(
  text: string,
  agents: WorkspaceAgent[],
  repos: string[],
): ExtractedDelegationItem[] {
  const byHandle = new Map(
    agents.filter((a) => a.active && ['developer', 'custom'].includes(a.role)).map((a) => [a.handle, a]),
  );
  const fallbackRepo = repos[0] ?? 'app';
  const items: ExtractedDelegationItem[] = [];
  const seen = new Set<string>();

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const handles = parseMentions(line).filter((h) => byHandle.has(h));
    if (handles.length === 0) continue;

    let detectedRepo = fallbackRepo;
    const bracketMatch = /\[([a-zA-Z0-9._-]+)\]/.exec(line);
    if (bracketMatch && repos.includes(bracketMatch[1])) {
      detectedRepo = bracketMatch[1];
    } else {
      const lower = line.toLowerCase();
      const matchedRepo = repos.find((r) => lower.includes(r.toLowerCase()));
      if (matchedRepo) detectedRepo = matchedRepo;
    }

    let cleaned = line
      .replace(/^[-*•\d.)\s]+/, '')
      .replace(/\[[a-zA-Z0-9._-]+\]/g, '')
      .replace(/@[a-z0-9][a-z0-9_-]{0,23}/gi, '')
      .replace(/^[:\-–—\s]+/, '')
      .replace(/\s+/g, ' ')
      .trim();

    for (const handle of handles) {
      const agent = byHandle.get(handle)!;
      const title = (cleaned || `Delegated task for @${handle}`).slice(0, 160);
      const dedupeKey = `${agent.id}::${title.toLowerCase()}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      items.push({
        agentId: agent.id,
        handle: agent.handle,
        accountId: agent.accountId,
        title,
        repo: detectedRepo,
      });
    }
  }

  return items;
}

export type QueuedAgentInfo = {
  agentId: string;
  handle: string;
  accountId: string;
};

type QueuedRoomTurn = {
  turnId: string;
  roomId?: string;
  projectId: string;
  agentId: string;
  accountId: string;
  triggerMessage: RoomMessage;
  depth: number;
  autoDelegate: boolean;
  extraDirective?: string;
  enqueuedAt: string;
};

type ActiveRoomTurnRecord = {
  summary: ActiveRoomTurnSummary;
  handle: RunningTurnHandle;
  stopping: boolean;
};

export class GroupRoomCoordinator {
  private readonly store: WorkspaceStore;
  private readonly adapter: RuntimeAdapter;
  private readonly execution: ExecutionService;
  private readonly getProviderCapabilities?: () => Record<AccountProvider, ProviderCapability>;
  private readonly getActiveTaskRunsCount: () => number;
  private readonly isAccountBusyInTaskRun: (accountId: string) => boolean;
  private readonly onStateChange?: (version: number) => void;
  private readonly onRuntimeChange?: () => void;
  private readonly onAfterAgentReply?: (ctx: {
    roomId?: string;
    projectId: string;
    agent: WorkspaceAgent;
    message: RoomMessage;
    depth: number;
    autoDelegate: boolean;
  }) => void;

  private readonly pendingQueue: QueuedRoomTurn[] = [];
  private readonly activeTurns = new Map<string, ActiveRoomTurnRecord>();
  private closed = false;
  private readonly workflow: DurableWorkflowEngine;
  private readonly approvePlan?: (projectId: string, roomId: string, messageId: string) => Promise<{ createdTasks: Task[]; message: RoomMessage }>;
  private readonly awaitingResult = new Set<string>();
  private readonly queuedResults = new Map<string, QueuedAgentInfo[]>();

  constructor(options: {
    store: WorkspaceStore;
    adapter: RuntimeAdapter;
    execution?: ExecutionService;
    approvePlan?: (projectId: string, roomId: string, messageId: string) => Promise<{ createdTasks: Task[]; message: RoomMessage }>;
    getProviderCapabilities?: () => Record<AccountProvider, ProviderCapability>;
    getActiveTaskRunsCount: () => number;
    isAccountBusyInTaskRun: (accountId: string) => boolean;
    onStateChange?: (version: number) => void;
    onRuntimeChange?: () => void;
    onAfterAgentReply?: (ctx: {
      roomId?: string;
      projectId: string;
      agent: WorkspaceAgent;
      message: RoomMessage;
      depth: number;
      autoDelegate: boolean;
    }) => void;
  }) {
    this.store = options.store;
    this.adapter = options.adapter;
    this.execution = options.execution ?? new ExecutionService(options.store, options.adapter);
    this.getProviderCapabilities = options.getProviderCapabilities;
    this.getActiveTaskRunsCount = options.getActiveTaskRunsCount;
    this.isAccountBusyInTaskRun = options.isAccountBusyInTaskRun;
    this.onStateChange = options.onStateChange;
    this.onRuntimeChange = options.onRuntimeChange;
    this.onAfterAgentReply = options.onAfterAgentReply;
    this.approvePlan = options.approvePlan;
    this.workflow = new DurableWorkflowEngine({ store: this.store, route: event => event.kind === 'room-message' ? 'enqueue_room' : 'ignore', handlers: { enqueue_room: event => { this.routeMessage(event); } }, changed: this.onRuntimeChange });
    for (const raw of this.store.queuedRoomTurns()) {
      const saved = raw as Omit<QueuedRoomTurn, 'triggerMessage'> & { triggerMessageId: string; definitionVersion: number };
      try {
        if (saved.definitionVersion !== 1 || !saved.roomId) throw new Error('Incompatible room turn.');
        this.store.requireRoom(saved.projectId, saved.roomId, true);
        this.pendingQueue.push({ ...saved, triggerMessage: this.store.findRoomMessage(saved.projectId, saved.roomId, saved.triggerMessageId) });
      } catch { this.store.setRoomTurn(saved.turnId, 'attention'); }
    }
    for (const event of this.store.recoverableWorkflowEvents().filter(e => e.kind === 'room-message' && e.state === 'queued')) void this.workflow.run(event);
    queueMicrotask(() => this.pumpQueue());
  }

  runningCount(): number {
    return this.activeTurns.size;
  }

  isAccountBusy(accountId: string): boolean {
    for (const active of this.activeTurns.values()) {
      if (active.summary.accountId === accountId) return true;
    }
    return false;
  }

  isRoomBusy(roomId: string): boolean {
    return this.store.recoverableWorkflowEvents().some(e => e.kind === 'room-message' && e.roomId === roomId && ['queued', 'running'].includes(e.state)) || this.pendingQueue.some(q => q.roomId === roomId) || [...this.activeTurns.values()].some(r => r.summary.roomId === roomId);
  }

  activeSummaries(): ActiveRoomTurnSummary[] {
    const running = Array.from(this.activeTurns.values()).map((r) => ({ ...r.summary }));
    const snap = this.store.snapshot();
    const queued: ActiveRoomTurnSummary[] = this.pendingQueue.map((item) => {
      const agent = snap.state.agents.find((a) => a.id === item.agentId);
      const account = snap.state.accounts.find((a) => a.id === item.accountId);
      return {
        turnId: item.turnId,
        projectId: item.projectId,
        roomId: item.roomId,
        agentId: item.agentId,
        agentHandle: agent?.handle ?? item.agentId,
        agentName: agent?.name ?? item.agentId,
        accountId: item.accountId,
        profileId: account?.profileId ?? item.accountId,
        ...(agent?.model ? { model: agent.model } : {}),
        state: 'queued' as const,
        startedAt: item.enqueuedAt,
        lastEvent: 'Queued for account slot',
      };
    });
    return [...running, ...queued];
  }

  enqueueTargets(params: {
    roomId?: string;
    projectId: string;
    targets: WorkspaceAgent[];
    triggerMessage: RoomMessage;
    depth: number;
    autoDelegate: boolean;
    extraDirective?: string;
  }): QueuedAgentInfo[] {
    const snap = this.store.snapshot();
    const caps = this.adapter.capabilities();
    const providerCaps = this.getProviderCapabilities?.();
    const queuedAgents: QueuedAgentInfo[] = [];

    for (const agent of params.targets) {
      const account = snap.state.accounts.find((a) => a.id === agent.accountId);
      let standbyReason: string | null = null;
      if (!account) {
        standbyReason = `@${agent.handle} could not reply because its bound account (${agent.accountId}) was not found.`;
      } else {
        const cliAvailable = providerCaps ? providerCaps[account.provider]?.available : caps.agyAvailable;
        if (!cliAvailable) {
          const cliName = providerCaps ? providerCaps[account.provider]?.cli : 'agy';
          standbyReason = `@${agent.handle} is in standby because the official ${cliName} CLI for ${providerDisplayName(account.provider)} was not detected on this machine.`;
        } else if (account.authState === 'collision-detected') {
          standbyReason = `@${agent.handle} is blocked because identity collision was reported on ${account.name} (${account.profileId}).`;
        } else if (account.authState !== 'user-confirmed') {
          standbyReason = `@${agent.handle} is waiting on auth confirmation for ${account.name} (${account.profileId}) before replying.`;
        } else if (account.quotaStatus === 'limited') {
          standbyReason = `@${agent.handle} skipped because ${account.name} hit a provider rate limit (auto-rotation disabled).`;
        }
      }

      if (standbyReason) {
        const sysMsg: RoomMessage = {
          id: randomUUID(),
          projectId: params.projectId,
          roomId: params.triggerMessage.roomId,
          senderType: 'system',
          agentId: agent.id,
          accountId: agent.accountId,
          senderName: agent.name,
          senderHandle: agent.handle,
          senderRole: agent.role,
          kind: 'system',
          text: standbyReason,
          mentions: [],
          replyToId: params.triggerMessage.id,
          delivery: account?.quotaStatus === 'limited' ? 'rate-limited' : 'standby',
          time: new Date().toISOString(),
        };
        const version = this.store.appendRoomMessage(sysMsg);
        this.onStateChange?.(version);
        continue;
      }

      const alreadyPending =
        this.pendingQueue.some(
          (q) => q.roomId === params.triggerMessage.roomId && q.agentId === agent.id && q.triggerMessage.id === params.triggerMessage.id,
        ) ||
        Array.from(this.activeTurns.values()).some(
          (a) => a.summary.roomId === params.triggerMessage.roomId && a.summary.agentId === agent.id,
        );
      if (alreadyPending && params.depth > 0) {
        continue;
      }

      const queued: QueuedRoomTurn = {
        turnId: randomUUID(),
        projectId: params.projectId,
        roomId: params.triggerMessage.roomId,
        agentId: agent.id,
        accountId: agent.accountId,
        triggerMessage: params.triggerMessage,
        depth: params.depth,
        autoDelegate: params.autoDelegate,
        extraDirective: params.extraDirective,
        enqueuedAt: new Date().toISOString(),
      };
      const { triggerMessage, ...saved } = queued;
      this.store.saveRoomTurn(queued.turnId, queued.roomId!, { ...saved, triggerMessageId: triggerMessage.id, definitionVersion: 1 });
      this.pendingQueue.push(queued);
      queuedAgents.push({ agentId: agent.id, handle: agent.handle, accountId: agent.accountId });
    }

    return queuedAgents;
  }

  async postUserMessage(input: {
    roomId?: string;
    projectId: string;
    text: string;
    autoDelegate?: boolean;
    explicitHandles?: string[];
    kind?: RoomMessage['kind'];
    extraDirective?: string;
  }): Promise<{ message: RoomMessage; queuedAgents: QueuedAgentInfo[] }> {
    const snap = this.store.snapshot();
    const proj = snap.state.projects.find((p) => p.id === input.projectId);
    if (!proj) throw new DeckError('PROJECT_NOT_FOUND', 'Project not found.');

    const room = this.store.requireRoom(proj.id, input.roomId, true);
    const members = roomAgents(snap.state, room);
    const mentions = parseMentions(input.text);
    const userMessage: RoomMessage = {
      id: randomUUID(),
      projectId: proj.id,
      roomId: room.id,
      senderType: 'user',
      agentId: null,
      accountId: null,
      senderName: 'You',
      kind: input.kind ?? 'chat',
      text: input.text,
      mentions,
      delivery: 'sent',
      time: new Date().toISOString(),
    };
    const version = this.store.appendRoomMessage(userMessage);
    this.onStateChange?.(version);

    const eventId = `room-message:${userMessage.id}`;
    this.awaitingResult.add(eventId);
    await this.workflow.run({ id: eventId, kind: 'room-message', projectId: proj.id, roomId: room.id, scopeId: `room:${room.id}`, generation: 0, definitionVersion: 1, payload: { messageId: userMessage.id, handles: input.explicitHandles, directive: input.extraDirective, autoDelegate: input.autoDelegate ?? true, depth: 0 } });
    this.awaitingResult.delete(eventId);
    const record = this.store.workflowEvent(eventId);
    if (record?.state === 'attention') throw new DeckError('INVALID_COMMAND', record.detail ?? 'Room workflow needs attention.');
    if (record?.state === 'superseded') { const nextVersion = this.store.updateRoomMessage(proj.id, userMessage.id, { delivery: 'cancelled' }); this.onStateChange?.(nextVersion); }
    const queuedAgents = this.queuedResults.get(eventId) ?? [];
    this.queuedResults.delete(eventId);
    return { message: userMessage, queuedAgents };
  }

  private routeMessage(event: WorkflowEvent) {
    const snap = this.store.snapshot();
    const proj = snap.state.projects.find(p => p.id === event.projectId);
    if (!proj) throw new DeckError('PROJECT_NOT_FOUND', 'Project not found.');
    const room = this.store.requireRoom(proj.id, event.roomId, true);
    const userMessage = this.store.findRoomMessage(proj.id, room.id, event.payload.messageId!);
    const members = roomAgents(snap.state, room), mentions = userMessage.mentions;
    const implicitPm = proj.workflowMode === 'Automatic' && mentions.length === 0 ? members.filter(a => a.active && a.id === room.coordinatorId && a.role === 'orchestrator').slice(0, 1).map(a => a.handle) : undefined;
    const lead = members.find(a => a.active && a.id === room.coordinatorId && a.role === 'orchestrator');
    const directedPm = proj.workflowMode === 'Automatic' && mentions[0] === lead?.handle ? [lead.handle] : undefined;
    const missingCoordinator = proj.workflowMode === "Automatic" && mentions.length === 0 && !lead;
    const targets = missingCoordinator ? [] : resolveTargetAgents(members, userMessage.text, event.payload.handles ?? directedPm ?? implicitPm).filter(a => !event.payload.excludedAgentIds?.includes(a.id));
    if (missingCoordinator || (targets.length === 0 && mentions.length > 0 && !mentions.includes('all') && !event.payload.handles?.length)) {
      const notice: RoomMessage = {
        id: randomUUID(),
        projectId: proj.id,
        roomId: room.id,
        senderType: 'system',
        agentId: null,
        accountId: null,
        senderName: 'Team room',
        kind: 'system',
        text: missingCoordinator ? "Assign an active coordinator in Room settings before requesting automatic planning." : `No active room member matched ${mentions.map((m) => `@${m}`).join(", ")}. Check Room settings to verify membership.`,
        mentions: [],
        replyToId: userMessage.id,
        delivery: 'sent',
        time: new Date().toISOString(),
      };
      const nv = this.store.appendRoomMessage(notice);
      this.onStateChange?.(nv);
    }
    const queuedAgents = this.enqueueTargets({
      projectId: proj.id,
      roomId: room.id,
      targets,
      triggerMessage: userMessage,
      depth: event.payload.depth ?? 0,
      autoDelegate: event.payload.autoDelegate ?? true,
      extraDirective: event.payload.directive,
    });

    this.pumpQueue();
    this.onRuntimeChange?.();
    if (this.awaitingResult.has(event.id)) this.queuedResults.set(event.id, queuedAgents);
  }

  pumpQueue() {
    if (this.closed) return;
    let launchedAny = false;

    // Drain any queued turns whose agent became paused/removed or account became unverified/rate-limited.
    const preSnap = this.store.snapshot();
    for (let i = this.pendingQueue.length - 1; i >= 0; i -= 1) {
      const q = this.pendingQueue[i];
      const agent = preSnap.state.agents.find((a) => a.id === q.agentId);
      const room = preSnap.state.rooms?.find(r => r.id === q.roomId);
      if (!agent || !agent.active || !room || room.archived || !room.members.some(m => m.agentId === agent.id)) {
        this.store.setRoomTurn(q.turnId, 'cancelled');
        this.pendingQueue.splice(i, 1);
        continue;
      }
      const acc = preSnap.state.accounts.find((a) => a.id === agent.accountId);
      if (!acc || acc.authState !== 'user-confirmed' || acc.quotaStatus === 'limited') {
        this.store.setRoomTurn(q.turnId, 'cancelled');
        this.pendingQueue.splice(i, 1);
        try {
          const sysMsg: RoomMessage = {
            id: randomUUID(),
            projectId: q.projectId,
            roomId: q.roomId,
            senderType: 'system',
            agentId: agent.id,
            accountId: agent.accountId,
            senderName: agent.name,
            senderHandle: agent.handle,
            senderRole: agent.role,
            kind: 'system',
            text:
              acc?.quotaStatus === 'limited'
                ? `@${agent.handle} skipped because ${acc.name} hit a provider rate limit (auto-rotation disabled).`
                : `@${agent.handle} skipped because account auth is not confirmed.`,
            mentions: [],
            replyToId: q.triggerMessage.id,
            delivery: acc?.quotaStatus === 'limited' ? 'rate-limited' : 'standby',
            time: new Date().toISOString(),
          };
          const v = this.store.appendRoomMessage(sysMsg);
          this.onStateChange?.(v);
          launchedAny = true;
        } catch {}
      }
    }

    while (this.getActiveTaskRunsCount() + this.activeTurns.size < getMaxConcurrency(this.store.snapshot().state)) {
      const snap = this.store.snapshot();
      const idx = this.pendingQueue.findIndex((item) => {
        const agent = snap.state.agents.find((a) => a.id === item.agentId);
        if (!agent || !agent.active) return false;
        const acc = snap.state.accounts.find((a) => a.id === agent.accountId);
        if (!acc || acc.authState !== 'user-confirmed' || acc.quotaStatus === 'limited') return false;
        if (this.isAccountBusy(acc.id) || this.isAccountBusyInTaskRun(acc.id)) return false;
        return true;
      });
      if (idx === -1) break;

      const [item] = this.pendingQueue.splice(idx, 1);
      const proj = snap.state.projects.find((p) => p.id === item.projectId);
      const agent = snap.state.agents.find((a) => a.id === item.agentId);
      const account = agent ? snap.state.accounts.find((a) => a.id === agent.accountId) : undefined;
      if (!proj || !agent || !agent.active || !account) continue;

      const room = this.store.requireRoom(proj.id, item.roomId, true);
      const members = roomAgents(snap.state, room);
      const workspace = prepareProfile(this.store.root, account.profileId).workspace;
      const cwd = privateDirectory(join(workspace, room.id));
      const startedAt = new Date().toISOString();
      const model = agent.model?.trim() || undefined;
      const summary: ActiveRoomTurnSummary = {
        turnId: item.turnId,
        projectId: proj.id,
        roomId: room.id,
        agentId: agent.id,
        agentHandle: agent.handle,
        agentName: agent.name,
        accountId: account.id,
        profileId: account.profileId,
        ...(model ? { model } : {}),
        state: 'running',
        startedAt,
        lastEvent: 'Replying in Team room',
      };
      const record: ActiveRoomTurnRecord = {
        summary,
        handle: { stop: () => {} },
        stopping: false,
      };
      this.activeTurns.set(item.turnId, record);
      launchedAny = true;

      const history = this.store.roomMessages(proj.id, room.id);
      const prompt = formatRoomTurnPrompt({
        project: proj,
        skills: skillLibrary(snap.state),
        purpose: room.purpose,
        agent,
        roster: members,
        history,
        triggerMessage: item.triggerMessage,
        extraDirective: item.extraDirective,
        tasks: snap.state.tasks.filter(t => t.project === proj.id && (t.roomId ?? generalRoomId(proj.id)) === room.id),
      }) + this.store.studioPrompt(proj.id, room.id);

      const assistantChunks: string[] = [];
      let lastUsage:
        | { inputTokens: number; outputTokens: number; cacheReadTokens?: number; totalTokens?: number; model?: string; durationMs?: number }
        | undefined;
      let rateLimit: { message: string; resetAt?: string | null } | undefined;
      let errorMessage: string | undefined;

      try {
        this.store.setRoomTurn(item.turnId, 'running');
        record.handle = this.execution.start({
          runId: item.turnId,
          dispatchId: item.turnId,
          taskId: `room:${room.id}`,
          accountId: account.id,
          profileId: account.profileId,
          provider: account.provider,
          ...(account.baseUrl ? { baseUrl: account.baseUrl } : {}),
          ...(model ? { model } : {}),
          cwd,
          skills: assignedSkills(snap.state, agent),
          prompt,
          workflowMode: 'plan',
          ...(this.store.studioBusinessEnabled(proj.id, room.id, agent.id) ? { proposeBusinessChanges: (input: unknown) => {
            if (record.stopping) throw new DeckError('INVALID_COMMAND', 'This room turn was stopped.');
            const result=this.store.receiveStudioProposal(proj.id, room.id, agent.id, input, item.turnId);
            this.onStateChange?.(this.store.snapshot().version);
            return result;
          }} : {}),
          onEvent: (event) => {
            if (event.type === 'progress') {
              record.summary.lastEvent = event.summary;
              return;
            }
            if (event.type === 'assistant') {
              assistantChunks.push(event.text);
              record.summary.lastEvent = 'Responding';
              return;
            }
            if (event.type === 'usage') {
              lastUsage = {
                inputTokens: event.inputTokens,
                outputTokens: event.outputTokens,
                ...(event.cacheReadTokens !== undefined ? { cacheReadTokens: event.cacheReadTokens } : {}),
                totalTokens: event.totalTokens ?? event.inputTokens + event.outputTokens,
                ...(event.model ? { model: event.model } : {}),
                ...(event.durationMs !== undefined ? { durationMs: event.durationMs } : {}),
              };
              return;
            }
            if (event.type === 'rate-limit') {
              rateLimit = { message: event.message, resetAt: event.resetAt };
              record.summary.lastEvent = 'Rate limited';
              return;
            }
            if (event.type === 'error') {
              errorMessage = event.message;
              record.summary.lastEvent = 'Error';
              return;
            }
            if (event.type === 'exit') {
              this.activeTurns.delete(item.turnId);
              if (this.closed) return;

              const outcome = record.stopping
                ? 'cancelled'
                : rateLimit
                  ? 'rate-limited'
                  : event.code === 0 && !errorMessage
                    ? 'completed'
                    : 'failed';
              this.store.setRoomTurn(item.turnId, outcome);
              const assistantText = assistantChunks.join('\n\n').trim() || undefined;

              try {
                this.store.recordRoomUsage({
                  accountId: account.id,
                  projectId: proj.id,
                  roomId: room.id,
                  turnId: item.turnId,
                  outcome,
                  usage: lastUsage,
                  errorMessage: rateLimit?.message ?? errorMessage,
                  resetAt: rateLimit?.resetAt ?? null,
                });

                let nextVersion: number | null = null;
                let appendedMessage: RoomMessage | null = null;

                if (assistantText) {
                  const replyMentions = parseMentions(assistantText);
                  appendedMessage = {
                    id: randomUUID(),
                    projectId: proj.id,
                    roomId: room.id,
                    senderType: 'agent',
                    agentId: agent.id,
                    accountId: account.id,
                    senderName: agent.name,
                    senderHandle: agent.handle,
                    senderRole: agent.role,
                    kind: agent.role === 'orchestrator' && replyMentions.length > 0 ? 'delegation' : 'chat',
                    text: assistantText,
                    mentions: replyMentions,
                    replyToId: item.triggerMessage.id,
                    delivery: outcome,
                    ...(lastUsage && (lastUsage.totalTokens ?? 0) > 0
                      ? {
                          usage: {
                            inputTokens: lastUsage.inputTokens,
                            outputTokens: lastUsage.outputTokens,
                            totalTokens: lastUsage.totalTokens ?? lastUsage.inputTokens + lastUsage.outputTokens,
                            ...(lastUsage.model ? { model: lastUsage.model } : {}),
                          },
                        }
                      : {}),
                    time: new Date().toISOString(),
                  };
                  nextVersion = this.store.appendRoomMessage(appendedMessage);
                  if(outcome === 'completed' && !record.stopping) {
                    try {
                      const proposal=this.store.receiveStudioEnvelope(proj.id, room.id, agent.id, assistantText, appendedMessage.id, true, item.turnId);
                      if(proposal)nextVersion=this.store.snapshot().version;
                    } catch(error) {
                      nextVersion=this.store.appendRoomMessage({id:randomUUID(),projectId:proj.id,roomId:room.id,senderType:'system',agentId:null,accountId:null,senderName:'AgentDeck',kind:'system',text:'Business proposal was not applied: '+(error instanceof Error?error.message:'Invalid proposal.'),mentions:[],delivery:'failed',time:new Date().toISOString()});
                    }
                  }
                } else if (outcome === 'rate-limited' || outcome === 'failed') {
                  appendedMessage = {
                    id: randomUUID(),
                    projectId: proj.id,
                    roomId: room.id,
                    senderType: 'system',
                    agentId: agent.id,
                    accountId: account.id,
                    senderName: agent.name,
                    senderHandle: agent.handle,
                    senderRole: agent.role,
                    kind: 'system',
                    text:
                      outcome === 'rate-limited'
                        ? `@${agent.handle} hit a provider rate limit (${rateLimit?.message ?? '429'}).`
                        : `@${agent.handle} failed to reply: ${errorMessage ?? 'No output returned.'}`,
                    mentions: [],
                    replyToId: item.triggerMessage.id,
                    delivery: outcome,
                    time: new Date().toISOString(),
                  };
                  nextVersion = this.store.appendRoomMessage(appendedMessage);
                } else {
                  nextVersion = this.store.snapshot().version;
                }

                if (nextVersion !== null) this.onStateChange?.(nextVersion);
                this.onRuntimeChange?.();

                if (outcome === 'completed' && appendedMessage?.senderType === 'agent') {
                  const freshSnap = this.store.snapshot();
                  const freshProj = freshSnap.state.projects.find((p) => p.id === item.projectId);
                  if (
                    item.depth === 0 &&
                    item.autoDelegate &&
                    agent.role === 'orchestrator' &&
                    freshProj &&
                    freshProj.workflowMode !== 'Automatic' &&
                    appendedMessage.mentions.length > 0
                  ) {
                    const devTargets = resolveTargetAgents(roomAgents(freshSnap.state, this.store.requireRoom(proj.id, room.id)), appendedMessage.text).filter(
                      (target) => target.id !== agent.id && ['developer', 'custom'].includes(target.role),
                    );
                    if (devTargets.length > 0) {
                      void this.workflow.run({ id: `room-followup:${appendedMessage.id}`, kind: 'room-message', projectId: freshProj.id, roomId: room.id, scopeId: `room:${room.id}`, generation: 0, definitionVersion: 1, payload: { messageId: appendedMessage.id, depth: 1, autoDelegate: false, handles: devTargets.map(a => a.handle) } });
                    }
                  }
                  this.onAfterAgentReply?.({
                    projectId: freshProj?.id ?? proj.id,
                    agent,
                    message: appendedMessage,
                    depth: item.depth,
                    autoDelegate: item.autoDelegate,
                  });
                }
              } catch {
                // Ensure room queue never deadlocks on shutdown/DB error.
              }

              this.pumpQueue();
            }
          },
        });
      } catch (err) {
        this.activeTurns.delete(item.turnId);
        this.store.setRoomTurn(item.turnId, 'failed');
        try {
          const msg: RoomMessage = {
            id: randomUUID(),
            projectId: proj.id,
            roomId: room.id,
            senderType: 'system',
            agentId: agent.id,
            accountId: account.id,
            senderName: agent.name,
            senderHandle: agent.handle,
            senderRole: agent.role,
            kind: 'system',
            text: err instanceof DeckError ? err.message : `@${agent.handle} could not start.`,
            mentions: [],
            replyToId: item.triggerMessage.id,
            delivery: 'failed',
            time: new Date().toISOString(),
          };
          const v = this.store.appendRoomMessage(msg);
          this.onStateChange?.(v);
        } catch {}
        this.onRuntimeChange?.();
      }
    }

    if (launchedAny) {
      this.onRuntimeChange?.();
    }
  }

  async delegateViaPm(input: {
    roomId?: string;
    projectId: string;
    goal: string;
    autoDelegate?: boolean;
  }): Promise<{ message: RoomMessage; queuedAgents: QueuedAgentInfo[]; pmAgent: WorkspaceAgent }> {
    const snap = this.store.snapshot();
    const proj = snap.state.projects.find((p) => p.id === input.projectId);
    if (!proj) throw new DeckError('PROJECT_NOT_FOUND', 'Project not found.');
    const room = this.store.requireRoom(proj.id, input.roomId, true);
    const pmAgent = roomAgents(snap.state, room).find(a => a.active && a.id === room.coordinatorId && a.role === 'orchestrator');
    if (!pmAgent) {
      throw new DeckError('AGENT_NOT_FOUND', 'No active agent is available to orchestrate this goal.');
    }

    const res = await this.postUserMessage({
      projectId: proj.id,
      roomId: room.id,
      text: `@${pmAgent.handle} ${input.goal}`,
      explicitHandles: [pmAgent.handle],
      autoDelegate: input.autoDelegate ?? true,
      kind: 'delegation',
      extraDirective: `Decompose this goal and delegate tasks by tagging active developers on separate lines using "- @<handle> [<repo>]: <clear task title>". Available repos: ${proj.repos.join(', ')}.`,
    });
    return { ...res, pmAgent };
  }

  async createTasksFromMessage(projectId: string, messageId: string, roomId = generalRoomId(projectId)): Promise<{
    createdTasks: Task[];
    message: RoomMessage;
  }> {
    const snap = this.store.snapshot();
    const proj = snap.state.projects.find((p) => p.id === projectId);
    if (!proj) throw new DeckError('PROJECT_NOT_FOUND', 'Project not found.');
    const room = this.store.requireRoom(projectId, roomId, true);
    const messages = this.store.roomMessages(projectId, room.id);
    const targetMsg = messages.find((m) => m.id === messageId);
    if (!targetMsg) throw new DeckError('NOT_FOUND', 'Room message not found.');
    if (targetMsg.delegatedTaskIds?.length) return { createdTasks: snap.state.tasks.filter(t => targetMsg.delegatedTaskIds!.includes(t.id)), message: targetMsg };

    if (targetMsg.senderRole !== 'orchestrator' || targetMsg.delivery !== 'completed' || targetMsg.agentId !== room.coordinatorId) throw new DeckError('INVALID_COMMAND', 'Only a completed plan from the room coordinator can create tasks.');
    if (readAgentEnvelope(targetMsg.text) && this.approvePlan) return this.approvePlan(projectId, room.id, targetMsg.id);
    const items = extractDelegationItems(targetMsg.text, roomAgents(snap.state, room), proj.repos);
    if (items.length === 0) {
      throw new DeckError(
        'INVALID_COMMAND',
        'No tagged developer tasks (@handle) found in this message.',
      );
    }

    const createdTasks: Task[] = [];
    for (const item of items) {
      const baseVersion = this.store.snapshot().version;
      const beforeIds = new Set(this.store.snapshot().state.tasks.map((t) => t.id));
      const res = this.store.command({
        id: randomUUID(),
        baseVersion,
        action: {
          type: 'task.create',
          project: proj.id,
          roomId: room.id,
          title: item.title,
          repo: item.repo,
          account: item.accountId,
          agentId: item.agentId,
        },
      });
      const created = res.state.tasks.find((t) => !beforeIds.has(t.id));
      if (created) createdTasks.push(created);
    }

    const createdIds = createdTasks.map((t) => t.id);
    const mergedIds = Array.from(new Set([...(targetMsg.delegatedTaskIds ?? []), ...createdIds]));
    const v1 = this.store.updateRoomMessage(proj.id, targetMsg.id, { delegatedTaskIds: mergedIds });
    this.onStateChange?.(v1);

    const sysMsg: RoomMessage = {
      id: randomUUID(),
      projectId: proj.id,
      roomId: room.id,
      senderType: 'system',
      agentId: null,
      accountId: null,
      senderName: 'Team room',
      kind: 'system',
      text: `Created ${createdIds.length} Kanban task${createdIds.length === 1 ? '' : 's'}: ${createdIds.join(', ')}`,
      mentions: [],
      replyToId: targetMsg.id,
      delegatedTaskIds: createdIds,
      delivery: 'sent',
      time: new Date().toISOString(),
    };
    const v2 = this.store.appendRoomMessage(sysMsg);
    this.onStateChange?.(v2);

    const updatedMsg = this.store.roomMessages(proj.id, room.id).find((m) => m.id === targetMsg.id) ?? {
      ...targetMsg,
      delegatedTaskIds: mergedIds,
    };
    return { createdTasks, message: updatedMsg };
  }

  announceDelegation(input: {
    roomId?: string;
    projectId: string;
    header: string;
    tasks: Task[];
  }): number | null {
    if (input.tasks.length === 0) return null;
    const snap = this.store.snapshot();

    const lines = [input.header];
    for (const task of input.tasks) {
      const assignedAgent =
        (task.agentId ? snap.state.agents.find((a) => a.id === task.agentId) : undefined) ??
        snap.state.agents.find((a) => a.active && ['developer', 'custom'].includes(a.role) && a.accountId === task.account);
      const tag = assignedAgent
        ? `@${assignedAgent.handle}`
        : snap.state.accounts.find((a) => a.id === task.account)?.name ?? task.account ?? 'unassigned';
      lines.push(`- ${tag} [${task.repo}] (${task.id}): ${task.title}`);
    }
    const text = lines.join('\n');
    const msg: RoomMessage = {
      id: randomUUID(),
      projectId: input.projectId,
      roomId: input.roomId,
      senderType: 'system',
      agentId: null,
      accountId: null,
      senderName: 'Team coordination',
      kind: 'delegation',
      text,
      mentions: parseMentions(text),
      delegatedTaskIds: input.tasks.map((t) => t.id),
      delivery: 'completed',
      time: new Date().toISOString(),
    };
    const nextVersion = this.store.appendRoomMessage(msg);
    this.onStateChange?.(nextVersion);
    return nextVersion;
  }

  stopAgentTurns(projectId: string, agentId: string, roomId?: string) {
    this.store.cancelRoomRouting(projectId, roomId, agentId);
    for (let i = this.pendingQueue.length - 1; i >= 0; i--) if (this.pendingQueue[i].projectId === projectId && this.pendingQueue[i].agentId === agentId && (!roomId || this.pendingQueue[i].roomId === roomId)) { this.store.setRoomTurn(this.pendingQueue[i].turnId, 'cancelled'); this.pendingQueue.splice(i, 1); }
    for (const record of this.activeTurns.values()) if (record.summary.projectId === projectId && record.summary.agentId === agentId && (!roomId || record.summary.roomId === roomId)) { record.stopping = true; record.handle.stop(); }
  }

  stopProjectTurns(projectId: string, roomId?: string) {
    this.store.cancelRoomRouting(projectId, roomId);
    for (let i = this.pendingQueue.length - 1; i >= 0; i -= 1) {
      if (this.pendingQueue[i].projectId === projectId && (!roomId || this.pendingQueue[i].roomId === roomId)) {
        this.store.setRoomTurn(this.pendingQueue[i].turnId, 'cancelled');
        this.pendingQueue.splice(i, 1);
      }
    }
    for (const active of this.activeTurns.values()) {
      if (active.summary.projectId === projectId && (!roomId || active.summary.roomId === roomId)) {
        active.stopping = true;
        active.handle.stop();
      }
    }
    this.onRuntimeChange?.();
  }

  async close() {
    this.closed = true;
    await this.workflow.close();
    this.pendingQueue.length = 0;
    for (const active of this.activeTurns.values()) {
      active.stopping = true;
      active.handle.stop();
    }
    this.activeTurns.clear();
  }
}
