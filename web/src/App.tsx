import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  Activity as ActivityIcon,
  ArrowUp,
  ArrowDown,
  Bell,
  BookOpen,
  Box,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  Circle,
  CircleCheck,
  CircleDashed,
  CircleDot,
  Clock3,
  Code2,
  Command,
  CornerDownLeft,
  ExternalLink,
  FileCode2,
  FileText,
  Flag,
  FolderGit2,
  GitBranch,
  GripVertical,
  Layers,
  LayoutGrid,
  ListFilter,
  LoaderCircle,
  LockKeyhole,
  Maximize2,
  MessageSquare,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Pause,
  Play,
  Plus,
  Search,
  Send,
  Settings2,
  ShieldCheck,
  Sparkles,
  Square,
  SquareArrowOutUpRight,
  Terminal,
  Trash2,
  Users,
  Workflow,
  X,
  AlertCircle,
} from "lucide-react";
import {
  accounts,
  columns,
  initialState,
  isState,
  projects,
  transitionError,
} from "./model";
import type { AccountId, Page, State, Status, Task } from "./model";

const STORAGE = "agentdeck-ui-demo-v1";
const time = () =>
  new Date().toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });
const id = () => crypto.randomUUID();
const statusClass = (status: Status) =>
  status.toLowerCase().replaceAll(" ", "-");
function StatusIcon({ status, size = 14 }: { status: Status; size?: number }) {
  const Icon =
    status === "Done"
      ? CircleCheck
      : status === "In progress"
        ? CircleDot
        : status === "Review"
          ? CircleDashed
          : status === "Ready"
            ? Circle
            : CircleDashed;
  return <Icon size={size} className={`status-icon ${statusClass(status)}`} />;
}
function Avatar({
  account,
  small = false,
}: {
  account: AccountId | null;
  small?: boolean;
}) {
  const a = accounts.find((a) => a.id === account);
  return a ? (
    <span
      className={`avatar ${a.color} ${small ? "small" : ""}`}
      title={`Gemini · ${a.name}`}
    >
      {a.letter}
    </span>
  ) : (
    <span
      className={`avatar unassigned ${small ? "small" : ""}`}
      title="Unassigned"
    >
      <Users size={small ? 11 : 13} />
    </span>
  );
}
function Modal({
  open,
  onClose,
  title,
  description,
  children,
  wide = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className={`dialog ${wide ? "wide" : ""}`}>
          <div className="dialog-heading">
            <div>
              <Dialog.Title>{title}</Dialog.Title>
              <Dialog.Description>{description}</Dialog.Description>
            </div>
            <Dialog.Close className="icon-button" aria-label="Close dialog">
              <X size={18} />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

type Draft = {
  title: string;
  repo: string;
  account: AccountId;
  depends: boolean;
};
export function App() {
  const [state, setState] = useState<State>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(STORAGE) ?? "null");
      return isState(v) ? v : structuredClone(initialState);
    } catch {
      return structuredClone(initialState);
    }
  });
  const [project, setProject] = useState("commerce");
  const [page, setPage] = useState<Page>("Board");
  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState("Overview");
  const [collapsed, setCollapsed] = useState(false);
  const [search, setSearch] = useState("");
  const [paletteSearch, setPaletteSearch] = useState("");
  const [repoFilter, setRepoFilter] = useState("all");
  const [accountFilter, setAccountFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [filterOpen, setFilterOpen] = useState(false);
  const [dialog, setDialog] = useState<string | null>(null);
  const [toast, setToast] = useState("");
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [goal, setGoal] = useState("");
  const [plannerAccount, setPlannerAccount] = useState<AccountId>("personal");
  const [mode, setMode] = useState("Plan & approve");
  const [newTitle, setNewTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editCriteria, setEditCriteria] = useState("");
  const [newRepo, setNewRepo] = useState("storefront");
  const [newAccount, setNewAccount] = useState<AccountId | null>(null);
  const [handoffAccount, setHandoffAccount] = useState<AccountId>("work");
  const [handoffText, setHandoffText] = useState("");
  const [dragged, setDragged] = useState<string | null>(null);
  const [dropColumn, setDropColumn] = useState<Status | null>(null);
  const [fullTask, setFullTask] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const closeTaskButton = useRef<HTMLButtonElement>(null);
  const p = projects.find((p) => p.id === project)!;
  const current = state.tasks.find((t) => t.id === selected);
  const tasks = state.tasks.filter((t) => t.project === project);
  const active = state.tasks.filter((t) => t.status === "In progress");
  const filtered = tasks.filter(
    (t) =>
      (!search ||
        `${t.id} ${t.title} ${t.repo}`
          .toLowerCase()
          .includes(search.toLowerCase())) &&
      (repoFilter === "all" || t.repo === repoFilter) &&
      (accountFilter === "all" || t.account === accountFilter) &&
      (priorityFilter === "all" || t.priority === priorityFilter),
  );
  const filterCount = [repoFilter, accountFilter, priorityFilter].filter(
    (v) => v !== "all",
  ).length;
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE, JSON.stringify(state));
    } catch {
      setToast(
        "Browser storage is unavailable. Changes will last for this visit only.",
      );
    }
  }, [state]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 5000);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    if (selected) closeTaskButton.current?.focus();
  }, [selected]);
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      const input =
        e.target instanceof HTMLElement &&
        !!e.target.closest("input,textarea,select,[contenteditable=true]");
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setDialog("search");
      } else if (e.key === "Escape" && !dialog) {
        setSelected(null);
        setFullTask(false);
        opener.current?.focus();
      } else if (e.key === "n" && !input && !dialog) {
        e.preventDefault();
        setDialog("new");
      }
    };
    document.addEventListener("keydown", handle);
    return () => document.removeEventListener("keydown", handle);
  }, [dialog]);
  function log(s: State, title: string, detail: string): State {
    return {
      ...s,
      activity: [{ id: id(), title, detail, time: time() }, ...s.activity],
    };
  }
  function patchTask(taskId: string, patch: Partial<Task>, event: string) {
    setState((s) =>
      log(
        {
          ...s,
          tasks: s.tasks.map((t) => (t.id === taskId ? { ...t, ...patch } : t)),
        },
        event,
        `${taskId} · Demo workspace`,
      ),
    );
  }
  function openTask(taskId: string, initialTab = "Overview") {
    opener.current = document.activeElement as HTMLElement;
    setSelected(taskId);
    setTab(initialTab);
    setFullTask(false);
  }
  function closeTask() {
    setSelected(null);
    setFullTask(false);
    opener.current?.focus();
  }
  function moveTask(task: Task, to: Status) {
    const error = transitionError(task, to, state.tasks);
    if (error) {
      setToast(error);
      return;
    }
    if (to === task.status) return;
    patchTask(task.id, { status: to }, `${task.id} moved to ${to}`);
    setToast(
      `${task.id} moved to ${to}. Demo state only; no agent was started.`,
    );
  }
  function navigate(next: Page) {
    setPage(next);
    setSelected(null);
    setFullTask(false);
    setSearch("");
  }
  function switchProject(next: string) {
    setProject(next);
    setPage("Board");
    setSelected(null);
    setSearch("");
    setRepoFilter("all");
    setAccountFilter("all");
    setPriorityFilter("all");
    setNewRepo(projects.find((p) => p.id === next)!.repos[0]);
  }
  function createTask(e: FormEvent) {
    e.preventDefault();
    if (!newTitle.trim()) return;
    const number =
      Math.max(30, ...state.tasks.map((t) => Number(t.id.split("-")[1]) || 0)) +
      1;
    const task: Task = {
      id: `AD-${number}`,
      project,
      title: newTitle.trim(),
      description:
        "Describe the goal, expected behavior, and scope before moving this task to Ready.",
      status: "Backlog",
      priority: "Medium",
      repo: newRepo,
      account: newAccount,
      tags: ["New task"],
      dependencies: [],
      checks: 0,
      acceptance: ["Add acceptance criteria before starting."],
      messages: [],
      contextRevision: state.revision,
    };
    setState((s) =>
      log(
        { ...s, tasks: [...s.tasks, task] },
        "Task added to backlog",
        task.id + " · " + task.title,
      ),
    );
    setDialog(null);
    setNewTitle("");
    openTask(task.id);
  }
  function generatePlan(e: FormEvent) {
    e.preventDefault();
    if (!goal.trim()) return;
    setDrafts([
      {
        title: goal.trim(),
        repo: p.repos[0],
        account: plannerAccount,
        depends: false,
      },
      {
        title: "Implement the supporting API contract",
        repo: p.repos[1] ?? p.repos[0],
        account: "work",
        depends: false,
      },
      {
        title: "Add integration and edge-case coverage",
        repo: p.repos[1] ?? p.repos[0],
        account: "personal",
        depends: true,
      },
      {
        title: "Review changes and document the handoff",
        repo: p.repos[0],
        account: "work",
        depends: true,
      },
    ]);
    setDialog("review-plan");
  }
  function approvePlan() {
    let number = Math.max(
      30,
      ...state.tasks.map((t) => Number(t.id.split("-")[1]) || 0),
    );
    const firstId = `AD-${number + 1}`;
    const additions: Task[] = drafts.map((d, index) => ({
      id: `AD-${++number}`,
      project,
      title: d.title.trim(),
      description: `Part of the approved demo plan: ${goal}. Scope changes to ${d.repo}.`,
      status: "Backlog",
      priority: "Medium",
      repo: d.repo,
      account: d.account,
      tags: ["Orchestrated"],
      dependencies: index > 0 && d.depends ? [firstId] : [],
      checks: 0,
      acceptance: [
        "Implement the agreed behavior.",
        "Record relevant test results.",
        "Provide a clear summary of changes.",
      ],
      messages: [],
      contextRevision: state.revision,
    }));
    setState((s) =>
      log(
        { ...s, tasks: [...s.tasks, ...additions] },
        "Plan approved",
        `${additions.length} tasks added · ${mode} · Demo only`,
      ),
    );
    setDialog(null);
    setToast(
      `${additions.length} tasks added to Backlog. Nothing has been dispatched.`,
    );
  }
  function openHandoff(task: Task) {
    setHandoffAccount(task.account === "personal" ? "work" : "personal");
    setHandoffText(
      `Goal: ${task.title}\n\nProject: ${p.name}\nRepository: ${task.repo}\nContext revision: ${state.revision}\n\nProgress: ${task.messages.length ? "See the source conversation for the latest reported progress." : "No work has been reported yet."}\nChecks recorded: ${task.checks}\n\nRemaining: complete the acceptance criteria and record evidence. Changes in the source worktree are not assumed merged.`,
    );
    setDialog("handoff");
  }
  function confirmHandoff() {
    if (!current) return;
    const message = {
      id: id(),
      role: "system" as const,
      text: `Demo handoff approved to Gemini · ${accounts.find((a) => a.id === handoffAccount)!.name}. A new simulated conversation begins with this reviewed context:\n\n${handoffText}`,
      revision: state.revision,
      time: time(),
    };
    patchTask(
      current.id,
      {
        account: handoffAccount,
        status: "Ready",
        blocked: undefined,
        messages: [...current.messages, message],
      },
      "Handoff approved",
    );
    setDialog(null);
    setTab("Conversation");
    setToast(
      "Demo handoff recorded. No credentials or native history were transferred.",
    );
  }
  function sendMessage(text: string) {
    if (!current || !text.trim()) return false;
    if (!current.account) {
      setToast("Assign an account in Overview before sending an instruction.");
      return false;
    }
    if (current.blocked) {
      setToast(
        "This task is blocked. Review a handoff or resolve the blocker first.",
      );
      return false;
    }
    const user = {
      id: id(),
      role: "user" as const,
      text: text.trim(),
      revision: state.revision,
      time: time(),
    };
    const response = {
      id: id(),
      role: "agent" as const,
      account: current.account,
      text: "Demo response: your instruction is attached to this task with the project context shown below. This prototype is not connected to Antigravity and has not accessed or changed any repository files.",
      revision: state.revision,
      time: time(),
    };
    patchTask(
      current.id,
      {
        messages: [...current.messages, user, response],
        contextRevision: state.revision,
      },
      "Demo instruction added",
    );
    return true;
  }
  const navIcon: Record<Page, ReactNode> = {
    Board: <LayoutGrid size={16} />,
    Conversations: <MessageSquare size={16} />,
    Context: <BookOpen size={16} />,
    Activity: <ActivityIcon size={16} />,
    Accounts: <Users size={16} />,
    "Agent presets": <Box size={16} />,
    Settings: <Settings2 size={16} />,
  };

  return (
    <div
      className={`app ${collapsed ? "sidebar-collapsed" : ""} ${state.compact ? "compact" : ""}`}
    >
      <a className="skip-link" href="#main-content">
        Skip to workspace
      </a>
      <aside className="sidebar">
        <button
          className="brand"
          onClick={() => navigate("Board")}
          title="AgentDeck home"
        >
          <span className="brand-mark">
            <Layers size={20} />
          </span>
          <span>AgentDeck</span>
          <ChevronDown size={13} />
        </button>
        <button
          className="workspace-search"
          onClick={() => setDialog("search")}
        >
          <Search size={15} />
          <span>Search anything</span>
          <kbd>⌘ K</kbd>
        </button>
        <div className="nav-label">
          PROJECTS{" "}
          <button
            aria-label="Add project information"
            className="icon-button"
            onClick={() => setDialog("project-info")}
          >
            <Plus size={13} />
          </button>
        </div>
        <div className="project-nav">
          {projects.map((item) => (
            <button
              key={item.id}
              className={`project-link ${project === item.id ? "selected" : ""}`}
              onClick={() => switchProject(item.id)}
              title={item.name}
            >
              <span className={`project-symbol ${item.color}`}>
                {item.short}
              </span>
              <span>{item.name}</span>
              {project === item.id && <ChevronDown size={13} />}
            </button>
          ))}
        </div>
        <div className="sidebar-rule" />
        <div className="nav-label">PROJECT</div>
        <nav aria-label="Project navigation">
          {(["Board", "Conversations", "Context", "Activity"] as Page[]).map(
            (item) => (
              <button
                key={item}
                className={`nav-link ${page === item ? "active" : ""}`}
                onClick={() => navigate(item)}
                title={item}
              >
                {navIcon[item]}
                <span>{item}</span>
                {item === "Board" && (
                  <span className="nav-count">
                    {tasks.filter((t) => t.status !== "Done").length}
                  </span>
                )}
                {item === "Activity" && <span className="nav-dot" />}
              </button>
            ),
          )}
        </nav>
        <div className="nav-label workspace-label">WORKSPACE</div>
        <nav aria-label="Workspace navigation">
          {(["Accounts", "Agent presets", "Settings"] as Page[]).map((item) => (
            <button
              key={item}
              className={`nav-link ${page === item ? "active" : ""}`}
              onClick={() => navigate(item)}
              title={item}
            >
              {navIcon[item]}
              <span>{item}</span>
              {item === "Accounts" && <span className="nav-count">2</span>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="local-note">
            <ShieldCheck size={16} />
            <div>
              <strong>Yours, locally.</strong>
              <span>Your workspace stays on this device.</span>
            </div>
          </div>
          <button
            className="profile-button"
            onClick={() => navigate("Settings")}
          >
            <span className="user-avatar">AD</span>
            <span>
              <strong>Personal workspace</strong>
              <small>Local prototype</small>
            </span>
            <MoreHorizontal size={17} />
          </button>
        </div>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <div className="breadcrumbs">
            <button
              className="icon-button"
              onClick={() => setCollapsed(!collapsed)}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            >
              {collapsed ? (
                <PanelLeftOpen size={17} />
              ) : (
                <PanelLeftClose size={17} />
              )}
            </button>
            <span className={`project-symbol ${p.color}`}>{p.short}</span>
            <span>{p.name}</span>
            <ChevronRight size={13} />
            <strong>{page}</strong>
          </div>
          <div className="topbar-actions">
            <span className="demo-badge">
              <span />
              Demo data
            </span>
            <button
              className="icon-button"
              aria-label="Open activity"
              onClick={() => navigate("Activity")}
            >
              <Bell size={17} />
            </button>
            <span className="user-avatar small">AD</span>
          </div>
        </header>
        <main id="main-content" className="main-content">
          {page === "Board" && (
            <>
              <section className="page-heading">
                <div className="eyebrow">
                  <span className={`project-symbol ${p.color}`}>{p.short}</span>{" "}
                  PROJECT WORKSPACE
                </div>
                <div className="title-row">
                  <div>
                    <h1>{p.name}</h1>
                    <p>{p.description}</p>
                  </div>
                  <button
                    className="agent-capacity"
                    onClick={() => setDialog("agents")}
                  >
                    <span className="avatar-stack">
                      <Avatar account="personal" />
                      <Avatar account="work" />
                    </span>
                    <span>
                      <strong>
                        {active.length}
                        <span>/2</span>
                      </strong>{" "}
                      agents active
                    </span>
                    <ChevronRight size={14} />
                  </button>
                </div>
              </section>
              <section className="orchestrator-bar">
                <span className="orchestrator-icon">
                  <Sparkles size={18} />
                </span>
                <div>
                  <strong>A goal. A plan. Your agents on it.</strong>
                  <span>
                    Let your orchestrator turn the next idea into a shared
                    backlog.
                  </span>
                </div>
                <button
                  className="button orchestrator-button"
                  onClick={() => {
                    setGoal("");
                    setDialog("plan");
                  }}
                >
                  <Sparkles size={14} />
                  Plan work
                </button>
              </section>
              <div className="board-toolbar">
                <div className="board-tab">
                  <LayoutGrid size={15} />
                  Board<span>{tasks.length}</span>
                </div>
                <div className="toolbar-spacer" />
                <label className="board-search">
                  <Search size={14} />
                  <input
                    aria-label="Search tasks"
                    placeholder="Search tasks…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                  {search && (
                    <button
                      className="icon-button"
                      onClick={() => setSearch("")}
                      aria-label="Clear task search"
                    >
                      <X size={13} />
                    </button>
                  )}
                </label>
                <button
                  className={`button subtle ${filterOpen || filterCount ? "chosen" : ""}`}
                  onClick={() => setFilterOpen(!filterOpen)}
                  aria-expanded={filterOpen}
                >
                  <ListFilter size={15} />
                  Filter
                  {filterCount > 0 && (
                    <span className="tiny-count">{filterCount}</span>
                  )}
                </button>
                <span className="toolbar-divider" />
                <button
                  className="button primary"
                  onClick={() => setDialog("new")}
                >
                  <Plus size={15} />
                  New task<kbd>N</kbd>
                </button>
              </div>
              {filterOpen && (
                <div className="filter-row">
                  <label>
                    Repository
                    <select
                      value={repoFilter}
                      onChange={(e) => setRepoFilter(e.target.value)}
                    >
                      <option value="all">All repositories</option>
                      {p.repos.map((r) => (
                        <option key={r}>{r}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Account
                    <select
                      value={accountFilter}
                      onChange={(e) => setAccountFilter(e.target.value)}
                    >
                      <option value="all">All accounts</option>
                      {accounts.map((a) => (
                        <option value={a.id} key={a.id}>
                          Gemini · {a.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Priority
                    <select
                      value={priorityFilter}
                      onChange={(e) => setPriorityFilter(e.target.value)}
                    >
                      <option value="all">All priorities</option>
                      {["High", "Medium", "Low"].map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </select>
                  </label>
                  <button
                    className="text-button"
                    onClick={() => {
                      setRepoFilter("all");
                      setAccountFilter("all");
                      setPriorityFilter("all");
                    }}
                  >
                    Clear filters
                  </button>
                </div>
              )}
              <div className="board-scroll">
                <div className="kanban" aria-label="Project task board">
                  {columns.map((column) => (
                    <section
                      className={`kanban-column ${dropColumn === column ? "drop-target" : ""}`}
                      key={column}
                      aria-label={`${column} tasks`}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDropColumn(column);
                      }}
                      onDragLeave={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node))
                          setDropColumn(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const task = state.tasks.find(
                          (t) =>
                            t.id ===
                            (e.dataTransfer.getData("text/plain") || dragged),
                        );
                        if (task) moveTask(task, column);
                        setDragged(null);
                        setDropColumn(null);
                      }}
                    >
                      <div className="column-heading">
                        <StatusIcon status={column} />
                        <h2>{column}</h2>
                        <span className="column-count">
                          {filtered.filter((t) => t.status === column).length}
                        </span>
                        <button
                          className="icon-button column-add"
                          aria-label={`Add backlog task from ${column}`}
                          title="New tasks start in Backlog"
                          onClick={() => setDialog("new")}
                        >
                          <Plus size={14} />
                        </button>
                      </div>
                      <div className="column-tasks">
                        {filtered
                          .filter((t) => t.status === column)
                          .map((task) => (
                            <TaskCard
                              key={task.id}
                              task={task}
                              unresolvedDependencies={task.dependencies.filter(
                                (dep) =>
                                  state.tasks.find((t) => t.id === dep)
                                    ?.status !== "Done",
                              )}
                              selected={selected === task.id}
                              onOpen={() => openTask(task.id)}
                              onDrag={(value) => setDragged(value)}
                              onMove={(to) => moveTask(task, to)}
                            />
                          ))}
                        {!filtered.some((t) => t.status === column) && (
                          <div className="empty-column">
                            <span>
                              {search || filterCount
                                ? "No matching tasks"
                                : column === "Done"
                                  ? "Good work lands here"
                                  : "Room for what’s next"}
                            </span>
                          </div>
                        )}
                        <button
                          className="add-task-inline"
                          onClick={() => setDialog("new")}
                        >
                          <Plus size={13} />
                          Add task
                        </button>
                      </div>
                    </section>
                  ))}
                </div>
              </div>
              <div className="board-bottom">
                <span>
                  <GitBranch size={13} />
                  {p.repos.length} connected{" "}
                  {p.repos.length === 1 ? "repository" : "repositories"}
                </span>
                <span>Small tasks. Shared context. Better work.</span>
              </div>
            </>
          )}

          {page === "Context" && (
            <div className="content-page">
              <PageHeading
                eyebrow="PROJECT KNOWLEDGE"
                title="One project. Shared understanding."
                description="The right context follows every agent, account, and conversation."
              />
              <div className="context-summary">
                <span className="context-orb">
                  <BookOpen size={23} />
                </span>
                <div>
                  <h2>
                    Project context{" "}
                    <span className="badge mint">
                      Revision {state.revision}
                    </span>
                  </h2>
                  <p>
                    Context is attached to every new instruction. Private
                    conversations stay separate.
                  </p>
                </div>
                <button
                  className="button"
                  onClick={() => {
                    setState((s) =>
                      log(
                        { ...s, revision: s.revision + 1 },
                        "Context revision published",
                        "Demo revision · active turns are not silently rewritten",
                      ),
                    );
                    setToast(
                      "New demo revision published. Future instructions will use it.",
                    );
                  }}
                >
                  Publish demo revision
                </button>
              </div>
              <div className="knowledge-grid">
                {[
                  {
                    icon: <FileText />,
                    title: "Project brief",
                    tag: "Source of truth",
                    body:
                      project === "commerce"
                        ? "Build a reliable commerce experience. Keep checkout fast, accessible, and consistent across the storefront and API."
                        : p.description,
                  },
                  {
                    icon: <FolderGit2 />,
                    title: "Repository map",
                    tag: `${p.repos.length} repositories`,
                    body: p.repos.join(" · "),
                  },
                  {
                    icon: <ShieldCheck />,
                    title: "Working rules",
                    tag: "Project-wide",
                    body: "Keep changes in the assigned worktree. Never access credential files. Record test evidence and request approval for external actions.",
                  },
                  {
                    icon: <GitBranch />,
                    title: "Architecture decisions",
                    tag: "Approved",
                    body: "The API owns checkout validation. Shared types live in shared-ui. Provider identities remain independent from project context.",
                  },
                  {
                    icon: <Workflow />,
                    title: "Work memory",
                    tag: "Agent-reported",
                    body: `${tasks.filter((t) => t.status === "Done").length} completed tasks, ${tasks.filter((t) => t.status === "In progress").length} in progress. Unmerged work remains a reference, not an integrated change.`,
                  },
                  {
                    icon: <LockKeyhole />,
                    title: "Excluded by default",
                    tag: "Private",
                    body: "OAuth credentials, .env files, raw authorization output, dependencies, and private session notes are not shared.",
                  },
                ].map((item) => (
                  <section className="knowledge-card" key={item.title}>
                    <span className="knowledge-icon">{item.icon}</span>
                    <span className="meta-tag">{item.tag}</span>
                    <h3>{item.title}</h3>
                    <p>{item.body}</p>
                  </section>
                ))}
              </div>
            </div>
          )}
          {page === "Accounts" && (
            <div className="content-page">
              <PageHeading
                eyebrow="WORKSPACE"
                title="Your accounts, side by side."
                description="Choose the account for the job. Project context stays with the work."
              />
              <div className="notice">
                <ShieldCheck size={17} />
                <p>
                  These are fictional demo profiles. No credentials are read or
                  stored, and no login is started from this prototype.
                </p>
              </div>
              <div className="account-grid">
                {accounts.map((a) => (
                  <section className="account-card" key={a.id}>
                    <div className="account-card-top">
                      <Avatar account={a.id} />
                      <span className="badge neutral">Demo profile</span>
                    </div>
                    <h2>{a.name}</h2>
                    <p>{a.email}</p>
                    <div className="provider-line">
                      <GeminiMark />
                      Google Antigravity<span>Google AI Pro</span>
                    </div>
                    <dl>
                      <div>
                        <dt>Identity</dt>
                        <dd>Unverified · demo only</dd>
                      </div>
                      <div>
                        <dt>Current work</dt>
                        <dd>
                          {active.find((t) => t.account === a.id)?.id ?? "Idle"}
                        </dd>
                      </div>
                      <div>
                        <dt>Quota</dt>
                        <dd>Telemetry unavailable</dd>
                      </div>
                    </dl>
                    <button
                      className="button full"
                      onClick={() => setDialog("login-info")}
                    >
                      <ExternalLink size={14} />
                      Official login instructions
                    </button>
                  </section>
                ))}
              </div>
              <div className="future-provider">
                <Box size={19} />
                <div>
                  <strong>A workspace for your whole team.</strong>
                  <p>
                    Codex and Claude Code adapters are planned for a later
                    release. They are not connected here.
                  </p>
                </div>
                <span className="badge neutral">Coming later</span>
              </div>
            </div>
          )}
          {page === "Activity" && (
            <div className="content-page">
              <PageHeading
                eyebrow="WORKSPACE HISTORY"
                title="Every step, in the open."
                description="A local record of assignments, approvals, and changes in this demo."
              />
              <div className="activity-list">
                {state.activity.map((event) => (
                  <div className="activity-event" key={event.id}>
                    <span className="event-icon">
                      <ActivityIcon size={15} />
                    </span>
                    <div>
                      <strong>{event.title}</strong>
                      <p>{event.detail}</p>
                    </div>
                    <time>{event.time}</time>
                  </div>
                ))}
              </div>
            </div>
          )}
          {page === "Conversations" && (
            <div className="content-page">
              <PageHeading
                eyebrow="PROJECT CONVERSATIONS"
                title="Keep the conversation with the task."
                description="Instructions, decisions, and handoffs stay tied to their project context."
              />
              {tasks
                .filter((t) => t.messages.length)
                .map((t) => (
                  <button
                    className="conversation-row"
                    key={t.id}
                    onClick={() => openTask(t.id, "Conversation")}
                  >
                    <Avatar account={t.account} />
                    <div>
                      <strong>{t.title}</strong>
                      <p>{t.messages.at(-1)?.text.slice(0, 110)}</p>
                    </div>
                    <span className="badge neutral">{t.id}</span>
                    <ChevronRight size={17} />
                  </button>
                ))}
              {!tasks.some((t) => t.messages.length) && (
                <div className="large-empty">
                  <MessageSquare size={30} />
                  <h2>No conversations yet</h2>
                  <p>Open a task and give its agent an instruction.</p>
                  <button className="button" onClick={() => navigate("Board")}>
                    Go to board
                  </button>
                </div>
              )}
            </div>
          )}
          {page === "Agent presets" && (
            <div className="content-page">
              <PageHeading
                eyebrow="YOUR TEAM"
                title="A clear role for every agent."
                description="Presets define how agents approach a task. Account assignment happens on the task."
              />
              <div className="knowledge-grid">
                {[
                  {
                    name: "Planner",
                    icon: <Sparkles />,
                    text: "Break a goal into small tasks, define dependencies, and propose acceptance criteria.",
                    tags: "Plan & approve",
                  },
                  {
                    name: "Builder",
                    icon: <Code2 />,
                    text: "Implement the scoped task in its own worktree, then report changes and test evidence.",
                    tags: "Edit · Test",
                  },
                  {
                    name: "Reviewer",
                    icon: <ShieldCheck />,
                    text: "Review changes against the original goal. Identify risks and verify the reported checks.",
                    tags: "Read · Review",
                  },
                ].map((role) => (
                  <section className="knowledge-card" key={role.name}>
                    <span className="knowledge-icon">{role.icon}</span>
                    <h3>{role.name}</h3>
                    <p>{role.text}</p>
                    <span className="badge neutral">{role.tags}</span>
                  </section>
                ))}
              </div>
              <div className="notice">
                <LockKeyhole size={17} />
                <p>
                  Presets describe behavior; they do not grant permissions.
                  Workflow and provider approvals remain separate.
                </p>
              </div>
            </div>
          )}
          {page === "Settings" && (
            <div className="content-page settings-page">
              <PageHeading
                eyebrow="WORKSPACE"
                title="A little more your own."
                description="Local preferences for the AgentDeck prototype."
              />
              <section className="settings-section">
                <h2>Appearance</h2>
                <div className="settings-row">
                  <div>
                    <strong>Compact board</strong>
                    <p>Use a little less space between task cards.</p>
                  </div>
                  <button
                    className={`switch ${state.compact ? "on" : ""}`}
                    role="switch"
                    aria-checked={state.compact}
                    aria-label="Compact board"
                    onClick={() =>
                      setState((s) => ({ ...s, compact: !s.compact }))
                    }
                  >
                    <span />
                  </button>
                </div>
                <div className="settings-row">
                  <div>
                    <strong>In-app feedback</strong>
                    <p>Show action confirmations in this window.</p>
                  </div>
                  <button
                    className={`switch ${state.notifications ? "on" : ""}`}
                    role="switch"
                    aria-checked={state.notifications}
                    aria-label="In-app feedback"
                    onClick={() =>
                      setState((s) => ({
                        ...s,
                        notifications: !s.notifications,
                      }))
                    }
                  >
                    <span />
                  </button>
                </div>
              </section>
              <section className="settings-section">
                <h2>Runtime</h2>
                <div className="settings-row">
                  <div>
                    <strong>Concurrent agent limit</strong>
                    <p>Planner and worker sessions share the same two slots.</p>
                  </div>
                  <span className="badge neutral">2 agents</span>
                </div>
                <div className="settings-row">
                  <div>
                    <strong>Agent runtime</strong>
                    <p>This UI is not connected to the local CLI service.</p>
                  </div>
                  <span className="badge amber">Not connected</span>
                </div>
              </section>
              <section className="settings-section">
                <h2>Demo data</h2>
                <div className="settings-row">
                  <div>
                    <strong>Reset workspace</strong>
                    <p>
                      Restore the sample board and clear this prototype’s local
                      activity.
                    </p>
                  </div>
                  <button
                    className="button danger"
                    onClick={() => setDialog("reset")}
                  >
                    Reset demo
                  </button>
                </div>
              </section>
            </div>
          )}
        </main>
        <footer className="statusbar">
          <span>
            <span className="status-dot neutral-dot" />
            Prototype · no runtime connected
          </span>
          <span className="footer-context">
            <BookOpen size={12} />
            Context revision {state.revision}
            <span className="footer-divider" />
            Stored in this browser
          </span>
          <button onClick={() => setDialog("shortcuts")}>
            <Command size={12} />
            Shortcuts
          </button>
        </footer>
      </div>

      {current && (
        <aside
          className={`task-panel ${fullTask ? "full-task" : ""}`}
          aria-label={`Task ${current.id}`}
        >
          <div className="task-panel-top">
            <span className="task-breadcrumb">
              {p.short}
              <ChevronRight size={13} />
              {current.id}
            </span>
            <span className="toolbar-spacer" />
            <button
              className="icon-button"
              aria-label={
                fullTask ? "Exit full task view" : "Open full task view"
              }
              onClick={() => setFullTask(!fullTask)}
            >
              <Maximize2 size={15} />
            </button>
            <button
              className="icon-button"
              ref={closeTaskButton}
              onClick={closeTask}
              aria-label="Close task"
            >
              <X size={18} />
            </button>
          </div>
          <div className="task-title">
            <div className={`task-status ${statusClass(current.status)}`}>
              <StatusIcon status={current.status} />
              {current.status}
              {current.blocked && (
                <span className="badge amber">{current.blocked}</span>
              )}
            </div>
            <h2>{current.title}</h2>
            <div className="task-repo">
              <FolderGit2 size={13} />
              {current.repo}
              <span>·</span>
              <GitBranch size={13} />
              agentdeck/{current.id.toLowerCase()}
            </div>
          </div>
          <div className="task-tabs" role="tablist" aria-label="Task details">
            {["Overview", "Conversation", "Changes", "Context"].map((t) => (
              <button
                id={`tab-${t}`}
                role="tab"
                aria-selected={tab === t}
                tabIndex={tab === t ? 0 : -1}
                aria-controls="task-tab-content"
                key={t}
                onClick={() => setTab(t)}
                onKeyDown={(e) => {
                  if (
                    ["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)
                  ) {
                    e.preventDefault();
                    const items = [
                      "Overview",
                      "Conversation",
                      "Changes",
                      "Context",
                    ];
                    const index =
                      e.key === "Home"
                        ? 0
                        : e.key === "End"
                          ? 3
                          : (items.indexOf(t) +
                              (e.key === "ArrowRight" ? 1 : 3)) %
                            4;
                    setTab(items[index]);
                    document.getElementById("tab-" + items[index])?.focus();
                  }
                }}
              >
                {t}
                {t === "Conversation" && current.messages.length > 0 && (
                  <span>{current.messages.length}</span>
                )}
              </button>
            ))}
          </div>
          <div
            className="task-panel-content"
            id="task-tab-content"
            role="tabpanel"
            aria-labelledby={`tab-${tab}`}
          >
            {tab === "Overview" && (
              <>
                <div className="task-properties">
                  <label>
                    Account
                    <select
                      value={current.account ?? ""}
                      disabled={current.status === "In progress"}
                      onChange={(e) =>
                        patchTask(
                          current.id,
                          {
                            account: (e.target.value ||
                              null) as AccountId | null,
                          },
                          "Task assignment updated",
                        )
                      }
                    >
                      <option value="">Unassigned</option>
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          Gemini · {a.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Priority
                    <select
                      value={current.priority}
                      onChange={(e) =>
                        patchTask(
                          current.id,
                          { priority: e.target.value as Task["priority"] },
                          "Task priority updated",
                        )
                      }
                    >
                      {["High", "Medium", "Low"].map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="brief-heading">
                  <h3>Description</h3>
                  <button
                    className="text-button"
                    onClick={() => {
                      setEditDescription(current.description);
                      setEditCriteria(current.acceptance.join("\n"));
                      setDialog("edit-task");
                    }}
                  >
                    Edit brief
                  </button>
                </div>
                <p className="task-description">{current.description}</p>
                <h3>Acceptance criteria</h3>
                <ul className="acceptance-list">
                  {current.acceptance.map((a, i) => (
                    <li key={i}>
                      <Square size={13} />
                      <span>{a}</span>
                    </li>
                  ))}
                </ul>
                {current.dependencies.length > 0 && (
                  <>
                    <h3>Dependencies</h3>
                    {current.dependencies.map((dep) => (
                      <button
                        className="dependency"
                        key={dep}
                        onClick={() => openTask(dep)}
                      >
                        <StatusIcon
                          status={
                            state.tasks.find((t) => t.id === dep)?.status ??
                            "Backlog"
                          }
                        />
                        <span>{dep}</span>
                        {state.tasks.find((t) => t.id === dep)?.title}
                        <ChevronRight size={13} />
                      </button>
                    ))}
                  </>
                )}
                <div className="context-attached">
                  <BookOpen size={17} />
                  <div>
                    <strong>Shared project context</strong>
                    <p>
                      Brief, working rules, decisions, and relevant work memory.
                    </p>
                  </div>
                  <button
                    className="text-button"
                    onClick={() => setTab("Context")}
                  >
                    Inspect
                  </button>
                </div>
                <div className="task-action-group">
                  {current.status === "Backlog" && (
                    <button
                      className="button primary"
                      onClick={() => moveTask(current, "Ready")}
                    >
                      <Check size={14} />
                      Mark ready
                    </button>
                  )}
                  {current.status === "Ready" && (
                    <button
                      className="button primary"
                      onClick={() => moveTask(current, "In progress")}
                    >
                      <Play size={14} />
                      Start demo task
                    </button>
                  )}
                  {current.status === "In progress" && (
                    <>
                      <button
                        className="button"
                        onClick={() => moveTask(current, "Ready")}
                      >
                        <Pause size={14} />
                        Pause task
                      </button>
                      <button
                        className="button"
                        onClick={() => moveTask(current, "Review")}
                      >
                        Prepare review
                      </button>
                    </>
                  )}
                  {current.status === "Review" && (
                    <button
                      className="button primary"
                      onClick={() => moveTask(current, "Done")}
                    >
                      <CheckCheck size={15} />
                      Accept result
                    </button>
                  )}
                  <button
                    className="button"
                    onClick={() => openHandoff(current)}
                  >
                    <Users size={14} />
                    Hand off task
                  </button>
                </div>
                <details className="demo-controls">
                  <summary>Demo scenarios</summary>
                  <p>
                    Simulate a blocked task to review the handoff experience.
                  </p>
                  <button
                    className="button"
                    onClick={() => {
                      patchTask(
                        current.id,
                        {
                          blocked: current.blocked
                            ? undefined
                            : "Account limit",
                        },
                        current.blocked
                          ? "Demo blocker cleared"
                          : "Demo account limit reported",
                      );
                    }}
                  >
                    {" "}
                    {current.blocked
                      ? "Clear demo blocker"
                      : "Simulate account limit"}
                  </button>
                </details>
              </>
            )}
            {tab === "Conversation" && (
              <Conversation
                key={current.id}
                task={current}
                revision={state.revision}
                onSend={sendMessage}
                onInspect={() => setTab("Context")}
                onHandoff={() => openHandoff(current)}
              />
            )}
            {tab === "Changes" && (
              <>
                <div className="notice">
                  <FileCode2 size={17} />
                  <p>
                    This prototype does not read your repositories. File
                    references and check results below are sample data.
                  </p>
                </div>
                <h3>Change references</h3>
                <div className="file-row">
                  <FileCode2 size={15} />
                  <code>
                    {current.repo}/src/
                    {current.tags.includes("Tests")
                      ? "checkout.test.ts"
                      : "checkout.ts"}
                  </code>
                  <span className="badge neutral">Demo</span>
                </div>
                <div className="unmerged">
                  <GitBranch size={15} />
                  Not merged · isolated worktree
                </div>
                <h3>Recorded checks</h3>
                {current.checks > 0 ? (
                  <div className="check-result">
                    <CircleCheck size={19} />
                    <div>
                      <strong>
                        {current.checks} checks in the demo snapshot
                      </strong>
                      <p>
                        Sample evidence only. No test commands were executed by
                        this UI.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="empty-evidence">
                    <CircleDashed size={22} />
                    <strong>No checks recorded</strong>
                    <p>
                      An agent’s message is not evidence that checks passed.
                    </p>
                  </div>
                )}
              </>
            )}
            {tab === "Context" && (
              <>
                <div className="context-revision">
                  <BookOpen size={18} />
                  <div>
                    <strong>
                      Context attached · revision {current.contextRevision}
                    </strong>
                    <p>Source manifest for this task’s latest instruction.</p>
                  </div>
                </div>
                {current.contextRevision !== state.revision && (
                  <div className="notice amber-notice">
                    <AlertCircle size={17} />
                    <p>
                      Revision {state.revision} is available. It will be
                      attached to the next instruction; the active turn is
                      unchanged.
                    </p>
                  </div>
                )}
                <h3>Included sources</h3>
                {[
                  "Project brief & acceptance criteria",
                  "Repository map & checkout contract",
                  "Working rules & scoped permissions",
                  "Approved architecture decisions",
                  "Relevant task summaries & artifact references",
                ].map((s, i) => (
                  <div className="context-source" key={s}>
                    <FileText size={15} />
                    <div>
                      <strong>{s}</strong>
                      <span>
                        {i === 4
                          ? "Agent-reported · provenance retained"
                          : "Project source · approved"}
                      </span>
                    </div>
                    <Check size={14} />
                  </div>
                ))}
                <div className="notice">
                  <GitBranch size={17} />
                  <p>
                    Other agents’ worktree changes are references only. They are
                    not assumed present in this checkout.
                  </p>
                </div>
                <h3>Not shared</h3>
                <p className="muted">
                  Raw conversations, private notes, credential files, and
                  authorization output.
                </p>
              </>
            )}
          </div>
        </aside>
      )}

      <Modal
        open={dialog === "edit-task"}
        onClose={() => setDialog(null)}
        title="A clear brief makes better work."
        description="Update the goal and acceptance criteria for this demo task. Active work is not silently restarted."
      >
        <form
          className="dialog-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!current) return;
            patchTask(
              current.id,
              {
                description: editDescription.trim(),
                acceptance: editCriteria
                  .split("\n")
                  .map((v) => v.trim())
                  .filter(Boolean),
              },
              "Task brief updated",
            );
            setDialog(null);
          }}
        >
          <label>
            Description
            <textarea
              value={editDescription}
              onChange={(e) => setEditDescription(e.target.value)}
              required
            />
          </label>
          <label>
            Acceptance criteria · one per line
            <textarea
              value={editCriteria}
              onChange={(e) => setEditCriteria(e.target.value)}
              required
            />
          </label>
          <div className="dialog-footer">
            <span>Saved to this browser only</span>
            <button
              className="button primary"
              disabled={!editDescription.trim() || !editCriteria.trim()}
              type="submit"
            >
              Save brief
            </button>
          </div>
        </form>
      </Modal>
      <Modal
        open={dialog === "new"}
        onClose={() => setDialog(null)}
        title="A small task. A clear outcome."
        description="Add a task to the project backlog. Nothing runs until you explicitly start it."
      >
        <form onSubmit={createTask} className="dialog-form">
          <label>
            Task title
            <input
              autoFocus
              placeholder="What needs to get done?"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              required
              maxLength={160}
            />
          </label>
          <div className="form-grid">
            <label>
              Repository
              <select
                value={newRepo}
                onChange={(e) => setNewRepo(e.target.value)}
              >
                {p.repos.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </label>
            <label>
              Account
              <select
                value={newAccount ?? ""}
                onChange={(e) =>
                  setNewAccount((e.target.value || null) as AccountId | null)
                }
              >
                <option value="">Assign later</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    Gemini · {a.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="dialog-footer">
            <span>
              <CircleDashed size={13} />
              Starts in Backlog
            </span>
            <button
              className="button primary"
              disabled={!newTitle.trim()}
              type="submit"
            >
              <Plus size={14} />
              Create task
            </button>
          </div>
        </form>
      </Modal>
      <Modal
        open={dialog === "plan"}
        onClose={() => setDialog(null)}
        title="What should your agents work on?"
        description="The demo planner creates an editable example backlog. No model request is sent."
      >
        <form onSubmit={generatePlan} className="dialog-form">
          <label>
            Project goal
            <textarea
              autoFocus
              placeholder="e.g. Make checkout resilient to stale prices and out-of-stock items…"
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              required
              maxLength={500}
            />
          </label>
          <div className="form-grid">
            <label>
              Workflow mode
              <select value={mode} onChange={(e) => setMode(e.target.value)}>
                {["Plan & approve", "Manual workflow", "Automatic"].map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </label>
            <label>
              Planner account
              <select
                value={plannerAccount}
                onChange={(e) => setPlannerAccount(e.target.value as AccountId)}
              >
                <option value="personal">Gemini · Personal</option>
                <option value="work">Gemini · Work</option>
              </select>
            </label>
          </div>
          <div className="permission-preview">
            <ShieldCheck size={15} />
            <span>
              Local edit & test only. Commit, merge, push, and deploy require
              separate approval.
            </span>
          </div>
          <div className="dialog-footer">
            <span>
              <Sparkles size={13} />
              Demo planner
            </span>
            <button
              className="button primary"
              disabled={!goal.trim()}
              type="submit"
            >
              Generate draft
            </button>
          </div>
        </form>
      </Modal>
      <Modal
        wide
        open={dialog === "review-plan"}
        onClose={() => setDialog(null)}
        title="A plan worth a second look."
        description="Review the draft before adding it to your backlog. Approval here never starts an agent."
      >
        <div className="plan-goal">
          <Sparkles size={16} />
          <span>{goal}</span>
          <span className="badge neutral">{mode}</span>
        </div>
        <div className="draft-list">
          {drafts.map((d, index) => (
            <div className="draft-item" key={index}>
              <span className="draft-number">{index + 1}</span>
              <div>
                <input
                  aria-label={`Task ${index + 1} title`}
                  value={d.title}
                  onChange={(e) =>
                    setDrafts((ds) =>
                      ds.map((item, i) =>
                        i === index ? { ...item, title: e.target.value } : item,
                      ),
                    )
                  }
                />
                <div className="draft-options">
                  <select
                    aria-label={`Task ${index + 1} repository`}
                    value={d.repo}
                    onChange={(e) =>
                      setDrafts((ds) =>
                        ds.map((item, i) =>
                          i === index
                            ? { ...item, repo: e.target.value }
                            : item,
                        ),
                      )
                    }
                  >
                    {p.repos.map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                  </select>
                  <select
                    aria-label={`Task ${index + 1} account`}
                    value={d.account}
                    onChange={(e) =>
                      setDrafts((ds) =>
                        ds.map((item, i) =>
                          i === index
                            ? { ...item, account: e.target.value as AccountId }
                            : item,
                        ),
                      )
                    }
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        Gemini · {a.name}
                      </option>
                    ))}
                  </select>
                  {index > 0 && (
                    <label className="checkbox-label">
                      <input
                        type="checkbox"
                        checked={d.depends}
                        onChange={(e) =>
                          setDrafts((ds) =>
                            ds.map((item, i) =>
                              i === index
                                ? { ...item, depends: e.target.checked }
                                : item,
                            ),
                          )
                        }
                      />
                      After task 1
                    </label>
                  )}
                </div>
              </div>
              <button
                className="icon-button"
                aria-label={`Remove draft task ${index + 1}`}
                onClick={() =>
                  setDrafts((ds) => ds.filter((_, i) => i !== index))
                }
              >
                <Trash2 size={15} />
              </button>
            </div>
          ))}
        </div>
        <button
          className="text-button add-draft"
          onClick={() =>
            setDrafts((ds) => [
              ...ds,
              {
                title: "New task",
                repo: p.repos[0],
                account: "personal",
                depends: false,
              },
            ])
          }
        >
          <Plus size={14} />
          Add another task
        </button>
        <div className="dialog-footer">
          <span>
            <LockKeyhole size={14} />
            No tasks dispatched
          </span>
          <button
            className="button primary"
            disabled={!drafts.length || drafts.some((d) => !d.title.trim())}
            onClick={approvePlan}
          >
            <Check size={15} />
            Approve {drafts.length} tasks
          </button>
        </div>
      </Modal>
      <Modal
        wide
        open={dialog === "handoff"}
        onClose={() => setDialog(null)}
        title="New account. Same project understanding."
        description="Review the context that will start a new demo conversation. Native history and credentials are never transferred."
      >
        <div className="dialog-form">
          <label>
            Destination account
            <select
              value={handoffAccount}
              onChange={(e) => setHandoffAccount(e.target.value as AccountId)}
            >
              {accounts
                .filter((a) => a.id !== current?.account)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    Gemini · {a.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Handoff context
            <textarea
              className="handoff-text"
              value={handoffText}
              onChange={(e) => setHandoffText(e.target.value)}
            />
          </label>
          <div className="dialog-footer">
            <span>
              <BookOpen size={14} />
              Project revision {state.revision}
            </span>
            <button
              className="button primary"
              onClick={confirmHandoff}
              disabled={!handoffText.trim()}
            >
              Approve demo handoff
            </button>
          </div>
        </div>
      </Modal>
      <Modal
        open={dialog === "agents"}
        onClose={() => setDialog(null)}
        title="Your team, at a glance."
        description="Demo runtime slots. This UI does not start, stop, or inspect real agent processes."
      >
        <div className="agent-list">
          {accounts.map((a) => {
            const task = active.find((t) => t.account === a.id);
            return (
              <div className="agent-row" key={a.id}>
                <Avatar account={a.id} />
                <div>
                  <strong>Gemini · {a.name}</strong>
                  <span>
                    {task ? `${task.id} · ${task.title}` : "No active task"}
                  </span>
                </div>
                <span className={`badge ${task ? "blue" : "neutral"}`}>
                  {task ? "Working" : "Idle"}
                </span>
              </div>
            );
          })}
        </div>
        <div className="dialog-footer">
          <span>2 shared runtime slots</span>
          <button
            className="button"
            onClick={() => {
              setDialog(null);
              navigate("Accounts");
            }}
          >
            Manage accounts
          </button>
        </div>
      </Modal>
      <Modal
        open={dialog === "search"}
        onClose={() => setDialog(null)}
        title="Find your next step."
        description="Search task titles and IDs across your demo workspace."
      >
        <label className="command-input">
          <Search size={18} />
          <input
            autoFocus
            placeholder="Search tasks, projects…"
            value={paletteSearch}
            onChange={(e) => setPaletteSearch(e.target.value)}
          />
          <kbd>ESC</kbd>
        </label>
        <div className="command-results">
          {state.tasks
            .filter((t) =>
              `${t.title} ${t.id}`
                .toLowerCase()
                .includes(paletteSearch.toLowerCase()),
            )
            .slice(0, 8)
            .map((t) => (
              <button
                key={t.id}
                onClick={() => {
                  switchProject(t.project);
                  setDialog(null);
                  openTask(t.id);
                }}
              >
                <StatusIcon status={t.status} />
                <span>
                  {t.title}
                  <small>
                    {projects.find((p) => p.id === t.project)?.name} · {t.id}
                  </small>
                </span>
                <CornerDownLeft size={14} />
              </button>
            ))}
          {!state.tasks.some((t) =>
            `${t.title} ${t.id}`
              .toLowerCase()
              .includes(paletteSearch.toLowerCase()),
          ) && <p className="muted">No matching tasks.</p>}
        </div>
      </Modal>
      <Modal
        open={dialog === "shortcuts"}
        onClose={() => setDialog(null)}
        title="Keep your hands on the keyboard."
        description="A few shortcuts for your everyday workflow."
      >
        <div className="shortcut-row">
          <span>Search the workspace</span>
          <kbd>⌘ K</kbd>
        </div>
        <div className="shortcut-row">
          <span>New task</span>
          <kbd>N</kbd>
        </div>
        <div className="shortcut-row">
          <span>Close a dialog or task</span>
          <kbd>ESC</kbd>
        </div>
        <div className="shortcut-row">
          <span>Send an instruction</span>
          <kbd>⌘ Enter</kbd>
        </div>
      </Modal>
      <Modal
        open={dialog === "login-info"}
        onClose={() => setDialog(null)}
        title="Credentials stay with the provider."
        description="The visual prototype does not perform authentication."
      >
        <div className="dialog-body">
          <p>
            Use the existing local CLI tools to complete official Antigravity
            login in cmux. Never paste a password, OAuth token, or authorization
            code into this UI.
          </p>
          <p>
            See <code>docs/manual-testing.md</code> in the project for the
            account isolation test. Identity and refresh behavior still need
            independent verification.
          </p>
        </div>
      </Modal>
      <Modal
        open={dialog === "project-info"}
        onClose={() => setDialog(null)}
        title="Projects bring your repositories together."
        description="This prototype includes three example project workspaces."
      >
        <div className="dialog-body">
          <p>
            Switch between Commerce Platform, Developer Docs, and Playground in
            the sidebar. Each has a separate board and repository selection.
          </p>
          <p>
            Connecting real directories and creating projects will use the local
            application service in the next implementation phase.
          </p>
        </div>
      </Modal>
      <Modal
        open={dialog === "reset"}
        onClose={() => setDialog(null)}
        title="Reset the demo workspace?"
        description="This only resets sample tasks, conversations, activity, and preferences stored by this UI. Real accounts, files, and the CLI database are untouched."
      >
        <div className="dialog-footer">
          <button className="button" onClick={() => setDialog(null)}>
            Keep my changes
          </button>
          <button
            className="button danger"
            onClick={() => {
              setState(structuredClone(initialState));
              setSelected(null);
              setDialog(null);
              setToast("Demo workspace restored.");
            }}
          >
            Reset demo data
          </button>
        </div>
      </Modal>
      {toast &&
        (state.notifications ||
          /busy|before|blocked|account|dependenc/i.test(toast)) && (
          <div className="toast" role="status">
            <CircleCheck size={17} />
            <span>{toast}</span>
            <button
              className="icon-button"
              aria-label="Dismiss notification"
              onClick={() => setToast("")}
            >
              <X size={14} />
            </button>
          </div>
        )}
    </div>
  );
}

function TaskCard({
  task,
  unresolvedDependencies,
  selected,
  onOpen,
  onDrag,
  onMove,
}: {
  task: Task;
  unresolvedDependencies: string[];
  selected: boolean;
  onOpen: () => void;
  onDrag: (id: string | null) => void;
  onMove: (status: Status) => void;
}) {
  return (
    <article
      className={`task-card ${selected ? "selected" : ""} ${task.status === "Done" ? "completed" : ""}`}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", task.id);
        e.dataTransfer.effectAllowed = "move";
        onDrag(task.id);
      }}
      onDragEnd={() => onDrag(null)}
    >
      <button
        className="card-open"
        onClick={onOpen}
        aria-label={`Open ${task.id}: ${task.title}`}
      >
        <div className="card-meta">
          <span>{task.id}</span>
          <span
            className={`priority ${task.priority.toLowerCase()}`}
            title={`${task.priority} priority`}
          >
            {task.priority === "High" ? (
              <ArrowUp size={12} />
            ) : task.priority === "Low" ? (
              <ArrowDown size={12} />
            ) : (
              <span className="priority-lines">≋</span>
            )}
          </span>
        </div>
        <h3>{task.title}</h3>
        <div className="card-tags">
          {task.tags.map((tag) => (
            <span
              key={tag}
              className={`tag ${tag === "Tests" ? "tag-blue" : tag === "UI" || tag === "UX" ? "tag-purple" : tag === "Backend" || tag === "Architecture" ? "tag-amber" : ""}`}
            >
              {tag}
            </span>
          ))}
        </div>
        {task.blocked && (
          <div className="blocked-label">
            <AlertCircle size={12} />
            {task.blocked}
          </div>
        )}
        {unresolvedDependencies.length > 0 && (
          <div className="dependency-label">
            <GitBranch size={12} />
            Waiting for {unresolvedDependencies[0]}
          </div>
        )}
        <div className="card-repo">
          <FolderGit2 size={12} />
          {task.repo}
        </div>
        <div className="card-footer">
          <Avatar account={task.account} small />
          <span>
            {task.account
              ? `Gemini · ${accounts.find((a) => a.id === task.account)!.letter}`
              : "Unassigned"}
          </span>
          <span className="toolbar-spacer" />
          {task.status === "In progress" ? (
            <span className="working-label">
              <span />
              Working
            </span>
          ) : task.checks > 0 ? (
            <span className="check-label">
              <CheckCheck size={12} />
              {task.checks}
            </span>
          ) : task.messages.length > 0 ? (
            <span className="comment-label">
              <MessageSquare size={12} />
              {task.messages.length}
            </span>
          ) : null}
        </div>
      </button>
      <details className="card-menu">
        <summary
          aria-label={`Move ${task.id} to another column`}
          title="Move task"
        >
          <MoreHorizontal size={15} />
        </summary>
        <div className="card-menu-content">
          {columns.map((c) => (
            <button
              key={c}
              disabled={c === task.status}
              onClick={(e) => {
                onMove(c);
                e.currentTarget.closest("details")?.removeAttribute("open");
              }}
            >
              <StatusIcon status={c} />
              {c}
            </button>
          ))}
        </div>
      </details>
    </article>
  );
}
function PageHeading({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description: string;
}) {
  return (
    <div className="section-heading">
      <div className="eyebrow">{eyebrow}</div>
      <h1>{title}</h1>
      <p>{description}</p>
    </div>
  );
}
function GeminiMark() {
  return <span className="gemini-mark">✦</span>;
}
function Conversation({
  task,
  revision,
  onSend,
  onInspect,
  onHandoff,
}: {
  task: Task;
  revision: number;
  onSend: (text: string) => boolean;
  onInspect: () => void;
  onHandoff: () => void;
}) {
  const [text, setText] = useState("");
  const send = () => {
    if (onSend(text)) setText("");
  };
  return (
    <div className="conversation">
      <div className="conversation-notice">
        <ShieldCheck size={13} />
        Demo conversation · no provider connection
      </div>
      <div className="message-list">
        {task.messages.map((m) => (
          <div className={`message ${m.role}`} key={m.id}>
            <div className="message-heading">
              {m.role === "agent" ? (
                <>
                  <GeminiMark />
                  <strong>
                    Gemini ·{" "}
                    {accounts.find((a) => a.id === (m.account ?? task.account))
                      ?.name ?? "Unassigned"}
                  </strong>
                </>
              ) : m.role === "user" ? (
                <>
                  <span className="user-avatar small">AD</span>
                  <strong>You</strong>
                </>
              ) : (
                <>
                  <GitBranch size={14} />
                  <strong>Handoff checkpoint</strong>
                </>
              )}
              <time>{m.time}</time>
            </div>
            <p>{m.text}</p>
            <span className="message-context">
              <BookOpen size={11} />
              Context rev. {m.revision}
            </span>
          </div>
        ))}
        {!task.messages.length && (
          <div className="large-empty">
            <MessageSquare size={27} />
            <h3>A clear instruction goes a long way.</h3>
            <p>
              This conversation will use the project brief, working rules, and
              relevant shared memory.
            </p>
          </div>
        )}
      </div>
      {task.blocked ? (
        <div className="blocked-composer">
          <AlertCircle size={18} />
          <div>
            <strong>{task.blocked}</strong>
            <p>Choose and review a handoff to continue with another account.</p>
          </div>
          <button className="button" onClick={onHandoff}>
            Review handoff
          </button>
        </div>
      ) : (
        <div className="composer">
          <div className="composer-route">
            <GeminiMark />
            <strong>
              To: Gemini ·{" "}
              {accounts.find((a) => a.id === task.account)?.name ??
                "Unassigned"}
            </strong>
            <span className="badge neutral">Demo</span>
          </div>
          <button className="composer-context" onClick={onInspect}>
            <BookOpen size={12} />
            Context attached · revision {revision}
            <span>Inspect</span>
          </button>
          <textarea
            aria-label="Instruction to task agent"
            placeholder="Give this agent an instruction…"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                send();
              }
            }}
          />
          <div className="composer-footer">
            <span>Only this task’s agent receives your instruction.</span>
            <button
              className="send-button"
              aria-label="Send demo instruction"
              disabled={!text.trim()}
              onClick={send}
            >
              <Send size={15} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
