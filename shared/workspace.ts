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
  | "Board"
  | "Conversations"
  | "Context"
  | "Activity"
  | "Accounts"
  | "Agent presets"
  | "Settings";
export type AccountId = string;
export type AuthGateState = "unverified" | "user-confirmed" | "collision-detected";
export type QuotaStatus = "ok" | "warning" | "limited" | "unknown";
export type AccountProfile = {
  id: AccountId;
  profileId: string;
  name: string;
  email: string;
  letter: string;
  color: "mint" | "blue" | "purple";
  provider: "antigravity";
  authState: AuthGateState;
  verifiedAt?: string;
  agyVersion?: string;
  tokenBudget?: number | null;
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
};
export type TaskWorktree = {
  path: string;
  branch: string;
  repoPath: string;
  createdAt: string;
};
export type Repository = {
  name: string;
  path: string | null;
  defaultBranch?: string;
  checkCommand?: string | null;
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
};
export type Task = {
  id: string;
  project: string;
  title: string;
  description: string;
  status: Status;
  priority: "High" | "Medium" | "Low";
  repo: string;
  account: AccountId | null;
  tags: string[];
  dependencies: string[];
  blocked?: string;
  checks: number;
  acceptance: string[];
  messages: Message[];
  contextRevision: number;
  worktree?: TaskWorktree;
  conversationId?: string;
};
export type Activity = {
  id: string;
  title: string;
  detail: string;
  time: string;
  account?: AccountId | null;
};
export type State = {
  accounts: AccountProfile[];
  projects: Project[];
  tasks: Task[];
  activity: Activity[];
  notifications: boolean;
  compact: boolean;
  contextRevisions: Record<string, number>;
};
export const defaultAccounts: AccountProfile[] = [
  {
    id: "personal",
    profileId: "account-a",
    name: "Personal",
    email: "account-a (unverified profile)",
    letter: "A",
    color: "mint",
    provider: "antigravity",
    authState: "unverified",
    tokenBudget: null,
    quotaStatus: "unknown",
    quotaResetAt: null,
    quotaNote: null,
  },
  {
    id: "work",
    profileId: "account-b",
    name: "Work",
    email: "account-b (unverified profile)",
    letter: "B",
    color: "blue",
    provider: "antigravity",
    authState: "unverified",
    tokenBudget: null,
    quotaStatus: "unknown",
    quotaResetAt: null,
    quotaNote: null,
  },
];
export const accounts = defaultAccounts;
export const defaultProjects: Project[] = [
  {
    id: "commerce",
    name: "Commerce Platform",
    short: "C",
    color: "mint",
    repos: ["storefront", "commerce-api", "shared-ui"],
    repositories: [
      { name: "storefront", path: null },
      { name: "commerce-api", path: null },
      { name: "shared-ui", path: null },
    ],
    description: "A thoughtful checkout, from storefront to API.",
    isSample: true,
  },
  {
    id: "docs",
    name: "Developer Docs",
    short: "D",
    color: "blue",
    repos: ["documentation"],
    repositories: [{ name: "documentation", path: null }],
    description: "Clear, useful documentation for the people building with us.",
    isSample: true,
  },
  {
    id: "playground",
    name: "Playground",
    short: "P",
    color: "purple",
    repos: ["experiments"],
    repositories: [{ name: "experiments", path: null }],
    description: "A little room for the next big idea.",
    isSample: true,
  },
];
export const projects = defaultProjects;
const task = (
  id: string,
  title: string,
  status: Status,
  repo: string,
  account: AccountId | null,
  tags: string[],
  extra: Partial<Task> = {},
): Task => ({
  id,
  title,
  status,
  repo,
  account,
  tags,
  project: "commerce",
  priority: "Medium",
  dependencies: [],
  checks: 0,
  contextRevision: 12,
  description: `Improve ${title.toLowerCase()} for the checkout experience. Follow the project conventions and keep changes scoped to the assigned repository.`,
  acceptance: [
    "Changes follow the project conventions.",
    "Relevant tests cover the expected behavior.",
    "Provide a summary and references to changed files.",
  ],
  messages: [],
  ...extra,
});
export const initialState: State = {
  accounts: structuredClone(defaultAccounts),
  projects: structuredClone(defaultProjects),
  contextRevisions: { commerce: 12, docs: 1, playground: 1 },
  notifications: true,
  compact: false,
  activity: [
    {
      id: "event-seed",
      title: "Checkout workflow is underway",
      detail: "Demo snapshot · 2 agents working across 3 repositories",
      time: "10:42",
    },
  ],
  tasks: [
    task(
      "AD-28",
      "Improve checkout error messages",
      "Backlog",
      "storefront",
      null,
      ["UX", "Checkout"],
      { priority: "Low" },
    ),
    task(
      "AD-29",
      "Add abandoned cart recovery",
      "Backlog",
      "commerce-api",
      null,
      ["Feature"],
      { dependencies: ["AD-24"] },
    ),
    task(
      "AD-30",
      "Document payment webhooks",
      "Backlog",
      "commerce-api",
      null,
      ["Docs"],
      { priority: "Low" },
    ),
    task(
      "AD-25",
      "Cover edge cases in cart totals",
      "Ready",
      "commerce-api",
      "work",
      ["Tests"],
      { priority: "High" },
    ),
    task(
      "AD-26",
      "Build order confirmation email",
      "Ready",
      "shared-ui",
      "personal",
      ["UI", "Email"],
    ),
    task(
      "AD-24",
      "Validate checkout on the API",
      "In progress",
      "commerce-api",
      "personal",
      ["Backend", "Checkout"],
      {
        priority: "High",
        description:
          "Validate checkout requests on the server, return consistent field errors, and protect against stale prices. Keep the API response aligned with the storefront contract.",
        acceptance: [
          "Validate quantities, shipping address, and payment reference.",
          "Return structured field errors using the shared error contract.",
          "Cover stale prices and out-of-stock items with tests.",
        ],
        messages: [
          {
            id: "m1",
            role: "user",
            account: "personal",
            text: "Implement server-side checkout validation. Use the shared error contract and include tests for stale prices.",
            revision: 12,
            time: "10:42",
          },
          {
            id: "m2",
            role: "agent",
            account: "personal",
            text: "I’ll review the checkout contract in commerce-api, add the validation rules, and cover the edge cases with focused tests. The storefront changes remain in the other agent’s worktree.",
            revision: 12,
            time: "10:43",
          },
        ],
      },
    ),
    task(
      "AD-23",
      "Design the shipping address form",
      "In progress",
      "storefront",
      "work",
      ["Frontend", "UI"],
      { priority: "High" },
    ),
    task(
      "AD-21",
      "Create the cart summary component",
      "Review",
      "shared-ui",
      "personal",
      ["UI"],
      { checks: 3 },
    ),
    task(
      "AD-22",
      "Normalize currency formatting",
      "Review",
      "shared-ui",
      "work",
      ["Refactor"],
      { checks: 2 },
    ),
    task(
      "AD-18",
      "Define the checkout API contract",
      "Done",
      "commerce-api",
      "personal",
      ["Architecture"],
      { checks: 4 },
    ),
    task(
      "AD-19",
      "Set up the payment test fixtures",
      "Done",
      "commerce-api",
      "work",
      ["Tests"],
      { checks: 2 },
    ),
    task(
      "AD-20",
      "Add shared checkout types",
      "Done",
      "shared-ui",
      "personal",
      ["Types"],
      { checks: 2 },
    ),
    task(
      "DOC-1",
      "Write the getting started guide",
      "Backlog",
      "documentation",
      null,
      ["Docs"],
      { project: "docs", contextRevision: 1 },
    ),
  ],
};
export function transitionError(
  task: Task,
  to: Status,
  all: Task[],
): string | null {
  if (task.status === to) return null;
  const allowed: Record<Status, Status[]> = {
    Backlog: ["Ready"],
    Ready: ["Backlog", "In progress"],
    "In progress": ["Ready", "Review"],
    Review: ["Ready", "Done"],
    Done: ["Backlog"],
  };
  if (!allowed[task.status].includes(to))
    return "Follow the task lifecycle: Backlog → Ready → In progress → Review → Done.";
  if (task.status === "In progress" && to !== "Ready" && to !== "Review")
    return "Pause or prepare this task for review before moving it.";
  if (
    to === "Done" &&
    (task.status !== "Review" || task.checks === 0 || task.blocked)
  )
    return "A task needs review and recorded checks before it can be accepted.";
  if (to === "Ready" || to === "In progress") {
    if (
      task.dependencies.some(
        (id) => all.find((t) => t.id === id)?.status !== "Done",
      )
    )
      return "Complete the dependencies before starting this task.";
  }
  if (to === "In progress") {
    if (!task.account) return "Assign an account before starting this task.";
    if (task.blocked) return "Resolve the blocker or review a handoff first.";
    if (all.filter((t) => t.status === "In progress").length >= 2)
      return "Both agent slots are busy. Pause a task to free a slot.";
    if (
      all.some(
        (t) =>
          t.id !== task.id &&
          t.status === "In progress" &&
          t.account === task.account,
      )
    )
      return "This account already has an active turn.";
  }
  return null;
}
export function hasDependencyCycle(
  tasks: Task[],
  taskId: string,
  nextDeps: string[],
): boolean {
  if (nextDeps.includes(taskId)) return true;
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const visited = new Set<string>();
  const stack = [...nextDeps];
  while (stack.length > 0) {
    const currentId = stack.pop()!;
    if (currentId === taskId) return true;
    if (visited.has(currentId)) continue;
    visited.add(currentId);
    const depTask = byId.get(currentId);
    if (depTask) {
      for (const upstream of depTask.dependencies) {
        if (!visited.has(upstream)) stack.push(upstream);
      }
    }
  }
  return false;
}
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
  if (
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
        a.provider === "antigravity" &&
        ["unverified", "user-confirmed", "collision-detected"].includes(
          a.authState,
        ) &&
        ["ok", "warning", "limited", "unknown"].includes(a.quotaStatus) &&
        (a.tokenBudget === undefined ||
          a.tokenBudget === null ||
          (Number.isInteger(a.tokenBudget) && a.tokenBudget > 0)),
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
        typeof p.name === "string" &&
        typeof p.short === "string" &&
        ["mint", "blue", "purple"].includes(p.color) &&
        typeof p.description === "string" &&
        (p.workflowMode === undefined || workflowModes.includes(p.workflowMode)) &&
        Array.isArray(p.repos) &&
        p.repos.length > 0 &&
        p.repos.every((r) => typeof r === "string") &&
        Array.isArray(p.repositories) &&
        p.repositories.length === p.repos.length &&
        p.repositories.every(
          (repo) =>
            Boolean(repo) &&
            typeof repo.name === "string" &&
            (repo.path === null || typeof repo.path === "string") &&
            (repo.defaultBranch === undefined ||
              typeof repo.defaultBranch === "string") &&
            (repo.checkCommand === undefined ||
              repo.checkCommand === null ||
              typeof repo.checkCommand === "string"),
        ),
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
  return (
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
        typeof t.project === "string" &&
        typeof t.title === "string" &&
        typeof t.description === "string" &&
        typeof t.repo === "string" &&
        ["High", "Medium", "Low"].includes(t.priority) &&
        (t.account === null || hasAccount(t.account)) &&
        (t.blocked === undefined || typeof t.blocked === "string") &&
        (t.conversationId === undefined ||
          typeof t.conversationId === "string") &&
        (t.worktree === undefined ||
          (Boolean(t.worktree) &&
            typeof t.worktree.path === "string" &&
            typeof t.worktree.branch === "string" &&
            typeof t.worktree.repoPath === "string" &&
            typeof t.worktree.createdAt === "string")) &&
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
