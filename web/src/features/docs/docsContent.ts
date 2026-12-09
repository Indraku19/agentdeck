import type { Page } from "../../../../shared/types/workspace.ts";

export type DocCategory =
  | "All"
  | "Workspace"
  | "Rooms & roles"
  | "Execution & review"
  | "Automation & recovery";

export type DocEntry = {
  id: string;
  term: string;
  category: Exclude<DocCategory, "All">;
  summary: string;
  definition: string;
  example: string;
  rules: string[];
  keywords: string[];
  relatedPages: Array<{ label: string; page: Page }>;
};

export const DOC_CATEGORIES: DocCategory[] = [
  "All",
  "Workspace",
  "Rooms & roles",
  "Execution & review",
  "Automation & recovery",
];

export const DOC_ENTRIES: DocEntry[] = [
  {
    id: 'agent-skills', term: 'Agent skills', category: 'Rooms & roles',
    summary: 'Reusable instructions and resources an agent reads when they match its task.',
    definition: 'Choose skills from the shared library when creating or editing an agent. Each package contains SKILL.md with a name, description, and working instructions, and may include references, templates, assets, or scripts. Additional instructions describe preferences for one agent. Project knowledge supplies shared facts and constraints.',
    example: 'A Content Writer uses Copywriting and UX writing, with additional instructions to use a concise, friendly voice.',
    rules: ['Import a local skill folder or preview a public GitHub skill URL before adding it.', 'GitHub imports are pinned to a commit. New versions are separate packages; existing assignments keep their selected version.', 'Skills do not grant tools, change workflow roles, or bypass independent review. Bundled scripts never run automatically.', 'Choose up to eight skills per agent. A package can hold 40 files and 128 KiB of packaged content; each file is limited to 64 KiB.'],
    keywords: ['SKILL.md', 'skills', 'GitHub', 'instructions', 'copywriting', 'library'],
    relatedPages: [{ label: 'Manage agents and skills', page: 'Agent presets' }],
  },
  {
    id: 'division-studio', term: 'Division Studio', category: 'Rooms & roles',
    summary: 'A division workspace combines discussion, tasks, projects, context, results, and a team.',
    definition: 'Choose division templates and enabled modules for each project. Existing rooms become Custom divisions without changing their IDs or conversation history. Shared definitions can be linked explicitly to other projects; room history and work stay scoped to a project.',
    example: 'Marketing uses Campaigns and Content Calendar, while IT uses Repositories, Issues, and Releases. Both use the same Board and Results foundation.',
    rules: ['Creating a division does not start an agent or create a provider account.', 'System roles still govern orchestration and independent review.', 'Disabling a module preserves its records.'],
    keywords: ['division','department','marketing','sales','finance','studio','template'], relatedPages: [{label:'Division Studio',page:'Studio'}],
  },
  {
    id: 'studio-initiative', term: 'Initiative', category: 'Workspace',
    summary: 'An initiative groups work inside a project and may involve several divisions.',
    definition: 'The Projects menu in a division lists initiatives with a goal, dates, context, task links, and results. Board filters display the same tasks without creating copies. Context is captured when a task run begins.',
    example: 'A December launch initiative includes Marketing content, an IT landing page, and Sales outreach tasks.',
    rules: ['An initiative belongs to one project.', 'Assigned authors and reviewers must remain members when changing task division.', 'Active work must finish or stop before its scope changes.'],
    keywords: ['initiative','projects','roadmap','scope','context'], relatedPages: [{label:'Division Studio',page:'Studio'},{label:'Board',page:'Board'}],
  },
  {
    id: 'studio-results', term: 'Results Library', category: 'Execution & review',
    summary: 'Find saved documents and task artifact versions from one project in one place.',
    definition: 'Save as Result copies a discussion message into an immutable draft document version. Editing appends a version. All Results and division Results refer to the same document. Artifact downloads retain their independent review and integrity checks.',
    example: 'Save a Marketing brief, edit it to version 2, request review, and mark the latest version Owner approved for use.',
    rules: ['Owner approved documents do not complete tasks or certify artifacts.', 'Historical versions cannot receive approval intended for the latest version.', 'Clearing source chat does not remove the saved document.'],
    keywords: ['results','library','brief','strategy','document','version','export'], relatedPages: [{label:'Division Studio',page:'Studio'}],
  },
  {
    id: 'studio-proposals', term: 'Business Proposals & Approvals', category: 'Automation & recovery',
    summary: 'Agents prepare scoped local data changes for an owner decision.',
    definition: 'Under the default Review required policy, agent proposals are saved without modifying business records. Approvals shows changes and versions. Approval applies the whole proposal atomically; stale or invalid changes prevent application.',
    example: 'A Sales agent proposes a prospect record. The owner reviews the fields and approves it before it enters the local pipeline.',
    rules: ['Agents cannot choose another project or division through model output.', 'Changing write policy does not automatically approve old proposals.', 'Direct local writes never send mail, publish, pay, sign, or deploy.', 'Task authentication, quota, review, and integration gates remain enforced.'],
    keywords: ['approval','proposal','businessChanges','write policy','records','local data'], relatedPages: [{label:'Division Studio',page:'Studio'},{label:'Workflow',page:'Workflow'}],
  },
  {
    id: "project",
    term: "Project",
    category: "Workspace",
    summary: "A top-level container representing one product, business, or initiative.",
    definition:
      "A project groups its own Kanban Board, Rooms, shared Context, Workflow automation mode, and optional Git repositories. Coding projects link one or more local repositories, while non-coding business projects can run with zero repositories.",
    example:
      "Create a \"Q3 Launch\" project with a Building room (linked to your app repository) and a Marketing room (producing local Markdown and HTML artifacts without a Git repository).",
    rules: [
      "Task numbering (such as AA-1, AA-2) is scoped independently per project.",
      "Workflow automation mode is configured at the project level and applies across all rooms inside it.",
    ],
    keywords: ["board", "initiative", "product", "numbering", "context"],
    relatedPages: [
      { label: "Open Board", page: "Board" },
      { label: "Open Context", page: "Context" },
    ],
  },
  {
    id: "room",
    term: "Room",
    category: "Rooms & roles",
    summary: "An isolated collaboration space inside a project with its own team roster and history.",
    definition:
      "Rooms let functional sub-teams (such as Building, Marketing, Sales, or Design) hold focused discussions and plans inside one project. Every project starts with a General room and lets you add, edit, or archive additional rooms.",
    example:
      "In the Marketing room, @all pings only Marketing room members and never triggers engineers who only belong to the Building room.",
    rules: [
      "Each room keeps separate message history, turn queues, and provider working directories.",
      "Membership changes and archiving are blocked by queued or running discussion turns, task instructions, dispatches, checks, or workflow events. Idle task status labels alone do not lock the room.",
    ],
    keywords: ["rooms", "general", "team room", "mentions", "roster", "archive"],
    relatedPages: [
      { label: "Open Rooms", page: "Team room" },
      { label: "Open Workflow", page: "Workflow" },
    ],
  },
  {
    id: "role",
    term: "Role",
    category: "Rooms & roles",
    summary: "System authorization roles (orchestrator, developer, reviewer, custom) paired with descriptive job roles.",
    definition:
      "AgentDeck separates system authorization (role) from display specialization (jobRole). The system role controls who may coordinate plans, implement work, or perform independent reviews, whereas jobRole describes domain expertise such as Frontend, Copywriter, or Sales Strategist.",
    example:
      "An agent with system role developer and jobRole Copywriter can draft local marketing artifacts, while only a separate reviewer agent can approve the submission.",
    rules: [
      "Editing jobRole or tags never grants orchestration or review authority.",
      "A room coordinator (orchestrator) and an independent reviewer must be explicitly assigned.",
    ],
    keywords: ["jobRole", "orchestrator", "developer", "reviewer", "custom", "permissions"],
    relatedPages: [
      { label: "Manage Agents", page: "Agent presets" },
      { label: "Open Rooms", page: "Team room" },
    ],
  },
  {
    id: "tag",
    term: "Tag",
    category: "Rooms & roles",
    summary: "Flexible metadata labels used to organize agents and filter tasks.",
    definition:
      "Tags are descriptive labels attached to agents (for example engineering, marketing, content, or sales) and tasks. They help coordinators and humans match specialists to work without altering permission gates.",
    example:
      "Tag your SEO specialist with marketing and growth so it is easy to identify when assembling a new Marketing room.",
    rules: [
      "Tags are purely descriptive and never bypass system role checks or review separation.",
    ],
    keywords: ["tags", "labels", "specialty", "metadata"],
    relatedPages: [{ label: "Manage Agents", page: "Agent presets" }],
  },
  {
    id: "account",
    term: "Account",
    category: "Workspace",
    summary: "An authenticated provider identity with its own concurrency lock and quota state.",
    definition:
      "Accounts represent individual logins or API keys for AI providers. AgentDeck enforces one active run per account across all projects and rooms, tracks token usage windows, and requires explicit user identity confirmation before execution.",
    example:
      "Assign your coordinator and reviewer to a `personal` account and your developers to a `work` account so reviews and implementations can progress independently.",
    rules: [
      "Unverified or collision-detected accounts cannot run tasks or room turns.",
      "Rate-limited (429) accounts stay visibly blocked rather than rotating silently to another account.",
    ],
    keywords: ["identity", "auth", "quota", "rate limit", "lock", "api key"],
    relatedPages: [
      { label: "Open Accounts", page: "Accounts" },
      { label: "Open Settings", page: "Settings" },
    ],
  },
  {
    id: "provider",
    term: "Provider",
    category: "Workspace",
    summary: "The CLI runtime or API-compatible service backing an account.",
    definition:
      "AgentDeck supports official CLI providers (Antigravity agy, Claude claude, Codex codex) as well as OpenAI-compatible and Anthropic-compatible HTTP endpoints. API-compatible accounts store secrets in local restricted files and execute tool loops through LangChain and LangGraph.",
    example:
      "Connect an openai-compat account with a local or hosted base URL and select its model per agent in the Agents page.",
    rules: [
      "Provider secrets are stored outside workspace.db and redacted from logs, diffs, and errors.",
      "Read-only room planning turns omit file-editing tools on API-compatible providers.",
    ],
    keywords: ["antigravity", "claude", "codex", "openai-compat", "anthropic-compat", "langchain"],
    relatedPages: [
      { label: "Configure Accounts", page: "Accounts" },
      { label: "Manage Agents", page: "Agent presets" },
    ],
  },
  {
    id: "workflow",
    term: "Workflow",
    category: "Automation & recovery",
    summary: "The durable LangGraph lifecycle coordinating plans, implementation, checks, review, and acceptance.",
    definition:
      "AgentDeck's workflow engine orchestrates room message routing, plan approvals, task submissions, recorded checks, revision loops, and final local acceptance. Each transition is recorded as a versioned workflow event tied to the task generation.",
    example:
      "Open the Workflow page to filter tasks by room or work kind, approve pending coordinator plans, or inspect why a task needs human attention.",
    rules: [
      "Every execution is bound to a task generation; human interruptions increment the generation and supersede stale results.",
      "Every workflow definition carries a definitionVersion; incompatible stored versions enter an explicit attention state instead of resetting.",
    ],
    keywords: ["langgraph", "generation", "lifecycle", "stages", "plan", "recovery"],
    relatedPages: [
      { label: "Open Workflow", page: "Workflow" },
      { label: "Open Board", page: "Board" },
    ],
  },
  {
    id: "checkpoint",
    term: "Checkpoint",
    category: "Automation & recovery",
    summary: "Persisted SQLite LangGraph state that resumes pure workflow steps without replaying side effects.",
    definition:
      "Checkpoints store graph step decisions and identity references in local SQLite (workflow_checkpoints). Combined with durable workflow_operations receipts, checkpoints allow safe recovery after restarts while refusing to blindly re-run uncertain provider launches or Git integrations.",
    example:
      "If the local service stops mid-integration or mid-turn, restarting marks the unfinished operation as attention so you can inspect it rather than duplicating commits or charges.",
    rules: [
      "A checkpoint never certifies that a provider run, check, or Git merge succeeded.",
      "Recorded provider and integration operation IDs cannot be silently launched a second time.",
    ],
    keywords: ["sqlite", "persistence", "recovery", "restart", "operation", "receipt"],
    relatedPages: [
      { label: "Inspect Workflow", page: "Workflow" },
      { label: "Open Activity", page: "Activity" },
    ],
  },
  {
    id: "repository",
    term: "Repository",
    category: "Execution & review",
    summary: "A linked local folder or Git repository for coding tasks.",
    definition:
      "Coding projects attach one or more local Git repositories or plain local folders (with optional check commands such as npm test). AgentDeck validates folder paths, prevents sensitive-file indexing, and enforces conflict-free state before syncing or integrating approved changes.",
    example:
      "Link app pointing to a local Git repository or plain project folder (with optional Git initialization for empty folders) so coding tasks verify changes before Done.",
    rules: [
      "Coding tasks require a valid linked folder or Git repository and an isolated task workspace before execution.",
      "Artifact projects can be created with zero linked folders.",
    ],
    keywords: ["git", "repo", "local folder", "coding", "branch", "integration"],
    relatedPages: [
      { label: "Open Board", page: "Board" },
      { label: "Open Context", page: "Context" },
    ],
  },
  {
    id: "worktree",
    term: "Worktree",
    category: "Execution & review",
    summary: "An isolated Git worktree or local snapshot workspace created per coding task.",
    definition:
      "Each coding task runs in its own isolated directory (a Git worktree for Git repositories, or an isolated snapshot workspace for plain local folders) so parallel agents never overwrite each other's files or your working copy. File tools and CLI adapters execute strictly inside that task directory.",
    example:
      "Two developers running concurrently on the same local folder work in separate task workspaces and sync back cleanly only after independent review and checks.",
    rules: [
      "Editing files outside the task workspace or following symlinks out of it is blocked.",
      "Changing files in the workspace after submission invalidates the pending review fingerprint.",
    ],
    keywords: ["git worktree", "local workspace", "isolation", "parallel", "fingerprint"],
    relatedPages: [{ label: "Open Board", page: "Board" }],
  },
  {
    id: "artifact",
    term: "Artifact",
    category: "Execution & review",
    summary: "Versioned, immutable local output files produced by non-coding business tasks.",
    definition:
      "Artifact tasks run in an isolated local directory without requiring a Git repository and produce real files (Markdown, text, HTML, CSV, JSON, or SVG). Submissions capture immutable file snapshots with SHA-256 digests that reviewers inspect and users can download.",
    example:
      "A Copywriter creates launch-brief.md and calendar.csv; after independent review and file verification, version 1 is accepted locally for export.",
    rules: [
      "Symlinks, hard links, hidden credential paths, empty submissions, and oversized files are rejected.",
      "Accepted artifacts are marked locally completed—never labeled merged or externally published.",
    ],
    keywords: ["deliverable", "export", "markdown", "csv", "html", "sha-256", "non-coding"],
    relatedPages: [
      { label: "Open Board", page: "Board" },
      { label: "Open Rooms", page: "Team room" },
    ],
  },
  {
    id: "review",
    term: "Review",
    category: "Execution & review",
    summary: "Independent inspection of a developer's exact submitted worktree diff or artifact version.",
    definition:
      "Every autonomous or artifact task requires review by a separate reviewer agent before reaching Done. Reviewers inspect the actual Git diff or immutable artifact digest and either approve or request actionable revisions.",
    example:
      "When a developer submits review, checks run first; once checks pass, the task moves to Review and is handed to the room's assigned reviewer.",
    rules: [
      "An executor can never self-approve their own task.",
      "Modifying files during review invalidates the submission and requires resubmission.",
    ],
    keywords: ["independent review", "approve", "revise", "reviewer", "diff"],
    relatedPages: [
      { label: "Open Workflow", page: "Workflow" },
      { label: "Open Board", page: "Board" },
    ],
  },
  {
    id: "checks",
    term: "Checks",
    category: "Execution & review",
    summary: "Recorded verification runs executed before review and again before final acceptance.",
    definition:
      "Coding tasks run configured repository test/build commands in the task worktree, while artifact tasks run file-integrity and digest verification. Checks use a dedicated concurrency limit separate from agent execution slots.",
    example:
      "After a reviewer approves a coding task, AgentDeck runs a fresh check pass and verifies the worktree fingerprint before integrating into the local repository.",
    rules: [
      "Failed checks return the task for revision instead of advancing to Review or Done.",
      "Check logs redact secrets and isolate subprocess environments.",
    ],
    keywords: ["tests", "verification", "check runner", "ci", "pass", "fail"],
    relatedPages: [
      { label: "Open Workflow", page: "Workflow" },
      { label: "Open Board", page: "Board" },
    ],
  },
  {
    id: "automation-modes",
    term: "Automation modes",
    category: "Automation & recovery",
    summary: "Three project-wide orchestration modes: Manual workflow, Plan & approve, and Automatic.",
    definition:
      "Automation modes govern how coordinator plans turn into tasks and when runs dispatch. In Manual workflow, humans create and dispatch tasks directly. In Plan & approve, coordinator plans require explicit human approval before creating tasks and dispatch remains manual. In Automatic, validated plans create tasks and schedule ready dependencies automatically.",
    example:
      "Switch a sensitive release project to Plan & approve so the coordinator drafts structured tasks in a room, but nothing runs until you click Approve plan and Dispatch.",
    rules: [
      "No automation mode ever bypasses account confirmation, global slot limits (1–16), dependencies, checks, or independent review.",
      "All rooms inside a project share that project's automation mode.",
    ],
    keywords: ["manual", "plan & approve", "automatic", "scheduler", "workflow mode", "concurrency"],
    relatedPages: [
      { label: "Open Workflow", page: "Workflow" },
      { label: "Open Settings", page: "Settings" },
    ],
  },
];

export function filterDocs(
  entries: DocEntry[],
  query: string,
  category: DocCategory = "All",
): DocEntry[] {
  const q = query.trim().toLowerCase();
  return entries.filter((entry) => {
    if (category !== "All" && entry.category !== category) return false;
    if (!q) return true;
    const haystack = [
      entry.term,
      entry.category,
      entry.summary,
      entry.definition,
      entry.example,
      ...entry.rules,
      ...entry.keywords,
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(q);
  });
}
