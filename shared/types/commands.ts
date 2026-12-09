import type { AgentSkill } from "./skills.ts";
import type { AccountId, AccountProvider, AgentRole, AuthGateState, AuthMode, MessageUsage, Status, Task, WorkflowMode } from './workspace.ts';
import type { StudioAction } from './studio.ts';
export type DraftTask = { title: string; repo: string; account: AccountId; depends: boolean };
export type TaskPatch = Partial<Pick<Task, 'description' | 'acceptance' | 'priority' | 'account' | 'agentId' | 'dependencies'>>;
export type ProjectRepoInput = {
  name: string;
  path: string | null;
  checkCommand?: string | null;
  kind?: 'git' | 'local';
  initGit?: boolean;
};

export type WorkspaceCommand =
  | StudioAction
  | { type: 'skill.import'; skill: AgentSkill }
  | { type: 'skill.delete'; skillId: string }
  | { type: 'account.create'; id?: string; name: string; label?: string; color?: 'mint' | 'blue' | 'purple'; provider?: AccountProvider; authMode?: AuthMode; baseUrl?: string | null; apiKeyHint?: string | null; availableModels?: string[]; tokenBudget?: number | null; limit5hTokens?: number | null; limitWeeklyTokens?: number | null; proExpiresAt?: string | null }
  | { type: 'account.update'; accountId: string; name?: string; label?: string; color?: 'mint' | 'blue' | 'purple'; provider?: AccountProvider; authMode?: AuthMode; baseUrl?: string | null; apiKeyHint?: string | null; availableModels?: string[]; tokenBudget?: number | null; limit5hTokens?: number | null; limitWeeklyTokens?: number | null; proExpiresAt?: string | null }
  | { type: 'account.delete'; accountId: string }
  | { type: 'account.reorder'; accountIds: string[] }
  | { type: 'account.auth.set'; accountId: string; authState: AuthGateState; provider?: AccountProvider; agyVersion?: string; cliVersion?: string; note?: string }
  | { type: 'account.quota.clear'; accountId: string }
  | { type: 'agent.create'; skillIds?: string[]; id?: string; handle: string; name: string; role: AgentRole; accountId: AccountId; model?: string | null; jobRole?: string; tags?: string[]; specialty?: string; systemPrompt?: string; color?: 'mint' | 'blue' | 'purple'; active?: boolean }
  | { type: 'agent.update'; skillIds?: string[]; agentId: string; handle?: string; name?: string; role?: AgentRole; accountId?: AccountId; model?: string | null; jobRole?: string; tags?: string[]; specialty?: string; systemPrompt?: string; color?: 'mint' | 'blue' | 'purple'; active?: boolean }
  | { type: 'agent.delete'; agentId: string }
  | { type: 'room.create'; projectId: string; name: string; purpose: string; memberIds: string[]; coordinatorId: string | null; reviewerId: string | null }
  | { type: 'room.update'; projectId: string; roomId: string; name?: string; purpose?: string; memberIds?: string[]; coordinatorId?: string | null; reviewerId?: string | null }
  | { type: 'room.archive'; projectId: string; roomId: string; archived: boolean }
  | { type: 'project.create'; id?: string; name: string; description: string; color?: 'mint' | 'blue' | 'purple'; workflowMode?: WorkflowMode; repositories: ProjectRepoInput[] }
  | { type: 'project.update'; projectId: string; name?: string; description?: string; workflowMode?: WorkflowMode; repositories?: ProjectRepoInput[] }
  | { type: 'project.delete'; projectId: string }
  | { type: 'workflow.mode.set'; projectId: string; mode: WorkflowMode }
  | { type: 'task.create'; kind?: 'coding' | 'artifact'; reviewerAgentId?: string; project: string; roomId?: string; initiativeId?: string; title: string; description?: string; acceptance?: string[]; repo: string; account: AccountId | null; agentId?: string | null; dependencies?: string[] }
  | { type: 'artifact.submit'; taskId: string }
  | { type: 'task.update'; taskId: string; patch: TaskPatch }
  | { type: 'task.delete'; taskId: string; removeWorktree?: boolean; forceWorktree?: boolean }
  | { type: 'task.move'; taskId: string; status: Status }
  | { type: 'task.blocker'; taskId: string; blocked: boolean }
  | { type: 'task.worktree.create'; taskId: string }
  | { type: 'task.worktree.remove'; taskId: string; force?: boolean }
  | { type: 'instruction.cancel'; instructionId: string }
  | { type: 'instruction.queue'; taskId: string; text: string }
  | { type: 'handoff.approve'; taskId: string; account?: AccountId; agentId?: string; text: string }
  | { type: 'context.publish'; project: string }
  | {
      type: 'context.update';
      project: string;
      brief: string;
      workingRules: string[];
      architectureDecisions: string;
      exclusions: string[];
      publishRevision?: boolean;
    }
  | { type: 'plan.approve'; project: string; goal: string; mode: WorkflowMode; drafts: DraftTask[] }
  | { type: 'preferences.update'; compact?: boolean; notifications?: boolean; maxConcurrency?: number }
  | { type: 'workspace.reset' };

export type IndexedRepoSummary = {
  repo: string;
  repoPath: string;
  branch: string;
  headSha: string | null;
  files: string[];
  excerpts: { path: string; content: string }[];
  skippedSensitiveCount: number;
  truncated: boolean;
};

export type ProjectIndexReport = {
  projectId: string;
  sourceStatus: 'indexed-repository' | 'sample-fixture';
  repositories: IndexedRepoSummary[];
  indexedAt: string;
};

export type FileChange = {
  path: string;
  status: 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked';
  staged: boolean;
  additions: number;
  deletions: number;
  excluded?: boolean;
};

export type TaskChanges = {
  taskId: string;
  mode: 'git-worktree' | 'local-workspace' | 'sample-fixture' | 'artifact-files';
  merged: boolean;
  branch: string;
  worktreePath: string | null;
  repoPath: string | null;
  commitsAhead: number;
  dirty: boolean;
  files: FileChange[];
  diffPreview: string;
  truncated: boolean;
  inspectedAt: string;
};

export type ContextPacket = {
  layers?: Array<{ scope: string; revision: number; content: string }>;
  id: string; project: string; taskId: string; revision: number;
  sourceStatus: 'indexed-repository' | 'sample-fixture' | 'project-context';
  brief: string; rules: string[]; architectureDecisions?: string; repositories: string[];
  indexedSources?: IndexedRepoSummary[];
  task: { title: string; description: string; acceptance: string[]; repo: string };
  dependencies: { id: string; title: string; status: Status }[];
  exclusions: string[]; createdAt: string;
};

export type DispatchState =
  | 'queued'
  | 'dispatching'
  | 'running'
  | 'completed'
  | 'failed'
  | 'rate-limited'
  | 'cancelled'
  | 'unknown';

export type DispatchReason =
  | 'runtime-unavailable'
  | 'auth-unverified'
  | 'dispatched'
  | 'completed'
  | 'cancelled'
  | 'rate-limited'
  | 'process-error'
  | 'timeout'
  | 'unknown';

export type Dispatch = {
  id: string;
  taskId: string;
  account: AccountId;
  contextId: string;
  state: DispatchState;
  reason: DispatchReason;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
};

export type AccountUsageSummary = {
  accountId: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  totalTokens: number;
  turnsCompleted: number;
  turnsFailed: number;
  rateLimitHits: number;
  window5hTokens: number;
  window5hTurns: number;
  window5hRateLimitHits: number;
  window5hResetAt: string | null;
  windowWeeklyTokens: number;
  windowWeeklyTurns: number;
  windowWeeklyRateLimitHits: number;
  windowWeeklyResetAt: string | null;
  lastModel: string | null;
  lastTurnMs: number | null;
  lastUpdatedAt: string | null;
  source: 'stream-json' | 'usage-check' | 'none';
};

export type ActiveRunSummary = {
  runId: string;
  dispatchId: string;
  taskId: string;
  projectId: string;
  repo: string;
  accountId: string;
  profileId: string;
  provider?: AccountProvider;
  model?: string;
  mode: 'agy-print' | 'claude-print' | 'codex-exec' | 'http-api' | 'cmux';
  state: 'dispatching' | 'running' | 'unknown';
  cwd: string;
  startedAt: string;
  cmuxSessionId?: string;
  lastEvent?: string;
};

export type LoginFlowPhase =
  | 'starting'
  | 'waiting-code'
  | 'waiting-browser'
  | 'verifying'
  | 'signed-in'
  | 'failed'
  | 'cancelled'
  | 'expired';

export type LoginMethod = 'browser' | 'device-code';

export type LoginSessionState = {
  flowId: string;
  accountId: string;
  profileId: string;
  provider: AccountProvider;
  phase: LoginFlowPhase;
  authUrl?: string;
  deviceCode?: string;
  needsCodeInput?: boolean;
  method?: LoginMethod;
  message: string;
  warning: string;
};

export type ActiveLoginSummary = {
  accountId: string;
  profileId: string;
  provider: AccountProvider;
  phase: LoginFlowPhase;
};

export type CheckRunStatus = 'running' | 'passed' | 'failed' | 'cancelled' | 'timed-out';

export type CheckRun = {
  id: string;
  taskId: string;
  projectId: string;
  repo: string;
  command: string;
  cwd: string;
  status: CheckRunStatus;
  exitCode: number | null;
  durationMs: number | null;
  outputPreview: string;
  truncated: boolean;
  startedAt: string;
  finishedAt?: string;
};

export type ActiveCheckSummary = {
  checkId: string;
  taskId: string;
  projectId: string;
  repo: string;
  command: string;
  cwd: string;
  startedAt: string;
};

export type WorkflowSchedulerState = {
  activeProjectIds: string[];
  lastTickAt: string | null;
  lastSummary: string | null;
};

export type WorkflowStepResult = {
  projectId: string;
  mode: WorkflowMode;
  promotedTaskIds: string[];
  worktreesCreated: string[];
  queuedTaskIds: string[];
  dispatchedRuns: ActiveRunSummary[];
  skipped: Array<{ taskId: string; reason: string }>;
};

export type RoomMessageKind = 'chat' | 'delegation' | 'system';
export type RoomMessageDelivery =
  | 'sent'
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'rate-limited'
  | 'standby'
  | 'cancelled';

export type RoomMessage = {
  roomId?: string;
  id: string;
  projectId: string;
  senderType: 'user' | 'agent' | 'system';
  agentId?: string | null;
  accountId?: AccountId | null;
  senderName: string;
  senderHandle?: string;
  senderRole?: AgentRole;
  kind: RoomMessageKind;
  text: string;
  mentions: string[];
  replyToId?: string;
  delegatedTaskIds?: string[];
  delivery: RoomMessageDelivery;
  usage?: MessageUsage;
  time: string;
};

export type ActiveRoomTurnSummary = {
  roomId?: string;
  turnId: string;
  projectId: string;
  agentId: string;
  agentHandle: string;
  agentName: string;
  accountId: AccountId;
  profileId: string;
  model?: string;
  state: 'queued' | 'running';
  startedAt: string;
  lastEvent?: string;
};

export type ProviderModelOption = {
  id: string;
  label: string;
  source: 'cli' | 'preset' | 'api' | 'custom';
};

export type AccountModelsResponse = {
  accountId: string;
  provider: AccountProvider;
  models: ProviderModelOption[];
  fetchedAt: string;
};

export type ProviderQuotaBucket = {
  id: string;
  name: string;
  window: '5h' | 'weekly' | string;
  remainingFraction: number;
  remainingPercent: number;
  resetTime: string | null;
  description?: string;
};

export type ProviderQuotaGroup = {
  name: string;
  description?: string;
  buckets: ProviderQuotaBucket[];
};

export type LiveAccountQuota = {
  accountId: string;
  profileId: string;
  status: 'ok' | 'unauthenticated' | 'unsupported' | 'error';
  fetchedAt: string;
  groups: ProviderQuotaGroup[];
  error?: string;
};

export type ProviderCapability = {
  provider: AccountProvider;
  available: boolean;
  version: string | null;
  cli: 'agy' | 'claude' | 'codex' | 'http';
  loginSupported: boolean;
  execSupported: boolean;
};

export type RuntimeStatus = {
  connected: boolean;
  mode: 'agy-print' | 'multi-provider' | 'cmux' | 'standby';
  reason: string;
  agyAvailable: boolean;
  agyVersion: string | null;
  acpSupported: boolean;
  printSupported: boolean;
  cmuxAvailable: boolean;
  cmuxSocketReachable: boolean;
  providers: Record<AccountProvider, ProviderCapability>;
  maxConcurrency: number;
  activeRuns: ActiveRunSummary[];
  activeChecks: ActiveCheckSummary[];
  activeRoomTurns: ActiveRoomTurnSummary[];
  scheduler: WorkflowSchedulerState;
  activeLogin: ActiveLoginSummary | null;
  usageByAccount: Record<string, AccountUsageSummary>;
  liveQuotaByAccount: Record<string, LiveAccountQuota>;
};

export type LoginLaunchResult = {
  accountId: string;
  profileId: string;
  provider: AccountProvider;
  launched: boolean;
  mode: 'cmux' | 'manual-command';
  command: string;
  cmuxCommand: string;
  cwd: string;
  warning: string;
  reason: string;
  target?: { workspaceId: string; windowId: string; surfaceId: string };
};

export type FolderPickResult =
  | { cancelled: true }
  | {
      cancelled: false;
      path: string;
      suggestedName: string;
      suggestedProjectName: string;
      isGitRepo: boolean;
      isValidDirectory?: boolean;
      defaultBranch?: string;
      suggestedCheckCommand?: string | null;
      warning?: string;
    };

export type WorkspaceEnvelope = {
  schemaVersion: 1;
  version: number;
  state: import('./workspace.ts').State;
  runtime: RuntimeStatus;
};

export type WorkflowOperation = {
  id: string;
  kind: 'provider' | 'integration' | 'artifact';
  subjectId: string;
  accountId?: string;
  state: 'started' | 'completed' | 'failed' | 'cancelled' | 'attention';
  createdAt: string;
  finishedAt?: string;
};

export type WorkflowEvent = {
  id: string;
  projectId: string;
  scopeId: string;
  roomId?: string;
  taskId?: string;
  generation: number;
  definitionVersion: number;
  kind: 'plan' | 'completed' | 'checked' | 'attention' | 'recover' | 'room-message';
  state: 'queued' | 'running' | 'completed' | 'attention' | 'superseded';
  payload: {
    excludedAgentIds?: string[]; handles?: string[]; directive?: string; messageId?: string; agentId?: string; depth?: number; autoDelegate?: boolean;
    approved?: boolean; passed?: boolean; checkId?: string; summary?: string;
    decision?: { action: 'review' | 'approve' | 'revise'; generation: number; summary: string };
  };
  createdAt: string;
  finishedAt?: string;
  detail?: string;
};

export type PendingWorkflowPlan = {
  messageId: string;
  roomId: string;
  roomName: string;
  senderName: string;
  senderHandle?: string;
  time: string;
  preview: string;
  hasStructuredPlan: boolean;
};

export type WorkflowCheckpointSummary = {
  threadId: string;
  checkpointId: string;
  step?: number;
  source?: string;
  eventId?: string;
};

export type ProjectWorkflowOverview = {
  projectId: string;
  workflowMode: import('./workspace.ts').WorkflowMode;
  schedulerActive: boolean;
  pendingPlans: PendingWorkflowPlan[];
  events: WorkflowEvent[];
  operations: WorkflowOperation[];
  checkpoints: WorkflowCheckpointSummary[];
};
