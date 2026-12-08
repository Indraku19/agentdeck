import { StudioTaskScope } from './features/studio/StudioTaskScope';
import { StudioPage } from './features/studio/StudioPage';
import { StudioSidebar } from './features/studio/StudioSidebar';
import { studioHash, parseStudioHash, studioText } from './features/studio/studioNavigation';
import type { StudioLocation } from './features/studio/studioNavigation';
import { studioFor, settingsFor } from '../../shared/domain/studio.ts';
import { generalRoomId, projectRooms, roomAgents } from "../../shared/domain/rooms.ts";
import { RoomControls } from "./features/room/RoomControls";
import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import type { FormEvent, ReactNode } from "react";
import {
  Activity as ActivityIcon,
  AlertCircle,
  BookOpen,
  BookText,
  Bot,
  CircleCheck,
  GitBranch,
  KeyRound,
  LayoutGrid,
  MessagesSquare,
  Settings2,
  X,
} from "lucide-react";
import type {
  AccountId,
  AccountProfile,
  AccountProvider,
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
  LoginMethod,
  LoginSessionState,
  ProjectIndexReport,
  RoomMessage,
  TaskChanges,
} from "../../shared/types/commands.ts";
import { useWorkspace } from "./api/useWorkspace";
import { ProjectReadiness } from "./components/common/ProjectReadiness";
import { ModalFocusContext } from "./components/common/ui";
import { projectSetup } from "./lib/workspaceGuidance";
import { Sidebar } from "./components/layout/Sidebar";
import { Topbar } from "./components/layout/Topbar";
import { StatusBar } from "./components/layout/StatusBar";
import { BoardPage } from "./features/board/BoardPage";
import { TaskDrawer } from "./features/board/TaskDrawer";
import { BoardModals } from "./features/board/BoardModals";
import type { Draft } from "./features/board/boardTypes";
import { ContextPage } from "./features/context/ContextPage";
import { ContextPacketModal } from "./features/context/ContextPacketModal";
import { AccountsPage } from "./features/accounts/AccountsPage";
import { AccountModals } from "./features/accounts/AccountModals";
import { AgentsPage } from "./features/agents/AgentsPage";
import { AgentModals } from "./features/agents/AgentModals";
import { ProjectModals } from "./features/projects/ProjectModals";
import type { RepoInputRow } from "./features/projects/ProjectModals";
import { TeamRoomPage } from "./features/room/TeamRoomPage";
import { RoomDelegateModal } from "./features/room/RoomDelegateModal";
import { WorkflowPage } from "./features/workflow/WorkflowPage";
import { DocsPage } from "./features/docs/DocsPage";
import { ActivityPage } from "./features/workspace/ActivityPage";
import { SettingsPage } from "./features/workspace/SettingsPage";
import { WorkspaceModals } from "./features/workspace/WorkspaceModals";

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
    fetchProjectWorkflow,
    launchAccountLogin,
    startAccountLogin,
    getAccountLoginStatus,
    completeAccountLogin,
    cancelAccountLogin,
    dispatchInstruction,
    interruptTask,
    dispatchParallel,
    stopRun,
    fetchRoomMessages,
    postRoomMessage,
    delegateToPmInRoom,
    createTasksFromRoomMessage,
    stopRoomTurns,
    clearRoomMessages,
    refreshAccountQuota,
    fetchAccountModels,
    saveAccountApiKey,
    probeProviderModels,
    pickLocalFolder,
  } = useWorkspace();

  const [project, setProject] = useState("commerce");
  const [page, setPage] = useState<Page>("Studio");
  const [studioLocation,setStudioLocation] = useState<StudioLocation>({view:"today"});
  const [studioSourceMessage,setStudioSourceMessage] = useState<RoomMessage>();
  const [linkedRoomMessage,setLinkedRoomMessage] = useState<RoomMessage>();
  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState("Overview");
  const [collapsed, setCollapsed] = useState(false);
  const [navigationOpen, setNavigationOpen] = useState(false);
  const modalOpener = useRef<HTMLElement | null>(null);
  const [search, setSearch] = useState("");
  const [paletteSearch, setPaletteSearch] = useState("");
  const [repoFilter, setRepoFilter] = useState("all");
  const [accountFilter, setAccountFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [threadsOnly, setThreadsOnly] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [dialog, setDialog] = useState<string | null>(null);
  const [toast, setToast] = useState("");

  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [goal, setGoal] = useState("");
  const [plannerAccount, setPlannerAccount] = useState<AccountId>("personal");
  const [mode, setMode] = useState<WorkflowMode>("Plan & approve");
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
  const [newProjectRepos, setNewProjectRepos] = useState<RepoInputRow[]>([
    { name: "app", path: "", checkCommand: "" },
  ]);
  const [editProjectName, setEditProjectName] = useState("");
  const [editProjectDesc, setEditProjectDesc] = useState("");
  const [editProjectMode, setEditProjectMode] = useState<WorkflowMode>("Plan & approve");
  const [editProjectRepos, setEditProjectRepos] = useState<RepoInputRow[]>([]);

  const [newAccountName, setNewAccountName] = useState("");
  const [newAccountLabel, setNewAccountLabel] = useState("");
  const [newAccountProvider, setNewAccountProvider] = useState<AccountProvider>("antigravity");
  const [newAccountProExpires, setNewAccountProExpires] = useState("");
  const [editAccountId, setEditAccountId] = useState<string | null>(null);
  const [editAccountName, setEditAccountName] = useState("");
  const [editAccountLabel, setEditAccountLabel] = useState("");
  const [editAccountColor, setEditAccountColor] = useState<"mint" | "blue" | "purple">("mint");
  const [editAccountProExpires, setEditAccountProExpires] = useState("");
  const [quotaRefreshing, setQuotaRefreshing] = useState(false);
  const [pickingFolder, setPickingFolder] = useState<string | null>(null);

  const [newAgentHandle, setNewAgentHandle] = useState("");
  const [newAgentName, setNewAgentName] = useState("");
  const [newAgentRole, setNewAgentRole] = useState<AgentRole>("developer");
  const [newAgentAccountId, setNewAgentAccountId] = useState<AccountId>("");
  const [newAgentModel, setNewAgentModel] = useState("");
  const [newAgentColor, setNewAgentColor] = useState<"mint" | "blue" | "purple">("mint");
  const [newAgentSpecialty, setNewAgentSpecialty] = useState("");
  const [newAgentPrompt, setNewAgentPrompt] = useState("");
  const [editAgentId, setEditAgentId] = useState<string | null>(null);
  const [editAgentHandle, setEditAgentHandle] = useState("");
  const [editAgentName, setEditAgentName] = useState("");
  const [editAgentRole, setEditAgentRole] = useState<AgentRole>("developer");
  const [editAgentAccountId, setEditAgentAccountId] = useState<AccountId>("");
  const [editAgentModel, setEditAgentModel] = useState("");
  const [editAgentColor, setEditAgentColor] = useState<"mint" | "blue" | "purple">("mint");
  const [editAgentSpecialty, setEditAgentSpecialty] = useState("");
  const [editAgentPrompt, setEditAgentPrompt] = useState("");
  const [editAgentActive, setEditAgentActive] = useState(true);

  const [loginAccountId, setLoginAccountId] = useState<string | null>(null);
  const [loginProvider, setLoginProvider] = useState<AccountProvider>("antigravity");
  const [loginMethod, setLoginMethod] = useState<LoginMethod>("browser");
  const [loginFlow, setLoginFlow] = useState<LoginSessionState | null>(null);
  const [loginCode, setLoginCode] = useState("");
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginModalError, setLoginModalError] = useState("");
  const [loginLaunch, setLoginLaunch] = useState<LoginLaunchResult | null>(null);

  const [handoffAgentId, setHandoffAgentId] = useState("");
  const [handoffText, setHandoffText] = useState("");
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [deleteDirtyWarning, setDeleteDirtyWarning] = useState(false);
  const [deleteForceWorktree, setDeleteForceWorktree] = useState(false);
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
  const [fullTask, setFullTask] = useState(false);

  const [selectedRoomId, setSelectedRoomId] = useState("");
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

  const openAccountLogin = (accountId: string) => {
    const targetAcc = state.accounts.find((a) => a.id === accountId);
    setLoginAccountId(accountId);
    setLoginProvider(targetAcc?.provider ?? "antigravity");
    setLoginMethod("browser");
    setLoginFlow(null);
    setLoginCode("");
    setLoginModalError("");
    setLoginLaunch(null);
    setLoginBusy(false);
    setDialog("account-login");
  };

  const openEditAccount = (acc: AccountProfile) => {
    clearError();
    setEditAccountId(acc.id);
    setEditAccountName(acc.name);
    setEditAccountLabel(acc.email);
    setEditAccountColor(acc.color);
    setEditAccountProExpires(acc.proExpiresAt ?? "");
    setDialog("edit-account");
  };

  const triggerQuotaRefresh = async (accountId?: string) => {
    setQuotaRefreshing(true);
    await refreshAccountQuota(accountId);
    setQuotaRefreshing(false);
  };

  const handleBrowseRepoFolder = async (
    browseMode: "new" | "edit",
    index: number,
    quickPick = false,
  ) => {
    const key = `${browseMode}-${index}`;
    if (pickingFolder) return;
    clearError();
    setPickingFolder(key);
    const currentRow =
      browseMode === "new" ? newProjectRepos[index] : editProjectRepos[index];
    const res = await pickLocalFolder(currentRow?.path?.trim() || undefined);
    setPickingFolder(null);
    if (!res || res.cancelled) return;

    const updater = (prev: RepoInputRow[]) =>
      prev.map((item, i) => {
        if (i !== index) return item;
        const nextName =
          !item.name.trim() || item.name.trim() === "app"
            ? res.suggestedName
            : item.name;
        const nextCheck =
          !item.checkCommand.trim() && res.suggestedCheckCommand
            ? res.suggestedCheckCommand
            : item.checkCommand;
        return {
          name: nextName,
          path: res.path,
          checkCommand: nextCheck,
          isGitRepo: res.isGitRepo,
          initGit: false,
        };
      });

    if (browseMode === "new") {
      setNewProjectRepos(updater);
      if (!newProjectName.trim()) {
        setNewProjectName(res.suggestedProjectName);
      }
      if (quickPick && !newProjectDesc.trim()) {
        setNewProjectDesc(
          `Local ${res.isGitRepo ? "repository" : "folder"} workspace for ${res.suggestedProjectName}.`,
        );
      }
    } else {
      setEditProjectRepos(updater);
    }

    if (res.isGitRepo) {
      setToast(
        `Selected ${res.suggestedName}${res.defaultBranch ? ` (${res.defaultBranch})` : ""}.`,
      );
    } else if (res.isValidDirectory) {
      setToast(
        `Selected ${res.suggestedName} as a local folder (no Git). Tasks run in isolated local workspaces, or enable Initialize Git.`,
      );
    } else {
      setToast(res.warning ?? "Selected folder could not be validated.");
    }
  };

  const openAddAgent = () => {
    clearError();
    setNewAgentHandle("");
    setNewAgentName("");
    setNewAgentRole("developer");
    setNewAgentAccountId(
      state.accounts.find((a) => a.authState === "user-confirmed")?.id ?? state.accounts[0]?.id ?? "",
    );
    setNewAgentModel("");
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
    setEditAgentModel(ag.model ?? "");
    setEditAgentColor(ag.color);
    setEditAgentSpecialty(ag.specialty);
    setEditAgentPrompt(ag.systemPrompt);
    setEditAgentActive(ag.active);
    setDialog("edit-agent");
  };

  const p = state.projects.find((item) => item.id === project) ?? state.projects[0];
  const activeProjectId = p.id;
  const studio = studioFor(state);
  const studioSettings = settingsFor(state, activeProjectId);
  const selectedDivision = studio.divisions.find(d => d.id === studioLocation.divisionId);
  const divisionBinding = studio.bindings.find(b => b.projectId === activeProjectId && b.divisionId === selectedDivision?.id);
  const divisionInitiatives = studio.initiatives.filter(i => i.projectId === activeProjectId && (!selectedDivision || i.divisionIds.includes(selectedDivision.id)));
  const boardScopeTasks = state.tasks.filter(t => t.project === activeProjectId && (!selectedDivision || (t.roomId ?? generalRoomId(t.project)) === divisionBinding?.roomId) && (!studioLocation.initiativeId || t.initiativeId === studioLocation.initiativeId));
  const studioT = studioText(studioSettings.language);
  useEffect(() => {
    document.getElementById("main-content")?.scrollTo({ top: 0, left: 0 });
  }, [page, activeProjectId]);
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
        isGitRepo: r.kind !== "local",
        initGit: false,
      })),
    );
    setDialog("edit-project");
  };

  const current = state.tasks.find((t) => t.id === selected);
  const deleteTarget = deleteTargetId
    ? state.tasks.find((t) => t.id === deleteTargetId) ?? null
    : null;
  const currentProject = current
    ? state.projects.find((item) => item.id === current.project) ?? p
    : p;
  const taskProjectRevision = current
    ? state.contextRevisions[current.project] ?? 1
    : projectRevision;
  const tasks = state.tasks.filter((t) => t.project === activeProjectId);
  const effectiveNewRepo = p.repos.includes(newRepo) ? newRepo : p.repos[0];
  const effectiveNewAccount =
    newAccount && state.accounts.some((a) => a.id === newAccount) ? newAccount : null;
  const activePmAgent = state.agents.find((a) => a.active && a.role === "orchestrator");
  const filtered = boardScopeTasks.filter(
    (t) =>
      (!search ||
        `${t.id} ${t.title} ${t.repo}`
          .toLowerCase()
          .includes(search.toLowerCase())) &&
      (repoFilter === "all" || t.repo === repoFilter) &&
      (accountFilter === "all" || t.account === accountFilter) &&
      (priorityFilter === "all" || t.priority === priorityFilter) &&
      (!threadsOnly || t.messages.length > 0),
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
      dialog !== "account-login" ||
      !loginAccountId ||
      !loginFlow ||
      (loginFlow.phase !== "starting" &&
        loginFlow.phase !== "waiting-browser" &&
        loginFlow.phase !== "waiting-code" &&
        loginFlow.phase !== "verifying")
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
    if (page !== "Accounts" || connection !== "connected") return;
    const now = Date.now();
    const needsSync = state.accounts.some((acc) => {
      if (acc.authState !== "user-confirmed") return false;
      const live = runtime.liveQuotaByAccount?.[acc.id];
      if (!live) return true;
      const fetchedAtMs = Date.parse(live.fetchedAt);
      return Number.isNaN(fetchedAtMs) || now - fetchedAtMs > 60_000;
    });
    if (!needsSync) return;
    let cancelled = false;
    setQuotaRefreshing(true);
    void refreshAccountQuota().then(() => {
      if (!cancelled) setQuotaRefreshing(false);
    });
    return () => {
      cancelled = true;
    };
  }, [page, connection, state.accounts, runtime.liveQuotaByAccount, refreshAccountQuota]);

  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const input =
        e.target instanceof HTMLElement &&
        !!e.target.closest("input,textarea,select,[contenteditable=true]");
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setDialog("search");
      } else if (e.key === "Escape" && !dialog && selected) {
        setSelected(null);
        setFullTask(false);
        opener.current?.focus();
      } else if (e.key === "n" && !input && !dialog) {
        e.preventDefault();
        setDialog("new");
      } else if (e.key === "?" && !input && !dialog) {
        e.preventDefault();
        setDialog("shortcuts");
      }
    };
    document.addEventListener("keydown", handle);
    return () => document.removeEventListener("keydown", handle);
  }, [dialog, selected]);

  const rooms = projectRooms(state, activeProjectId);
  const currentRoom = rooms.find(r => r.id === selectedRoomId && !r.archived) ?? rooms.find(r => !r.archived)!;
  const activeRoomId = currentRoom?.id ?? generalRoomId(activeProjectId);
  useEffect(()=>{
    setLinkedRoomMessage(undefined);
    if(page!=="Team room"||!studioLocation.sourceMessageId||!studioLocation.divisionId)return;
    const controller=new AbortController();
    fetch(`/api/projects/${encodeURIComponent(activeProjectId)}/studio/divisions/${encodeURIComponent(studioLocation.divisionId)}/messages/${encodeURIComponent(studioLocation.sourceMessageId)}`,{credentials:"same-origin",signal:controller.signal})
      .then(async response=>{if(!response.ok)throw new Error("Source unavailable");return response.json() as Promise<{message:RoomMessage}>;})
      .then(({message})=>{if(!controller.signal.aborted&&message.projectId===activeProjectId&&message.roomId===activeRoomId)setLinkedRoomMessage(message);})
      .catch(()=>{if(!controller.signal.aborted)setToast("Source discussion message is unavailable. The saved document remains available.");});
    return()=>controller.abort();
  },[page,activeProjectId,activeRoomId,studioLocation.sourceMessageId,studioLocation.divisionId]);
  const activeRoomRef = useRef(activeRoomId);
  activeRoomRef.current = activeRoomId;
  const projectActiveRoomTurns = runtime.activeRoomTurns.filter(
    (t) => t.projectId === activeProjectId && t.roomId === activeRoomId,
  );
  const members = currentRoom ? roomAgents(state, currentRoom) : [];
  const activeAgents = members.filter((a) => a.active);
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

  const refreshRoom = async (targetProject = activeProjectId) => {
    const res = await fetchRoomMessages(targetProject, activeRoomId);
    if (res && activeRoomRef.current === activeRoomId) {
      setRoomMessages(res.messages);
    }
  };

  useEffect(() => {
    setRoomMessages([]);
  }, [activeProjectId, activeRoomId]);

  useEffect(() => {
    if (page !== "Team room") return;
    let active = true;
    setRoomLoading((prev) => (roomMessages.length === 0 ? true : prev));
    void fetchRoomMessages(activeProjectId, activeRoomId).then((res) => {
      if (!active) return;
      setRoomLoading(false);
      if (res) setRoomMessages(res.messages);
    });
    return () => {
      active = false;
    };
  }, [page, activeProjectId, activeRoomId, version, runtime.activeRoomTurns.length, fetchRoomMessages]);

  useEffect(() => {
    if (page !== "Team room" || !roomFeedRef.current || studioLocation.sourceMessageId) return;
    roomFeedRef.current.scrollTop = roomFeedRef.current.scrollHeight;
  }, [page, roomMessages.length]);

  function insertMention(handle: string) {
    setRoomInput((prev) => {
      const m = prev.match(/(?:^|\s)@([a-z0-9_-]*)$/i);
      if (m) {
        const leadingSpace = prev.slice(
          0,
          prev.length - m[0].length + (m[0].startsWith(" ") || m[0].startsWith("\n") ? 1 : 0),
        );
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
    const res = await postRoomMessage(activeProjectId, text, overrideAuto ?? roomAutoDelegate, activeRoomId);
    setRoomSending(false);
    if (res) {
      if (!overrideText) setRoomInput("");
      await refreshRoom(activeProjectId);
    }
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
    if (!res.ok) return;
    setToast(`${task.id} moved to ${to}.`);
  }

  function clearDismissibleError() {
    if (statusKind !== "unknown") clearError();
  }

  function openDialog(next: string) {
    clearDismissibleError();
    setDialog(next);
  }

  function closeDialog() {
    clearDismissibleError();
    setDialog(null);
  }

  function goStudio(next: StudioLocation) {
    if(next.view!=="new-result")setStudioSourceMessage(undefined);
    if(next.view==="discussion"&&!next.divisionId){const general=studio.bindings.find(b=>b.projectId===activeProjectId&&b.roomId===generalRoomId(activeProjectId));if(general)next={...next,divisionId:general.divisionId};}
    const binding=studio.bindings.find(b=>b.projectId===activeProjectId&&b.divisionId===next.divisionId);
    if(next.divisionId&&!binding){setStudioLocation({view:"today"});setPage("Studio");return;}
    if(binding)setSelectedRoomId(binding.roomId);
    const mapped=next.view==="issues"?{...next,view:"board"}:next;
    setStudioLocation(mapped);setPage(mapped.view==="board"?"Board":mapped.view==="discussion"?"Team room":mapped.view==="workflow"?"Workflow":mapped.view==="project-context"?"Context":"Studio");
    setSelected(null);setSearch("");clearDismissibleError();
    window.location.hash=studioHash(activeProjectId,mapped);
  }
  useEffect(()=>{
    const applyRoute=()=>{const utility=/^#\/workspace\/([^/?]+)(?:\?.*)?$/.exec(window.location.hash);if(utility){try{const next=decodeURIComponent(utility[1]);if(["Accounts","Agent presets","Activity","Docs","Settings"].includes(next))setPage(next as Page);}catch{}return;}const route=parseStudioHash(window.location.hash);if(!route||!state.projects.some(p=>p.id===route.projectId))return;
      const current=studioFor(state),binding=current.bindings.find(b=>b.projectId===route.projectId&&b.divisionId===route.location.divisionId);
      const next=route.location.divisionId&&!binding?{view:"today"}:route.location;
      setProject(route.projectId);setStudioLocation(next);if(binding)setSelectedRoomId(binding.roomId);
      setPage(next.view==="board"?"Board":next.view==="discussion"?"Team room":next.view==="workflow"?"Workflow":next.view==="project-context"?"Context":"Studio");
    };
    applyRoute();window.addEventListener("hashchange",applyRoute);return()=>window.removeEventListener("hashchange",applyRoute);
  },[state.projects.map(p=>p.id).join(","),state.studio?.bindings.length]);
  useEffect(()=>{
    const media=window.matchMedia("(prefers-color-scheme: light)");
    const applyTheme=()=>{document.documentElement.dataset.studioTheme=studioSettings.theme==="system"?(media.matches?"light":"dark"):studioSettings.theme;document.documentElement.lang=studioSettings.language;};
    applyTheme();media.addEventListener("change",applyTheme);return()=>media.removeEventListener("change",applyTheme);
  },[studioSettings.theme,studioSettings.language]);

  function navigate(next: Page) {
    if(next === "Studio"){goStudio({view:"today"});return;}
    if(next === "Board"){goStudio({view:"board"});return;}
    if(next === "Team room"){const b=studio.bindings.find(b=>b.projectId===activeProjectId&&b.roomId===activeRoomId);goStudio({view:"discussion",divisionId:b?.divisionId});return;}
    if(next === "Workflow"){goStudio({view:"workflow"});return;}
    if(next === "Context"){goStudio({view:"project-context"});return;}
    clearDismissibleError();setPage(next);setSelected(null);setFullTask(false);setSearch("");
    window.location.hash="#/workspace/"+encodeURIComponent(next);
  }

  function switchProject(next: string) {
    setStudioLocation({view:"today"}); setPage("Studio"); window.location.hash=studioHash(next,{view:"today"});
    clearDismissibleError();
    setProject(next);
    setSelected(null);
    setSearch("");
    setRepoFilter("all");
    setAccountFilter("all");
    setPriorityFilter("all");
    setThreadsOnly(false);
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
        ...(r.initGit ? { initGit: true } : {}),
      }))
      .filter((r) => r.name);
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
    if (created) { switchProject(created.id); setStudioLocation({view:"divisions"}); setPage("Studio"); window.location.hash=studioHash(created.id,{view:"divisions"}); }
    setToast("Project created.");
  }

  async function createTask(e: FormEvent, options?: { kind: "coding" | "artifact"; roomId: string; agentId?: string; reviewerAgentId?: string }) {
    e.preventDefault();
    if (!newTitle.trim() || saving) return;
    const beforeIds = new Set(state.tasks.map((t) => t.id));
    const res = await execute({
      type: "task.create",
      project: activeProjectId,
      title: newTitle.trim(),
      repo: options?.kind === "artifact" ? "artifacts" : effectiveNewRepo,
      account: effectiveNewAccount,
      ...options,
      ...(!options && divisionBinding ? {roomId: divisionBinding.roomId} : {}),
      ...(selectedDivision && studioLocation.initiativeId && (!options || options.roomId===divisionBinding?.roomId) ? {initiativeId:studioLocation.initiativeId} : {}),
    });
    if (!res.ok) return;
    const created = res.envelope.state.tasks.find((t) => !beforeIds.has(t.id));
    setDialog(null);
    setNewTitle("");
    if (created) {
      openTask(created.id);
    }
    setToast("Task added to backlog.");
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
    setToast(`Added ${cleanDrafts.length} tasks to backlog.`);
  }

  function openHandoff(task: Task) {
    clearDismissibleError();
    const rev = state.contextRevisions[task.project] ?? 1;
    const proj = state.projects.find((item) => item.id === task.project) ?? p;
    const eligible = state.agents.filter((ag) => {
      if (ag.id === task.agentId || ag.role === "orchestrator") return false;
      if (!task.automation) return true;
      if (ag.role === "reviewer") return ag.id !== task.automation.developerAgentId;
      return ["developer", "custom"].includes(ag.role) && ag.id !== task.automation.reviewerAgentId;
    });
    const nextAgent =
      (task.blocked === "Account limit"
        ? eligible.find((ag) => ag.active && ag.accountId !== task.account) ??
          eligible.find((ag) => ag.accountId !== task.account)
        : undefined) ??
      eligible.find((ag) => ag.active && ag.accountId !== task.account) ??
      eligible.find((ag) => ag.active) ??
      eligible[0];
    setHandoffAgentId(nextAgent?.id ?? "");
    setHandoffText(
      `Goal: ${task.title}\n\nProject: ${proj.name}\nRepository: ${task.repo}\nContext revision: ${rev}\n\nProgress: ${task.messages.length ? "See the source conversation for the latest reported progress." : "No work has been reported yet."}\nChecks recorded: ${task.checks}\n\nRemaining: complete the acceptance criteria and record evidence. Changes in the source worktree are not assumed merged.`,
    );
    setDialog("handoff");
  }

  function openDeleteTask(task: Task) {
    clearDismissibleError();
    setDeleteTargetId(task.id);
    setDeleteDirtyWarning(false);
    setDeleteForceWorktree(false);
    openDialog("delete-task");
  }

  async function confirmDeleteTask() {
    if (!deleteTarget || saving) return;
    const deletedId = deleteTarget.id;
    const hasWorktree = Boolean(deleteTarget.worktree?.path);
    const res = await execute({
      type: "task.delete",
      taskId: deletedId,
      ...(hasWorktree
        ? {
            removeWorktree: true,
            ...(deleteForceWorktree ? { forceWorktree: true } : {}),
          }
        : {}),
    });
    if (res.ok) {
      if (selected === deletedId) {
        setSelected(null);
        setFullTask(false);
      }
      setDialog(null);
      setDeleteTargetId(null);
      setDeleteDirtyWarning(false);
      setDeleteForceWorktree(false);
      setToast(`Deleted ${deletedId}.`);
    } else if (res.code === "WORKTREE_DIRTY") {
      clearError();
      setDeleteDirtyWarning(true);
    }
  }

  async function confirmHandoff() {
    if (!current || saving || !handoffAgentId || !handoffText.trim()) return;
    const destAgent = state.agents.find((ag) => ag.id === handoffAgentId);
    if (!destAgent) return;
    const res = await execute({
      type: "handoff.approve",
      taskId: current.id,
      agentId: destAgent.id,
      account: destAgent.accountId,
      text: handoffText.trim(),
    });
    if (!res.ok) return;
    setDialog(null);
    setTab("Conversation");
    setToast(`Handoff approved for @${destAgent.handle}.`);
  }

  async function sendMessage(text: string): Promise<boolean> {
    if (!current || !text.trim() || saving) return false;
    if (!current.account) {
      setToast("Assign an account in Overview first.");
      return false;
    }
    const pmHandle = activePmAgent?.handle ?? "pm";
    const escapedPmHandle = pmHandle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const isPmDirection = new RegExp(`^@${escapedPmHandle}(?=$|[\\s,:])`, "i").test(text.trim());
    if (current.automation || runtime.activeRuns.some(r => r.taskId === current.id) || isPmDirection) {
      const ok = await interruptTask(current.id, text);
      if (ok) setToast(isPmDirection ? `Direction sent to @${pmHandle}.` : "Human instruction sent. Earlier work is superseded.");
      return ok;
    }
    const res = await execute({
      type: "instruction.queue",
      taskId: current.id,
      text: text.trim(),
    });
    if (!res.ok) return false;
    setToast("Instruction queued.");
    return true;
  }

  async function cancelQueuedInstruction(instructionId: string) {
    if (saving) return;
    const res = await execute({
      type: "instruction.cancel",
      instructionId,
    });
    if (!res.ok) return;
    setToast("Instruction cancelled.");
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
    Studio: <LayoutGrid size={16} />,
    Board: <LayoutGrid size={16} />,
    "Team room": <MessagesSquare size={16} />,
    Workflow: <GitBranch size={16} />,
    Context: <BookOpen size={16} />,
    Activity: <ActivityIcon size={16} />,
    Accounts: <KeyRound size={16} />,
    "Agent presets": <Bot size={16} />,
    Docs: <BookText size={16} />,
    Settings: <Settings2 size={16} />,
  };

  const sidebar = (mobile = false) => (
      <Sidebar
        studioNavigation={<StudioSidebar state={state} projectId={activeProjectId} location={["Studio","Board","Team room","Workflow","Context"].includes(page)?studioLocation:{view:"utility"}} onNavigate={next => { goStudio(next); if(mobile)setNavigationOpen(false); }} />}
        projects={state.projects}
        activeProjectId={activeProjectId}
        page={page}
        tasks={tasks}
        projectActiveRoomTurnsCount={projectActiveRoomTurns.length}
        accountsCount={state.accounts.length}
        agentsCount={state.agents.length}
        navIcon={navIcon}
        onNavigate={(next) => { navigate(next); if (mobile) setNavigationOpen(false); }}
        onSwitchProject={(id) => { switchProject(id); if (mobile) setNavigationOpen(false); }}
        onAddProject={() => { setNavigationOpen(false); openDialog("new-project"); }}
        onOpenSearch={() => { setNavigationOpen(false); openDialog("search"); }}
      />
  );

  return (
    <ModalFocusContext.Provider value={modalOpener}>
    <div
      className={`app ${collapsed ? "sidebar-collapsed" : ""} ${state.compact ? "compact" : ""}`}
      onClickCapture={(event) => {
        if (event.target instanceof Element && !event.target.closest('[role="dialog"], .dialog-overlay, .navigation-overlay')) {
          modalOpener.current = event.target.closest<HTMLElement>('button, a, input, textarea, select, [tabindex]') ?? document.activeElement as HTMLElement;
        }
      }}
      onKeyDownCapture={(event) => {
        if (event.target instanceof Element && !event.target.closest('[role="dialog"]')) modalOpener.current = document.activeElement as HTMLElement;
      }}
    >
      <a className="skip-link" href="#main-content">
        Skip to workspace
      </a>
      <div className="desktop-navigation">{sidebar()}</div>
      <Dialog.Root open={navigationOpen} onOpenChange={setNavigationOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="navigation-overlay" />
          <Dialog.Content className="mobile-navigation" aria-describedby={undefined} onCloseAutoFocus={(event) => {
            event.preventDefault();
            document.querySelector<HTMLButtonElement>(".mobile-navigation-trigger")?.focus();
          }}>
            <Dialog.Title className="sr-only">Workspace navigation</Dialog.Title>
            <Dialog.Close className="icon-button navigation-close" aria-label="Close navigation"><X size={18} /></Dialog.Close>
            {sidebar(true)}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <div className="workspace">
        <Topbar
          studioTitle={["Studio","Board","Team room"].includes(page) ? [selectedDivision?.name, studioT(({today:"Today",board:selectedDivision?"Board":"Project Board",discussion:"Discussion",results:selectedDivision?"Results":"All Results",approvals:"Approvals",projects:"Projects",context:"Context",overview:"Overview",team:"Team",divisions:"Manage divisions", "studio-settings":"Project settings"} as Record<string,string>)[studioLocation.view] ?? studioLocation.view)].filter(Boolean).join(" / ") : undefined}
          collapsed={collapsed}
          onToggleCollapse={() => setCollapsed(!collapsed)}
          onOpenNavigation={() => setNavigationOpen(true)}
          project={p}
          page={page}
          connection={connection}
          runtimeConnected={runtime.connected}
          activeRunsCount={runtime.activeRuns.length + runtime.activeRoomTurns.filter(t => t.state === "running").length}
          maxConcurrency={runtime.maxConcurrency}
          onReconnect={reconnect}
          onOpenAgentsModal={() => openDialog("agents")}
        />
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
              <div className="service-banner-body">
                <strong>
                  {statusKind === "unknown"
                    ? "Save outcome unknown"
                    : statusKind === "conflict"
                      ? "Workspace conflict"
                      : connection === "offline"
                        ? "Local service offline"
                        : "Action could not be completed"}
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

          {(page === "Board" || page === "Team room") && (
            <ProjectReadiness key={p.id} steps={projectSetup(p, state.accounts, state.agents, runtime, tasks)} hasWork={tasks.length > 0} onAction={(action) => {
              if (action === "project") openEditProject();
              else if (action === "accounts") navigate("Accounts");
              else if (action === "agents") navigate("Agent presets");
              else { setGoal(""); setMode(currentWorkflowMode); openDialog("plan"); }
            }} />
          )}

          {page === "Studio" && <StudioPage key={activeProjectId+":"+studioLocation.view+":"+(studioLocation.divisionId??"")+":"+(studioSourceMessage?.id??"")} state={state} project={p} location={studioLocation} runtime={runtime} saving={saving} execute={execute} sourceMessage={studioSourceMessage} onNavigate={goStudio} onOpenTask={openTask} onProjectContext={()=>navigate("Context")} onEditProject={openEditProject} onManageAccounts={()=>navigate("Accounts")} />}
          {page === "Board" && <div className="studio-board-scope"><div><span className="studio-eyebrow">{selectedDivision?.name ?? "Project Board"}</span><p>{selectedDivision ? "Tasks scoped to this division; scheduler controls apply to the whole project" : "Work across all project divisions"}</p></div><label>Division<select value={selectedDivision?.id??""} onChange={e=>goStudio({view:"board",...(e.target.value?{divisionId:e.target.value}:{})})}><option value="">All divisions</option>{studio.bindings.filter(b=>b.projectId===activeProjectId).map(b=>studio.divisions.find(d=>d.id===b.divisionId)!).filter(d=>d&&!d.archived).map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label><label>Initiative<select value={studioLocation.initiativeId??""} onChange={e=>goStudio({...studioLocation,view:"board",initiativeId:e.target.value||undefined})}><option value="">All initiatives</option>{divisionInitiatives.map(i=><option key={i.id} value={i.id}>{i.title}</option>)}</select></label></div>}
          {page === "Board" && (
            <BoardPage
              divisionNames={Object.fromEntries(studio.bindings.filter(b=>b.projectId===activeProjectId).map(b=>[b.roomId,studio.divisions.find(d=>d.id===b.divisionId)?.name??"General"]))}
              initiativeNames={Object.fromEntries(studio.initiatives.map(i=>[i.id,i.title]))}
              project={p}
              runtime={runtime}
              accounts={state.accounts}
              agents={state.agents}
              tasks={boardScopeTasks}
              allTasks={state.tasks}
              filtered={filtered}
              selected={selected}
              activeRuns={runtime.activeRuns}
              activeChecks={runtime.activeChecks}
              activeChecksCount={runtime.activeChecks.length}
              currentWorkflowMode={currentWorkflowMode}
              isSchedulerActive={isSchedulerActive}
              saving={saving}
              workflowBusy={workflowBusy}
              compact={state.compact}
              search={search}
              filterOpen={filterOpen}
              filterCount={filterCount}
              repoFilter={repoFilter}
              accountFilter={accountFilter}
              priorityFilter={priorityFilter}
              threadsOnly={threadsOnly}
              onSetWorkflowBusy={setWorkflowBusy}
              onEditProject={openEditProject}
              onOpenPlan={() => {
                if(selectedDivision){const initiative=studio.initiatives.find(i=>i.id===studioLocation.initiativeId);goStudio({view:"discussion",divisionId:selectedDivision.id,initiativeId:initiative?.id});setRoomDelegateGoal(initiative?`Plan work for initiative ${initiative.title} (initiativeId: ${initiative.id}). ${initiative.description}`:"");openDialog("room-delegate");return;}
                setGoal("");
                setMode(currentWorkflowMode);
                openDialog("plan");
              }}
              onNewTask={() => openDialog("new")}
              onOpenTask={openTask}
              onMoveTask={moveTask}
              onDeleteTask={openDeleteTask}
              onExecute={execute}
              onPauseScheduler={pauseWorkflowScheduler}
              onStartScheduler={startWorkflowScheduler}
              onRunWorkflowStep={runWorkflowStep}
              onSearchChange={setSearch}
              onToggleFilter={() => setFilterOpen(!filterOpen)}
              onRepoFilterChange={setRepoFilter}
              onAccountFilterChange={setAccountFilter}
              onPriorityFilterChange={setPriorityFilter}
              onToggleThreadsOnly={() => setThreadsOnly((prev) => !prev)}
              onClearFilters={() => {
                setRepoFilter("all");
                setAccountFilter("all");
                setPriorityFilter("all");
                setThreadsOnly(false);
              }}
              onToast={setToast}
            />
          )}

          {page === "Context" && (
            <ContextPage
              project={p}
              projectRevision={projectRevision}
              tasks={tasks}
              projectIndex={projectIndex}
              indexLoading={indexLoading}
              saving={saving}
              onClearError={clearError}
              onOpenEditProject={openEditProject}
              onExecute={execute}
              onToast={setToast}
            />
          )}

          {page === "Accounts" && (
            <AccountsPage
              accounts={state.accounts}
              runtime={runtime}
              saving={saving}
              quotaRefreshing={quotaRefreshing}
              onTriggerQuotaRefresh={triggerQuotaRefresh}
              onOpenNewAccount={() => openDialog("new-account")}
              onOpenAccountLogin={openAccountLogin}
              onOpenEditAccount={openEditAccount}
              onExecute={execute}
              onToast={setToast}
            />
          )}

          {page === "Activity" && <ActivityPage activity={state.activity} tasks={state.tasks} onOpenTask={(task) => { setProject(task.project); navigate("Board"); openTask(task.id); }} />}

          {page === "Team room" && (
            <TeamRoomPage
              key={activeRoomId}
              onSaveResult={message=>{setStudioSourceMessage(message);const binding=studio.bindings.find(b=>b.projectId===activeProjectId&&b.roomId===activeRoomId);goStudio({view:"new-result",divisionId:binding?.divisionId});}}
              roomName={currentRoom?.name ?? "General"}
              controls={<div className="studio-actions"><button className="button subtle sm" onClick={()=>{const b=studio.bindings.find(b=>b.projectId===activeProjectId&&b.roomId===activeRoomId);goStudio({view:"team",divisionId:b?.divisionId});}}>Team</button><button className="button subtle sm" onClick={()=>{const b=studio.bindings.find(b=>b.projectId===activeProjectId&&b.roomId===activeRoomId);goStudio({view:"division-settings",divisionId:b?.divisionId});}}>Division settings</button><button className="button subtle sm" onClick={()=>navigate("Workflow")}>Workflow</button></div>}
              projectId={activeProjectId}
              currentProject={p}
              accounts={state.accounts}
              agents={members}
              activeAgents={activeAgents}
              timezone={studioSettings.timezone}
              focusedMessageId={studioLocation.sourceMessageId}
              roomMessages={linkedRoomMessage && !roomMessages.some(m=>m.id===linkedRoomMessage.id) ? [...roomMessages,linkedRoomMessage].sort((a,b)=>a.time.localeCompare(b.time)) : roomMessages}
              roomLoading={roomLoading}
              roomInput={roomInput}
              roomAutoDelegate={roomAutoDelegate}
              roomSending={roomSending}
              saving={saving}
              projectActiveRoomTurns={projectActiveRoomTurns}
              mentionPrefix={mentionPrefix}
              mentionSuggestions={mentionSuggestions}
              roomCreatingTaskMsgId={roomCreatingTaskMsgId}
              roomFeedRef={roomFeedRef}
              roomComposerRef={roomComposerRef}
              onSetRoomAutoDelegate={setRoomAutoDelegate}
              onSetRoomInput={setRoomInput}
              onOpenDelegateModal={() => {
                clearDismissibleError();
                setRoomDelegateGoal("");
                setDialog("room-delegate");
              }}
              onStopRoomTurns={projectId => stopRoomTurns(projectId, activeRoomId)}
              onClearRoomMessages={async (targetProjectId) => {
                const ok = await clearRoomMessages(targetProjectId);
                if (ok) setRoomMessages([]);
                return ok;
              }}
              onRefreshRoom={refreshRoom}
              onSendRoomMessage={sendRoomMessage}
              onInsertMention={insertMention}
              onCreateTasksFromRoomMessage={async (messageId) => {
                setRoomCreatingTaskMsgId(messageId);
                const res = await createTasksFromRoomMessage(activeProjectId, messageId, activeRoomId);
                setRoomCreatingTaskMsgId(null);
                if (res) {
                  await refreshRoom(activeProjectId);
                  setToast(
                    `Created ${res.createdTasks.length} Kanban ${
                      res.createdTasks.length === 1 ? "task" : "tasks"
                    } from PM delegation.`,
                  );
                }
              }}
              onOpenDelegatedTask={(tid) => {
                setPage("Board");
                setSelected(tid);
                setTab("Overview");
              }}
              onManageAgents={() => navigate("Agent presets")}
              onToast={setToast}
            />
          )}

          {page === "Agent presets" && (
            <AgentsPage
              accounts={state.accounts}
              agents={state.agents}
              saving={saving}
              onOpenAddAgent={openAddAgent}
              onOpenEditAgent={openEditAgent}
              onExecute={execute}
              onToast={setToast}
            />
          )}

          {page === "Workflow" && (
            <WorkflowPage
              project={p}
              rooms={rooms}
              tasks={tasks}
              agents={state.agents}
              accounts={state.accounts}
              runtime={runtime}
              saving={saving}
              workflowBusy={workflowBusy}
              onSetWorkflowBusy={setWorkflowBusy}
              onFetchProjectWorkflow={fetchProjectWorkflow}
              onApproveRoomPlan={async (roomId, messageId) => {
                const res = await createTasksFromRoomMessage(activeProjectId, messageId, roomId);
                if (!res) return false;
                setToast(
                  `Created ${res.createdTasks.length} ${
                    res.createdTasks.length === 1 ? "task" : "tasks"
                  } from coordinator plan.`,
                );
                return true;
              }}
              onRunWorkflowStep={runWorkflowStep}
              onStartScheduler={startWorkflowScheduler}
              onPauseScheduler={pauseWorkflowScheduler}
              onDispatchTask={dispatchInstruction}
              onStopRun={stopRun}
              onStopCheck={stopTaskCheck}
              onOpenTask={(taskId) => {
                setPage("Board");
                openTask(taskId);
              }}
              onOpenRoom={(roomId) => {
                const b=studio.bindings.find(b=>b.projectId===activeProjectId&&b.roomId===roomId);goStudio({view:"discussion",divisionId:b?.divisionId});
              }}
              onToast={setToast}
            />
          )}

          {page === "Docs" && <DocsPage onNavigate={navigate} onOpenAction={action => {
            if (action.page !== "Studio") { navigate(action.page); return; }
            const binding = studio.bindings.find(b => b.projectId === activeProjectId && (
              action.general ? b.roomId === generalRoomId(activeProjectId) : action.template ? studio.divisions.some(d => d.id === b.divisionId && d.template === action.template && !d.archived) : false
            ));
            if ((action.general || action.template) && !binding) { goStudio({view:"divisions"}); return; }
            goStudio({view:action.studioView ?? "today", ...(binding ? {divisionId:binding.divisionId} : {})});
          }} />}

          {page === "Settings" && (
            <SettingsPage
              compact={state.compact}
              notifications={state.notifications}
              saving={saving}
              connection={connection}
              runtime={runtime}
              onExecute={execute}
              onOpenReset={() => openDialog("reset")}
            />
          )}
        </main>
        <StatusBar
          connection={connection}
          saving={saving}
          runtimeConnected={runtime.connected}
          runtime={runtime}
          projectName={p.name}
          projectRevision={projectRevision}
          repoCount={p.repos.length}
          onOpenShortcuts={() => setDialog("shortcuts")}
        />
      </div>

      {current && (
        <TaskDrawer
          scopeControls={<StudioTaskScope key={current.id+":"+(current.roomId??"")+":"+(current.initiativeId??"")} state={state} task={current} saving={saving} execute={execute}/>}
          current={current}
          currentProject={currentProject}
          taskProjectRevision={taskProjectRevision}
          accounts={state.accounts}
          agents={state.agents}
          allTasks={state.tasks}
          tab={tab}
          fullTask={fullTask}
          closeTaskButton={closeTaskButton}
          saving={saving}
          runtime={runtime}
          changesLoading={changesLoading}
          taskChanges={taskChanges}
          checksLoading={checksLoading}
          taskChecks={taskChecks}
          checkCommandDraft={checkCommandDraft}
          checkBusy={checkBusy}
          indexLoading={indexLoading}
          projectIndex={projectIndex}
          composerDraft={composerDrafts[current.id] ?? ""}
          onChangeTab={setTab}
          onToggleFullTask={() => setFullTask(!fullTask)}
          onClose={closeTask}
          onChangeCheckCommandDraft={setCheckCommandDraft}
          onSetCheckBusy={setCheckBusy}
          onRunTaskCheck={runTaskCheck}
          onStopTaskCheck={stopTaskCheck}
          onFetchTaskChecks={fetchTaskChecks}
          onSetTaskChecks={setTaskChecks}
          onExecute={execute}
          onMoveTask={moveTask}
          onOpenTask={openTask}
          onOpenEditBrief={() => {
            clearDismissibleError();
            setEditDescription(current.description);
            setEditCriteria(current.acceptance.join("\n"));
            setEditDependencies([...current.dependencies]);
            setDialog("edit-task");
          }}
          onOpenHandoff={openHandoff}
          onRequestDeleteTask={openDeleteTask}
          onOpenEditProject={openEditProject}
          onComposerDraftChange={(value) =>
            setComposerDrafts((prev) => ({ ...prev, [current.id]: value }))
          }
          onSendMessage={sendMessage}
          onDispatchInstruction={dispatchInstruction}
          onStopRun={stopRun}
          onCancelQueuedInstruction={cancelQueuedInstruction}
          onOpenContextPacket={openContextPacket}
          onToast={setToast}
        />
      )}

      <BoardModals
        defaultRoomId={divisionBinding?.roomId}
        defaultWorkKind={selectedDivision && !["it","custom"].includes(selectedDivision.template) ? "artifact" : "coding"}
        rooms={projectRooms(state, activeProjectId)}
        dialog={dialog}
        current={current}
        currentProject={currentProject}
        project={p}
        accounts={state.accounts}
        agents={state.agents}
        tasks={state.tasks}
        taskProjectRevision={taskProjectRevision}
        runtime={runtime}
        saving={saving}
        error={error}
        editDescription={editDescription}
        editCriteria={editCriteria}
        editDependencies={editDependencies}
        newTitle={newTitle}
        effectiveNewRepo={effectiveNewRepo}
        newAccount={effectiveNewAccount}
        goal={goal}
        mode={mode}
        effectivePlannerAccount={effectivePlannerAccount}
        drafts={drafts}
        defaultPrimaryAccount={defaultPrimaryAccount}
        handoffAgentId={handoffAgentId}
        handoffText={handoffText}
        deleteTarget={deleteTarget}
        deleteDirtyWarning={deleteDirtyWarning}
        deleteForceWorktree={deleteForceWorktree}
        onClose={closeDialog}
        onEditDescriptionChange={setEditDescription}
        onEditCriteriaChange={setEditCriteria}
        onEditDependenciesChange={setEditDependencies}
        onNewTitleChange={setNewTitle}
        onNewRepoChange={setNewRepo}
        onNewAccountChange={setNewAccount}
        onCreateTask={createTask}
        onGoalChange={setGoal}
        onModeChange={setMode}
        onPlannerAccountChange={setPlannerAccount}
        onGeneratePlan={generatePlan}
        onDraftsChange={setDrafts}
        onApprovePlan={approvePlan}
        onHandoffAgentChange={setHandoffAgentId}
        onHandoffTextChange={setHandoffText}
        onConfirmHandoff={confirmHandoff}
        onDeleteForceWorktreeChange={setDeleteForceWorktree}
        onConfirmDeleteTask={confirmDeleteTask}
        onExecute={execute}
        onStopRun={stopRun}
        onDispatchParallel={dispatchParallel}
        onNavigateToAccounts={() => navigate("Accounts")}
        onToast={setToast}
      />

      <WorkspaceModals
        dialog={dialog}
        tasks={state.tasks}
        projects={state.projects}
        paletteSearch={paletteSearch}
        saving={saving}
        error={error}
        onClose={() => {
          closeDialog();
          setPaletteSearch("");
        }}
        onPaletteSearchChange={setPaletteSearch}
        onSelectSearchTask={(t) => {
          switchProject(t.project);
          setDialog(null);
          setPaletteSearch("");
          openTask(t.id);
        }}
        onSelectProject={(projectId) => {
          switchProject(projectId);
          setDialog(null);
          setPaletteSearch("");
        }}
        onSelectPage={(nextPage) => {
          navigate(nextPage);
          setDialog(null);
          setPaletteSearch("");
        }}
        onExecute={execute}
        onResetComplete={() => {
          setProject(state.projects[0]?.id ?? "commerce");
          setRoomMessages([]);
          setComposerDrafts({});
          setSelected(null);
        }}
        onToast={setToast}
      />

      <AccountModals
        dialog={dialog}
        accounts={state.accounts}
        runtime={runtime}
        saving={saving}
        error={error}
        loginAccountId={loginAccountId}
        loginProvider={loginProvider}
        loginMethod={loginMethod}
        loginFlow={loginFlow}
        loginCode={loginCode}
        loginBusy={loginBusy}
        loginModalError={loginModalError}
        loginLaunch={loginLaunch}
        editAccountId={editAccountId}
        editAccountName={editAccountName}
        editAccountLabel={editAccountLabel}
        editAccountColor={editAccountColor}
        editAccountProExpires={editAccountProExpires}
        newAccountName={newAccountName}
        newAccountLabel={newAccountLabel}
        newAccountProvider={newAccountProvider}
        newAccountProExpires={newAccountProExpires}
        onCloseDialog={closeDialog}
        onSetLoginAccountId={setLoginAccountId}
        onSetLoginProvider={setLoginProvider}
        onSetLoginMethod={setLoginMethod}
        onSetLoginFlow={setLoginFlow}
        onSetLoginCode={setLoginCode}
        onSetLoginBusy={setLoginBusy}
        onSetLoginModalError={setLoginModalError}
        onSetLoginLaunch={setLoginLaunch}
        onSetEditAccountId={setEditAccountId}
        onSetEditAccountName={setEditAccountName}
        onSetEditAccountLabel={setEditAccountLabel}
        onSetEditAccountColor={setEditAccountColor}
        onSetEditAccountProExpires={setEditAccountProExpires}
        onSetNewAccountName={setNewAccountName}
        onSetNewAccountLabel={setNewAccountLabel}
        onSetNewAccountProvider={setNewAccountProvider}
        onSetNewAccountProExpires={setNewAccountProExpires}
        onOpenAccountLogin={openAccountLogin}
        onStartAccountLogin={startAccountLogin}
        onCompleteAccountLogin={completeAccountLogin}
        onCancelAccountLogin={cancelAccountLogin}
        onLaunchAccountLogin={launchAccountLogin}
        onTriggerQuotaRefresh={triggerQuotaRefresh}
        onSaveAccountApiKey={saveAccountApiKey}
        onProbeProviderModels={probeProviderModels}
        onExecute={execute}
        onToast={setToast}
      />

      <ProjectModals
        dialog={dialog}
        project={p}
        isSchedulerActive={isSchedulerActive}
        saving={saving}
        error={error}
        pickingFolder={pickingFolder}
        newProjectName={newProjectName}
        newProjectDesc={newProjectDesc}
        newProjectColor={newProjectColor}
        newProjectMode={newProjectMode}
        newProjectRepos={newProjectRepos}
        editProjectName={editProjectName}
        editProjectDesc={editProjectDesc}
        editProjectMode={editProjectMode}
        editProjectRepos={editProjectRepos}
        onCloseDialog={closeDialog}
        onBrowseRepoFolder={handleBrowseRepoFolder}
        onCreateProject={createProject}
        onSetNewProjectName={setNewProjectName}
        onSetNewProjectDesc={setNewProjectDesc}
        onSetNewProjectColor={setNewProjectColor}
        onSetNewProjectMode={setNewProjectMode}
        onSetNewProjectRepos={setNewProjectRepos}
        onSetEditProjectName={setEditProjectName}
        onSetEditProjectDesc={setEditProjectDesc}
        onSetEditProjectMode={setEditProjectMode}
        onSetEditProjectRepos={setEditProjectRepos}
        onPauseScheduler={pauseWorkflowScheduler}
        onExecute={execute}
        onToast={setToast}
      />

      <ContextPacketModal
        open={dialog === "context-packet"}
        packetLoading={packetLoading}
        contextPacket={contextPacket}
        onClose={() => {
          setDialog(null);
          setContextPacket(null);
        }}
      />

      <AgentModals
        agentLabels={dialog === "edit-agent" ? state.agents.find(a => a.id === editAgentId) : undefined}
        dialog={dialog}
        accounts={state.accounts}
        saving={saving}
        error={error}
        newAgentHandle={newAgentHandle}
        newAgentName={newAgentName}
        newAgentRole={newAgentRole}
        newAgentAccountId={newAgentAccountId}
        newAgentModel={newAgentModel}
        newAgentColor={newAgentColor}
        newAgentSpecialty={newAgentSpecialty}
        newAgentPrompt={newAgentPrompt}
        editAgentId={editAgentId}
        editAgentHandle={editAgentHandle}
        editAgentName={editAgentName}
        editAgentRole={editAgentRole}
        editAgentAccountId={editAgentAccountId}
        editAgentModel={editAgentModel}
        editAgentColor={editAgentColor}
        editAgentSpecialty={editAgentSpecialty}
        editAgentPrompt={editAgentPrompt}
        editAgentActive={editAgentActive}
        onCloseDialog={closeDialog}
        onSetNewAgentHandle={setNewAgentHandle}
        onSetNewAgentName={setNewAgentName}
        onSetNewAgentRole={setNewAgentRole}
        onSetNewAgentAccountId={setNewAgentAccountId}
        onSetNewAgentModel={setNewAgentModel}
        onSetNewAgentColor={setNewAgentColor}
        onSetNewAgentSpecialty={setNewAgentSpecialty}
        onSetNewAgentPrompt={setNewAgentPrompt}
        onSetEditAgentId={setEditAgentId}
        onSetEditAgentHandle={setEditAgentHandle}
        onSetEditAgentName={setEditAgentName}
        onSetEditAgentRole={setEditAgentRole}
        onSetEditAgentAccountId={setEditAgentAccountId}
        onSetEditAgentModel={setEditAgentModel}
        onSetEditAgentColor={setEditAgentColor}
        onSetEditAgentSpecialty={setEditAgentSpecialty}
        onSetEditAgentPrompt={setEditAgentPrompt}
        onSetEditAgentActive={setEditAgentActive}
        onFetchAccountModels={fetchAccountModels}
        onExecute={execute}
        onToast={setToast}
      />

      <RoomDelegateModal
        open={dialog === "room-delegate"}
        projectName={p.name}
        workflowMode={currentWorkflowMode}
        roomDelegateGoal={roomDelegateGoal}
        roomAutoDelegate={roomAutoDelegate}
        roomSending={roomSending}
        error={error}
        onClose={closeDialog}
        onSetGoal={setRoomDelegateGoal}
        onSetAutoDelegate={setRoomAutoDelegate}
        onSubmit={async () => {
          if (!roomDelegateGoal.trim() || roomSending) return;
          setRoomSending(true);
          const res = await delegateToPmInRoom(
            activeProjectId,
            roomDelegateGoal.trim(),
            roomAutoDelegate,
            activeRoomId,
          );
          setRoomSending(false);
          if (!res) return;
          setDialog(null);
          setRoomDelegateGoal("");
          await refreshRoom(activeProjectId);
          setToast(`Delegation started with @${res.pmAgent.handle}.`);
        }}
      />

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
    </ModalFocusContext.Provider>
  );
}
