import { ArtifactResults } from "./ArtifactResults";
import { useEffect, useState } from "react";
import type { RefObject } from "react";
import {
  AlertCircle,
  BookOpen,
  Check,
  CheckCheck,
  ChevronRight,
  CircleCheck,
  CircleDashed,
  FileCode2,
  FileText,
  FolderGit2,
  GitBranch,
  LoaderCircle,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Square,
  Terminal,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { providerDisplayName } from "../../model";
import type {
  AccountId,
  AccountProfile,
  CheckRun,
  Project,
  ProjectIndexReport,
  RuntimeStatus,
  Status,
  Task,
  TaskChanges,
  WorkspaceAgent,
} from "./boardTypes";
import type { CommandResult } from "../../api/useWorkspace";
import type { ActiveRunSummary, WorkspaceCommand } from "../../../../shared/types/commands.ts";
import { Conversation } from "../../components/chat/Conversation";
import { DiffView, StatusIcon } from "../../components/common/ui";
import { taskSignal } from "../../lib/workspaceGuidance";
import { formatTime, statusClass } from "../../lib/format";

export function TaskDrawer({
  scopeControls,
  current,
  currentProject,
  taskProjectRevision,
  accounts,
  agents,
  allTasks,
  tab,
  fullTask,
  closeTaskButton,
  saving,
  runtime,
  changesLoading,
  taskChanges,
  checksLoading,
  taskChecks,
  checkCommandDraft,
  checkBusy,
  indexLoading,
  projectIndex,
  composerDraft,
  onChangeTab,
  onToggleFullTask,
  onClose,
  onChangeCheckCommandDraft,
  onSetCheckBusy,
  onRunTaskCheck,
  onStopTaskCheck,
  onFetchTaskChecks,
  onSetTaskChecks,
  onExecute,
  onMoveTask,
  onOpenTask,
  onOpenEditBrief,
  onOpenHandoff,
  onRequestDeleteTask,
  onOpenEditProject,
  onComposerDraftChange,
  onSendMessage,
  onDispatchInstruction,
  onStopRun,
  onCancelQueuedInstruction,
  onOpenContextPacket,
  onToast,
}: {
  scopeControls?: import('react').ReactNode;
  current: Task;
  currentProject: Project;
  taskProjectRevision: number;
  accounts: AccountProfile[];
  agents: WorkspaceAgent[];
  allTasks: Task[];
  tab: string;
  fullTask: boolean;
  closeTaskButton: RefObject<HTMLButtonElement | null>;
  saving: boolean;
  runtime: RuntimeStatus;
  changesLoading: boolean;
  taskChanges: TaskChanges | null;
  checksLoading: boolean;
  taskChecks: CheckRun[];
  checkCommandDraft: string;
  checkBusy: boolean;
  indexLoading: boolean;
  projectIndex: ProjectIndexReport | null;
  composerDraft: string;
  onChangeTab: (next: string) => void;
  onToggleFullTask: () => void;
  onClose: () => void;
  onChangeCheckCommandDraft: (next: string) => void;
  onSetCheckBusy: (busy: boolean) => void;
  onRunTaskCheck: (taskId: string, command: string) => Promise<CheckRun | null>;
  onStopTaskCheck: (checkId: string) => Promise<boolean>;
  onFetchTaskChecks: (taskId: string) => Promise<CheckRun[]>;
  onSetTaskChecks: (checks: CheckRun[]) => void;
  onExecute: (cmd: WorkspaceCommand) => Promise<CommandResult>;
  onMoveTask: (task: Task, to: Status) => Promise<void>;
  onOpenTask: (taskId: string, initialTab?: string) => void;
  onOpenEditBrief: () => void;
  onOpenHandoff: (task: Task) => void;
  onRequestDeleteTask: (task: Task) => void;
  onOpenEditProject: () => void;
  onComposerDraftChange: (value: string) => void;
  onSendMessage: (text: string) => Promise<boolean>;
  onDispatchInstruction: (opts: { taskId: string; dispatchId: string }) => Promise<ActiveRunSummary | null>;
  onStopRun: (runId: string) => Promise<boolean>;
  onCancelQueuedInstruction: (instructionId: string) => Promise<void>;
  onOpenContextPacket: (contextId: string) => Promise<void>;
  onToast: (message: string) => void;
}) {
  const [worktreeDirty, setWorktreeDirty] = useState(false);

  useEffect(() => {
    setWorktreeDirty(false);
  }, [current.id, current.worktree?.path]);

  const hasActiveRun = runtime.activeRuns.some((r) => r.taskId === current.id);
  const hasActiveCheck = runtime.activeChecks.some((c) => c.taskId === current.id);
  const hasPendingMessages = current.messages.some(
    (m) => m.delivery === "queued" || m.delivery === "running",
  );
  const deleteBlockedReason =
    hasActiveRun || current.status === "In progress"
      ? "Move out of In progress before deleting"
      : hasActiveCheck
        ? "Stop or wait for running check before deleting"
        : hasPendingMessages
          ? "Cancel queued instructions before deleting"
          : undefined;
  const canDeleteTask = !saving && !deleteBlockedReason;
  const signal = taskSignal(current, allTasks, runtime, accounts);

  return (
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
          type="button"
          className="icon-button task-full-toggle"
          aria-pressed={fullTask}
          aria-label={
            fullTask ? "Exit full task view" : "Open full task view"
          }
          onClick={onToggleFullTask}
        >
          {fullTask ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
        </button>
        <button
          className="icon-button"
          ref={closeTaskButton}
          onClick={onClose}
          aria-label="Close task"
        >
          <X size={18} />
        </button>
      </div>
      <div className="task-title" role="region" aria-label="Task summary" tabIndex={0}>
        <div className={`task-status ${statusClass(current.status)}`}>
          <StatusIcon status={current.status} />
          {current.status}
          {current.blocked && (
            <span className="badge amber">{current.blocked}</span>
          )}
        </div>
        <h2>{current.title}</h2>
        <div className={`task-signal ${signal.tone}`}><strong>{signal.title}</strong><p>{signal.detail}</p></div>
        <div className="task-repo">
          {current.kind === "artifact" ? <span>Local artifact files · independent review required</span> : <>
          <FolderGit2 size={13} />
          {current.repo}
          <span>·</span>
          <GitBranch size={13} />
          agentdeck/{current.id.toLowerCase()}</> }
        </div>
      </div>
      {scopeControls}
      <div className="task-tabs" role="tablist" aria-label="Task details">
        {["Overview", "Conversation", "Changes", "Context"].map((t) => (
          <button
            id={`tab-${t}`}
            role="tab"
            aria-selected={tab === t}
            tabIndex={tab === t ? 0 : -1}
            aria-controls="task-tab-content"
            key={t}
            onClick={() => onChangeTab(t)}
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
                onChangeTab(items[index]);
                document.getElementById("tab-" + items[index])?.focus();
              }
            }}
          >
            {t === "Changes" && current.kind === "artifact" ? "Deliverables" : t}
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
            <div className="brief-heading">
              <h3>Description</h3>
              <button
                type="button"
                className="text-button"
                disabled={saving || current.status === "Done"}
                title={current.status === "Done" ? "Reopen task to edit brief" : undefined}
                onClick={onOpenEditBrief}
              >
                Edit brief
              </button>
            </div>
            <p className="task-description">{current.description}</p>
            <h3>Completion requirements</h3>
            {current.acceptance.length === 0 && <p className="muted">Define what the finished result must include. Add completion requirements in the brief.</p>}
            <ul className="acceptance-list">
              {current.acceptance.map((a, i) => (
                <li key={i}>
                  <Square size={13} />
                  <span>{a}</span>
                </li>
              ))}
            </ul>
            <h3>Assignment</h3>
            <div className="task-properties">
              <label>
                Account
                <select
                  value={current.account ?? ""}
                  disabled={
                    saving ||
                    Boolean(current.automation) ||
                    current.status === "In progress" ||
                    current.status === "Done" ||
                    current.messages.length > 0
                  }
                  title={
                    current.automation ||
                    current.status === "In progress" ||
                    current.messages.length > 0
                      ? "Use Hand off task to change the account of an active, autonomous, or conversing task."
                      : undefined
                  }
                  onChange={(e) =>
                    void onExecute({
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
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {providerDisplayName(a.provider)} · {a.name}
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
                    Boolean(current.automation) ||
                    current.status === "In progress" ||
                    current.status === "Done" ||
                    current.messages.length > 0
                  }
                  title={
                    current.automation ||
                    current.status === "In progress" ||
                    current.messages.length > 0
                      ? "Use Hand off task to change the agent of an active, autonomous, or conversing task."
                      : undefined
                  }
                  onChange={(e) =>
                    void onExecute({
                      type: "task.update",
                      taskId: current.id,
                      patch: {
                        agentId: e.target.value || null,
                      },
                    })
                  }
                >
                  <option value="">Any / Account default</option>
                  {agents.map((ag) => (
                    <option key={ag.id} value={ag.id}>
                      @{ag.handle} · {ag.name}{ag.model ? ` (${ag.model})` : ""}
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
                    void onExecute({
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
            {(current.automation ||
              current.status === "In progress" ||
              current.messages.length > 0) &&
              current.status !== "Done" && (
                <p className="hint-inline">
                  {current.automation
                    ? "Autonomous task ownership changes require an explicit handoff."
                    : "Account changes on active conversations require an explicit handoff."}
                </p>
              )}
            {current.automation && <p className="hint-inline">Division workflow · {current.automation.phase} · review round {current.automation.round}</p>}
            {current.dependencies.length > 0 && (
              <>
                <h3>Tasks that must finish first</h3>
                {current.dependencies.map((dep) => (
                  <button
                    className="dependency"
                    key={dep}
                    onClick={() => onOpenTask(dep)}
                  >
                    <StatusIcon
                      status={
                        allTasks.find((t) => t.id === dep)?.status ??
                        "Backlog"
                      }
                    />
                    <span>{dep}</span>
                    {allTasks.find((t) => t.id === dep)?.title}
                    <ChevronRight size={13} />
                  </button>
                ))}
              </>
            )}
            <div className="task-action-group">
              {current.status === "Backlog" && (
                <button
                  className="button primary"
                  disabled={saving}
                  onClick={() => void onMoveTask(current, "Ready")}
                >
                  <Check size={14} />
                  Mark ready
                </button>
              )}
              {current.status === "Ready" && (
                <button
                  className="button primary"
                  disabled={saving}
                  onClick={() => void onMoveTask(current, "In progress")}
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
                    onClick={() => void onMoveTask(current, "Ready")}
                  >
                    <Pause size={14} />
                    Pause task
                  </button>
                  <button
                    className="button"
                    disabled={saving}
                    onClick={() => void onMoveTask(current, "Review")}
                  >
                    Prepare review
                  </button>
                </>
              )}
              {current.status === "Review" && (
                <button
                  className="button primary"
                  disabled={saving}
                  onClick={() => void onMoveTask(current, "Done")}
                >
                  <CheckCheck size={15} />
                  Accept result
                </button>
              )}
              {current.status === "Done" && (
                <button
                  className="button"
                  disabled={saving}
                  onClick={() => void onMoveTask(current, "Backlog")}
                >
                  Reopen to backlog
                </button>
              )}
              <button
                type="button"
                className="button"
                disabled={saving || current.status === "Done"}
                title={current.status === "Done" ? "Reopen task before handing off" : undefined}
                onClick={() => onOpenHandoff(current)}
              >
                <Users size={14} />
                Hand off task
              </button>
              <button
                type="button"
                className="button subtle"
                disabled={!canDeleteTask}
                title={deleteBlockedReason ?? "Delete task"}
                onClick={() => onRequestDeleteTask(current)}
              >
                <Trash2 size={14} />
                Delete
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
                  void onExecute({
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
              const isLocalWorkspace = linkedRepo?.kind === "local" || current.worktree?.kind === "local";
              if (!linkedRepo?.path && !current.worktree) return null;
              return (
                <div className="worktree-box">
                  <div className="worktree-header">
                    <GitBranch size={15} />
                    <strong>{isLocalWorkspace ? "Isolated local workspace" : "Isolated Git worktree"}</strong>
                  </div>
                  {current.worktree ? (
                    <>
                      <p className="muted-sm">
                        {current.worktree.branch} · {current.worktree.path}
                      </p>
                      <div className="worktree-actions">
                        <button
                          className="button subtle"
                          disabled={saving}
                          onClick={async () => {
                            const res = await onExecute({
                              type: "task.worktree.remove",
                              taskId: current.id,
                            });
                            if (res.ok) {
                              setWorktreeDirty(false);
                              onToast(isLocalWorkspace ? "Task workspace removed." : "Task worktree removed.");
                            } else if (res.code === "WORKTREE_DIRTY") {
                              setWorktreeDirty(true);
                            }
                          }}
                        >
                          {isLocalWorkspace ? "Remove workspace" : "Remove worktree"}
                        </button>
                        {worktreeDirty && (
                          <button
                            className="button danger"
                            disabled={saving}
                            onClick={async () => {
                              const res = await onExecute({
                                type: "task.worktree.remove",
                                taskId: current.id,
                                force: true,
                              });
                              if (res.ok) {
                                setWorktreeDirty(false);
                                onToast(isLocalWorkspace ? "Task workspace force-removed." : "Task worktree force-removed.");
                              }
                            }}
                          >
                            {isLocalWorkspace ? "Force remove workspace" : "Force remove worktree"}
                          </button>
                        )}
                      </div>
                    </>
                  ) : (
                    <div className="worktree-actions">
                      <button
                        className="button subtle"
                        disabled={saving}
                        onClick={async () => {
                          const res = await onExecute({
                            type: "task.worktree.create",
                            taskId: current.id,
                          });
                          if (res.ok) onToast(isLocalWorkspace ? "Isolated local workspace created." : "Isolated Git worktree created.");
                        }}
                      >
                        <GitBranch size={14} />
                        {isLocalWorkspace ? "Create workspace" : "Create worktree"}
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
            accountsList={accounts}
            agentsList={agents}
            activeRun={runtime.activeRuns.find((r) => r.taskId === current.id) ?? null}
            runtimeConnected={runtime.connected}
            revision={taskProjectRevision}
            saving={saving}
            draft={composerDraft}
            onDraftChange={onComposerDraftChange}
            onSend={onSendMessage}
            onRun={async (instructionId) => {
              const run = await onDispatchInstruction({
                dispatchId: instructionId,
                taskId: current.id,
              });
              if (run) {
                const runAgent = current.agentId
                  ? agents.find((a) => a.id === current.agentId)
                  : undefined;
                const runAcc = accounts.find((a) => a.id === run.accountId);
                onToast(
                  `Started ${current.id} on ${runAgent ? `@${runAgent.handle}` : runAcc?.name ?? run.profileId}.`,
                );
              }
            }}
            onStop={async (runId) => {
              if (await onStopRun(runId)) onToast(`Stop signal sent for ${current.id}.`);
            }}
            onCancel={(instructionId) => void onCancelQueuedInstruction(instructionId)}
            onInspect={() => onChangeTab("Context")}
            onInspectPacket={(contextId) => void onOpenContextPacket(contextId)}
            onHandoff={() => onOpenHandoff(current)}
          />
        )}
        {tab === "Changes" && (
          <>
            {current.kind === 'artifact' ? <ArtifactResults task={current} saving={saving} onExecute={onExecute} /> : changesLoading ? (
              <div className="notice">
                <LoaderCircle size={17} className="spin" />
                <p>Inspecting isolated worktree changes…</p>
              </div>
            ) : taskChanges?.mode === "git-worktree" || taskChanges?.mode === "local-workspace" ? (
              <>
                <div className="unmerged">
                  <GitBranch size={15} />
                  {taskChanges.branch} ·{" "}
                  {taskChanges.mode === "local-workspace"
                    ? `${taskChanges.merged ? "Synced" : "Not synced"} · isolated local workspace`
                    : `${taskChanges.merged ? "Integrated" : "Not merged"} · isolated worktree`}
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
                        <span className="muted-sm ml-auto">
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
                    <DiffView diff={taskChanges.diffPreview} />
                  </>
                )}
              </>
            ) : (
              <>
                <div className="notice">
                  <FileCode2 size={17} />
                  <p>
                    {taskChanges?.repoPath
                      ? "Create a worktree in Overview to inspect changes."
                      : "Sample change reference"}
                  </p>
                  {!taskChanges?.repoPath && (
                    <button
                      type="button"
                      className="button sm ml-auto"
                      onClick={onOpenEditProject}
                    >
                      Link repository
                    </button>
                  )}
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
                  {current.kind === 'artifact' ? <p className="muted-sm">File integrity checks run on submission and after independent approval.</p> : hasCwd ? (
                    <form
                      className="check-runner-box"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (checkBusy || activeCheck) return;
                        const cmd = checkCommandDraft.trim() || linkedRepo?.checkCommand?.trim() || "";
                        if (!cmd) {
                          onToast("Enter a check command (e.g. npm test).");
                          return;
                        }
                        onSetCheckBusy(true);
                        const started = await onRunTaskCheck(current.id, cmd);
                        onSetCheckBusy(false);
                        if (started) {
                          onToast(`Check started for ${current.id}: ${started.command}`);
                          const refreshed = await onFetchTaskChecks(current.id);
                          onSetTaskChecks(refreshed);
                        }
                      }}
                    >
                      <div className="check-runner-row">
                        <input
                          aria-label="Check command"
                          placeholder={linkedRepo?.checkCommand || "e.g. npm test"}
                          value={checkCommandDraft}
                          onChange={(e) => onChangeCheckCommandDraft(e.target.value)}
                          maxLength={500}
                        />
                        {activeCheck ? (
                          <button
                            type="button"
                            className="button danger"
                            onClick={async () => {
                              if (await onStopTaskCheck(activeCheck.checkId)) {
                                onToast(`Stop signal sent to check for ${current.id}.`);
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
                            onClick={() => onChangeCheckCommandDraft(preset)}
                          >
                            {preset}
                          </button>
                        ))}
                        <span className="muted-sm ml-auto">
                          Runs in {current.worktree ? current.worktree.branch : "linked repo"}
                        </span>
                      </div>
                    </form>
                  ) : (
                    <div className="notice">
                      <Terminal size={17} />
                      <p>Link a local repository to run real checks.</p>
                      <button
                        type="button"
                        className="button sm ml-auto"
                        onClick={onOpenEditProject}
                      >
                        Link repository
                      </button>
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
                            <span className="muted-sm ml-auto">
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
                  Context · rev. {current.contextRevision}
                </strong>
                <p>
                  {current.kind === "artifact" ? `${currentProject.name} project context` : projectIndex?.sourceStatus === "indexed-repository"
                    ? `${currentProject.name} indexed repositories`
                    : `${currentProject.name} sample fixture`}
                </p>
              </div>
            </div>
            {current.contextRevision !== taskProjectRevision && (
              <div className="notice amber-notice">
                <AlertCircle size={17} />
                <p>
                  Revision {taskProjectRevision} ready for the next queued instruction.
                </p>
              </div>
            )}
            <h3>
              {current.kind === "artifact" ? "Project context" : projectIndex?.sourceStatus === "indexed-repository"
                ? "Indexed repositories"
                : "Sample sources"}
            </h3>
            {indexLoading && (
              <div className="notice">
                <LoaderCircle size={17} className="spin" />
                <p>Loading repository context index…</p>
              </div>
            )}
            {current.kind === "artifact" ? <p>{currentProject.context?.brief ?? currentProject.description}</p> : projectIndex?.sourceStatus === "indexed-repository"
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
                  "Project brief & completion requirements",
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
  );
}
