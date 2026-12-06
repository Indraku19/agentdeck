import { taskSignal } from "../../lib/workspaceGuidance";
import type { RuntimeStatus } from "../../../../shared/types/commands.ts";
import { useState } from "react";
import { Plus } from "lucide-react";
import { columns } from "../../model";
import type {
  AccountProfile,
  ActiveCheckSummary,
  ActiveRunSummary,
  Project,
  Status,
  Task,
  WorkflowMode,
  WorkflowStepResult,
  WorkspaceAgent,
} from "./boardTypes";
import type { CommandResult } from "../../api/useWorkspace";
import type { WorkspaceCommand } from "../../../../shared/types/commands.ts";
import { StatusIcon } from "../../components/common/ui";
import { BoardHeader } from "./BoardHeader";
import { TaskCard } from "./TaskCard";

export type {
  AccountProfile,
  ActiveRunSummary,
  Project,
  Status,
  Task,
  WorkflowMode,
  WorkflowStepResult,
  WorkspaceAgent,
};

export function BoardPage({
  divisionNames,
  initiativeNames,
  project,
  runtime,
  accounts,
  agents,
  tasks,
  allTasks,
  filtered,
  selected,
  activeRuns,
  activeChecks,
  activeChecksCount,
  currentWorkflowMode,
  isSchedulerActive,
  saving,
  workflowBusy,
  compact,
  search,
  filterOpen,
  filterCount,
  repoFilter,
  accountFilter,
  priorityFilter,
  threadsOnly,
  onSetWorkflowBusy,
  onEditProject,
  onOpenPlan,
  onNewTask,
  onOpenTask,
  onMoveTask,
  onDeleteTask,
  onExecute,
  onPauseScheduler,
  onStartScheduler,
  onRunWorkflowStep,
  onSearchChange,
  onToggleFilter,
  onRepoFilterChange,
  onAccountFilterChange,
  onPriorityFilterChange,
  onToggleThreadsOnly,
  onClearFilters,
  onToast,
}: {
  divisionNames?: Record<string, string>;
  initiativeNames?: Record<string, string>;
  project: Project;
  runtime: RuntimeStatus;
  accounts: AccountProfile[];
  agents: WorkspaceAgent[];
  tasks: Task[];
  allTasks: Task[];
  filtered: Task[];
  selected: string | null;
  activeRuns: ActiveRunSummary[];
  activeChecks: ActiveCheckSummary[];
  activeChecksCount: number;
  currentWorkflowMode: WorkflowMode;
  isSchedulerActive: boolean;
  saving: boolean;
  workflowBusy: boolean;
  compact: boolean;
  search: string;
  filterOpen: boolean;
  filterCount: number;
  repoFilter: string;
  accountFilter: string;
  priorityFilter: string;
  threadsOnly: boolean;
  onSetWorkflowBusy: (busy: boolean) => void;
  onEditProject: () => void;
  onOpenPlan: () => void;
  onNewTask: () => void;
  onOpenTask: (taskId: string) => void;
  onMoveTask: (task: Task, to: Status) => Promise<void>;
  onDeleteTask: (task: Task) => void;
  onExecute: (cmd: WorkspaceCommand) => Promise<CommandResult>;
  onPauseScheduler: (projectId: string) => Promise<boolean>;
  onStartScheduler: (projectId: string) => Promise<WorkflowStepResult | null>;
  onRunWorkflowStep: (projectId: string) => Promise<WorkflowStepResult | null>;
  onSearchChange: (value: string) => void;
  onToggleFilter: () => void;
  onRepoFilterChange: (value: string) => void;
  onAccountFilterChange: (value: string) => void;
  onPriorityFilterChange: (value: string) => void;
  onToggleThreadsOnly: () => void;
  onClearFilters: () => void;
  onToast: (message: string) => void;
}) {
  const [dragged, setDragged] = useState<string | null>(null);
  const [dropColumn, setDropColumn] = useState<Status | null>(null);
  const [visibleStatus, setVisibleStatus] = useState<Status | 'all'>('all');

  const readyCount = tasks.filter(
    (t) =>
      (t.status === "Backlog" || t.status === "Ready") &&
      !t.blocked &&
      t.account &&
      !t.dependencies.some(
        (depId) => allTasks.find((item) => item.id === depId)?.status !== "Done",
      ),
  ).length;
  const waitingDeps = tasks.filter(
    (t) =>
      (t.status === "Backlog" || t.status === "Ready") &&
      t.dependencies.some(
        (depId) => allTasks.find((item) => item.id === depId)?.status !== "Done",
      ),
  ).length;

  return (
    <>
      <BoardHeader
        project={project}
        accounts={accounts}
        totalTaskCount={tasks.length}
        readyCount={readyCount}
        waitingDeps={waitingDeps}
        activeChecksCount={activeChecksCount}
        currentWorkflowMode={currentWorkflowMode}
        isSchedulerActive={isSchedulerActive}
        saving={saving}
        workflowBusy={workflowBusy}
        compact={compact}
        search={search}
        filterOpen={filterOpen}
        filterCount={filterCount}
        repoFilter={repoFilter}
        accountFilter={accountFilter}
        priorityFilter={priorityFilter}
        threadsOnly={threadsOnly}
        onEditProject={onEditProject}
        onChangeWorkflowMode={async (nextMode) => {
          if (nextMode !== "Automatic" && isSchedulerActive) {
            await onPauseScheduler(project.id);
          }
          const res = await onExecute({
            type: "workflow.mode.set",
            projectId: project.id,
            mode: nextMode,
          });
          if (res.ok) onToast(`${project.name} workflow set to ${nextMode}.`);
        }}
        onRunWorkflowStep={async () => {
          onSetWorkflowBusy(true);
          const result = await onRunWorkflowStep(project.id);
          onSetWorkflowBusy(false);
          if (result) {
            onToast(
              `Dispatched ${result.dispatchedRuns.length}, promoted ${result.promotedTaskIds.length}.`,
            );
          }
        }}
        onToggleScheduler={async () => {
          onSetWorkflowBusy(true);
          if (isSchedulerActive) {
            const ok = await onPauseScheduler(project.id);
            onSetWorkflowBusy(false);
            if (ok) onToast(`Scheduler paused for ${project.name}.`);
          } else {
            const result = await onStartScheduler(project.id);
            onSetWorkflowBusy(false);
            if (result) {
              onToast(
                `Scheduler started (${result.dispatchedRuns.length} dispatched).`,
              );
            }
          }
        }}
        onOpenPlan={onOpenPlan}
        onSearchChange={onSearchChange}
        onToggleFilter={onToggleFilter}
        onToggleCompact={() =>
          void onExecute({
            type: "preferences.update",
            compact: !compact,
          })
        }
        onNewTask={onNewTask}
        onRepoFilterChange={onRepoFilterChange}
        onAccountFilterChange={onAccountFilterChange}
        onPriorityFilterChange={onPriorityFilterChange}
        onToggleThreadsOnly={onToggleThreadsOnly}
        onClearFilters={onClearFilters}
      />
      {filtered.length === 0 && (
        <div className="board-empty-state">
          <div><h2>{tasks.length ? "No tasks match your filters" : "Turn a goal into a plan"}</h2><p>{tasks.length ? "Adjust your search or clear filters to see the project’s tasks." : "Describe what you want to achieve, review the plan, then follow the work here."}</p></div>
          {tasks.length ? <button className="button" onClick={() => { onSearchChange(""); onClearFilters(); }}>Clear search and filters</button> : <button className="button primary" onClick={onOpenPlan}>Plan work</button>}
        </div>
      )}
      <div className="studio-board-status-filter"><label>Show status<select value={visibleStatus} onChange={e=>setVisibleStatus(e.target.value as Status|'all')}><option value="all">All statuses</option>{columns.map(status=><option key={status}>{status}</option>)}</select></label></div>
      <div className="board-scroll">
        <div className="kanban" aria-label="Project task board">
          {columns.filter(column=>visibleStatus==='all'||column===visibleStatus).map((column) => (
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
                const task = allTasks.find(
                  (t) =>
                    t.id ===
                    (e.dataTransfer.getData("text/plain") || dragged),
                );
                if (task) void onMoveTask(task, column);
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
                  title="Add task"
                  onClick={onNewTask}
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
                      divisionLabel={divisionNames?.[task.roomId ?? `general-${task.project}`]}
                      initiativeLabel={task.initiativeId ? initiativeNames?.[task.initiativeId] : undefined}
                      signal={taskSignal(task, allTasks, runtime, accounts)}
                      accountsList={accounts}
                      agentsList={agents}
                      isRunning={activeRuns.some((r) => r.taskId === task.id)}
                      isCheckRunning={activeChecks.some((c) => c.taskId === task.id)}
                      unresolvedDependencies={task.dependencies.filter(
                        (dep) =>
                          allTasks.find((t) => t.id === dep)?.status !== "Done",
                      )}
                      selected={selected === task.id}
                      onOpen={() => onOpenTask(task.id)}
                      onDrag={(value) => setDragged(value)}
                      onMove={(to) => void onMoveTask(task, to)}
                      onDelete={() => onDeleteTask(task)}
                    />
                  ))}
                {!filtered.some((t) => t.status === column) && (
                  <div className="empty-column">
                    <span>
                      {search || filterCount
                        ? "No matching tasks"
                        : column === "Done"
                          ? "No completed tasks"
                          : "No tasks"}
                    </span>
                  </div>
                )}
                <button
                  className="add-task-inline"
                  onClick={onNewTask}
                >
                  <Plus size={13} />
                  Add task
                </button>
              </div>
            </section>
          ))}
        </div>
      </div>
    </>
  );
}
