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
  agentRoles,
  columns,
  defaultAccounts,
  workflowModes,
} from "./model";
import type {
  AccountId,
  AccountProfile,
  AgentRole,
  Page,
  Status,
  Task,
  WorkflowMode,
  WorkspaceAgent,
} from "./model";
import type {
  CheckRun,
  ContextPacket,
  LoginLaunchResult,
  LoginSessionState,
  ProjectIndexReport,
  RoomMessage,
  TaskChanges,
} from "../../shared/commands.ts";
import { useWorkspace } from "./useWorkspace";

const formatTime = (value: string) => {
  if (/^\d{2}:\d{2}$/.test(value)) return value;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });
};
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
  accountsList = defaultAccounts,
  small = false,
}: {
  account: AccountId | null;
  accountsList?: AccountProfile[];
  small?: boolean;
}) {
  const a = accountsList.find((a) => a.id === account);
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
  const {
    state,
    version,
    runtime,
    connection,
    saving,
    statusKind,
    error,
    clearError,
    execute,
    reconnect,
    fetchContextPacket,
    fetchTaskChanges,
    fetchTaskChecks,
    runTaskCheck,
    stopTaskCheck,
    runWorkflowStep,
    startWorkflowScheduler,
    pauseWorkflowScheduler,
    fetchProjectIndex,
    launchAccountLogin,
    startAccountLogin,
    getAccountLoginStatus,
    completeAccountLogin,
    cancelAccountLogin,
    dispatchInstruction,
    dispatchParallel,
    stopRun,
    fetchRoomMessages,
    postRoomMessage,
    delegateToPmInRoom,
    createTasksFromRoomMessage,
    stopRoomTurns,
    clearRoomMessages,
  } = useWorkspace();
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
  const [mode, setMode] = useState<"Plan & approve" | "Manual workflow" | "Automatic">("Plan & approve");
  const [newTitle, setNewTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editCriteria, setEditCriteria] = useState("");
  const [editDependencies, setEditDependencies] = useState<string[]>([]);
  const [newRepo, setNewRepo] = useState("storefront");
  const [newAccount, setNewAccount] = useState<AccountId | null>(null);
  const [newProjectName, setNewProjectName] = useState("");
  const [newProjectDesc, setNewProjectDesc] = useState("");
  const [newProjectColor, setNewProjectColor] = useState<"mint" | "blue" | "purple">("mint");
  const [newProjectMode, setNewProjectMode] = useState<WorkflowMode>("Plan & approve");
  const [newProjectRepos, setNewProjectRepos] = useState<{ name: string; path: string; checkCommand: string }[]>([
    { name: "app", path: "", checkCommand: "" },
  ]);
  const [editProjectName, setEditProjectName] = useState("");
  const [editProjectDesc, setEditProjectDesc] = useState("");
  const [editProjectMode, setEditProjectMode] = useState<WorkflowMode>("Plan & approve");
  const [editProjectRepos, setEditProjectRepos] = useState<{ name: string; path: string; checkCommand: string }[]>([]);
  const [newAccountName, setNewAccountName] = useState("");
  const [newAccountLabel, setNewAccountLabel] = useState("");
  const [newAccountBudget, setNewAccountBudget] = useState("");
  const [editAccountId, setEditAccountId] = useState<string | null>(null);
  const [editAccountName, setEditAccountName] = useState("");
  const [editAccountLabel, setEditAccountLabel] = useState("");
  const [editAccountColor, setEditAccountColor] = useState<"mint" | "blue" | "purple">("mint");
  const [editAccountBudget, setEditAccountBudget] = useState("");
  const [newAgentHandle, setNewAgentHandle] = useState("");
  const [newAgentName, setNewAgentName] = useState("");
  const [newAgentRole, setNewAgentRole] = useState<AgentRole>("developer");
  const [newAgentAccountId, setNewAgentAccountId] = useState<AccountId>("");
  const [newAgentColor, setNewAgentColor] = useState<"mint" | "blue" | "purple">("mint");
  const [newAgentSpecialty, setNewAgentSpecialty] = useState("");
  const [newAgentPrompt, setNewAgentPrompt] = useState("");
  const [editAgentId, setEditAgentId] = useState<string | null>(null);
  const [editAgentHandle, setEditAgentHandle] = useState("");
  const [editAgentName, setEditAgentName] = useState("");
  const [editAgentRole, setEditAgentRole] = useState<AgentRole>("developer");
  const [editAgentAccountId, setEditAgentAccountId] = useState<AccountId>("");
  const [editAgentColor, setEditAgentColor] = useState<"mint" | "blue" | "purple">("mint");
  const [editAgentSpecialty, setEditAgentSpecialty] = useState("");
  const [editAgentPrompt, setEditAgentPrompt] = useState("");
  const [editAgentActive, setEditAgentActive] = useState(true);
  const [loginAccountId, setLoginAccountId] = useState<string | null>(null);
  const [loginFlow, setLoginFlow] = useState<LoginSessionState | null>(null);
  const [loginCode, setLoginCode] = useState("");
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginModalError, setLoginModalError] = useState("");
  const [loginLaunch, setLoginLaunch] = useState<LoginLaunchResult | null>(null);
  const [handoffAccount, setHandoffAccount] = useState<AccountId>("work");
  const [handoffText, setHandoffText] = useState("");
  const [composerDrafts, setComposerDrafts] = useState<Record<string, string>>({});
  const [contextPacket, setContextPacket] = useState<ContextPacket | null>(null);
  const [packetLoading, setPacketLoading] = useState(false);
  const [taskChanges, setTaskChanges] = useState<TaskChanges | null>(null);
  const [changesLoading, setChangesLoading] = useState(false);
  const [taskChecks, setTaskChecks] = useState<CheckRun[]>([]);
  const [checksLoading, setChecksLoading] = useState(false);
  const [checkCommandDraft, setCheckCommandDraft] = useState("");
  const [checkBusy, setCheckBusy] = useState(false);
  const [workflowBusy, setWorkflowBusy] = useState(false);
  const [projectIndex, setProjectIndex] = useState<ProjectIndexReport | null>(null);
  const [indexLoading, setIndexLoading] = useState(false);
  const [dragged, setDragged] = useState<string | null>(null);
  const [dropColumn, setDropColumn] = useState<Status | null>(null);
  const [fullTask, setFullTask] = useState(false);
  const [roomMessages, setRoomMessages] = useState<RoomMessage[]>([]);
  const [roomLoading, setRoomLoading] = useState(false);
  const [roomInput, setRoomInput] = useState("");
  const [roomAutoDelegate, setRoomAutoDelegate] = useState(true);
  const [roomSending, setRoomSending] = useState(false);
  const [roomDelegateGoal, setRoomDelegateGoal] = useState("");
  const [roomCreatingTaskMsgId, setRoomCreatingTaskMsgId] = useState<string | null>(null);
  const roomFeedRef = useRef<HTMLDivElement>(null);
  const roomComposerRef = useRef<HTMLTextAreaElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const closeTaskButton = useRef<HTMLButtonElement>(null);
  const openGoogleLogin = (accountId: string) => {
    setLoginAccountId(accountId);
    setLoginFlow(null);
    setLoginCode("");
    setLoginModalError("");
    setLoginLaunch(null);
    setLoginBusy(true);
    setDialog("google-login");
    void startAccountLogin(accountId).then((res) => {
      setLoginBusy(false);
      if (res.ok) {
        setLoginFlow(res.flow);
      } else {
        setLoginModalError(res.message);
      }
    });
  };
  const openEditAccount = (acc: AccountProfile) => {
    clearError();
    setEditAccountId(acc.id);
    setEditAccountName(acc.name);
    setEditAccountLabel(acc.email);
    setEditAccountColor(acc.color);
    setEditAccountBudget(acc.tokenBudget ? String(acc.tokenBudget) : "");
    setDialog("edit-account");
  };
  const openAddAgent = () => {
    clearError();
    setNewAgentHandle("");
    setNewAgentName("");
    setNewAgentRole("developer");
    setNewAgentAccountId(state.accounts.find((a) => a.authState === "user-confirmed")?.id ?? state.accounts[0]?.id ?? "");
    setNewAgentColor("mint");
    setNewAgentSpecialty("");
    setNewAgentPrompt("");
    setDialog("new-agent");
  };
  const openEditAgent = (ag: WorkspaceAgent) => {
    clearError();
    setEditAgentId(ag.id);
    setEditAgentHandle(ag.handle);
    setEditAgentName(ag.name);
    setEditAgentRole(ag.role);
    setEditAgentAccountId(ag.accountId);
    setEditAgentColor(ag.color);
    setEditAgentSpecialty(ag.specialty);
    setEditAgentPrompt(ag.systemPrompt);
    setEditAgentActive(ag.active);
    setDialog("edit-agent");
  };
  const p = state.projects.find((item) => item.id === project) ?? state.projects[0];
  const activeProjectId = p.id;
  const projectRevision = state.contextRevisions[activeProjectId] ?? 1;
  const currentWorkflowMode: WorkflowMode = p.workflowMode ?? "Plan & approve";
  const isSchedulerActive = runtime.scheduler.activeProjectIds.includes(activeProjectId);
  const defaultPrimaryAccount =
    state.accounts.find((a) => a.authState === "user-confirmed")?.id ?? state.accounts[0]?.id ?? "";
  const defaultSecondaryAccount =
    state.accounts.find((a) => a.id !== defaultPrimaryAccount && a.authState === "user-confirmed")?.id ??
    state.accounts.find((a) => a.id !== defaultPrimaryAccount)?.id ??
    defaultPrimaryAccount;
  const effectivePlannerAccount = state.accounts.some((a) => a.id === plannerAccount)
    ? plannerAccount
    : defaultPrimaryAccount;
  const openEditProject = () => {
    clearError();
    setEditProjectName(p.name);
    setEditProjectDesc(p.description);
    setEditProjectMode(p.workflowMode ?? "Plan & approve");
    setEditProjectRepos(
      p.repositories.map((r) => ({
        name: r.name,
        path: r.path ?? "",
        checkCommand: r.checkCommand ?? "",
      })),
    );
    setDialog("edit-project");
  };
  const current = state.tasks.find((t) => t.id === selected);
  const currentProject = current
    ? state.projects.find((item) => item.id === current.project) ?? p
    : p;
  const taskProjectRevision = current
    ? state.contextRevisions[current.project] ?? 1
    : projectRevision;
  const tasks = state.tasks.filter((t) => t.project === activeProjectId);
  const active = state.tasks.filter((t) => t.status === "In progress");
  const effectiveNewRepo = p.repos.includes(newRepo) ? newRepo : p.repos[0];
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
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 5000);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    if (selected) closeTaskButton.current?.focus();
  }, [selected]);
  useEffect(() => {
    if (connection !== "connected" || !current || tab !== "Changes") {
      setTaskChanges(null);
      return;
    }
    let cancelled = false;
    setChangesLoading(true);
    void fetchTaskChanges(current.id).then((result) => {
      if (!cancelled) {
        setTaskChanges(result);
        setChangesLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [connection, current?.id, current?.worktree?.path, tab, fetchTaskChanges]);
  useEffect(() => {
    if (!current) return;
    const repoCfg = currentProject.repositories.find((r) => r.name === current.repo);
    setCheckCommandDraft(repoCfg?.checkCommand ?? "");
  }, [current?.id, current?.repo, currentProject.id]);
  useEffect(() => {
    if (connection !== "connected" || !current || tab !== "Changes") {
      setTaskChecks([]);
      return;
    }
    let cancelled = false;
    setChecksLoading(true);
    void fetchTaskChecks(current.id).then((result) => {
      if (!cancelled) {
        setTaskChecks(result);
        setChecksLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [connection, current?.id, tab, version, runtime.activeChecks.length, fetchTaskChecks]);
  useEffect(() => {
    const targetProject =
      current && tab === "Context"
        ? current.project
        : page === "Context"
          ? activeProjectId
          : null;
    if (connection !== "connected" || !targetProject) {
      return;
    }
    let cancelled = false;
    setIndexLoading(true);
    void fetchProjectIndex(targetProject).then((result) => {
      if (!cancelled) {
        setProjectIndex(result);
        setIndexLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [connection, page, activeProjectId, current?.project, tab, fetchProjectIndex]);
  useEffect(() => {
    if (
      dialog !== "google-login" ||
      !loginAccountId ||
      !loginFlow ||
      (loginFlow.phase !== "starting" && loginFlow.phase !== "verifying")
    ) {
      return;
    }
    let stopped = false;
    const poll = () => {
      void getAccountLoginStatus(loginAccountId).then((next) => {
        if (!stopped && next) {
          setLoginFlow(next);
        }
      });
    };
    const timer = setInterval(poll, 1000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [dialog, loginAccountId, loginFlow?.flowId, loginFlow?.phase, getAccountLoginStatus]);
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

  const projectActiveRoomTurns = runtime.activeRoomTurns.filter(
    (t) => t.projectId === project,
  );
  const activeAgents = state.agents.filter((a) => a.active);
  const mentionMatch = roomInput.match(/(?:^|\s)@([a-z0-9_-]*)$/i);
  const mentionPrefix = mentionMatch ? mentionMatch[1].toLowerCase() : null;
  const mentionSuggestions =
    mentionPrefix !== null
      ? [
          { id: "all", handle: "all", name: "All active agents", role: "broadcast", accountId: "" },
          ...activeAgents.map((a) => ({
            id: a.id,
            handle: a.handle,
            name: a.name,
            role: a.role,
            accountId: a.accountId,
          })),
        ].filter((item) => item.handle.startsWith(mentionPrefix))
      : [];

  const refreshRoom = async (targetProject = project) => {
    const res = await fetchRoomMessages(targetProject);
    if (res) {
      setRoomMessages(res.messages);
    }
  };

  useEffect(() => {
    if (page !== "Team room") return;
    let active = true;
    setRoomLoading((prev) => (roomMessages.length === 0 ? true : prev));
    void fetchRoomMessages(project).then((res) => {
      if (!active) return;
      setRoomLoading(false);
      if (res) setRoomMessages(res.messages);
    });
    return () => {
      active = false;
    };
  }, [page, project, version, runtime.activeRoomTurns.length, fetchRoomMessages]);

  useEffect(() => {
    if (page !== "Team room" || !roomFeedRef.current) return;
    roomFeedRef.current.scrollTop = roomFeedRef.current.scrollHeight;
  }, [page, roomMessages.length]);

  function insertMention(handle: string) {
    setRoomInput((prev) => {
      const m = prev.match(/(?:^|\s)@([a-z0-9_-]*)$/i);
      if (m) {
        const leadingSpace = prev.slice(0, prev.length - m[0].length + (m[0].startsWith(" ") || m[0].startsWith("\n") ? 1 : 0));
        return `${leadingSpace}@${handle} `;
      }
      if (!prev.trim()) return `@${handle} `;
      return `${prev.replace(/\s+$/, "")} @${handle} `;
    });
    roomComposerRef.current?.focus();
  }

  async function sendRoomMessage(overrideText?: string, overrideAuto?: boolean) {
    const text = (overrideText ?? roomInput).trim();
    if (!text || roomSending) return;
    setRoomSending(true);
    const res = await postRoomMessage(project, text, overrideAuto ?? roomAutoDelegate);
    setRoomSending(false);
    if (res) {
      if (!overrideText) setRoomInput("");
      await refreshRoom(project);
    }
  }

  function renderRoomText(text: string) {
    return text.split("\n").map((line, lineIdx) => {
      const parts = line.split(/(@[a-z0-9][a-z0-9_-]{0,23}\b)/gi);
      return (
        <div key={lineIdx} className="room-msg-line">
          {parts.length === 1 && line === "" ? "\u00A0" : null}
          {parts.map((part, partIdx) =>
            part.startsWith("@") ? (
              <span className="room-mention-chip" key={partIdx}>
                {part}
              </span>
            ) : (
              <span key={partIdx}>{part}</span>
            ),
          )}
        </div>
      );
    });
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
  async function moveTask(task: Task, to: Status) {
    if (to === task.status) return;
    const res = await execute({ type: "task.move", taskId: task.id, status: to });
    if (!res.ok) {
      setToast(res.message);
      return;
    }
    setToast(
      `${task.id} moved to ${to}. Saved locally; no provider process was started.`,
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
    const target = state.projects.find((item) => item.id === next);
    if (target?.repos[0]) setNewRepo(target.repos[0]);
  }
  async function createProject(e: FormEvent) {
    e.preventDefault();
    if (!newProjectName.trim() || !newProjectDesc.trim() || saving) return;
    const repos = newProjectRepos
      .map((r) => ({
        name: r.name.trim(),
        path: r.path.trim() || null,
        checkCommand: r.checkCommand.trim() || null,
      }))
      .filter((r) => r.name);
    if (!repos.length) return;
    const beforeIds = new Set(state.projects.map((item) => item.id));
    const res = await execute({
      type: "project.create",
      name: newProjectName.trim(),
      description: newProjectDesc.trim(),
      color: newProjectColor,
      workflowMode: newProjectMode,
      repositories: repos,
    });
    if (!res.ok) return;
    const created = res.envelope.state.projects.find((item) => !beforeIds.has(item.id));
    setDialog(null);
    setNewProjectName("");
    setNewProjectDesc("");
    setNewProjectMode("Plan & approve");
    setNewProjectRepos([{ name: "app", path: "", checkCommand: "" }]);
    if (created) switchProject(created.id);
    setToast("Project created and saved to SQLite.");
  }
  async function createTask(e: FormEvent) {
    e.preventDefault();
    if (!newTitle.trim() || saving) return;
    const beforeIds = new Set(state.tasks.map((t) => t.id));
    const res = await execute({
      type: "task.create",
      project: activeProjectId,
      title: newTitle.trim(),
      repo: effectiveNewRepo,
      account: newAccount,
    });
    if (!res.ok) return;
    const created = res.envelope.state.tasks.find((t) => !beforeIds.has(t.id));
    setDialog(null);
    setNewTitle("");
    if (created) openTask(created.id);
    setToast("Task added to backlog and saved locally.");
  }
  function generatePlan(e: FormEvent) {
    e.preventDefault();
    if (!goal.trim() || !effectivePlannerAccount) return;
    setDrafts([
      {
        title: goal.trim(),
        repo: p.repos[0],
        account: effectivePlannerAccount,
        depends: false,
      },
      {
        title: "Implement the supporting API contract",
        repo: p.repos[1] ?? p.repos[0],
        account: defaultSecondaryAccount,
        depends: false,
      },
      {
        title: "Add integration and edge-case coverage",
        repo: p.repos[1] ?? p.repos[0],
        account: effectivePlannerAccount,
        depends: true,
      },
      {
        title: "Review changes and document the handoff",
        repo: p.repos[0],
        account: defaultSecondaryAccount,
        depends: true,
      },
    ]);
    setDialog("review-plan");
  }
  async function approvePlan() {
    if (saving || !drafts.length || drafts.some((d) => !d.title.trim())) return;
    const cleanDrafts = drafts.map((d) => ({ ...d, title: d.title.trim() }));
    const res = await execute({
      type: "plan.approve",
      project: activeProjectId,
      goal: goal.trim(),
      mode,
      drafts: cleanDrafts,
    });
    if (!res.ok) return;
    setDialog(null);
    setToast(
      `${cleanDrafts.length} tasks added to Backlog. Nothing has been dispatched.`,
    );
  }
  function openHandoff(task: Task) {
    const rev = state.contextRevisions[task.project] ?? 1;
    const proj = state.projects.find((item) => item.id === task.project) ?? p;
    const nextAcc =
      state.accounts.find((a) => a.id !== task.account)?.id ?? defaultPrimaryAccount;
    setHandoffAccount(nextAcc);
    setHandoffText(
      `Goal: ${task.title}\n\nProject: ${proj.name}\nRepository: ${task.repo}\nContext revision: ${rev}\n\nProgress: ${task.messages.length ? "See the source conversation for the latest reported progress." : "No work has been reported yet."}\nChecks recorded: ${task.checks}\n\nRemaining: complete the acceptance criteria and record evidence. Changes in the source worktree are not assumed merged.`,
    );
    setDialog("handoff");
  }
  async function confirmHandoff() {
    if (!current || saving || !handoffText.trim()) return;
    const res = await execute({
      type: "handoff.approve",
      taskId: current.id,
      account: handoffAccount,
      text: handoffText.trim(),
    });
    if (!res.ok) return;
    setDialog(null);
    setTab("Conversation");
    setToast(
      "Handoff context approved and saved. Runtime not connected; no provider session created.",
    );
  }
  async function sendMessage(text: string): Promise<boolean> {
    if (!current || !text.trim() || saving) return false;
    if (!current.account) {
      setToast("Assign an account in Overview before queuing an instruction.");
      return false;
    }
    if (current.blocked) {
      setToast(
        "This task is blocked. Review a handoff or resolve the blocker first.",
      );
      return false;
    }
    const res = await execute({
      type: "instruction.queue",
      taskId: current.id,
      text: text.trim(),
    });
    if (!res.ok) {
      setToast(res.message);
      return false;
    }
    setToast("Instruction queued locally (runtime not connected).");
    return true;
  }
  async function cancelQueuedInstruction(instructionId: string) {
    if (saving) return;
    const res = await execute({
      type: "instruction.cancel",
      instructionId,
    });
    if (!res.ok) {
      setToast(res.message);
      return;
    }
    setToast("Queued instruction cancelled.");
  }
  async function openContextPacket(contextId: string) {
    setPacketLoading(true);
    setContextPacket(null);
    setDialog("context-packet");
    const packet = await fetchContextPacket(contextId);
    setPacketLoading(false);
    if (packet) {
      setContextPacket(packet);
    } else {
      setDialog(null);
    }
  }
  const navIcon: Record<Page, ReactNode> = {
    Board: <LayoutGrid size={16} />,
    "Team room": <Users size={16} />,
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
            aria-label="Add project"
            className="icon-button"
            onClick={() => setDialog("new-project")}
          >
            <Plus size={13} />
          </button>
        </div>
        <div className="project-nav">
          {state.projects.map((item) => (
            <button
              key={item.id}
              className={`project-link ${activeProjectId === item.id ? "selected" : ""}`}
              onClick={() => switchProject(item.id)}
              title={item.name}
            >
              <span className={`project-symbol ${item.color}`}>
                {item.short}
              </span>
              <span>{item.name}</span>
              {activeProjectId === item.id && <ChevronDown size={13} />}
            </button>
          ))}
        </div>
        <div className="sidebar-rule" />
        <div className="nav-label">PROJECT</div>
        <nav aria-label="Project navigation">
          {(["Board", "Team room", "Conversations", "Context", "Activity"] as Page[]).map(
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
                {item === "Team room" && projectActiveRoomTurns.length > 0 && (
                  <span className="nav-count">
                    {projectActiveRoomTurns.length}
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
              <span>{item === "Agent presets" ? "Agents" : item}</span>
              {item === "Accounts" && (
                <span className="nav-count">{state.accounts.length}</span>
              )}
              {item === "Agent presets" && (
                <span className="nav-count">{state.agents.length}</span>
              )}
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
              <small>
                {runtime.connected
                  ? `${runtime.mode} · ${runtime.activeRuns.length}/2 running`
                  : "SQLite · standby"}
              </small>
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
            <span
              className={`demo-badge ${connection === "connected" ? "connected" : connection === "offline" ? "offline" : "connecting"}`}
            >
              <span />
              {saving
                ? "Saving…"
                : connection === "connected"
                  ? runtime.connected
                    ? `Local service · ${runtime.activeRuns.length}/2 running`
                    : "Local service · SQLite"
                  : connection === "connecting"
                    ? "Connecting…"
                    : "Offline"}
            </span>
            {connection === "offline" && (
              <button className="button subtle" onClick={reconnect}>
                Reconnect
              </button>
            )}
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
          {(connection === "offline" || error) && (
            <div
              className={`service-banner ${
                statusKind === "unknown"
                  ? "unknown"
                  : statusKind === "conflict"
                    ? "conflict"
                    : connection === "offline"
                      ? "offline"
                      : "error"
              }`}
              role="alert"
            >
              <AlertCircle size={16} />
              <div>
                <strong>
                  {statusKind === "unknown"
                    ? "Save outcome unknown"
                    : statusKind === "conflict"
                      ? "Workspace conflict"
                      : connection === "offline"
                        ? "Local service offline"
                        : "Request could not be saved"}
                </strong>
                <p>
                  {error ||
                    "Connection to the local workspace service was lost. Reconnecting automatically."}
                </p>
              </div>
              <div className="service-banner-actions">
                {connection === "offline" && (
                  <button className="button" onClick={reconnect}>
                    Reconnect
                  </button>
                )}
                {error && (
                  <button className="button subtle" onClick={clearError}>
                    Dismiss
                  </button>
                )}
              </div>
            </div>
          )}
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
                  <div className="title-actions">
                    <button
                      className="button subtle"
                      onClick={openEditProject}
                      title="Configure project repositories, check commands, and workflow mode"
                    >
                      <Settings2 size={14} />
                      Project settings
                    </button>
                    <button
                      className="agent-capacity"
                      onClick={() => setDialog("agents")}
                    >
                      <span className="avatar-stack">
                        {state.accounts.slice(0, 2).map((acc) => (
                          <Avatar key={acc.id} account={acc.id} accountsList={state.accounts} />
                        ))}
                      </span>
                      <span>
                        <strong>
                          {runtime.activeRuns.length}
                          <span>/2</span>
                        </strong>{" "}
                        running
                      </span>
                      <ChevronRight size={14} />
                    </button>
                  </div>
                </div>
              </section>
              {(() => {
                const readyCount = tasks.filter(
                  (t) =>
                    (t.status === "Backlog" || t.status === "Ready") &&
                    !t.blocked &&
                    t.account &&
                    !t.dependencies.some(
                      (depId) => state.tasks.find((item) => item.id === depId)?.status !== "Done",
                    ),
                ).length;
                const waitingDeps = tasks.filter(
                  (t) =>
                    (t.status === "Backlog" || t.status === "Ready") &&
                    t.dependencies.some(
                      (depId) => state.tasks.find((item) => item.id === depId)?.status !== "Done",
                    ),
                ).length;
                return (
                  <section className="orchestrator-bar">
                    <span className="orchestrator-icon">
                      <Workflow size={18} />
                    </span>
                    <div>
                      <strong>
                        {currentWorkflowMode}
                        {isSchedulerActive && (
                          <span className="badge mint" style={{ marginLeft: "8px" }}>
                            Auto active
                          </span>
                        )}
                      </strong>
                      <span>
                        {readyCount} DAG-ready · {waitingDeps} waiting on dependencies ·{" "}
                        {runtime.activeChecks.length} check{runtime.activeChecks.length === 1 ? "" : "s"} running
                      </span>
                    </div>
                    <div className="workflow-controls">
                      <select
                        aria-label="Project workflow mode"
                        className="workflow-select"
                        disabled={saving || workflowBusy}
                        value={currentWorkflowMode}
                        onChange={async (e) => {
                          const nextMode = e.target.value as WorkflowMode;
                          if (nextMode !== "Automatic" && isSchedulerActive) {
                            await pauseWorkflowScheduler(activeProjectId);
                          }
                          const res = await execute({
                            type: "workflow.mode.set",
                            projectId: activeProjectId,
                            mode: nextMode,
                          });
                          if (res.ok) setToast(`${p.name} workflow set to ${nextMode}.`);
                        }}
                      >
                        {workflowModes.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                      {currentWorkflowMode === "Plan & approve" && (
                        <button
                          className="button primary"
                          disabled={workflowBusy || saving}
                          onClick={async () => {
                            setWorkflowBusy(true);
                            const result = await runWorkflowStep(activeProjectId);
                            setWorkflowBusy(false);
                            if (result) {
                              setToast(
                                `Workflow step: ${result.dispatchedRuns.length} dispatched, ${result.promotedTaskIds.length} promoted, ${result.skipped.length} skipped.`,
                              );
                            }
                          }}
                        >
                          <Play size={14} />
                          {workflowBusy ? "Dispatching…" : "Run ready batch"}
                        </button>
                      )}
                      {currentWorkflowMode === "Automatic" && (
                        <button
                          className={`button ${isSchedulerActive ? "subtle" : "primary"}`}
                          disabled={workflowBusy || saving}
                          onClick={async () => {
                            setWorkflowBusy(true);
                            if (isSchedulerActive) {
                              const ok = await pauseWorkflowScheduler(activeProjectId);
                              setWorkflowBusy(false);
                              if (ok) setToast(`Automatic scheduler paused for ${p.name}.`);
                            } else {
                              const result = await startWorkflowScheduler(activeProjectId);
                              setWorkflowBusy(false);
                              if (result) {
                                setToast(
                                  `Automatic scheduler started: ${result.dispatchedRuns.length} dispatched, ${result.skipped.length} waiting.`,
                                );
                              }
                            }
                          }}
                        >
                          {isSchedulerActive ? <Pause size={14} /> : <Play size={14} />}
                          {isSchedulerActive ? "Pause scheduler" : "Start scheduler"}
                        </button>
                      )}
                      <button
                        className="button orchestrator-button"
                        onClick={() => {
                          setGoal("");
                          setMode(currentWorkflowMode);
                          setDialog("plan");
                        }}
                      >
                        <Sparkles size={14} />
                        Plan work
                      </button>
                    </div>
                  </section>
                );
              })()}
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
                      {state.accounts.map((a) => (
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
                          if (task) void moveTask(task, column);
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
                              accountsList={state.accounts}
                              isRunning={runtime.activeRuns.some((r) => r.taskId === task.id)}
                              unresolvedDependencies={task.dependencies.filter(
                                (dep) =>
                                  state.tasks.find((t) => t.id === dep)
                                    ?.status !== "Done",
                              )}
                              selected={selected === task.id}
                              onOpen={() => openTask(task.id)}
                              onDrag={(value) => setDragged(value)}
                              onMove={(to) => void moveTask(task, to)}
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
                      Revision {projectRevision}
                    </span>
                  </h2>
                  <p>
                    Context revisions are tracked per project and attached as
                    immutable packets to queued instructions.
                  </p>
                </div>
                <button
                  className="button"
                  disabled={saving}
                  onClick={async () => {
                    const res = await execute({
                      type: "context.publish",
                      project: activeProjectId,
                    });
                    if (res.ok) {
                      setToast(
                        `Published ${p.name} context revision ${res.envelope.state.contextRevisions[activeProjectId]}. Existing packets stay unchanged.`,
                      );
                    }
                  }}
                >
                  Publish revision
                </button>
              </div>
              {indexLoading ? (
                <div className="notice">
                  <LoaderCircle size={17} />
                  <p>Indexing linked repositories…</p>
                </div>
              ) : projectIndex?.sourceStatus === "indexed-repository" ? (
                <div className="notice">
                  <FolderGit2 size={17} />
                  <p>
                    Indexed from local repositories ({projectIndex.repositories.length} linked).
                    Sensitive files and symlinks are excluded automatically.
                  </p>
                </div>
              ) : (
                <div className="notice">
                  <BookOpen size={17} />
                  <p>
                    Sample fixture — repository indexing not connected. Context
                    sources below are static project fixtures, not files read from
                    your local checkouts.
                  </p>
                </div>
              )}
              {projectIndex?.sourceStatus === "indexed-repository" && (
                <div className="indexed-repo-list">
                  {projectIndex.repositories.map((repo) => (
                    <section className="knowledge-card" key={repo.repo}>
                      <span className="knowledge-icon">
                        <FolderGit2 />
                      </span>
                      <span className="meta-tag">
                        {repo.branch} · {repo.headSha ?? "unborn"}
                      </span>
                      <h3>{repo.repo}</h3>
                      <p>
                        {repo.files.length} indexed files
                        {repo.skippedSensitiveCount > 0
                          ? ` · ${repo.skippedSensitiveCount} sensitive/symlink skipped`
                          : ""}
                      </p>
                      <p className="muted" style={{ fontSize: "11px" }}>
                        {repo.repoPath}
                      </p>
                    </section>
                  ))}
                </div>
              )}
              <div className="knowledge-grid">
                {[
                  {
                    icon: <FileText />,
                    title: "Project brief",
                    tag: projectIndex?.sourceStatus === "indexed-repository" ? "Project config" : "Sample fixture",
                    body:
                      activeProjectId === "commerce"
                        ? "Build a reliable commerce experience. Keep checkout fast, accessible, and consistent across the storefront and API."
                        : p.description,
                  },
                  {
                    icon: <FolderGit2 />,
                    title: "Repository map",
                    tag: projectIndex?.sourceStatus === "indexed-repository"
                      ? `${p.repos.length} ${p.repos.length === 1 ? "repo" : "repos"}`
                      : `${p.repos.length} fixture ${p.repos.length === 1 ? "repo" : "repos"}`,
                    body: p.repos.join(" · "),
                  },
                  {
                    icon: <ShieldCheck />,
                    title: "Working rules",
                    tag: "Sample fixture",
                    body: "Keep changes in the assigned worktree. Never access credential files. Record test evidence and request approval for external actions.",
                  },
                  {
                    icon: <GitBranch />,
                    title: "Architecture decisions",
                    tag: "Sample fixture",
                    body: "The API owns checkout validation. Shared types live in shared-ui. Provider identities remain independent from project context.",
                  },
                  {
                    icon: <Workflow />,
                    title: "Work memory",
                    tag: "Derived from board",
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
              <div className="accounts-header-row">
                <PageHeading
                  eyebrow="ANTIGRAVITY ACCOUNTS & TOKEN MONITOR"
                  title="Two accounts. Isolated profiles."
                  description="Launch official login per profile, confirm identity before dispatch, and monitor token usage and rate limits without auto-rotation."
                />
                <button
                  className="button primary"
                  disabled={saving}
                  onClick={() => setDialog("new-account")}
                >
                  <Plus size={14} />
                  Add account
                </button>
              </div>
              <div className="notice">
                <ShieldCheck size={17} />
                <p>
                  {runtime.agyAvailable
                    ? `Official agy ${runtime.agyVersion ?? "CLI"} detected. Profiles isolate HOME/GEMINI_HOME/XDG directories (0700); macOS Keychain isolation still requires user confirmation after login.`
                    : runtime.reason}
                </p>
              </div>
              <div className="account-grid">
                {state.accounts.map((a) => {
                  const usage = runtime.usageByAccount[a.id];
                  const runningSlot = runtime.activeRuns.find((r) => r.accountId === a.id);
                  const usedTokens = usage?.totalTokens ?? 0;
                  const pct =
                    a.tokenBudget && a.tokenBudget > 0
                      ? Math.min(100, Math.round((usedTokens / a.tokenBudget) * 100))
                      : null;
                  return (
                    <section className="account-card" key={a.id}>
                      <div className="account-card-top">
                        <Avatar account={a.id} accountsList={state.accounts} />
                        <div className="account-badges">
                          {runtime.activeLogin?.accountId === a.id && (
                            <span className="badge mint">Signing in…</span>
                          )}
                          <span
                            className={`badge ${
                              a.authState === "user-confirmed"
                                ? "mint"
                                : a.authState === "collision-detected"
                                  ? "amber"
                                  : "neutral"
                            }`}
                          >
                            {a.authState === "user-confirmed"
                              ? "Login confirmed"
                              : a.authState === "collision-detected"
                                ? "Collision reported"
                                : "Auth unverified"}
                          </span>
                          <span
                            className={`badge ${
                              a.quotaStatus === "limited" || a.quotaStatus === "warning"
                                ? "amber"
                                : a.quotaStatus === "ok"
                                  ? "mint"
                                  : "neutral"
                            }`}
                          >
                            {a.quotaStatus === "limited"
                              ? "Rate limited"
                              : a.quotaStatus === "warning"
                                ? "Near budget"
                                : a.quotaStatus === "ok"
                                  ? "Quota OK"
                                  : "Quota unknown"}
                          </span>
                        </div>
                      </div>
                      <h2>{a.name}</h2>
                      <p>
                        {a.email && a.email !== a.profileId ? `${a.email} · ` : ""}
                        <code>{a.profileId}</code>
                      </p>
                      <div className="provider-line">
                        <GeminiMark />
                        Google Antigravity
                        <span>{runningSlot ? `Running ${runningSlot.taskId}` : "Idle"}</span>
                      </div>
                      <dl>
                        <div>
                          <dt>Auth gate</dt>
                          <dd>
                            {a.authState === "user-confirmed"
                              ? `Confirmed${a.agyVersion ? ` (${a.agyVersion})` : ""}`
                              : a.authState === "collision-detected"
                                ? "Blocked · collision"
                                : "Unverified"}
                          </dd>
                        </div>
                        <div>
                          <dt>Current slot</dt>
                          <dd>
                            {runningSlot
                              ? `${runningSlot.taskId} (${runningSlot.repo})`
                              : active.find((t) => t.account === a.id)?.id ?? "Idle"}
                          </dd>
                        </div>
                        <div>
                          <dt>Observed tokens</dt>
                          <dd>
                            {usage && usage.totalTokens > 0
                              ? `${usage.totalTokens.toLocaleString()} (${usage.inputTokens.toLocaleString()} in / ${usage.outputTokens.toLocaleString()} out)`
                              : "0 recorded"}
                          </dd>
                        </div>
                        <div>
                          <dt>Turns / limits</dt>
                          <dd>
                            {usage
                              ? `${usage.turnsCompleted} ok · ${usage.turnsFailed} err · ${usage.rateLimitHits} 429`
                              : "0 ok · 0 err · 0 429"}
                            {usage?.lastModel ? ` · ${usage.lastModel}` : ""}
                          </dd>
                        </div>
                      </dl>
                      {pct !== null && (
                        <div className="token-budget-bar">
                          <div className="token-budget-meta">
                            <span>Soft token budget</span>
                            <span>
                              {usedTokens.toLocaleString()} / {a.tokenBudget!.toLocaleString()} ({pct}%)
                            </span>
                          </div>
                          <div className="token-progress-track">
                            <div
                              className={`token-progress-fill ${pct >= 80 ? "warn" : ""}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      )}
                      {a.quotaNote && (
                        <p className="muted" style={{ fontSize: "11px" }}>
                          {a.quotaNote}
                          {a.quotaResetAt ? ` · Reset: ${a.quotaResetAt}` : ""}
                        </p>
                      )}
                      <div className="account-actions">
                        {a.authState !== "user-confirmed" ? (
                          <>
                            <button
                              className="button primary"
                              onClick={() => openGoogleLogin(a.id)}
                            >
                              <ExternalLink size={14} />
                              Sign in with Google
                            </button>
                            <button
                              className="button"
                              disabled={saving}
                              onClick={async () => {
                                const res = await execute({
                                  type: "account.auth.set",
                                  accountId: a.id,
                                  authState: "user-confirmed",
                                  agyVersion: runtime.agyVersion ?? undefined,
                                });
                                if (res.ok) {
                                  setToast(`${a.name} marked user-confirmed for runtime dispatch.`);
                                }
                              }}
                            >
                              <Check size={14} />
                              Confirm login
                            </button>
                            <button
                              className="button subtle"
                              disabled={saving}
                              onClick={() => openEditAccount(a)}
                            >
                              <Settings2 size={14} />
                              Edit
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              className="button"
                              disabled={saving}
                              onClick={() => openEditAccount(a)}
                            >
                              <Settings2 size={14} />
                              Edit account
                            </button>
                            <button
                              className="button subtle"
                              disabled={saving}
                              onClick={() =>
                                void execute({
                                  type: "account.auth.set",
                                  accountId: a.id,
                                  authState: "collision-detected",
                                  note: "Identity collision reported by user",
                                })
                              }
                            >
                              Report collision
                            </button>
                          </>
                        )}
                        {a.quotaStatus === "limited" && (
                          <button
                            className="button"
                            disabled={saving}
                            onClick={() =>
                              void execute({
                                type: "account.quota.clear",
                                accountId: a.id,
                              })
                            }
                          >
                            Clear limit
                          </button>
                        )}
                      </div>
                    </section>
                  );
                })}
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
                    <time title={event.time}>{formatTime(event.time)}</time>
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
                    <Avatar account={t.account} accountsList={state.accounts} />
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
          {page === "Team room" && (
            <div className="team-room-shell">
              <div className="room-main">
                <header className="room-header">
                  <div>
                    <div className="eyebrow">GROUP CHAT ROOM</div>
                    <h1 className="room-title">
                      Team room — {currentProject?.name ?? "Workspace"}
                    </h1>
                    <p className="room-subtitle">
                      {activeAgents.length} active {activeAgents.length === 1 ? "agent" : "agents"} across{" "}
                      {state.accounts.length} Gemini {state.accounts.length === 1 ? "account" : "accounts"}.
                      Greet everyone or @mention specific roles.
                    </p>
                  </div>
                  <div className="room-header-actions">
                    <label className="checkbox-label room-auto-toggle" title="When enabled, @pm tagging developer handles automatically triggers their replies (max depth 1)">
                      <input
                        type="checkbox"
                        checked={roomAutoDelegate}
                        onChange={(e) => setRoomAutoDelegate(e.target.checked)}
                      />
                      Auto-trigger @mentioned devs
                    </label>
                    <button
                      className="button primary"
                      disabled={saving || roomSending}
                      onClick={() => {
                        clearError();
                        setRoomDelegateGoal("");
                        setDialog("room-delegate");
                      }}
                    >
                      <Sparkles size={14} />
                      Ask PM to delegate
                    </button>
                    {projectActiveRoomTurns.length > 0 && (
                      <button
                        className="button danger"
                        disabled={saving}
                        onClick={async () => {
                          await stopRoomTurns(project);
                          await refreshRoom(project);
                        }}
                      >
                        <Square size={13} />
                        Stop
                      </button>
                    )}
                    <button
                      className="button"
                      disabled={saving || roomMessages.length === 0}
                      onClick={async () => {
                        const ok = await clearRoomMessages(project);
                        if (ok) {
                          setRoomMessages([]);
                          setToast("Team room messages cleared.");
                        }
                      }}
                    >
                      <Trash2 size={13} />
                      Clear
                    </button>
                  </div>
                </header>

                <div className="room-feed" ref={roomFeedRef}>
                  {roomLoading && roomMessages.length === 0 && (
                    <div className="large-empty">
                      <LoaderCircle size={24} className="spin" />
                      <p>Loading Team room history…</p>
                    </div>
                  )}
                  {!roomLoading && roomMessages.length === 0 && (
                    <div className="large-empty room-empty">
                      <Users size={30} />
                      <h2>Say hello to your agent team.</h2>
                      <p>
                        Send a greeting without tags (or use <code>@all</code>) so every active
                        agent across your Gemini accounts introduces themselves, or ask{" "}
                        <code>@pm</code> to break down a goal and tag developers.
                      </p>
                      <div className="room-empty-actions">
                        <button
                          className="button primary"
                          disabled={roomSending}
                          onClick={() =>
                            void sendRoomMessage(
                              "Halo semuanya! Silakan perkenalkan peran dan fokus kalian di project ini.",
                              false,
                            )
                          }
                        >
                          <Send size={14} />
                          Say hello to all agents
                        </button>
                        <button
                          className="button"
                          onClick={() => {
                            clearError();
                            setRoomDelegateGoal("");
                            setDialog("room-delegate");
                          }}
                        >
                          <Sparkles size={14} />
                          Ask PM to delegate
                        </button>
                      </div>
                    </div>
                  )}
                  {roomMessages.map((m) => {
                    const senderAcc = m.accountId
                      ? state.accounts.find((a) => a.id === m.accountId)
                      : undefined;
                    const senderAgent = m.agentId
                      ? state.agents.find((a) => a.id === m.agentId)
                      : undefined;
                    const canCreateTasks =
                      m.senderRole === "orchestrator" &&
                      m.delivery === "completed" &&
                      (!m.delegatedTaskIds || m.delegatedTaskIds.length === 0) &&
                      m.mentions.some((h) =>
                        activeAgents.some((a) => a.handle === h && a.role !== "orchestrator"),
                      );
                    return (
                      <article
                        key={m.id}
                        className={`room-msg ${
                          m.senderType === "user"
                            ? "is-user"
                            : m.senderType === "system"
                              ? "is-system"
                              : m.kind === "delegation"
                                ? "is-delegation"
                                : "is-agent"
                        }`}
                      >
                        <div className="room-msg-head">
                          <span
                            className={`avatar small ${
                              m.senderType === "user"
                                ? "mint"
                                : m.senderType === "system"
                                  ? "neutral"
                                  : senderAgent?.color ?? senderAcc?.color ?? "blue"
                            }`}
                          >
                            {m.senderType === "user"
                              ? "Y"
                              : m.senderType === "system"
                                ? "S"
                                : m.senderName.trim()[0]?.toUpperCase() || "A"}
                          </span>
                          <strong>{m.senderName}</strong>
                          {m.senderHandle && (
                            <span className="agent-handle-tag">@{m.senderHandle}</span>
                          )}
                          {m.senderRole && (
                            <span className={`badge ${m.senderRole === "orchestrator" ? "mint" : "neutral"}`}>
                              {m.senderRole === "orchestrator"
                                ? "PM"
                                : m.senderRole}
                            </span>
                          )}
                          {senderAcc && (
                            <span className="badge neutral">{senderAcc.name}</span>
                          )}
                          {m.kind === "delegation" && (
                            <span className="badge mint">Delegation</span>
                          )}
                          {m.delivery === "queued" && (
                            <span className="message-status queued">Queued</span>
                          )}
                          {m.delivery === "running" && (
                            <span className="message-status queued">Responding…</span>
                          )}
                          {m.delivery === "rate-limited" && (
                            <span className="message-status queued">429 Rate limited</span>
                          )}
                          {m.delivery === "failed" && (
                            <span className="message-status cancelled">Failed</span>
                          )}
                          {m.delivery === "cancelled" && (
                            <span className="message-status cancelled">Cancelled</span>
                          )}
                          <time className="room-msg-time" title={m.time}>
                            {formatTime(m.time)}
                          </time>
                        </div>
                        <div className="room-msg-body">{renderRoomText(m.text)}</div>
                        {(m.delegatedTaskIds?.length || canCreateTasks) && (
                          <div className="room-msg-footer">
                            {m.delegatedTaskIds?.map((tid) => (
                              <button
                                key={tid}
                                type="button"
                                className="room-task-chip"
                                onClick={() => {
                                  setPage("Board");
                                  setSelected(tid);
                                  setTab("Overview");
                                }}
                              >
                                {tid}
                              </button>
                            ))}
                            {canCreateTasks && (
                              <button
                                type="button"
                                className="button"
                                disabled={roomCreatingTaskMsgId === m.id}
                                onClick={async () => {
                                  setRoomCreatingTaskMsgId(m.id);
                                  const res = await createTasksFromRoomMessage(project, m.id);
                                  setRoomCreatingTaskMsgId(null);
                                  if (res) {
                                    await refreshRoom(project);
                                    setToast(
                                      `Created ${res.createdTasks.length} Kanban ${
                                        res.createdTasks.length === 1 ? "task" : "tasks"
                                      } from PM delegation.`,
                                    );
                                  }
                                }}
                              >
                                <Plus size={13} />
                                {roomCreatingTaskMsgId === m.id
                                  ? "Creating…"
                                  : "Create Kanban tasks"}
                              </button>
                            )}
                          </div>
                        )}
                      </article>
                    );
                  })}
                  {projectActiveRoomTurns.length > 0 && (
                    <div className="room-live-strip" role="status">
                      <LoaderCircle size={14} className="spin" />
                      <span>
                        Active turns:{" "}
                        {projectActiveRoomTurns
                          .map((t) => `@${t.agentHandle} (${t.state})`)
                          .join(" · ")}
                      </span>
                    </div>
                  )}
                </div>

                <div className="room-composer">
                  <div className="room-mention-chips">
                    <button
                      type="button"
                      className="room-chip-btn"
                      onClick={() => insertMention("all")}
                    >
                      @all
                    </button>
                    {activeAgents.map((ag) => (
                      <button
                        key={ag.id}
                        type="button"
                        className="room-chip-btn"
                        onClick={() => insertMention(ag.handle)}
                      >
                        @{ag.handle}
                      </button>
                    ))}
                  </div>
                  {mentionPrefix !== null && mentionSuggestions.length > 0 && (
                    <div className="room-autocomplete" role="listbox" aria-label="Mention suggestions">
                      {mentionSuggestions.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          className="room-autocomplete-item"
                          onClick={() => insertMention(item.handle)}
                        >
                          <span className="agent-handle-tag">@{item.handle}</span>
                          <strong>{item.name}</strong>
                          <span className="muted">{item.role}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  <textarea
                    ref={roomComposerRef}
                    aria-label="Message Team room"
                    placeholder="Say hello to the team, @pm ask to split tasks, or @backend check API..."
                    value={roomInput}
                    onChange={(e) => setRoomInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Tab" && mentionSuggestions.length > 0) {
                        e.preventDefault();
                        insertMention(mentionSuggestions[0].handle);
                      } else if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                        e.preventDefault();
                        void sendRoomMessage();
                      }
                    }}
                  />
                  <div className="composer-footer">
                    <span>
                      No @tag or @all greets every active agent. Same-account agents run sequentially; different accounts run in parallel.
                    </span>
                    <button
                      type="button"
                      className="send-button"
                      aria-label="Send team room message"
                      disabled={roomSending || !roomInput.trim()}
                      onClick={() => void sendRoomMessage()}
                    >
                      <Send size={15} />
                    </button>
                  </div>
                </div>
              </div>

              <aside className="room-roster" aria-label="Multi-agent roster">
                <div className="room-roster-head">
                  <strong>Active roster</strong>
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => navigate("Agent presets")}
                  >
                    Manage agents
                  </button>
                </div>
                {state.accounts.map((acc) => {
                  const accountAgents = state.agents.filter((a) => a.accountId === acc.id);
                  return (
                    <section className="room-account-group" key={acc.id}>
                      <div className="room-account-title">
                        <Avatar account={acc.id} accountsList={state.accounts} small />
                        <div>
                          <strong>{acc.name}</strong>
                          <span className="muted">{acc.profileId}</span>
                        </div>
                        <span
                          className={`badge ${
                            acc.quotaStatus === "limited"
                              ? "danger"
                              : acc.authState === "user-confirmed"
                                ? "mint"
                                : "neutral"
                          }`}
                        >
                          {acc.quotaStatus === "limited"
                            ? "429 Limited"
                            : acc.authState === "user-confirmed"
                              ? "Verified"
                              : "Unverified"}
                        </span>
                      </div>
                      <div className="room-agent-list">
                        {accountAgents.map((ag) => {
                          const liveTurn = projectActiveRoomTurns.find(
                            (t) => t.agentId === ag.id,
                          );
                          return (
                            <button
                              key={ag.id}
                              type="button"
                              className={`room-agent-item ${ag.active ? "" : "is-paused"}`}
                              onClick={() => insertMention(ag.handle)}
                              title={`Click to tag @${ag.handle}`}
                            >
                              <div className="room-agent-top">
                                <span className="agent-handle-tag">@{ag.handle}</span>
                                <span className="badge neutral">{ag.role}</span>
                                {liveTurn && (
                                  <span className="badge mint">{liveTurn.state}</span>
                                )}
                                {!ag.active && <span className="badge neutral">Paused</span>}
                              </div>
                              <span className="room-agent-name">{ag.name}</span>
                            </button>
                          );
                        })}
                        {accountAgents.length === 0 && (
                          <p className="muted room-empty-acct">No agents assigned.</p>
                        )}
                      </div>
                    </section>
                  );
                })}
              </aside>
            </div>
          )}
          {page === "Agent presets" && (
            <div className="content-page">
              <div className="accounts-header-row">
                <PageHeading
                  eyebrow="MULTI-AGENT TEAM"
                  title="Agents across your Gemini accounts."
                  description="Host multiple specialized agents (@pm, @backend, @frontend, @reviewer) on the same or different Gemini Pro accounts."
                />
                <button
                  className="button primary"
                  disabled={saving}
                  onClick={openAddAgent}
                >
                  <Plus size={14} />
                  Add agent
                </button>
              </div>
              <div className="agent-roster-summary">
                {state.accounts.map((acc) => {
                  const hosted = state.agents.filter((ag) => ag.accountId === acc.id);
                  return (
                    <div className="agent-account-pill" key={acc.id}>
                      <Avatar account={acc.id} accountsList={state.accounts} small />
                      <strong>{acc.name}</strong>
                      <span className="muted">({acc.profileId})</span>
                      <span className="badge neutral">
                        {hosted.length} {hosted.length === 1 ? "agent" : "agents"}
                      </span>
                    </div>
                  );
                })}
              </div>
              <div className="account-grid">
                {state.agents.map((ag) => {
                  const hostAcc = state.accounts.find((a) => a.id === ag.accountId);
                  return (
                    <section className="account-card" key={ag.id}>
                      <div className="account-card-top">
                        <span className={`avatar ${ag.color}`}>
                          {ag.name.trim()[0]?.toUpperCase() || "A"}
                        </span>
                        <div className="account-badges">
                          <span className={`badge ${ag.role === "orchestrator" ? "mint" : "neutral"}`}>
                            {ag.role === "orchestrator"
                              ? "PM / Orchestrator"
                              : ag.role === "developer"
                                ? "Developer"
                                : ag.role === "reviewer"
                                  ? "Reviewer"
                                  : "Custom"}
                          </span>
                          <span className={`badge ${ag.active ? "mint" : "amber"}`}>
                            {ag.active ? "Active" : "Paused"}
                          </span>
                        </div>
                      </div>
                      <h2>{ag.name}</h2>
                      <p>
                        <code className="agent-handle-tag">@{ag.handle}</code> ·{" "}
                        {hostAcc ? `Gemini · ${hostAcc.name} (${hostAcc.profileId})` : ag.accountId}
                      </p>
                      <p className="muted" style={{ fontSize: "12px", marginTop: "8px" }}>
                        {ag.specialty}
                      </p>
                      <div className="account-actions">
                        <button
                          className="button"
                          disabled={saving}
                          onClick={() => openEditAgent(ag)}
                        >
                          <Settings2 size={14} />
                          Edit agent
                        </button>
                        {state.agents.length > 1 && (
                          <button
                            className="button subtle"
                            disabled={saving}
                            onClick={async () => {
                              const res = await execute({
                                type: "agent.delete",
                                agentId: ag.id,
                              });
                              if (res.ok) setToast(`Removed @${ag.handle}.`);
                            }}
                          >
                            <Trash2 size={14} />
                            Remove
                          </button>
                        )}
                      </div>
                    </section>
                  );
                })}
              </div>
              <div className="notice">
                <LockKeyhole size={17} />
                <p>
                  Agents on the same Gemini Pro account share its concurrency queue sequentially, while agents on distinct accounts run in parallel (up to 2 global slots).
                </p>
              </div>
            </div>
          )}
          {page === "Settings" && (
            <div className="content-page settings-page">
              <PageHeading
                eyebrow="WORKSPACE"
                title="A little more your own."
                description="Local workspace preferences stored in workspace.db."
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
                    disabled={saving}
                    onClick={() =>
                      void execute({
                        type: "preferences.update",
                        compact: !state.compact,
                      })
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
                    disabled={saving}
                    onClick={() =>
                      void execute({
                        type: "preferences.update",
                        notifications: !state.notifications,
                      })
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
                    <strong>Workspace service</strong>
                    <p>Local HTTP + SQLite service (workspace.db).</p>
                  </div>
                  <span
                    className={`badge ${connection === "connected" ? "mint" : connection === "offline" ? "amber" : "neutral"}`}
                  >
                    {connection === "connected"
                      ? "Connected · SQLite"
                      : connection === "connecting"
                        ? "Connecting…"
                        : "Offline"}
                  </span>
                </div>
                <div className="settings-row">
                  <div>
                    <strong>Concurrent agent limit</strong>
                    <p>Planner and worker sessions share the same two slots.</p>
                  </div>
                  <span className="badge neutral">2 agents</span>
                </div>
                <div className="settings-row">
                  <div>
                    <strong>Provider runtime</strong>
                    <p>{runtime.reason}</p>
                  </div>
                  <span className={`badge ${runtime.connected ? "mint" : "amber"}`}>
                    {runtime.connected
                      ? `Ready (${runtime.mode})`
                      : runtime.agyAvailable
                        ? "Login unconfirmed"
                        : "Not connected"}
                  </span>
                </div>
              </section>
              <section className="settings-section">
                <h2>Sample data</h2>
                <div className="settings-row">
                  <div>
                    <strong>Reset workspace</strong>
                    <p>
                      Restore the sample board in workspace.db only. CLI
                      profiles and metadata.db are untouched.
                    </p>
                  </div>
                  <button
                    className="button danger"
                    disabled={saving}
                    onClick={() => setDialog("reset")}
                  >
                    Reset sample data
                  </button>
                </div>
              </section>
            </div>
          )}
        </main>
        <footer className="statusbar">
          <span>
            <span
              className={`status-dot ${
                saving
                  ? "saving-dot"
                  : connection === "connected"
                    ? "connected-dot"
                    : connection === "offline"
                      ? "offline-dot"
                      : "neutral-dot"
              }`}
            />
            {saving
              ? "Saving to SQLite…"
              : connection === "connected"
                ? runtime.connected
                  ? `Local service connected · ${runtime.activeRuns.length}/2 running (${runtime.agyVersion ?? "agy"})`
                  : "Local service connected · runtime standby"
                : connection === "connecting"
                  ? "Connecting to local service…"
                  : "Offline · changes disabled"}
          </span>
          <span className="footer-context">
            <BookOpen size={12} />
            {p.name} rev. {projectRevision}
            <span className="footer-divider" />
            Stored in SQLite (workspace.db)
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
              {currentProject.short}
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
                      disabled={
                        saving ||
                        current.status === "In progress" ||
                        current.status === "Done" ||
                        current.messages.length > 0
                      }
                      title={
                        current.status === "In progress" ||
                        current.messages.length > 0
                          ? "Use Hand off task to change the account of an active task or conversation."
                          : undefined
                      }
                      onChange={(e) =>
                        void execute({
                          type: "task.update",
                          taskId: current.id,
                          patch: {
                            account: (e.target.value ||
                              null) as AccountId | null,
                          },
                        })
                      }
                    >
                      <option value="">Unassigned</option>
                      {state.accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          Gemini · {a.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Agent
                    <select
                      value={current.agentId ?? ""}
                      disabled={
                        saving ||
                        current.status === "In progress" ||
                        current.status === "Done" ||
                        current.messages.length > 0
                      }
                      onChange={(e) =>
                        void execute({
                          type: "task.update",
                          taskId: current.id,
                          patch: {
                            agentId: e.target.value || null,
                          },
                        })
                      }
                    >
                      <option value="">Any / Account default</option>
                      {state.agents.map((ag) => (
                        <option key={ag.id} value={ag.id}>
                          @{ag.handle} · {ag.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Priority
                    <select
                      value={current.priority}
                      disabled={saving}
                      onChange={(e) =>
                        void execute({
                          type: "task.update",
                          taskId: current.id,
                          patch: {
                            priority: e.target.value as Task["priority"],
                          },
                        })
                      }
                    >
                      {["High", "Medium", "Low"].map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </select>
                  </label>
                </div>
                {(current.status === "In progress" ||
                  current.messages.length > 0) &&
                  current.status !== "Done" && (
                    <p className="muted" style={{ marginTop: "-8px", marginBottom: "14px", fontSize: "11px" }}>
                      Account changes on active conversations require an explicit handoff.
                    </p>
                  )}
                <div className="brief-heading">
                  <h3>Description</h3>
                  <button
                    className="text-button"
                    onClick={() => {
                      setEditDescription(current.description);
                      setEditCriteria(current.acceptance.join("\n"));
                      setEditDependencies([...current.dependencies]);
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
                      disabled={saving}
                      onClick={() => void moveTask(current, "Ready")}
                    >
                      <Check size={14} />
                      Mark ready
                    </button>
                  )}
                  {current.status === "Ready" && (
                    <button
                      className="button primary"
                      disabled={saving}
                      onClick={() => void moveTask(current, "In progress")}
                    >
                      <Play size={14} />
                      Start task
                    </button>
                  )}
                  {current.status === "In progress" && (
                    <>
                      <button
                        className="button"
                        disabled={saving}
                        onClick={() => void moveTask(current, "Ready")}
                      >
                        <Pause size={14} />
                        Pause task
                      </button>
                      <button
                        className="button"
                        disabled={saving}
                        onClick={() => void moveTask(current, "Review")}
                      >
                        Prepare review
                      </button>
                    </>
                  )}
                  {current.status === "Review" && (
                    <button
                      className="button primary"
                      disabled={saving}
                      onClick={() => void moveTask(current, "Done")}
                    >
                      <CheckCheck size={15} />
                      Accept result
                    </button>
                  )}
                  {current.status === "Done" && (
                    <button
                      className="button"
                      disabled={saving}
                      onClick={() => void moveTask(current, "Backlog")}
                    >
                      Reopen to backlog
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
                    disabled={saving}
                    onClick={() =>
                      void execute({
                        type: "task.blocker",
                        taskId: current.id,
                        blocked: !current.blocked,
                      })
                    }
                  >
                    {" "}
                    {current.blocked
                      ? "Clear demo blocker"
                      : "Simulate account limit"}
                  </button>
                </details>
                {(() => {
                  const linkedRepo = currentProject.repositories.find(
                    (r) => r.name === current.repo,
                  );
                  if (!linkedRepo?.path && !current.worktree) return null;
                  return (
                    <div className="worktree-box">
                      <div className="worktree-header">
                        <GitBranch size={15} />
                        <strong>Isolated Git worktree</strong>
                      </div>
                      {current.worktree ? (
                        <>
                          <p className="muted" style={{ fontSize: "11px" }}>
                            {current.worktree.branch} · {current.worktree.path}
                          </p>
                          <div className="worktree-actions">
                            <button
                              className="button subtle"
                              disabled={saving}
                              onClick={async () => {
                                const res = await execute({
                                  type: "task.worktree.remove",
                                  taskId: current.id,
                                });
                                if (res.ok) setToast("Task worktree removed.");
                              }}
                            >
                              Remove worktree
                            </button>
                          </div>
                        </>
                      ) : (
                        <div className="worktree-actions">
                          <button
                            className="button subtle"
                            disabled={saving}
                            onClick={async () => {
                              const res = await execute({
                                type: "task.worktree.create",
                                taskId: current.id,
                              });
                              if (res.ok) setToast("Isolated Git worktree created.");
                            }}
                          >
                            <GitBranch size={14} />
                            Create worktree
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </>
            )}
            {tab === "Conversation" && (
              <Conversation
                key={current.id}
                task={current}
                accountsList={state.accounts}
                activeRun={runtime.activeRuns.find((r) => r.taskId === current.id) ?? null}
                runtimeConnected={runtime.connected}
                revision={taskProjectRevision}
                saving={saving}
                draft={composerDrafts[current.id] ?? ""}
                onDraftChange={(value) =>
                  setComposerDrafts((prev) => ({ ...prev, [current.id]: value }))
                }
                onSend={sendMessage}
                onRun={async (instructionId) => {
                  const run = await dispatchInstruction({
                    dispatchId: instructionId,
                    taskId: current.id,
                  });
                  if (run) setToast(`Started ${current.id} on ${run.profileId}.`);
                }}
                onStop={async (runId) => {
                  if (await stopRun(runId)) setToast(`Stop signal sent for ${current.id}.`);
                }}
                onCancel={(instructionId) => void cancelQueuedInstruction(instructionId)}
                onInspect={() => setTab("Context")}
                onInspectPacket={(contextId) => void openContextPacket(contextId)}
                onHandoff={() => openHandoff(current)}
              />
            )}
            {tab === "Changes" && (
              <>
                {changesLoading ? (
                  <div className="notice">
                    <LoaderCircle size={17} />
                    <p>Inspecting isolated worktree changes…</p>
                  </div>
                ) : taskChanges?.mode === "git-worktree" ? (
                  <>
                    <div className="unmerged">
                      <GitBranch size={15} />
                      {taskChanges.branch} · Not merged · isolated worktree
                      {taskChanges.commitsAhead > 0
                        ? ` · ${taskChanges.commitsAhead} commit${taskChanges.commitsAhead === 1 ? "" : "s"} ahead`
                        : ""}
                    </div>
                    <h3>Changed files ({taskChanges.files.length})</h3>
                    {taskChanges.files.length === 0 ? (
                      <p className="muted">
                        Working tree is clean.
                      </p>
                    ) : (
                      taskChanges.files.map((file) => (
                        <div className="file-row" key={file.path}>
                          <FileCode2 size={15} />
                          <code>{file.path}</code>
                          <span className="badge neutral">{file.status}</span>
                          {file.excluded ? (
                            <span className="badge amber">Excluded (sensitive)</span>
                          ) : (
                            <span className="muted" style={{ marginLeft: "auto", fontSize: "11px" }}>
                              +{file.additions} / -{file.deletions}
                            </span>
                          )}
                        </div>
                      ))
                    )}
                    {taskChanges.diffPreview && (
                      <>
                        <h3>
                          Diff preview{taskChanges.truncated ? " (truncated)" : ""}
                        </h3>
                        <pre className="diff-preview">{taskChanges.diffPreview}</pre>
                      </>
                    )}
                  </>
                ) : (
                  <>
                    <div className="notice">
                      <FileCode2 size={17} />
                      <p>
                        {taskChanges?.repoPath
                          ? "No isolated worktree created yet for this task. Create a worktree in Overview to inspect real Git changes."
                          : "This sample project has no linked local repository. File references and check results below are sample data."}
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
                      <span className="badge neutral">Sample</span>
                    </div>
                    <div className="unmerged">
                      <GitBranch size={15} />
                      Not merged · isolated worktree
                    </div>
                  </>
                )}
                <h3>Recorded checks ({current.checks} passed)</h3>
                {(() => {
                  const linkedRepo = currentProject.repositories.find((r) => r.name === current.repo);
                  const activeCheck = runtime.activeChecks.find((c) => c.taskId === current.id);
                  const hasCwd = Boolean(current.worktree?.path || linkedRepo?.path);
                  return (
                    <>
                      {hasCwd ? (
                        <form
                          className="check-runner-box"
                          onSubmit={async (e) => {
                            e.preventDefault();
                            if (checkBusy || activeCheck) return;
                            const cmd = checkCommandDraft.trim() || linkedRepo?.checkCommand?.trim() || "";
                            if (!cmd) {
                              setToast("Enter a check command (e.g. npm test).");
                              return;
                            }
                            setCheckBusy(true);
                            const started = await runTaskCheck(current.id, cmd);
                            setCheckBusy(false);
                            if (started) {
                              setToast(`Check started for ${current.id}: ${started.command}`);
                              const refreshed = await fetchTaskChecks(current.id);
                              setTaskChecks(refreshed);
                            }
                          }}
                        >
                          <div className="check-runner-row">
                            <input
                              aria-label="Check command"
                              placeholder={linkedRepo?.checkCommand || "e.g. npm test"}
                              value={checkCommandDraft}
                              onChange={(e) => setCheckCommandDraft(e.target.value)}
                              maxLength={500}
                            />
                            {activeCheck ? (
                              <button
                                type="button"
                                className="button danger"
                                onClick={async () => {
                                  if (await stopTaskCheck(activeCheck.checkId)) {
                                    setToast(`Stop signal sent to check for ${current.id}.`);
                                  }
                                }}
                              >
                                <Square size={13} />
                                Stop check
                              </button>
                            ) : (
                              <button
                                type="submit"
                                className="button primary"
                                disabled={checkBusy || (!checkCommandDraft.trim() && !linkedRepo?.checkCommand?.trim())}
                              >
                                <Play size={13} />
                                {checkBusy ? "Starting…" : "Run check"}
                              </button>
                            )}
                          </div>
                          <div className="check-preset-row">
                            {["npm test", "npm run check", "npm run build"].map((preset) => (
                              <button
                                key={preset}
                                type="button"
                                className="text-button"
                                onClick={() => setCheckCommandDraft(preset)}
                              >
                                {preset}
                              </button>
                            ))}
                            <span className="muted" style={{ marginLeft: "auto", fontSize: "11px" }}>
                              Runs in {current.worktree ? current.worktree.branch : "linked repo"}
                            </span>
                          </div>
                        </form>
                      ) : (
                        <div className="notice">
                          <Terminal size={17} />
                          <p>
                            Link a local Git repository in{" "}
                            <button type="button" className="text-button" onClick={openEditProject}>
                              Project settings
                            </button>{" "}
                            to execute and record real test checks.
                          </p>
                        </div>
                      )}
                      {checksLoading && taskChecks.length === 0 ? (
                        <div className="notice">
                          <LoaderCircle size={17} className="spin" />
                          <p>Loading recorded check runs…</p>
                        </div>
                      ) : taskChecks.length > 0 ? (
                        <div className="check-run-list">
                          {taskChecks.map((check) => (
                            <div className="check-run-card" key={check.id}>
                              <div className="check-run-head">
                                <span
                                  className={`badge ${
                                    check.status === "passed"
                                      ? "mint"
                                      : check.status === "running"
                                        ? "neutral"
                                        : "amber"
                                  }`}
                                >
                                  {check.status}
                                </span>
                                <code>{check.command}</code>
                                <span className="muted" style={{ marginLeft: "auto", fontSize: "11px" }}>
                                  {check.durationMs !== null ? `${check.durationMs}ms · ` : ""}
                                  {formatTime(check.startedAt)}
                                </span>
                              </div>
                              {check.outputPreview && (
                                <details className="check-output-details" open={check.status === "failed" || check.status === "timed-out"}>
                                  <summary>
                                    Output preview{check.truncated ? " (truncated)" : ""}
                                    {check.exitCode !== null ? ` · exit ${check.exitCode}` : ""}
                                  </summary>
                                  <pre className="diff-preview check-output-pre">{check.outputPreview}</pre>
                                </details>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : current.checks > 0 ? (
                        <div className="check-result">
                          <CircleCheck size={19} />
                          <div>
                            <strong>{current.checks} checks in the demo snapshot</strong>
                            <p>Sample evidence only. Run a real check command above to record live verification.</p>
                          </div>
                        </div>
                      ) : (
                        <div className="empty-evidence">
                          <CircleDashed size={22} />
                          <strong>No checks recorded</strong>
                          <p>An agent’s message is not evidence that checks passed.</p>
                        </div>
                      )}
                    </>
                  );
                })()}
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
                    <p>
                      {projectIndex?.sourceStatus === "indexed-repository"
                        ? `Indexed from ${currentProject.name} local repositories.`
                        : `Sample fixture manifest for ${currentProject.name} (repository indexing not connected).`}
                    </p>
                  </div>
                </div>
                {current.contextRevision !== taskProjectRevision && (
                  <div className="notice amber-notice">
                    <AlertCircle size={17} />
                    <p>
                      Revision {taskProjectRevision} is available for{" "}
                      {currentProject.name}. It will be attached to the next
                      queued instruction; existing packets remain immutable.
                    </p>
                  </div>
                )}
                <h3>
                  {projectIndex?.sourceStatus === "indexed-repository"
                    ? "Indexed repository sources"
                    : "Included sources (sample fixture)"}
                </h3>
                {projectIndex?.sourceStatus === "indexed-repository"
                  ? projectIndex.repositories.map((repo) => (
                      <div className="context-source" key={repo.repo}>
                        <FolderGit2 size={15} />
                        <div>
                          <strong>
                            {repo.repo} ({repo.branch} · {repo.headSha ?? "unborn"})
                          </strong>
                          <span>
                            {repo.files.length} files indexed ·{" "}
                            {repo.skippedSensitiveCount} sensitive/symlink skipped
                          </span>
                        </div>
                        <Check size={14} />
                      </div>
                    ))
                  : [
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
                              ? "Sample fixture · provenance retained"
                              : "Sample fixture · not repository-indexed"}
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
        description="Update the goal and acceptance criteria for this task. Active work is not silently restarted."
      >
        <form
          className="dialog-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!current || saving) return;
            const res = await execute({
              type: "task.update",
              taskId: current.id,
              patch: {
                description: editDescription.trim(),
                acceptance: editCriteria
                  .split("\n")
                  .map((v) => v.trim())
                  .filter(Boolean),
                ...(current.status !== "Done" ? { dependencies: editDependencies } : {}),
              },
            });
            if (!res.ok) return;
            setDialog(null);
            setToast("Task brief saved to SQLite.");
          }}
        >
          {error && (
            <div className="dialog-alert" role="alert">
              <AlertCircle size={15} />
              <span>{error}</span>
            </div>
          )}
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
          {current && current.status !== "Done" && (
            <div className="dep-picker">
              <span className="dep-picker-label">Dependencies (must be Done before starting)</span>
              <div className="dep-picker-list">
                {state.tasks
                  .filter((item) => item.project === current.project && item.id !== current.id)
                  .map((item) => {
                    const checked = editDependencies.includes(item.id);
                    return (
                      <label className="checkbox-label" key={item.id}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setEditDependencies((prev) =>
                              e.target.checked
                                ? [...prev, item.id]
                                : prev.filter((id) => id !== item.id),
                            )
                          }
                        />
                        <span>
                          <code>{item.id}</code> · {item.title} ({item.status})
                        </span>
                      </label>
                    );
                  })}
                {state.tasks.filter((item) => item.project === current.project && item.id !== current.id).length === 0 && (
                  <p className="muted" style={{ fontSize: "11px" }}>No other tasks in this project yet.</p>
                )}
              </div>
            </div>
          )}
          <div className="dialog-footer">
            <span>Saved to workspace.db</span>
            <button
              className="button primary"
              disabled={saving || !editDescription.trim() || !editCriteria.trim()}
              type="submit"
            >
              {saving ? "Saving…" : "Save brief"}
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
          {error && (
            <div className="dialog-alert" role="alert">
              <AlertCircle size={15} />
              <span>{error}</span>
            </div>
          )}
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
                value={effectiveNewRepo}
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
                {state.accounts.map((a) => (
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
              disabled={saving || !newTitle.trim()}
              type="submit"
            >
              <Plus size={14} />
              {saving ? "Creating…" : "Create task"}
            </button>
          </div>
        </form>
      </Modal>
      <Modal
        open={dialog === "plan"}
        onClose={() => setDialog(null)}
        title="What should your agents work on?"
        description="The draft planner creates an editable backlog proposal. No model request is sent."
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
              <select
                value={mode}
                onChange={(e) =>
                  setMode(
                    e.target.value as
                      | "Plan & approve"
                      | "Manual workflow"
                      | "Automatic",
                  )
                }
              >
                {["Plan & approve", "Manual workflow", "Automatic"].map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </label>
            <label>
              Planner account
              <select
                value={effectivePlannerAccount}
                onChange={(e) => setPlannerAccount(e.target.value as AccountId)}
              >
                {state.accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    Gemini · {a.name}
                  </option>
                ))}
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
              Draft planner · no model call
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
        description="Review the draft before saving it to your SQLite backlog. Approval here never starts an agent."
      >
        {error && (
          <div className="dialog-alert" role="alert">
            <AlertCircle size={15} />
            <span>{error}</span>
          </div>
        )}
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
                    {state.accounts.map((a) => (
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
                account: defaultPrimaryAccount,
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
            disabled={saving || !drafts.length || drafts.some((d) => !d.title.trim())}
            onClick={() => void approvePlan()}
          >
            <Check size={15} />
            {saving ? "Saving…" : `Approve ${drafts.length} tasks`}
          </button>
        </div>
      </Modal>
      <Modal
        wide
        open={dialog === "handoff"}
        onClose={() => setDialog(null)}
        title="New account. Same project understanding."
        description="Review the context packet for an explicit handoff. Native history and credentials are never transferred."
      >
        <div className="dialog-form">
          {error && (
            <div className="dialog-alert" role="alert">
              <AlertCircle size={15} />
              <span>{error}</span>
            </div>
          )}
          {current?.messages.some((m) => m.delivery === "queued") && (
            <div className="dialog-alert" role="alert">
              <AlertCircle size={15} />
              <span>
                This task has queued instructions bound to the current account.
                Cancel queued instructions before approving a handoff.
              </span>
            </div>
          )}
          <label>
            Destination account
            <select
              value={handoffAccount}
              onChange={(e) => setHandoffAccount(e.target.value as AccountId)}
            >
              {state.accounts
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
              {currentProject.name} revision {taskProjectRevision}
            </span>
            <button
              className="button primary"
              onClick={() => void confirmHandoff()}
              disabled={saving || !handoffText.trim()}
            >
              {saving ? "Saving…" : "Approve handoff context"}
            </button>
          </div>
        </div>
      </Modal>
      <Modal
        wide
        open={dialog === "agents"}
        onClose={() => setDialog(null)}
        title="Parallel agent slots & token monitor"
        description="Run up to 2 Antigravity accounts simultaneously (e.g. backend + frontend in isolated worktrees)."
      >
        <div className="agent-list">
          {state.accounts.map((a) => {
            const run = runtime.activeRuns.find((r) => r.accountId === a.id);
            const usage = runtime.usageByAccount[a.id];
            return (
              <div className="agent-row" key={a.id}>
                <Avatar account={a.id} accountsList={state.accounts} />
                <div>
                  <strong>
                    Gemini · {a.name} ({a.profileId})
                  </strong>
                  <span>
                    {run
                      ? `${run.taskId} · ${run.repo} · ${run.lastEvent ?? "Running"}`
                      : a.authState === "user-confirmed"
                        ? `Idle · ${usage?.totalTokens.toLocaleString() ?? 0} tokens used`
                        : "Auth unverified — confirm login in Accounts"}
                  </span>
                </div>
                {run ? (
                  <button
                    className="button subtle"
                    onClick={async () => {
                      if (await stopRun(run.runId)) {
                        setToast(`Stopped ${run.taskId} on ${a.name}.`);
                      }
                    }}
                  >
                    Stop
                  </button>
                ) : (
                  <span
                    className={`badge ${
                      a.quotaStatus === "limited"
                        ? "amber"
                        : a.authState === "user-confirmed"
                          ? "mint"
                          : "neutral"
                    }`}
                  >
                    {a.quotaStatus === "limited"
                      ? "Limited"
                      : a.authState === "user-confirmed"
                        ? "Ready"
                        : "Unverified"}
                  </span>
                )}
              </div>
            );
          })}
        </div>
        {(() => {
          const candidates: { taskId: string; dispatchId: string; accountId: string }[] = [];
          const seenAccounts = new Set(runtime.activeRuns.map((r) => r.accountId));
          for (const t of state.tasks) {
            if (candidates.length >= 2 - runtime.activeRuns.length) break;
            if (!t.account || t.blocked || seenAccounts.has(t.account)) continue;
            const acc = state.accounts.find((a) => a.id === t.account);
            if (!acc || acc.authState !== "user-confirmed" || acc.quotaStatus === "limited") continue;
            const queuedMsg = [...t.messages].reverse().find((m) => m.delivery === "queued");
            if (!queuedMsg) continue;
            seenAccounts.add(t.account);
            candidates.push({ taskId: t.id, dispatchId: queuedMsg.id, accountId: t.account });
          }
          return (
            <div className="dialog-footer">
              <span>
                {runtime.activeRuns.length}/2 slots running ·{" "}
                {runtime.agyAvailable ? `agy ${runtime.agyVersion ?? "ready"}` : "agy not found"}
              </span>
              <div style={{ display: "flex", gap: "8px" }}>
                {candidates.length >= 2 && runtime.agyAvailable && (
                  <button
                    className="button primary"
                    onClick={async () => {
                      const runs = await dispatchParallel(
                        candidates.map((c) => ({ taskId: c.taskId, dispatchId: c.dispatchId })),
                      );
                      if (runs) {
                        setDialog(null);
                        setToast(`Started ${runs.length} agents in parallel.`);
                      }
                    }}
                  >
                    <Play size={14} />
                    Run {candidates.length} queued tasks in parallel
                  </button>
                )}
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
            </div>
          );
        })()}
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
                    {state.projects.find((proj) => proj.id === t.project)?.name} · {t.id}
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
        open={dialog === "google-login" && loginAccountId !== null}
        onClose={() => {
          const closingAccountId = loginAccountId;
          const closingFlow = loginFlow;
          if (
            closingAccountId &&
            closingFlow &&
            (closingFlow.phase === "starting" ||
              closingFlow.phase === "waiting-code" ||
              closingFlow.phase === "verifying")
          ) {
            void cancelAccountLogin(closingAccountId, closingFlow.flowId);
          }
          setDialog(null);
          setLoginAccountId(null);
          setLoginFlow(null);
          setLoginCode("");
          setLoginModalError("");
          setLoginBusy(false);
        }}
        title={`Sign in to Antigravity · ${state.accounts.find((item) => item.id === loginAccountId)?.name ?? loginAccountId ?? ""}`}
        description="Sign in directly with Google using the official Antigravity CLI profile, without touching raw tokens."
      >
        {(() => {
          const targetAccount = state.accounts.find((item) => item.id === loginAccountId);
          const activePhase = loginFlow?.phase;
          const isCancellable =
            activePhase === "starting" ||
            activePhase === "waiting-code" ||
            activePhase === "verifying";

          return (
            <div className="dialog-form">
              {(loginModalError ||
                activePhase === "failed" ||
                activePhase === "expired" ||
                activePhase === "cancelled") && (
                <div className="dialog-alert" role="alert">
                  <AlertCircle size={15} />
                  <span>{loginModalError || loginFlow?.message}</span>
                </div>
              )}

              {(!loginFlow && loginBusy) || activePhase === "starting" ? (
                <div className="login-status-box">
                  <LoaderCircle size={17} className="spin" />
                  <div>
                    <strong>Preparing official Google sign-in…</strong>
                    <p>Starting isolated Antigravity sign-in session.</p>
                  </div>
                </div>
              ) : null}

              {activePhase === "waiting-code" && loginFlow && (
                <div className="login-steps">
                  <div className="login-step">
                    <div className="login-step-head">
                      <span className="login-step-badge">1</span>
                      <strong>Open Google sign-in in your browser</strong>
                    </div>
                    <p className="muted" style={{ fontSize: "12px", margin: 0 }}>
                      Sign in with your Google account, then copy the verification code or the full callback page URL.
                    </p>
                    {loginFlow.authUrl && (
                      <div>
                        <a
                          className="button primary"
                          href={loginFlow.authUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <ExternalLink size={14} />
                          Continue with Google
                        </a>
                      </div>
                    )}
                  </div>

                  <form
                    className="login-step"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!loginAccountId || !loginFlow || !loginCode.trim() || loginBusy) return;
                      setLoginBusy(true);
                      setLoginModalError("");
                      const res = await completeAccountLogin(
                        loginAccountId,
                        loginFlow.flowId,
                        loginCode.trim(),
                      );
                      setLoginBusy(false);
                      if (res.ok) {
                        setLoginCode("");
                        setLoginFlow(res.flow);
                      } else {
                        setLoginModalError(res.message);
                      }
                    }}
                  >
                    <div className="login-step-head">
                      <span className="login-step-badge">2</span>
                      <strong>Paste verification code or callback URL</strong>
                    </div>
                    <div className="login-code-row">
                      <input
                        autoFocus
                        type="text"
                        autoComplete="off"
                        spellCheck={false}
                        aria-label="Google verification code or callback URL"
                        placeholder="Paste code or https://antigravity.google/oauth-callback?code=…"
                        value={loginCode}
                        onChange={(e) => setLoginCode(e.target.value)}
                      />
                      <button
                        className="button primary"
                        type="submit"
                        disabled={loginBusy || !loginCode.trim()}
                      >
                        <Check size={14} />
                        {loginBusy ? "Verifying…" : "Verify & sign in"}
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {activePhase === "verifying" && (
                <div className="login-status-box">
                  <LoaderCircle size={17} className="spin" />
                  <div>
                    <strong>Verifying sign-in with Antigravity…</strong>
                    <p>Completing token exchange inside the official CLI.</p>
                  </div>
                </div>
              )}

              {activePhase === "signed-in" && targetAccount && (
                <div className="login-success-box">
                  <CircleCheck size={18} />
                  <div>
                    <strong>Google sign-in completed for {targetAccount.name}.</strong>
                    <p>{loginFlow?.warning}</p>
                  </div>
                </div>
              )}

              <div className="dialog-footer">
                <span>Profile: {targetAccount?.profileId ?? loginAccountId}</span>
                <div style={{ display: "flex", gap: "8px" }}>
                  {isCancellable && loginAccountId && loginFlow && (
                    <button
                      type="button"
                      className="button"
                      disabled={loginBusy}
                      onClick={async () => {
                        setLoginBusy(true);
                        await cancelAccountLogin(loginAccountId, loginFlow.flowId);
                        setLoginBusy(false);
                        setDialog(null);
                        setLoginAccountId(null);
                        setLoginFlow(null);
                        setLoginCode("");
                        setLoginModalError("");
                      }}
                    >
                      Cancel sign-in
                    </button>
                  )}

                  {(activePhase === "failed" ||
                    activePhase === "expired" ||
                    activePhase === "cancelled" ||
                    (!loginFlow && !loginBusy && Boolean(loginModalError))) &&
                    loginAccountId && (
                      <button
                        type="button"
                        className="button primary"
                        disabled={loginBusy}
                        onClick={async () => {
                          setLoginBusy(true);
                          setLoginModalError("");
                          setLoginFlow(null);
                          setLoginCode("");
                          const res = await startAccountLogin(loginAccountId);
                          setLoginBusy(false);
                          if (res.ok) setLoginFlow(res.flow);
                          else setLoginModalError(res.message);
                        }}
                      >
                        Try again
                      </button>
                    )}

                  {activePhase === "signed-in" && targetAccount && (
                    <button
                      type="button"
                      className="button primary"
                      disabled={saving}
                      onClick={async () => {
                        const res = await execute({
                          type: "account.auth.set",
                          accountId: targetAccount.id,
                          authState: "user-confirmed",
                          agyVersion: runtime.agyVersion ?? undefined,
                        });
                        if (!res.ok) return;
                        setDialog(null);
                        setLoginAccountId(null);
                        setLoginFlow(null);
                        setLoginCode("");
                        setLoginModalError("");
                        setToast(`${targetAccount.name} signed in and activated for runtime dispatch.`);
                      }}
                    >
                      <Check size={14} />
                      Confirm & activate account
                    </button>
                  )}
                </div>
              </div>

              <details className="login-advanced">
                <summary>Advanced: cmux or manual terminal fallback</summary>
                <div className="login-advanced-body">
                  <p className="muted" style={{ fontSize: "11px", margin: 0 }}>
                    {loginFlow?.warning ??
                      "Separate HOME isolates files only, not macOS Keychain. Never weaken cmux socket security or copy raw OAuth tokens."}
                  </p>
                  {!loginLaunch ? (
                    <div>
                      <button
                        type="button"
                        className="button subtle"
                        onClick={async () => {
                          if (!loginAccountId) return;
                          const launch = await launchAccountLogin(loginAccountId);
                          if (!launch) return;
                          setLoginLaunch(launch);
                          if (launch.launched) {
                            setToast(`Opened isolated login terminal in cmux for ${targetAccount?.name ?? loginAccountId}.`);
                          }
                        }}
                      >
                        <Terminal size={13} />
                        Open in cmux / show terminal command
                      </button>
                    </div>
                  ) : (
                    <>
                      <p className="muted" style={{ fontSize: "11px", margin: 0 }}>
                        {loginLaunch.reason}
                      </p>
                      <label>
                        Isolated profile command
                        <textarea readOnly className="handoff-text" value={loginLaunch.command} />
                      </label>
                      <label>
                        cmux workspace command
                        <textarea readOnly value={loginLaunch.cmuxCommand} />
                      </label>
                    </>
                  )}
                </div>
              </details>
            </div>
          );
        })()}
      </Modal>
      <Modal
        open={dialog === "edit-account" && editAccountId !== null}
        onClose={() => {
          setDialog(null);
          setEditAccountId(null);
        }}
        title={`Edit account · ${state.accounts.find((item) => item.id === editAccountId)?.profileId ?? editAccountId ?? ""}`}
        description="Update account display details, soft token budget, or authentication session."
      >
        {(() => {
          const editingAccount = state.accounts.find((item) => item.id === editAccountId);
          if (!editingAccount) return null;
          return (
            <div className="dialog-form">
              <form
                className="dialog-form"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!editAccountName.trim() || saving) return;
                  const rawBudget = editAccountBudget.trim();
                  const parsedBudget = rawBudget === "" ? null : Number.parseInt(rawBudget, 10);
                  if (rawBudget !== "" && (!Number.isInteger(parsedBudget) || parsedBudget! < 1000)) {
                    setToast("Token budget must be an integer >= 1000 or left blank.");
                    return;
                  }
                  const res = await execute({
                    type: "account.update",
                    accountId: editingAccount.id,
                    name: editAccountName.trim(),
                    ...(editAccountLabel.trim() ? { label: editAccountLabel.trim() } : {}),
                    color: editAccountColor,
                    tokenBudget: parsedBudget,
                  });
                  if (!res.ok) return;
                  setDialog(null);
                  setEditAccountId(null);
                  setToast(`Updated ${editAccountName.trim()}.`);
                }}
              >
                {error && (
                  <div className="dialog-alert" role="alert">
                    <AlertCircle size={15} />
                    <span>{error}</span>
                  </div>
                )}
                <div className="form-grid">
                  <label>
                    Display name
                    <input
                      autoFocus
                      placeholder="e.g. Personal"
                      value={editAccountName}
                      onChange={(e) => setEditAccountName(e.target.value)}
                      required
                      maxLength={60}
                    />
                  </label>
                  <label>
                    Accent color
                    <select
                      value={editAccountColor}
                      onChange={(e) =>
                        setEditAccountColor(e.target.value as "mint" | "blue" | "purple")
                      }
                    >
                      <option value="mint">Mint</option>
                      <option value="blue">Blue</option>
                      <option value="purple">Purple</option>
                    </select>
                  </label>
                </div>
                <div className="form-grid">
                  <label>
                    Account note / email
                    <input
                      placeholder="e.g. personal@gmail.com · Google AI Pro"
                      value={editAccountLabel}
                      onChange={(e) => setEditAccountLabel(e.target.value)}
                      maxLength={120}
                    />
                  </label>
                  <label>
                    Soft token budget
                    <input
                      placeholder="e.g. 200000 (blank to clear)"
                      value={editAccountBudget}
                      onChange={(e) => setEditAccountBudget(e.target.value)}
                    />
                  </label>
                </div>
                <div className="dialog-footer">
                  <span>Profile: {editingAccount.profileId}</span>
                  <div style={{ display: "flex", gap: "8px" }}>
                    <button
                      type="button"
                      className="button"
                      onClick={() => {
                        setDialog(null);
                        setEditAccountId(null);
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      className="button primary"
                      disabled={saving || !editAccountName.trim()}
                      type="submit"
                    >
                      <Check size={14} />
                      {saving ? "Saving…" : "Save changes"}
                    </button>
                  </div>
                </div>
              </form>
              <div className="account-session-box">
                <div>
                  <strong>Authentication session</strong>
                  <p>
                    {editingAccount.authState === "user-confirmed"
                      ? `Confirmed${editingAccount.agyVersion ? ` (${editingAccount.agyVersion})` : ""}`
                      : editingAccount.authState === "collision-detected"
                        ? "Collision reported — re-sign in or verify identity."
                        : "Unverified — sign in with Google before dispatching."}
                  </p>
                </div>
                <div className="account-session-actions">
                  <button
                    type="button"
                    className="button subtle"
                    disabled={saving}
                    onClick={() => {
                      setEditAccountId(null);
                      openGoogleLogin(editingAccount.id);
                    }}
                  >
                    <ExternalLink size={13} />
                    Re-sign in with Google
                  </button>
                  {editingAccount.authState === "user-confirmed" && (
                    <button
                      type="button"
                      className="button subtle"
                      disabled={saving}
                      onClick={async () => {
                        const res = await execute({
                          type: "account.auth.set",
                          accountId: editingAccount.id,
                          authState: "unverified",
                        });
                        if (res.ok) {
                          setToast(`${editingAccount.name} marked unverified.`);
                        }
                      }}
                    >
                      Mark unverified
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })()}
      </Modal>
      <Modal
        open={dialog === "new-account"}
        onClose={() => setDialog(null)}
        title="Add Antigravity account profile"
        description="Registers an isolated profile directory (0700). Login still happens via official agy CLI."
      >
        <form
          className="dialog-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!newAccountName.trim() || saving) return;
            const parsedBudget = newAccountBudget.trim()
              ? Number.parseInt(newAccountBudget.trim(), 10)
              : null;
            if (newAccountBudget.trim() && (!Number.isInteger(parsedBudget) || parsedBudget! < 1000)) {
              setToast("Token budget must be an integer >= 1000.");
              return;
            }
            const res = await execute({
              type: "account.create",
              name: newAccountName.trim(),
              ...(newAccountLabel.trim() ? { label: newAccountLabel.trim() } : {}),
              ...(parsedBudget !== null ? { tokenBudget: parsedBudget } : {}),
            });
            if (!res.ok) return;
            setDialog(null);
            setNewAccountName("");
            setNewAccountLabel("");
            setNewAccountBudget("");
            setToast("Account profile created. Launch official login to authenticate.");
          }}
        >
          {error && (
            <div className="dialog-alert" role="alert">
              <AlertCircle size={15} />
              <span>{error}</span>
            </div>
          )}
          <label>
            Display name
            <input
              autoFocus
              placeholder="e.g. Client B"
              value={newAccountName}
              onChange={(e) => setNewAccountName(e.target.value)}
              required
              maxLength={60}
            />
          </label>
          <div className="form-grid">
            <label>
              Profile note (optional)
              <input
                placeholder="e.g. Google AI Pro"
                value={newAccountLabel}
                onChange={(e) => setNewAccountLabel(e.target.value)}
                maxLength={120}
              />
            </label>
            <label>
              Soft token budget (optional)
              <input
                placeholder="e.g. 200000"
                value={newAccountBudget}
                onChange={(e) => setNewAccountBudget(e.target.value)}
              />
            </label>
          </div>
          <div className="dialog-footer">
            <span>Auth starts unverified</span>
            <button
              className="button primary"
              disabled={saving || !newAccountName.trim()}
              type="submit"
            >
              <Plus size={14} />
              {saving ? "Creating…" : "Add account"}
            </button>
          </div>
        </form>
      </Modal>
      <Modal
        wide
        open={dialog === "new-project"}
        onClose={() => setDialog(null)}
        title="Add a project workspace"
        description="Connect one or more local Git repositories for worktree isolation and context indexing."
      >
        <form onSubmit={createProject} className="dialog-form">
          {error && (
            <div className="dialog-alert" role="alert">
              <AlertCircle size={15} />
              <span>{error}</span>
            </div>
          )}
          <div className="form-grid">
            <label>
              Project name
              <input
                autoFocus
                placeholder="e.g. AgentDeck Core"
                value={newProjectName}
                onChange={(e) => setNewProjectName(e.target.value)}
                required
                maxLength={80}
              />
            </label>
            <label>
              Accent color
              <select
                value={newProjectColor}
                onChange={(e) =>
                  setNewProjectColor(e.target.value as "mint" | "blue" | "purple")
                }
              >
                <option value="mint">Mint</option>
                <option value="blue">Blue</option>
                <option value="purple">Purple</option>
              </select>
            </label>
          </div>
          <label>
            Project brief
            <textarea
              placeholder="Goal and scope for agents working across these repositories…"
              value={newProjectDesc}
              onChange={(e) => setNewProjectDesc(e.target.value)}
              required
              maxLength={500}
            />
          </label>
          <label>
            Workflow mode
            <select
              value={newProjectMode}
              onChange={(e) => setNewProjectMode(e.target.value as WorkflowMode)}
            >
              {workflowModes.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
          <div className="repo-inputs">
            <div className="brief-heading">
              <h3>Repositories</h3>
              <button
                type="button"
                className="text-button"
                onClick={() =>
                  setNewProjectRepos((prev) => [...prev, { name: "", path: "", checkCommand: "" }])
                }
              >
                <Plus size={13} />
                Add repository
              </button>
            </div>
            {newProjectRepos.map((repo, index) => (
              <div className="repo-input-row repo-input-row-3" key={index}>
                <input
                  aria-label={`Repository ${index + 1} name`}
                  placeholder="repo-name"
                  value={repo.name}
                  onChange={(e) =>
                    setNewProjectRepos((prev) =>
                      prev.map((item, i) =>
                        i === index ? { ...item, name: e.target.value } : item,
                      ),
                    )
                  }
                  required
                />
                <input
                  aria-label={`Repository ${index + 1} local path`}
                  placeholder="/abs/path/to/git-repo (optional)"
                  value={repo.path}
                  onChange={(e) =>
                    setNewProjectRepos((prev) =>
                      prev.map((item, i) =>
                        i === index ? { ...item, path: e.target.value } : item,
                      ),
                    )
                  }
                />
                <input
                  aria-label={`Repository ${index + 1} default check command`}
                  placeholder="npm test (optional)"
                  value={repo.checkCommand}
                  onChange={(e) =>
                    setNewProjectRepos((prev) =>
                      prev.map((item, i) =>
                        i === index ? { ...item, checkCommand: e.target.value } : item,
                      ),
                    )
                  }
                />
                {newProjectRepos.length > 1 && (
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={`Remove repository ${index + 1}`}
                    onClick={() =>
                      setNewProjectRepos((prev) => prev.filter((_, i) => i !== index))
                    }
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>
          <div className="dialog-footer">
            <span>Git paths are validated on the local service</span>
            <button
              className="button primary"
              disabled={saving || !newProjectName.trim() || !newProjectDesc.trim()}
              type="submit"
            >
              <Plus size={14} />
              {saving ? "Creating…" : "Create project"}
            </button>
          </div>
        </form>
      </Modal>
      <Modal
        wide
        open={dialog === "context-packet"}
        onClose={() => {
          setDialog(null);
          setContextPacket(null);
        }}
        title="Immutable context packet"
        description="Exact context snapshot captured when this instruction or handoff was recorded."
      >
        {packetLoading || !contextPacket ? (
          <div className="dialog-body">
            <p className="muted">Loading context packet from SQLite…</p>
          </div>
        ) : (
          <div className="context-packet-view">
            <div className="context-packet-meta">
              <span className="badge mint">
                {contextPacket.project} · rev. {contextPacket.revision}
              </span>
              <span className="badge neutral">
                {contextPacket.sourceStatus === "indexed-repository"
                  ? "Indexed repository sources"
                  : "Sample fixture sources · not indexed"}
              </span>
              <span className="muted">{contextPacket.id}</span>
            </div>
            <div className="context-packet-section">
              <h4>Task snapshot</h4>
              <p>
                <strong>{contextPacket.task.title}</strong> ({contextPacket.task.repo})
              </p>
              <p className="muted">{contextPacket.task.description}</p>
            </div>
            {contextPacket.indexedSources && contextPacket.indexedSources.length > 0 && (
              <div className="context-packet-section">
                <h4>Indexed repositories</h4>
                <ul>
                  {contextPacket.indexedSources.map((src) => (
                    <li key={src.repo}>
                      {src.repo} ({src.branch} · {src.headSha ?? "unborn"}) —{" "}
                      {src.files.length} files, {src.skippedSensitiveCount} sensitive skipped
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="context-packet-section">
              <h4>Rules</h4>
              <ul>
                {contextPacket.rules.map((rule) => (
                  <li key={rule}>{rule}</li>
                ))}
              </ul>
            </div>
            {contextPacket.dependencies.length > 0 && (
              <div className="context-packet-section">
                <h4>Dependencies at capture</h4>
                <ul>
                  {contextPacket.dependencies.map((dep) => (
                    <li key={dep.id}>
                      {dep.id} · {dep.title} ({dep.status})
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="context-packet-section">
              <h4>Excluded by default</h4>
              <p className="muted">{contextPacket.exclusions.join(" · ")}</p>
            </div>
          </div>
        )}
      </Modal>
      <Modal
        wide
        open={dialog === "edit-project"}
        onClose={() => setDialog(null)}
        title={`Project settings · ${p.name}`}
        description="Configure local Git paths, default check commands, and workflow automation mode."
      >
        <form
          className="dialog-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!editProjectName.trim() || !editProjectDesc.trim() || saving) return;
            const repos = editProjectRepos
              .map((r) => ({
                name: r.name.trim(),
                path: r.path.trim() || null,
                checkCommand: r.checkCommand.trim() || null,
              }))
              .filter((r) => r.name);
            if (!repos.length) return;
            const res = await execute({
              type: "project.update",
              projectId: p.id,
              name: editProjectName.trim(),
              description: editProjectDesc.trim(),
              workflowMode: editProjectMode,
              repositories: repos,
            });
            if (!res.ok) return;
            if (editProjectMode !== "Automatic" && isSchedulerActive) {
              await pauseWorkflowScheduler(p.id);
            }
            setDialog(null);
            setToast(`Updated settings for ${editProjectName.trim()}.`);
          }}
        >
          {error && (
            <div className="dialog-alert" role="alert">
              <AlertCircle size={15} />
              <span>{error}</span>
            </div>
          )}
          <div className="form-grid">
            <label>
              Project name
              <input
                autoFocus
                value={editProjectName}
                onChange={(e) => setEditProjectName(e.target.value)}
                required
                maxLength={80}
              />
            </label>
            <label>
              Workflow mode
              <select
                value={editProjectMode}
                onChange={(e) => setEditProjectMode(e.target.value as WorkflowMode)}
              >
                {workflowModes.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label>
            Project brief
            <textarea
              value={editProjectDesc}
              onChange={(e) => setEditProjectDesc(e.target.value)}
              required
              maxLength={500}
            />
          </label>
          <div className="repo-inputs">
            <div className="brief-heading">
              <h3>Repositories & default check commands</h3>
              <button
                type="button"
                className="text-button"
                onClick={() =>
                  setEditProjectRepos((prev) => [...prev, { name: "", path: "", checkCommand: "" }])
                }
              >
                <Plus size={13} />
                Add repository
              </button>
            </div>
            {editProjectRepos.map((repo, index) => (
              <div className="repo-input-row repo-input-row-3" key={index}>
                <input
                  aria-label={`Edit repository ${index + 1} name`}
                  placeholder="repo-name"
                  value={repo.name}
                  onChange={(e) =>
                    setEditProjectRepos((prev) =>
                      prev.map((item, i) => (i === index ? { ...item, name: e.target.value } : item)),
                    )
                  }
                  required
                />
                <input
                  aria-label={`Edit repository ${index + 1} local path`}
                  placeholder="/abs/path/to/git-repo (optional)"
                  value={repo.path}
                  onChange={(e) =>
                    setEditProjectRepos((prev) =>
                      prev.map((item, i) => (i === index ? { ...item, path: e.target.value } : item)),
                    )
                  }
                />
                <input
                  aria-label={`Edit repository ${index + 1} check command`}
                  placeholder="npm test (optional)"
                  value={repo.checkCommand}
                  onChange={(e) =>
                    setEditProjectRepos((prev) =>
                      prev.map((item, i) =>
                        i === index ? { ...item, checkCommand: e.target.value } : item,
                      ),
                    )
                  }
                />
                {editProjectRepos.length > 1 && (
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={`Remove repository ${index + 1}`}
                    onClick={() =>
                      setEditProjectRepos((prev) => prev.filter((_, i) => i !== index))
                    }
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>
          <div className="dialog-footer">
            <span>Git paths are validated on the local service</span>
            <button
              className="button primary"
              disabled={saving || !editProjectName.trim() || !editProjectDesc.trim()}
              type="submit"
            >
              <Check size={14} />
              {saving ? "Saving…" : "Save project"}
            </button>
          </div>
        </form>
      </Modal>
      <Modal
        wide
        open={dialog === "new-agent"}
        onClose={() => setDialog(null)}
        title="Add team agent"
        description="Bind a specialized agent (@handle) to any Gemini Pro account. One account can host multiple agents."
      >
        <form
          className="dialog-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!newAgentHandle.trim() || !newAgentName.trim() || !newAgentAccountId || saving) return;
            const res = await execute({
              type: "agent.create",
              handle: newAgentHandle.trim().replace(/^@/, "").toLowerCase(),
              name: newAgentName.trim(),
              role: newAgentRole,
              accountId: newAgentAccountId,
              color: newAgentColor,
              ...(newAgentSpecialty.trim() ? { specialty: newAgentSpecialty.trim() } : {}),
              ...(newAgentPrompt.trim() ? { systemPrompt: newAgentPrompt.trim() } : {}),
            });
            if (!res.ok) return;
            setDialog(null);
            setToast(`Added @${newAgentHandle.trim().replace(/^@/, "").toLowerCase()}.`);
          }}
        >
          {error && (
            <div className="dialog-alert" role="alert">
              <AlertCircle size={15} />
              <span>{error}</span>
            </div>
          )}
          <div className="form-grid">
            <label>
              Tag handle
              <input
                autoFocus
                placeholder="e.g. mobile or qa"
                value={newAgentHandle}
                onChange={(e) => setNewAgentHandle(e.target.value)}
                required
                maxLength={24}
              />
            </label>
            <label>
              Display name
              <input
                placeholder="e.g. QA Engineer"
                value={newAgentName}
                onChange={(e) => setNewAgentName(e.target.value)}
                required
                maxLength={60}
              />
            </label>
          </div>
          <div className="form-grid">
            <label>
              Role
              <select
                value={newAgentRole}
                onChange={(e) => setNewAgentRole(e.target.value as AgentRole)}
              >
                {agentRoles.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Gemini Pro account
              <select
                value={newAgentAccountId}
                onChange={(e) => setNewAgentAccountId(e.target.value)}
                required
              >
                {state.accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    Gemini · {a.name} ({a.profileId})
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="form-grid">
            <label>
              Specialty
              <input
                placeholder="e.g. API endpoints, migrations, tests"
                value={newAgentSpecialty}
                onChange={(e) => setNewAgentSpecialty(e.target.value)}
                maxLength={240}
              />
            </label>
            <label>
              Accent color
              <select
                value={newAgentColor}
                onChange={(e) => setNewAgentColor(e.target.value as "mint" | "blue" | "purple")}
              >
                <option value="mint">Mint</option>
                <option value="blue">Blue</option>
                <option value="purple">Purple</option>
              </select>
            </label>
          </div>
          <label>
            System prompt (optional)
            <textarea
              placeholder="Role instructions for group chat & task execution…"
              value={newAgentPrompt}
              onChange={(e) => setNewAgentPrompt(e.target.value)}
              maxLength={2000}
            />
          </label>
          <div className="dialog-footer">
            <span>Mention with @{newAgentHandle.trim().replace(/^@/, "").toLowerCase() || "handle"} in Team room</span>
            <button
              className="button primary"
              disabled={saving || !newAgentHandle.trim() || !newAgentName.trim() || !newAgentAccountId}
              type="submit"
            >
              <Plus size={14} />
              {saving ? "Adding…" : "Add agent"}
            </button>
          </div>
        </form>
      </Modal>
      <Modal
        wide
        open={dialog === "edit-agent" && editAgentId !== null}
        onClose={() => {
          setDialog(null);
          setEditAgentId(null);
        }}
        title={`Edit agent · @${editAgentHandle}`}
        description="Update agent role, @handle, Gemini account binding, or instructions."
      >
        <form
          className="dialog-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!editAgentId || !editAgentHandle.trim() || !editAgentName.trim() || saving) return;
            const res = await execute({
              type: "agent.update",
              agentId: editAgentId,
              handle: editAgentHandle.trim().replace(/^@/, "").toLowerCase(),
              name: editAgentName.trim(),
              role: editAgentRole,
              accountId: editAgentAccountId,
              color: editAgentColor,
              specialty: editAgentSpecialty.trim(),
              systemPrompt: editAgentPrompt.trim(),
              active: editAgentActive,
            });
            if (!res.ok) return;
            setDialog(null);
            setEditAgentId(null);
            setToast(`Updated @${editAgentHandle.trim().replace(/^@/, "").toLowerCase()}.`);
          }}
        >
          {error && (
            <div className="dialog-alert" role="alert">
              <AlertCircle size={15} />
              <span>{error}</span>
            </div>
          )}
          <div className="form-grid">
            <label>
              Tag handle
              <input
                autoFocus
                value={editAgentHandle}
                onChange={(e) => setEditAgentHandle(e.target.value)}
                required
                maxLength={24}
              />
            </label>
            <label>
              Display name
              <input
                value={editAgentName}
                onChange={(e) => setEditAgentName(e.target.value)}
                required
                maxLength={60}
              />
            </label>
          </div>
          <div className="form-grid">
            <label>
              Role
              <select
                value={editAgentRole}
                onChange={(e) => setEditAgentRole(e.target.value as AgentRole)}
              >
                {agentRoles.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Gemini Pro account
              <select
                value={editAgentAccountId}
                onChange={(e) => setEditAgentAccountId(e.target.value)}
                required
              >
                {state.accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    Gemini · {a.name} ({a.profileId})
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="form-grid">
            <label>
              Specialty
              <input
                value={editAgentSpecialty}
                onChange={(e) => setEditAgentSpecialty(e.target.value)}
                maxLength={240}
              />
            </label>
            <label>
              Accent color
              <select
                value={editAgentColor}
                onChange={(e) => setEditAgentColor(e.target.value as "mint" | "blue" | "purple")}
              >
                <option value="mint">Mint</option>
                <option value="blue">Blue</option>
                <option value="purple">Purple</option>
              </select>
            </label>
          </div>
          <label>
            System prompt
            <textarea
              value={editAgentPrompt}
              onChange={(e) => setEditAgentPrompt(e.target.value)}
              maxLength={2000}
            />
          </label>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={editAgentActive}
              onChange={(e) => setEditAgentActive(e.target.checked)}
            />
            Active in Team room & delegation
          </label>
          <div className="dialog-footer">
            <span>Agent ID: {editAgentId}</span>
            <button
              className="button primary"
              disabled={saving || !editAgentHandle.trim() || !editAgentName.trim()}
              type="submit"
            >
              <Check size={14} />
              {saving ? "Saving…" : "Save agent"}
            </button>
          </div>
        </form>
      </Modal>
      <Modal
        open={dialog === "room-delegate"}
        onClose={() => setDialog(null)}
        title="Ask PM to delegate in Team room"
        description="Your orchestrator (@pm) breaks down this goal in the group chat and tags developer handles (@backend, @frontend) with an anti-loop depth-1 limit."
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!roomDelegateGoal.trim() || roomSending) return;
            setRoomSending(true);
            const res = await delegateToPmInRoom(
              project,
              roomDelegateGoal.trim(),
              roomAutoDelegate,
            );
            setRoomSending(false);
            if (!res) return;
            setDialog(null);
            setRoomDelegateGoal("");
            await refreshRoom(project);
            setToast(`Delegation started with @${res.pmAgent.handle}.`);
          }}
        >
          {error && (
            <div className="dialog-alert" role="alert">
              <AlertCircle size={15} />
              <span>{error}</span>
            </div>
          )}
          <label>
            Goal for @pm
            <textarea
              autoFocus
              required
              placeholder="e.g., Build checkout webhook validation and update the order status banner"
              value={roomDelegateGoal}
              onChange={(e) => setRoomDelegateGoal(e.target.value)}
              maxLength={2000}
            />
          </label>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={roomAutoDelegate}
              onChange={(e) => setRoomAutoDelegate(e.target.checked)}
            />
            Auto-trigger developer handles tagged by @pm (depth 1)
          </label>
          <div className="dialog-footer">
            <span>Project: {currentProject?.name ?? project}</span>
            <button
              className="button primary"
              disabled={roomSending || !roomDelegateGoal.trim()}
              type="submit"
            >
              <Sparkles size={14} />
              {roomSending ? "Sending…" : "Delegate to @pm"}
            </button>
          </div>
        </form>
      </Modal>
      <Modal
        open={dialog === "reset"}
        onClose={() => setDialog(null)}
        title="Reset the sample workspace?"
        description="This resets sample projects, tasks, conversations, queues, check runs, and context packets in workspace.db. Your registered accounts, login confirmations, CLI profiles, and real files are preserved."
      >
        {error && (
          <div className="dialog-alert" role="alert">
            <AlertCircle size={15} />
            <span>{error}</span>
          </div>
        )}
        <div className="dialog-footer">
          <button className="button" onClick={() => setDialog(null)}>
            Keep my changes
          </button>
          <button
            className="button danger"
            disabled={saving}
            onClick={async () => {
              const res = await execute({ type: "workspace.reset" });
              if (!res.ok) return;
              setComposerDrafts({});
              setSelected(null);
              setDialog(null);
              setToast("Sample workspace restored in workspace.db.");
            }}
          >
            {saving ? "Resetting…" : "Reset sample data"}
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
  accountsList,
  isRunning,
  unresolvedDependencies,
  selected,
  onOpen,
  onDrag,
  onMove,
}: {
  task: Task;
  accountsList: AccountProfile[];
  isRunning: boolean;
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
          <Avatar account={task.account} accountsList={accountsList} small />
          <span>
            {task.account
              ? `Gemini · ${accountsList.find((a) => a.id === task.account)?.letter ?? task.account}`
              : "Unassigned"}
          </span>
          <span className="toolbar-spacer" />
          {isRunning || task.status === "In progress" ? (
            <span className="working-label">
              <span />
              {isRunning ? "Running" : "Working"}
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
  accountsList,
  activeRun,
  runtimeConnected,
  revision,
  saving,
  draft,
  onDraftChange,
  onSend,
  onRun,
  onStop,
  onCancel,
  onInspect,
  onInspectPacket,
  onHandoff,
}: {
  task: Task;
  accountsList: AccountProfile[];
  activeRun: import("../../shared/commands.ts").ActiveRunSummary | null;
  runtimeConnected: boolean;
  revision: number;
  saving: boolean;
  draft: string;
  onDraftChange: (value: string) => void;
  onSend: (text: string) => Promise<boolean>;
  onRun: (instructionId: string) => void;
  onStop: (runId: string) => void;
  onCancel: (instructionId: string) => void;
  onInspect: () => void;
  onInspectPacket: (contextId: string) => void;
  onHandoff: () => void;
}) {
  const send = async () => {
    if (await onSend(draft)) onDraftChange("");
  };
  const taskAccount = accountsList.find((a) => a.id === task.account);
  return (
    <div className="conversation">
      <div className="conversation-notice">
        <ShieldCheck size={13} />
        {activeRun
          ? `Running on Gemini · ${taskAccount?.name ?? task.account} (${activeRun.lastEvent ?? "working"})`
          : runtimeConnected && taskAccount?.authState === "user-confirmed"
            ? `Antigravity ready for ${taskAccount.name} — queue an instruction then click Run now or use Parallel Slots`
            : "Local queue · Antigravity runtime not confirmed for this account — instructions are queued, never simulated"}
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
                    {accountsList.find((a) => a.id === m.account)?.name ?? "Unassigned"}
                  </strong>
                </>
              ) : m.role === "user" ? (
                <>
                  <span className="user-avatar small">AD</span>
                  <strong>
                    You
                    {m.account
                      ? ` → Gemini · ${accountsList.find((a) => a.id === m.account)?.name ?? m.account}`
                      : ""}
                  </strong>
                </>
              ) : (
                <>
                  <GitBranch size={14} />
                  <strong>
                    {m.delivery === "context-approved" ? "Handoff checkpoint" : "Runtime event"}
                    {m.account
                      ? ` · Gemini · ${accountsList.find((a) => a.id === m.account)?.name ?? m.account}`
                      : ""}
                  </strong>
                </>
              )}
              <time title={m.time}>{formatTime(m.time)}</time>
            </div>
            <p>{m.text}</p>
            <div className="message-meta-row">
              {m.contextId ? (
                <button
                  type="button"
                  className="message-context context-packet-button"
                  onClick={() => onInspectPacket(m.contextId!)}
                >
                  <BookOpen size={11} />
                  Context rev. {m.revision} · Inspect packet
                </button>
              ) : (
                <span className="message-context">
                  <BookOpen size={11} />
                  Context rev. {m.revision}
                </span>
              )}
              {m.usage && (
                <span className="message-context">
                  {m.usage.inputTokens.toLocaleString()} in · {m.usage.outputTokens.toLocaleString()} out · {m.usage.totalTokens.toLocaleString()} total
                </span>
              )}
              {m.delivery === "queued" && (
                <span className="message-status queued">
                  {runtimeConnected && taskAccount?.authState === "user-confirmed" ? "Queued" : "Queued — standby"}
                  {runtimeConnected && taskAccount?.authState === "user-confirmed" && !activeRun && (
                    <button
                      type="button"
                      className="run-queue-button"
                      disabled={saving}
                      onClick={() => onRun(m.id)}
                    >
                      Run now
                    </button>
                  )}
                  <button
                    type="button"
                    className="cancel-queue-button"
                    disabled={saving}
                    onClick={() => onCancel(m.id)}
                  >
                    Cancel
                  </button>
                </span>
              )}
              {m.delivery === "running" && (
                <span className="message-status approved">
                  Running
                  {activeRun && activeRun.dispatchId === m.id && (
                    <button
                      type="button"
                      className="cancel-queue-button"
                      onClick={() => onStop(activeRun.runId)}
                    >
                      Stop
                    </button>
                  )}
                </span>
              )}
              {m.delivery === "rate-limited" && (
                <span className="message-status queued">Rate limited</span>
              )}
              {m.delivery === "failed" && (
                <span className="message-status cancelled">Failed</span>
              )}
              {m.delivery === "cancelled" && (
                <span className="message-status cancelled">Cancelled</span>
              )}
              {m.delivery === "context-approved" && (
                <span className="message-status approved">
                  Context approved
                </span>
              )}
            </div>
          </div>
        ))}
        {!task.messages.length && (
          <div className="large-empty">
            <MessageSquare size={27} />
            <h3>A clear instruction goes a long way.</h3>
            <p>
              Queued instructions capture an immutable project context packet
              for this task before dispatching to the selected Antigravity account.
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
              {taskAccount?.name ?? "Unassigned"}
            </strong>
            <span className="badge neutral">
              {taskAccount?.authState === "user-confirmed" ? "Confirmed" : "Queue only"}
            </span>
          </div>
          <button className="composer-context" onClick={onInspect}>
            <BookOpen size={12} />
            Context attached · revision {revision}
            <span>Inspect</span>
          </button>
          <textarea
            aria-label="Instruction to task agent"
            placeholder="Queue an instruction for this task…"
            value={draft}
            onChange={(e) => onDraftChange(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                void send();
              }
            }}
          />
          <div className="composer-footer">
            <span>
              Saved to local queue. No runtime connected; no fake replies.
            </span>
            <button
              className="send-button"
              aria-label="Queue instruction"
              disabled={saving || !draft.trim()}
              onClick={() => void send()}
            >
              <Send size={15} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
