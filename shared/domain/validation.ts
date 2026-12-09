import { isSkill, skillLibrary, MAX_AGENT_SKILLS } from "./skills.ts";
import { isMaxConcurrency } from "./concurrency.ts";
import { isStudioState } from './studio-validation.ts';
import {
  accountProviders,
  agentRoles,
  columns,
  workflowModes,
} from "../types/workspace.ts";
import type { State } from "../types/workspace.ts";

const VALID_DELIVERIES = new Set([
  "queued",
  "dispatching",
  "running",
  "completed",
  "failed",
  "rate-limited",
  "cancelled",
  "context-approved",
  "unknown",
]);

export function isState(value: unknown): value is State {
  if (!value || typeof value !== "object") return false;
  const s = value as State;
  if (s.skills !== undefined && (!Array.isArray(s.skills) || s.skills.length > 32 || !s.skills.every(isSkill) || new Set(s.skills.map(skill => skill.id)).size !== s.skills.length)) return false;
  if(s.studio!==undefined && !isStudioState(s.studio,s))return false;
  if (
    (s.projectCodeSequence !== undefined && (!Number.isSafeInteger(s.projectCodeSequence) || s.projectCodeSequence < 0)) ||
    !Array.isArray(s.accounts) ||
    s.accounts.length === 0 ||
    !s.accounts.every(
      (a) =>
        Boolean(a) &&
        typeof a.id === "string" &&
        typeof a.profileId === "string" &&
        typeof a.name === "string" &&
        typeof a.email === "string" &&
        typeof a.letter === "string" &&
        ["mint", "blue", "purple"].includes(a.color) &&
        accountProviders.includes(a.provider) &&
        (a.authMode === undefined ||
          ["subscription", "api-key"].includes(a.authMode)) &&
        (a.baseUrl === undefined ||
          a.baseUrl === null ||
          typeof a.baseUrl === "string") &&
        (a.apiKeyHint === undefined ||
          a.apiKeyHint === null ||
          typeof a.apiKeyHint === "string") &&
        (a.availableModels === undefined ||
          (Array.isArray(a.availableModels) &&
            a.availableModels.every((m) => typeof m === "string"))) &&
        ["unverified", "user-confirmed", "collision-detected"].includes(
          a.authState,
        ) &&
        ["ok", "warning", "limited", "unknown"].includes(a.quotaStatus) &&
        (a.tokenBudget === undefined ||
          a.tokenBudget === null ||
          (Number.isInteger(a.tokenBudget) && a.tokenBudget > 0)) &&
        (a.limit5hTokens === undefined ||
          a.limit5hTokens === null ||
          (Number.isInteger(a.limit5hTokens) && a.limit5hTokens > 0)) &&
        (a.limitWeeklyTokens === undefined ||
          a.limitWeeklyTokens === null ||
          (Number.isInteger(a.limitWeeklyTokens) && a.limitWeeklyTokens > 0)) &&
        (a.proExpiresAt === undefined ||
          a.proExpiresAt === null ||
          (typeof a.proExpiresAt === "string" &&
            /^\d{4}-\d{2}-\d{2}$/.test(a.proExpiresAt))),
    )
  ) {
    return false;
  }
  if (
    !Array.isArray(s.projects) ||
    s.projects.length === 0 ||
    !s.projects.every(
      (p) =>
        Boolean(p) &&
        typeof p.id === "string" &&
        (p.taskCode === undefined || /^[A-Z]{2,12}$/.test(p.taskCode)) &&
        (p.taskSequence === undefined || (Number.isSafeInteger(p.taskSequence) && p.taskSequence >= 0)) &&
        typeof p.name === "string" &&
        typeof p.short === "string" &&
        ["mint", "blue", "purple"].includes(p.color) &&
        typeof p.description === "string" &&
        (p.workflowMode === undefined || workflowModes.includes(p.workflowMode)) &&
        Array.isArray(p.repos) &&
        p.repos.every((r) => typeof r === "string") &&
        Array.isArray(p.repositories) &&
        p.repositories.length === p.repos.length &&
        p.repositories.every(
          (repo) =>
            Boolean(repo) &&
            typeof repo.name === "string" &&
            (repo.kind === undefined || repo.kind === "git" || repo.kind === "local") &&
            (repo.path === null || typeof repo.path === "string") &&
            (repo.defaultBranch === undefined ||
              typeof repo.defaultBranch === "string") &&
            (repo.checkCommand === undefined ||
              repo.checkCommand === null ||
              typeof repo.checkCommand === "string"),
        ) &&
        (p.context === undefined ||
          (Boolean(p.context) &&
            typeof p.context.brief === "string" &&
            typeof p.context.architectureDecisions === "string" &&
            Array.isArray(p.context.workingRules) &&
            p.context.workingRules.every((r) => typeof r === "string") &&
            Array.isArray(p.context.exclusions) &&
            p.context.exclusions.every((e) => typeof e === "string"))),
    )
  ) {
    return false;
  }
  if (
    !s.contextRevisions ||
    typeof s.contextRevisions !== "object" ||
    Array.isArray(s.contextRevisions)
  ) {
    return false;
  }
  const revEntries = Object.entries(s.contextRevisions);
  if (
    revEntries.some(([, v]) => !Number.isInteger(v) || v <= 0) ||
    s.projects.some(
      (p) =>
        !Number.isInteger(s.contextRevisions[p.id]) ||
        s.contextRevisions[p.id] <= 0,
    )
  ) {
    return false;
  }
  const hasAccount = (id: unknown) =>
    typeof id === "string" && s.accounts.some((a) => a.id === id);
  if (
    !Array.isArray(s.agents) ||
    s.agents.length === 0 ||
    !s.agents.every(
      (ag) =>
        Boolean(ag) &&
        typeof ag.id === "string" &&
        typeof ag.handle === "string" &&
        /^[a-z0-9][a-z0-9_-]{0,23}$/.test(ag.handle) &&
        typeof ag.name === "string" &&
        (ag.skillIds === undefined || (Array.isArray(ag.skillIds) && ag.skillIds.length <= MAX_AGENT_SKILLS && new Set(ag.skillIds).size === ag.skillIds.length && ag.skillIds.every(id => skillLibrary(s).some(skill => skill.id === id)))) &&
        agentRoles.includes(ag.role) &&
        (ag.jobRole === undefined || (typeof ag.jobRole === "string" && ag.jobRole.length <= 80)) &&
        (ag.tags === undefined || (Array.isArray(ag.tags) && ag.tags.length <= 16 && ag.tags.every(t => typeof t === "string" && t.length <= 40))) &&
        hasAccount(ag.accountId) &&
        (ag.model === undefined ||
          ag.model === null ||
          (typeof ag.model === "string" && ag.model.length > 0 && ag.model.length <= 120)) &&
        typeof ag.specialty === "string" &&
        typeof ag.systemPrompt === "string" &&
        ["mint", "blue", "purple"].includes(ag.color) &&
        typeof ag.active === "boolean",
    )
  ) {
    return false;
  }
  const agentIds = new Set(s.agents.map((ag) => ag.id));
  const agentHandles = new Set(s.agents.map((ag) => ag.handle));
  if (agentIds.size !== s.agents.length || agentHandles.size !== s.agents.length) {
    return false;
  }
  const hasAgent = (id: unknown) => typeof id === "string" && agentIds.has(id);
  if (s.rooms !== undefined && (!Array.isArray(s.rooms) || new Set(s.rooms.map(r => r?.id)).size !== s.rooms.length || !s.rooms.every(r =>
    Boolean(r) && typeof r.id === 'string' && typeof r.projectId === 'string' && s.projects.some(p => p.id === r.projectId) &&
    typeof r.name === 'string' && typeof r.purpose === 'string' && typeof r.archived === 'boolean' &&
    Array.isArray(r.members) && r.members.every(m => Boolean(m) && hasAgent(m.agentId)) && new Set(r.members.map(m => m.agentId)).size === r.members.length &&
    (r.coordinatorId === null || r.members.some(m => m.agentId === r.coordinatorId)) &&
    (r.reviewerId === null || r.members.some(m => m.agentId === r.reviewerId))
  ))) return false;
  return (
    (s.maxConcurrency === undefined || isMaxConcurrency(s.maxConcurrency)) &&
    typeof s.compact === "boolean" &&
    typeof s.notifications === "boolean" &&
    Array.isArray(s.activity) &&
    s.activity.every(
      (a) =>
        Boolean(a) &&
        typeof a.id === "string" &&
        typeof a.title === "string" &&
        typeof a.detail === "string" &&
        typeof a.time === "string",
    ) &&
    Array.isArray(s.tasks) &&
    s.tasks.every(
      (t) =>
        Boolean(t) &&
        typeof t.id === "string" &&
        (t.kind === undefined || t.kind === 'coding' || t.kind === 'artifact') &&
        (t.artifacts === undefined || (Array.isArray(t.artifacts) && t.artifacts.every(a => Boolean(a) && /^[a-zA-Z0-9-]{1,80}$/.test(a.id) && a.taskId === t.id && Number.isSafeInteger(a.version) && a.version > 0 && Number.isSafeInteger(a.generation) && a.generation > 0 && typeof a.authorAgentId === 'string' && typeof a.createdAt === 'string' && /^[a-f0-9]{64}$/.test(a.digest) && Array.isArray(a.files) && a.files.length > 0 && a.files.length <= 50 && a.files.every(f => Boolean(f) && typeof f.path === 'string' && /^[a-f0-9]{64}$/.test(f.sha256) && Number.isSafeInteger(f.bytes) && f.bytes > 0) && (a.review === undefined || (Boolean(a.review) && typeof a.review.reviewerAgentId === 'string' && typeof a.review.approvedAt === 'string' && a.review.digest === a.digest)))) ) &&
        typeof t.project === "string" &&
        (t.roomId === undefined || (typeof t.roomId === "string" && Boolean(s.rooms?.some(r => r.id === t.roomId && r.projectId === t.project)))) &&
        typeof t.title === "string" &&
        typeof t.description === "string" &&
        typeof t.repo === "string" &&
        ["High", "Medium", "Low"].includes(t.priority) &&
        (t.account === null || hasAccount(t.account)) &&
        (t.agentId === undefined || t.agentId === null || hasAgent(t.agentId)) &&
        (t.blocked === undefined || typeof t.blocked === "string") &&
        (t.conversationId === undefined ||
          typeof t.conversationId === "string") &&
        (t.worktree === undefined ||
          (Boolean(t.worktree) &&
            (t.worktree.kind === undefined || t.worktree.kind === "git" || t.worktree.kind === "local") &&
            typeof t.worktree.path === "string" &&
            typeof t.worktree.branch === "string" &&
            typeof t.worktree.repoPath === "string" &&
            typeof t.worktree.createdAt === "string")) &&
        (t.automation === undefined || (Boolean(t.automation) &&
          (t.automation.engine === undefined || t.automation.engine === "langgraph") &&
          (t.automation.manualReview === undefined || typeof t.automation.manualReview === "boolean") &&
          (t.automation.definitionVersion === undefined || (Number.isSafeInteger(t.automation.definitionVersion) && t.automation.definitionVersion > 0)) &&
          typeof t.automation.developerAgentId === "string" && typeof t.automation.reviewerAgentId === "string" &&
          Number.isSafeInteger(t.automation.generation) && t.automation.generation > 0 &&
          Number.isSafeInteger(t.automation.round) && t.automation.round >= 0 &&
          ["implementing", "checking", "reviewing", "revising", "approved", "blocked", "interrupted"].includes(t.automation.phase) &&
          (t.automation.verdict === undefined || t.automation.verdict === "approve") &&
          (t.automation.summary === undefined || typeof t.automation.summary === "string") &&
          (t.automation.worktreeFingerprint === undefined || /^[a-f0-9]{64}$/.test(t.automation.worktreeFingerprint)) &&
          (t.automation.integratedCommit === undefined || /^[a-f0-9]{40,64}$/.test(t.automation.integratedCommit)) &&
          (t.automation.checksBaseline === undefined || (Number.isSafeInteger(t.automation.checksBaseline) && t.automation.checksBaseline >= 0)))) &&
        columns.includes(t.status) &&
        Array.isArray(t.tags) &&
        t.tags.every((x) => typeof x === "string") &&
        Array.isArray(t.dependencies) &&
        t.dependencies.every((x) => typeof x === "string") &&
        Array.isArray(t.acceptance) &&
        t.acceptance.every((x) => typeof x === "string") &&
        Number.isInteger(t.checks) &&
        Number.isInteger(t.contextRevision) &&
        Array.isArray(t.messages) &&
        t.messages.every(
          (m) =>
            Boolean(m) &&
            typeof m.id === "string" &&
            ["user", "agent", "system"].includes(m.role) &&
            typeof m.text === "string" &&
            (m.authorAgentId === undefined || typeof m.authorAgentId === "string") &&
            (m.targetAgentId === undefined || typeof m.targetAgentId === "string") &&
            Number.isInteger(m.revision) &&
            typeof m.time === "string" &&
            (m.account === undefined ||
              m.account === null ||
              hasAccount(m.account)) &&
            (m.delivery === undefined || VALID_DELIVERIES.has(m.delivery)) &&
            (m.contextId === undefined || typeof m.contextId === "string") &&
            (m.usage === undefined ||
              (Boolean(m.usage) &&
                Number.isInteger(m.usage.inputTokens) &&
                Number.isInteger(m.usage.outputTokens) &&
                Number.isInteger(m.usage.totalTokens))),
        ),
    )
  );
}
