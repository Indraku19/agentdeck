import type { AgentSkill } from "./skills.ts";
import type { StudioState } from './studio.ts';
export const columns = [
  "Backlog",
  "Ready",
  "In progress",
  "Review",
  "Done",
] as const;
export type Status = (typeof columns)[number];

export const workflowModes = [
  "Manual workflow",
  "Plan & approve",
  "Automatic",
] as const;
export type WorkflowMode = (typeof workflowModes)[number];

export type Page =
  | "Studio"
  | "Board"
  | "Team room"
  | "Workflow"
  | "Context"
  | "Activity"
  | "Accounts"
  | "Agent presets"
  | "Docs"
  | "Settings";

export type AccountId = string;

export const agentRoles = [
  "orchestrator",
  "developer",
  "reviewer",
  "custom",
] as const;
export type AgentRole = (typeof agentRoles)[number];

export type WorkspaceAgent = {
  skillIds?: string[];
  id: string;
  handle: string;
  name: string;
  role: AgentRole;
  jobRole?: string;
  tags?: string[];
  accountId: AccountId;
  model?: string | null;
  specialty: string;
  systemPrompt: string;
  color: "mint" | "blue" | "purple";
  active: boolean;
};

export type RoomMembership = { agentId: string };
export type Room = {
  id: string;
  projectId: string;
  name: string;
  purpose: string;
  members: RoomMembership[];
  coordinatorId: string | null;
  reviewerId: string | null;
  archived: boolean;
};

export const accountProviders = [
  "antigravity",
  "claude",
  "codex",
  "openai-compat",
  "anthropic-compat",
] as const;
export type AccountProvider = (typeof accountProviders)[number];

export function isApiKeyProvider(provider?: AccountProvider | null): boolean {
  return provider === "openai-compat" || provider === "anthropic-compat";
}

export function providerDisplayName(provider?: AccountProvider | null): string {
  switch (provider) {
    case "claude":
      return "Claude";
    case "codex":
      return "Codex";
    case "openai-compat":
      return "OpenAI-compat API";
    case "anthropic-compat":
      return "Anthropic-compat API";
    case "antigravity":
    default:
      return "Gemini";
  }
}

export type AuthMode = "subscription" | "api-key";
export type AuthGateState = "unverified" | "user-confirmed" | "collision-detected";
export type QuotaStatus = "ok" | "warning" | "limited" | "unknown";

export type AccountProfile = {
  id: AccountId;
  profileId: string;
  name: string;
  email: string;
  letter: string;
  color: "mint" | "blue" | "purple";
  provider: AccountProvider;
  authMode?: AuthMode;
  baseUrl?: string | null;
  apiKeyHint?: string | null;
  availableModels?: string[];
  authState: AuthGateState;
  verifiedAt?: string;
  agyVersion?: string;
  cliVersion?: string;
  tokenBudget?: number | null;
  limit5hTokens?: number | null;
  limitWeeklyTokens?: number | null;
  proExpiresAt?: string | null;
  quotaStatus: QuotaStatus;
  quotaResetAt?: string | null;
  quotaNote?: string | null;
};

export type MessageDelivery =
  | "queued"
  | "dispatching"
  | "running"
  | "completed"
  | "failed"
  | "rate-limited"
  | "cancelled"
  | "context-approved"
  | "unknown";

export type MessageUsage = {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  model?: string;
};

export type Message = {
  id: string;
  role: "user" | "agent" | "system";
  text: string;
  revision: number;
  time: string;
  account?: AccountId | null;
  delivery?: MessageDelivery;
  contextId?: string;
  usage?: MessageUsage;
  authorAgentId?: string;
  targetAgentId?: string;
};

export type TaskWorktree = {
  kind?: "git" | "local";
  path: string;
  branch: string;
  repoPath: string;
  createdAt: string;
};

export type Repository = {
  name: string;
  kind?: "git" | "local";
  path: string | null;
  defaultBranch?: string;
  checkCommand?: string | null;
};

export type ProjectContext = {
  brief: string;
  workingRules: string[];
  architectureDecisions: string;
  exclusions: string[];
};

export type Project = {
  id: string;
  name: string;
  short: string;
  color: "mint" | "blue" | "purple";
  repos: string[];
  repositories: Repository[];
  description: string;
  workflowMode?: WorkflowMode;
  isSample?: boolean;
  taskSequence?: number;
  taskCode?: string;
  context?: ProjectContext;
};

export type TaskAutomation = {
  engine?: "langgraph";
  manualReview?: boolean;
  definitionVersion?: number;
  developerAgentId: string;
  reviewerAgentId: string;
  generation: number;
  round: number;
  phase: "implementing" | "checking" | "reviewing" | "revising" | "approved" | "blocked" | "interrupted";
  verdict?: "approve";
  summary?: string;
  integratedCommit?: string;
  worktreeFingerprint?: string;
  checksBaseline?: number;
};

export type Task = {
  initiativeId?: string;
  kind?: 'coding' | 'artifact';
  artifacts?: Artifact[];
  id: string;
  project: string;
  roomId?: string;
  title: string;
  description: string;
  status: Status;
  priority: "High" | "Medium" | "Low";
  repo: string;
  account: AccountId | null;
  agentId?: string | null;
  tags: string[];
  dependencies: string[];
  blocked?: string;
  checks: number;
  acceptance: string[];
  messages: Message[];
  contextRevision: number;
  worktree?: TaskWorktree;
  conversationId?: string;
  automation?: TaskAutomation;
};

export type Artifact = {
  id: string;
  taskId: string;
  version: number;
  generation: number;
  authorAgentId: string;
  digest: string;
  files: { path: string; sha256: string; bytes: number }[];
  createdAt: string;
  review?: { reviewerAgentId: string; approvedAt: string; digest: string };
};

export type Activity = {
  id: string;
  title: string;
  detail: string;
  time: string;
  account?: AccountId | null;
};

export type State = {
  skills?: AgentSkill[];
  studio?: StudioState;
  rooms?: Room[];
  maxConcurrency?: number;
  projectCodeSequence?: number;
  accounts: AccountProfile[];
  agents: WorkspaceAgent[];
  projects: Project[];
  tasks: Task[];
  activity: Activity[];
  notifications: boolean;
  compact: boolean;
  contextRevisions: Record<string, number>;
};
