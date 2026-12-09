import { workflowModeLabel } from "../../lib/productLanguage";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  GitBranch,
  Pause,
  Play,
  RefreshCw,
  Search,
  Square,
  X,
} from "lucide-react";
import { generalRoomId } from "../../../../shared/domain/rooms.ts";
import type {
  ActiveRunSummary,
  ProjectWorkflowOverview,
  WorkflowStepResult,
} from "../../../../shared/types/commands.ts";
import { PageHeading } from "../../components/common/ui";
import { formatTime } from "../../lib/format";
import type {
  AccountProfile,
  Project,
  Room,
  RuntimeStatus,
  Task,
  WorkspaceAgent,
} from "../../model";

type StageKey = "plan" | "implementing" | "checking" | "reviewing" | "done" | "attention";

function taskStage(
  task: Task,
  activeCheckTaskIds: Set<string>,
  attentionTaskIds: Set<string>,
): StageKey {
  if (task.status === "Done") return "done";
  if (task.blocked || task.automation?.phase === "blocked" || attentionTaskIds.has(task.id)) {
    return "attention";
  }
  if (task.automation?.phase === "checking" || activeCheckTaskIds.has(task.id)) {
    return "checking";
  }
  if (task.automation?.phase === "reviewing" || (!task.automation && task.status === "Review")) {
    return "reviewing";
  }
  return "implementing";
}

function stageLabel(stage: StageKey, task?: Task): string {
  switch (stage) {
    case "plan":
      return "Plan";
    case "implementing":
      return task?.automation?.phase === "revising" ? "Revising" : "Implementing";
    case "checking":
      return "Checks";
    case "reviewing":
      return "Review";
    case "done":
      return "Done";
    case "attention":
      return "Needs attention";
  }
}

export function WorkflowPage({
  project,
  rooms,
  tasks,
  agents,
  accounts,
  runtime,
  saving,
  workflowBusy,
  onSetWorkflowBusy,
  onFetchProjectWorkflow,
  onApproveRoomPlan,
  onRunWorkflowStep,
  onStartScheduler,
  onPauseScheduler,
  onDispatchTask,
  onStopRun,
  onStopCheck,
  onOpenTask,
  onOpenRoom,
  onToast,
}: {
  project: Project;
  rooms: Room[];
  tasks: Task[];
  agents: WorkspaceAgent[];
  accounts: AccountProfile[];
  runtime: RuntimeStatus;
  saving: boolean;
  workflowBusy: boolean;
  onSetWorkflowBusy: (busy: boolean) => void;
  onFetchProjectWorkflow: (projectId: string) => Promise<ProjectWorkflowOverview | null>;
  onApproveRoomPlan: (roomId: string, messageId: string) => Promise<boolean>;
  onRunWorkflowStep: (projectId: string) => Promise<WorkflowStepResult | null>;
  onStartScheduler: (projectId: string) => Promise<WorkflowStepResult | null>;
  onPauseScheduler: (projectId: string) => Promise<boolean>;
  onDispatchTask: (params: { taskId?: string }) => Promise<ActiveRunSummary | null>;
  onStopRun: (runId: string) => Promise<boolean>;
  onStopCheck: (checkId: string) => Promise<boolean>;
  onOpenTask: (taskId: string) => void;
  onOpenRoom: (roomId: string) => void;
  onToast: (message: string) => void;
}) {
  const [overview, setOverview] = useState<ProjectWorkflowOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [roomFilter, setRoomFilter] = useState("all");
  const [kindFilter, setKindFilter] = useState<"all" | "coding" | "artifact">("all");
  const [taskQuery, setTaskQuery] = useState("");
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [dispatchingTaskId, setDispatchingTaskId] = useState<string | null>(null);

  const loadWorkflow = useCallback(async () => {
    setLoading(true);
    const data = await onFetchProjectWorkflow(project.id);
    if (data) setOverview(data);
    setLoading(false);
  }, [onFetchProjectWorkflow, project.id]);

  useEffect(() => {
    setRoomFilter("all");
    void loadWorkflow();
  }, [loadWorkflow]);

  const workflowMode = project.workflowMode ?? "Manual workflow";
  const isSchedulerActive = runtime.scheduler.activeProjectIds.includes(project.id);
  const activeRunCount =
    runtime.activeRuns.length + runtime.activeRoomTurns.filter((t) => t.state === "running").length;

  const activeCheckTaskIds = useMemo(
    () => new Set(runtime.activeChecks.map((c) => c.taskId)),
    [runtime.activeChecks],
  );

  const attentionEventsByTask = useMemo(() => {
    const map = new Map<string, string>();
    for (const ev of overview?.events ?? []) {
      if (ev.state === "attention" && ev.taskId && !map.has(ev.taskId)) {
        map.set(ev.taskId, ev.detail ?? "Workflow event needs attention.");
      }
    }
    return map;
  }, [overview]);

  const attentionTaskIds = useMemo(
    () => new Set(attentionEventsByTask.keys()),
    [attentionEventsByTask],
  );

  const roomById = useMemo(() => new Map(rooms.map((r) => [r.id, r])), [rooms]);
  const agentById = useMemo(() => new Map(agents.map((a) => [a.id, a])), [agents]);
  const accountById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);

  const filteredPlans = useMemo(() => {
    const plans = overview?.pendingPlans ?? [];
    if (roomFilter === "all") return plans;
    return plans.filter((plan) => plan.roomId === roomFilter);
  }, [overview, roomFilter]);

  const filteredTasks = useMemo(() => {
    const q = taskQuery.trim().toLowerCase();
    return tasks.filter((task) => {
      const originRoomId = task.roomId ?? generalRoomId(task.project);
      if (roomFilter !== "all" && originRoomId !== roomFilter) return false;
      const workKind = task.kind ?? "coding";
      if (kindFilter !== "all" && workKind !== kindFilter) return false;
      if (!q) return true;
      const dev = task.automation?.developerAgentId
        ? agentById.get(task.automation.developerAgentId)
        : task.agentId
          ? agentById.get(task.agentId)
          : undefined;
      const rev = task.automation?.reviewerAgentId
        ? agentById.get(task.automation.reviewerAgentId)
        : undefined;
      const roomName = roomById.get(originRoomId)?.name ?? "General";
      const hay = `${task.id} ${task.title} ${task.status} ${task.automation?.phase ?? ""} ${roomName} ${dev?.handle ?? ""} ${rev?.handle ?? ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [tasks, roomFilter, kindFilter, taskQuery, agentById, roomById]);

  const stageCounts = useMemo(() => {
    const counts: Record<StageKey, number> = {
      plan: filteredPlans.length,
      implementing: 0,
      checking: 0,
      reviewing: 0,
      done: 0,
      attention: 0,
    };
    for (const task of filteredTasks) {
      counts[taskStage(task, activeCheckTaskIds, attentionTaskIds)] += 1;
    }
    return counts;
  }, [filteredPlans.length, filteredTasks, activeCheckTaskIds, attentionTaskIds]);

  const hasReadyTasks = tasks.some(
    (t) => t.status === "Ready" && t.messages.some((m) => m.delivery === "queued"),
  );

  async function handleRunStep() {
    if (workflowBusy) return;
    onSetWorkflowBusy(true);
    const res = await onRunWorkflowStep(project.id);
    onSetWorkflowBusy(false);
    if (res) {
      await loadWorkflow();
      onToast(
        res.dispatchedRuns.length > 0
          ? `Dispatched ${res.dispatchedRuns.length} ready ${res.dispatchedRuns.length === 1 ? "task" : "tasks"}.`
          : res.skipped[0]?.reason ?? "No ready tasks could be dispatched right now.",
      );
    }
  }

  async function handleToggleScheduler() {
    if (workflowBusy) return;
    onSetWorkflowBusy(true);
    if (isSchedulerActive) {
      const ok = await onPauseScheduler(project.id);
      if (ok) onToast("Automatic workflow paused.");
    } else {
      const res = await onStartScheduler(project.id);
      if (res) onToast("Automatic workflow started.");
    }
    onSetWorkflowBusy(false);
    await loadWorkflow();
  }

  async function handleApprovePlan(roomId: string, messageId: string) {
    if (approvingId) return;
    setApprovingId(messageId);
    const ok = await onApproveRoomPlan(roomId, messageId);
    setApprovingId(null);
    if (ok) await loadWorkflow();
  }

  async function handleDispatchTask(taskId: string) {
    if (dispatchingTaskId) return;
    setDispatchingTaskId(taskId);
    const run = await onDispatchTask({ taskId });
    setDispatchingTaskId(null);
    if (run) {
      onToast(`Dispatched ${taskId}.`);
      await loadWorkflow();
    }
  }

  const events = overview?.events ?? [];
  const operations = overview?.operations ?? [];
  const checkpoints = overview?.checkpoints ?? [];

  return (
    <div className="content-page workflow-page">
      <PageHeading
        title="Work progress"
        description="Follow plans, active tasks, checks, and reviews. See what needs your attention across divisions."
        badge={
          <span className={`badge ${workflowMode === "Automatic" ? "mint" : "neutral"}`}>
            {workflowModeLabel(workflowMode)}
          </span>
        }
        actions={
          <div className="workflow-header-actions">
            <span className="badge neutral">
              {activeRunCount}/{runtime.maxConcurrency} slots
            </span>
            {workflowMode === "Automatic" ? (
              <button
                type="button"
                className={`button sm ${isSchedulerActive ? "subtle" : "primary"}`}
                disabled={workflowBusy || saving}
                onClick={() => void handleToggleScheduler()}
              >
                {isSchedulerActive ? <Pause size={13} /> : <Play size={13} />}
                {isSchedulerActive ? "Pause automatic" : "Start automatic"}
              </button>
            ) : (
              <button
                type="button"
                className="button sm primary"
                disabled={workflowBusy || saving || !hasReadyTasks}
                onClick={() => void handleRunStep()}
              >
                <Play size={13} />
                Run ready step
              </button>
            )}
            <button
              type="button"
              className="button sm subtle"
              disabled={loading}
              onClick={() => void loadWorkflow()}
            >
              <RefreshCw size={13} />
              {loading ? "Refreshing…" : "Refresh"}
            </button>
          </div>
        }
      />

      <section className="workflow-stage-strip" aria-label="Workflow stages overview">
        {(["plan", "implementing", "checking", "reviewing", "done"] as StageKey[]).map((key, index) => (
          <div className="workflow-stage-cell" key={key}>
            <div className={`workflow-stage-card ${key === "done" ? "is-done" : ""}`}>
              <span className="workflow-stage-label">{stageLabel(key)}</span>
              <strong className="workflow-stage-count">{stageCounts[key]}</strong>
            </div>
            {index < 4 && <ArrowRight size={14} className="workflow-stage-arrow" aria-hidden="true" />}
          </div>
        ))}
        <div className={`workflow-stage-card ${stageCounts.attention > 0 ? "is-attention" : ""}`}>
          <span className="workflow-stage-label">Needs attention</span>
          <strong className="workflow-stage-count">{stageCounts.attention}</strong>
        </div>
      </section>

      <section className="workflow-filters" aria-label="Work progress filters">
        <label className="workflow-filter-field">
          <span>Room</span>
          <select
            aria-label="Filter by room"
            value={roomFilter}
            onChange={(e) => setRoomFilter(e.target.value)}
          >
            <option value="all">All rooms ({rooms.length})</option>
            {rooms.map((room) => (
              <option key={room.id} value={room.id}>
                {room.name}
                {room.archived ? " (Archived)" : ""}
              </option>
            ))}
          </select>
        </label>

        <label className="workflow-filter-field">
          <span>Work kind</span>
          <select
            aria-label="Filter by work kind"
            value={kindFilter}
            onChange={(e) => setKindFilter(e.target.value as "all" | "coding" | "artifact")}
          >
            <option value="all">All work</option>
            <option value="coding">Code &amp; project files</option>
            <option value="artifact">Documents &amp; deliverables</option>
          </select>
        </label>

        <div className="board-search workflow-task-search">
          <Search size={13} />
          <input
            aria-label="Filter workflow tasks"
            placeholder="Filter by task ID, title, or owner…"
            value={taskQuery}
            onChange={(e) => setTaskQuery(e.target.value)}
          />
          {taskQuery && (
            <button
              type="button"
              className="icon-button"
              onClick={() => setTaskQuery("")}
              aria-label="Clear workflow task filter"
            >
              <X size={12} />
            </button>
          )}
        </div>
      </section>

      {filteredPlans.length > 0 && (
        <section className="workflow-section" aria-label="Plans waiting for your approval">
          <div className="workflow-section-head">
            <h2>Plans waiting for your approval</h2>
            <span className="badge amber">{filteredPlans.length} awaiting action</span>
          </div>
          <div className="workflow-card-list">
            {filteredPlans.map((plan) => (
              <article className="workflow-card" key={plan.messageId}>
                <div className="workflow-card-top">
                  <div className="workflow-card-title">
                    <strong>{plan.roomName}</strong>
                    <span className="badge neutral">
                      {plan.senderHandle ? `@${plan.senderHandle}` : plan.senderName}
                    </span>
                    {plan.hasStructuredPlan && <span className="badge mint">Structured plan</span>}
                  </div>
                  <time className="workflow-time" title={plan.time}>
                    {formatTime(plan.time)}
                  </time>
                </div>
                <p className="workflow-card-preview">{plan.preview}</p>
                <div className="workflow-card-actions">
                  <button
                    type="button"
                    className="button sm primary"
                    disabled={approvingId === plan.messageId || saving}
                    onClick={() => void handleApprovePlan(plan.roomId, plan.messageId)}
                  >
                    {approvingId === plan.messageId
                      ? "Applying…"
                      : workflowMode === "Plan & approve"
                        ? "Approve plan"
                        : "Create tasks"}
                  </button>
                  <button
                    type="button"
                    className="button sm subtle"
                    onClick={() => onOpenRoom(plan.roomId)}
                  >
                    Open room
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      <section className="workflow-section" aria-label="Task progress">
        <div className="workflow-section-head">
          <h2>Task progress</h2>
          <span className="badge neutral">{filteredTasks.length}</span>
        </div>

        {filteredTasks.length === 0 ? (
          <div className="large-empty">
            <GitBranch size={28} />
            <h2>{tasks.length === 0 ? "No tasks in this project yet" : "No matching task workflows"}</h2>
            <p>
              {tasks.length === 0
                ? "Create tasks on the Board or ask a room coordinator for a plan to track execution here."
                : "Adjust the room, work kind, or search filters to see tasks."}
            </p>
          </div>
        ) : (
          <div className="workflow-card-list">
            {filteredTasks.map((task) => {
              const originRoomId = task.roomId ?? generalRoomId(task.project);
              const roomName = roomById.get(originRoomId)?.name ?? "General";
              const workKind = task.kind ?? "coding";
              const stage = taskStage(task, activeCheckTaskIds, attentionTaskIds);
              const activeRun = runtime.activeRuns.find((r) => r.taskId === task.id);
              const activeCheck = runtime.activeChecks.find((c) => c.taskId === task.id);
              const devAgent = task.automation?.developerAgentId
                ? agentById.get(task.automation.developerAgentId)
                : task.agentId
                  ? agentById.get(task.agentId)
                  : undefined;
              const revAgent = task.automation?.reviewerAgentId
                ? agentById.get(task.automation.reviewerAgentId)
                : undefined;
              const account = task.account ? accountById.get(task.account) : undefined;
              const attentionDetail =
                task.blocked ||
                (task.automation?.phase === "blocked" ? task.automation.summary : undefined) ||
                attentionEventsByTask.get(task.id);
              const canDispatch =
                !activeRun &&
                !activeCheck &&
                task.status !== "Done" &&
                Boolean(account && account.authState === "user-confirmed" && account.quotaStatus !== "limited") &&
                task.messages.some((m) => m.delivery === "queued");

              return (
                <article className="workflow-card" key={task.id}>
                  <div className="workflow-card-top">
                    <div className="workflow-card-title">
                      <span className="task-id">{task.id}</span>
                      <strong>{task.title}</strong>
                    </div>
                    <div className="workflow-card-badges">
                      <span className="badge neutral">{roomName}</span>
                      <span className={`badge ${workKind === "artifact" ? "violet" : "blue"}`}>
                        {workKind === "artifact" ? "Artifact" : "Coding"}
                      </span>
                      <span
                        className={`badge ${
                          stage === "done"
                            ? "mint"
                            : stage === "attention"
                              ? "danger"
                              : stage === "reviewing"
                                ? "amber"
                                : "neutral"
                        }`}
                      >
                        {stageLabel(stage, task)}
                      </span>
                    </div>
                  </div>

                  <div className="workflow-meta-row">
                    <span>
                      Column: <strong>{task.status}</strong>
                    </span>
                    <span>
                      Contributor:{" "}
                      <strong>{devAgent ? `@${devAgent.handle}` : account?.name ?? "Unassigned"}</strong>
                    </span>
                    {revAgent && (
                      <span>
                        Reviewer: <strong>@{revAgent.handle}</strong>
                      </span>
                    )}
                    {task.automation && (
                      <span>
                        Generation <strong>{task.automation.generation}</strong> · Round{" "}
                        <strong>{task.automation.round}</strong>
                      </span>
                    )}
                    {workKind === "artifact" ? (
                      <span>
                        Deliverables: <strong>{task.artifacts?.length ?? 0}</strong>
                      </span>
                    ) : (
                      <span>
                        Checks: <strong>{task.checks}</strong>
                        {task.automation?.integratedCommit ? (
                          <>
                            {" "}
                            · Integrated <code>{task.automation.integratedCommit.slice(0, 7)}</code>
                          </>
                        ) : null}
                      </span>
                    )}
                  </div>

                  {attentionDetail && (
                    <div className="workflow-attention-banner" role="status">
                      <AlertTriangle size={14} />
                      <span>{attentionDetail}</span>
                    </div>
                  )}

                  {!attentionDetail && task.automation?.summary && (
                    <p className="workflow-card-preview">{task.automation.summary}</p>
                  )}

                  <div className="workflow-card-actions">
                    {canDispatch && (
                      <button
                        type="button"
                        className="button sm primary"
                        disabled={dispatchingTaskId === task.id || saving}
                        onClick={() => void handleDispatchTask(task.id)}
                      >
                        <Play size={13} />
                        {dispatchingTaskId === task.id ? "Dispatching…" : "Dispatch"}
                      </button>
                    )}
                    {activeRun && (
                      <button
                        type="button"
                        className="button sm danger"
                        onClick={() => void onStopRun(activeRun.runId)}
                      >
                        <Square size={12} />
                        Stop run
                      </button>
                    )}
                    {activeCheck && (
                      <button
                        type="button"
                        className="button sm danger"
                        onClick={() => void onStopCheck(activeCheck.checkId)}
                      >
                        <Square size={12} />
                        Stop check
                      </button>
                    )}
                    <button
                      type="button"
                      className="button sm subtle"
                      onClick={() => onOpenTask(task.id)}
                    >
                      Open task
                    </button>
                    <button
                      type="button"
                      className="button sm subtle"
                      onClick={() => onOpenRoom(originRoomId)}
                    >
                      Open room
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <details className="workflow-details">
        <summary>
          Checkpoints, operations &amp; workflow log ({events.length} events · {operations.length} operations ·{" "}
          {checkpoints.length} checkpoints)
        </summary>
        <div className="workflow-details-body">
          <div>
            <h3>Workflow events</h3>
            {events.length === 0 ? (
              <p className="workflow-muted">No persisted workflow events for this project yet.</p>
            ) : (
              <ul className="workflow-log-list">
                {events.slice(0, 30).map((ev) => (
                  <li key={ev.id}>
                    <span className={`badge ${ev.state === "attention" ? "danger" : ev.state === "completed" ? "mint" : "neutral"}`}>
                      {ev.state}
                    </span>
                    <code>{ev.kind}</code>
                    <span>{ev.taskId ?? ev.roomId ?? ev.scopeId}</span>
                    {ev.detail && <span className="workflow-muted">{ev.detail}</span>}
                    <time title={ev.createdAt}>{formatTime(ev.createdAt)}</time>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <h3>Recorded actions</h3>
            {operations.length === 0 ? (
              <p className="workflow-muted">No provider, artifact, or integration receipts recorded yet.</p>
            ) : (
              <ul className="workflow-log-list">
                {operations.slice(0, 30).map((op) => (
                  <li key={op.id}>
                    <span
                      className={`badge ${
                        op.state === "attention" || op.state === "failed"
                          ? "danger"
                          : op.state === "completed"
                            ? "mint"
                            : "neutral"
                      }`}
                    >
                      {op.state}
                    </span>
                    <code>{op.kind}</code>
                    <span>{op.subjectId}</span>
                    <time title={op.createdAt}>{formatTime(op.createdAt)}</time>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <h3>SQLite checkpoints</h3>
            {checkpoints.length === 0 ? (
              <p className="workflow-muted">No workflow checkpoints saved for this project yet.</p>
            ) : (
              <ul className="workflow-log-list">
                {checkpoints.slice(0, 30).map((cp) => (
                  <li key={`${cp.threadId}:${cp.checkpointId}`}>
                    <CheckCircle2 size={13} />
                    <code>{cp.threadId}</code>
                    {cp.step !== undefined && <span className="workflow-muted">step {cp.step}</span>}
                    {cp.source && <span className="workflow-muted">{cp.source}</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </details>
    </div>
  );
}
