import { workflowModeLabel, workflowModeDescription } from "../../lib/productLanguage";
import {
  ListFilter,
  MessageSquare,
  Pause,
  Play,
  Plus,
  Search,
  Settings2,
  Sparkles,
  X,
} from "lucide-react";
import { providerDisplayName, workflowModes } from "../../model";
import type {
  AccountProfile,
  Project,
  WorkflowMode,
} from "../../model";

export function BoardHeader({
  project,
  accounts,
  totalTaskCount,
  readyCount,
  waitingDeps,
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
  onEditProject,
  onChangeWorkflowMode,
  onRunWorkflowStep,
  onToggleScheduler,
  onOpenPlan,
  onSearchChange,
  onToggleFilter,
  onToggleCompact,
  onNewTask,
  onRepoFilterChange,
  onAccountFilterChange,
  onPriorityFilterChange,
  onToggleThreadsOnly,
  onClearFilters,
}: {
  project: Project;
  accounts: AccountProfile[];
  totalTaskCount: number;
  readyCount: number;
  waitingDeps: number;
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
  onEditProject: () => void;
  onChangeWorkflowMode: (mode: WorkflowMode) => void;
  onRunWorkflowStep: () => void;
  onToggleScheduler: () => void;
  onOpenPlan: () => void;
  onSearchChange: (value: string) => void;
  onToggleFilter: () => void;
  onToggleCompact: () => void;
  onNewTask: () => void;
  onRepoFilterChange: (value: string) => void;
  onAccountFilterChange: (value: string) => void;
  onPriorityFilterChange: (value: string) => void;
  onToggleThreadsOnly: () => void;
  onClearFilters: () => void;
}) {
  const inlineParts = [`${readyCount} ready`];
  if (waitingDeps > 0) inlineParts.push(`${waitingDeps} waiting`);
  if (activeChecksCount > 0) {
    inlineParts.push(`${activeChecksCount} checking`);
  }

  return (
    <section className="board-header">
      <div className="board-header-top">
        <div className="board-title-group">
          <span className={`project-symbol ${project.color}`}>
            {project.short}
          </span>
          <div className="board-title-inline">
            <h1>{project.name}</h1>
            {project.isSample && <span className="badge neutral">Sample project</span>}
            <span className="board-inline-meta">
              {inlineParts.join(" · ")}
            </span>
            {isSchedulerActive && (
              <span className="badge mint">Auto</span>
            )}
          </div>
          <button
            className="button sm subtle"
            onClick={onEditProject}
            title="Project settings"
          >
            <Settings2 size={13} />
            Settings
          </button>
        </div>
        <div className="workflow-controls">
          <select
            aria-label="Project workflow mode"
            className="workflow-select"
            disabled={saving || workflowBusy}
            value={currentWorkflowMode}
            onChange={(e) => onChangeWorkflowMode(e.target.value as WorkflowMode)}
          >
            {workflowModes.map((m) => (
              <option key={m} value={m}>
                {workflowModeLabel(m)}
              </option>
            ))}
          </select>
          {currentWorkflowMode === "Plan & approve" && (
            <button
              className="button sm"
              disabled={workflowBusy || saving}
              onClick={onRunWorkflowStep}
            >
              <Play size={13} />
              {workflowBusy ? "Dispatching…" : "Run ready batch"}
            </button>
          )}
          {currentWorkflowMode === "Automatic" && (
            <button
              className="button sm"
              disabled={workflowBusy || saving}
              onClick={onToggleScheduler}
            >
              {isSchedulerActive ? <Pause size={13} /> : <Play size={13} />}
              {isSchedulerActive ? "Pause scheduler" : "Start scheduler"}
            </button>
          )}
          <button className="button primary sm" onClick={onOpenPlan}>
            <Sparkles size={13} />
            Plan work
          </button>
          <button className="button sm" onClick={onNewTask}>
            <Plus size={14} />
            New task
            <kbd>N</kbd>
          </button>
        </div>
      </div>

      <p className="hint-inline">{workflowModeDescription(currentWorkflowMode)}</p>
      <div className="board-toolbar">
        <div className="board-search">
          <Search size={13} />
          <input
            aria-label="Search tasks"
            placeholder="Search tasks…"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
          />
          {search && (
            <button
              type="button"
              className="icon-button"
              onClick={() => onSearchChange("")}
              aria-label="Clear task search"
            >
              <X size={12} />
            </button>
          )}
        </div>
        <button
          className={`button sm subtle ${filterOpen || filterCount ? "chosen" : ""}`}
          onClick={onToggleFilter}
          aria-expanded={filterOpen}
        >
          <ListFilter size={14} />
          Filter
          {filterCount > 0 && <span className="tiny-count">{filterCount}</span>}
        </button>
        <button
          type="button"
          className={`button sm subtle ${threadsOnly ? "chosen" : ""}`}
          onClick={onToggleThreadsOnly}
          aria-pressed={threadsOnly}
          title="Show only tasks with conversation threads"
        >
          <MessageSquare size={14} />
          Has threads
        </button>
        <button
          type="button"
          className={`button sm subtle ${compact ? "chosen" : ""}`}
          aria-pressed={compact}
          onClick={onToggleCompact}
          disabled={saving}
          title="Toggle compact card density"
        >
          {compact ? "Compact" : "Comfortable"}
        </button>
        <div className="toolbar-spacer" />
        <span className="board-task-count">
          {totalTaskCount} {totalTaskCount === 1 ? "task" : "tasks"}
        </span>
      </div>

      {filterOpen && (
        <div className="filter-row">
          <label>
            Repository
            <select
              value={repoFilter}
              onChange={(e) => onRepoFilterChange(e.target.value)}
            >
              <option value="all">All repositories</option>
              {project.repos.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </label>
          <label>
            Account
            <select
              value={accountFilter}
              onChange={(e) => onAccountFilterChange(e.target.value)}
            >
              <option value="all">All accounts</option>
              {accounts.map((a) => (
                <option value={a.id} key={a.id}>
                  {providerDisplayName(a.provider)} · {a.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Priority
            <select
              value={priorityFilter}
              onChange={(e) => onPriorityFilterChange(e.target.value)}
            >
              <option value="all">All priorities</option>
              {["High", "Medium", "Low"].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <button className="text-button" onClick={onClearFilters}>
            Clear filters
          </button>
        </div>
      )}
    </section>
  );
}
