import {
  ChevronRight,
  LayoutGrid,
  ListFilter,
  Pause,
  Play,
  Plus,
  Search,
  Settings2,
  Sparkles,
  Workflow,
  X,
} from "lucide-react";
import { workflowModes } from "../../model";
import type {
  AccountProfile,
  Project,
  WorkflowMode,
} from "../../model";
import { Avatar } from "../../components/common/ui";

export function BoardHeader({
  project,
  accounts,
  totalTaskCount,
  readyCount,
  waitingDeps,
  activeRunsCount,
  maxConcurrency,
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
  onEditProject,
  onOpenAgentsModal,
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
  onClearFilters,
}: {
  project: Project;
  accounts: AccountProfile[];
  totalTaskCount: number;
  readyCount: number;
  waitingDeps: number;
  activeRunsCount: number;
  maxConcurrency: number;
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
  onEditProject: () => void;
  onOpenAgentsModal: () => void;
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
  onClearFilters: () => void;
}) {
  return (
    <section className="board-header">
      <div className="board-header-top">
        <div className="board-title-group">
          <span className={`project-symbol ${project.color}`}>
            {project.short}
          </span>
          <div>
            <h1>{project.name}</h1>
            <p className="board-title-desc" title={project.description}>
              {project.description}
            </p>
          </div>
        </div>
        <div className="title-actions">
          <button
            className="button sm"
            onClick={onEditProject}
            title="Configure project repositories, check commands, and workflow mode"
          >
            <Settings2 size={13} />
            Project settings
          </button>
          <button
            className="agent-capacity"
            onClick={onOpenAgentsModal}
            title="Inspect parallel runtime slots and token usage"
          >
            <span className="avatar-stack">
              {accounts.slice(0, 2).map((acc) => (
                <Avatar key={acc.id} account={acc.id} accountsList={accounts} />
              ))}
            </span>
            <span>
              <strong>
                {activeRunsCount}
                <span>/{maxConcurrency}</span>
              </strong>{" "}
              slots
            </span>
            <ChevronRight size={13} />
          </button>
        </div>
      </div>

      <div className="orchestrator-bar">
        <span className="orchestrator-icon">
          <Workflow size={15} />
        </span>
        <div className="orchestrator-meta">
          <strong>
            {currentWorkflowMode}
            {isSchedulerActive && <span className="badge mint">Auto active</span>}
          </strong>
          <span>
            {readyCount} DAG-ready · {waitingDeps} waiting on dependencies ·{" "}
            {activeChecksCount} {activeChecksCount === 1 ? "check" : "checks"}{" "}
            running
          </span>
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
                {m}
              </option>
            ))}
          </select>
          {currentWorkflowMode === "Plan & approve" && (
            <button
              className="button primary sm"
              disabled={workflowBusy || saving}
              onClick={onRunWorkflowStep}
            >
              <Play size={13} />
              {workflowBusy ? "Dispatching…" : "Run ready batch"}
            </button>
          )}
          {currentWorkflowMode === "Automatic" && (
            <button
              className={`button sm ${isSchedulerActive ? "subtle" : "primary"}`}
              disabled={workflowBusy || saving}
              onClick={onToggleScheduler}
            >
              {isSchedulerActive ? <Pause size={13} /> : <Play size={13} />}
              {isSchedulerActive ? "Pause scheduler" : "Start scheduler"}
            </button>
          )}
          <button className="button sm orchestrator-button" onClick={onOpenPlan}>
            <Sparkles size={13} />
            Plan work
          </button>
        </div>
      </div>

      <div className="board-toolbar">
        <div className="board-tab">
          <LayoutGrid size={14} />
          Board
          <span>{totalTaskCount}</span>
        </div>
        <div className="toolbar-spacer" />
        <label className="board-search">
          <Search size={13} />
          <input
            aria-label="Search tasks"
            placeholder="Filter tasks…"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
          />
          {search && (
            <button
              className="icon-button"
              onClick={() => onSearchChange("")}
              aria-label="Clear task search"
            >
              <X size={12} />
            </button>
          )}
        </label>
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
          className={`button sm subtle ${compact ? "chosen" : ""}`}
          onClick={onToggleCompact}
          disabled={saving}
          title="Toggle compact card density"
        >
          {compact ? "Compact" : "Comfortable"}
        </button>
        <span className="toolbar-divider" />
        <button className="button primary sm" onClick={onNewTask}>
          <Plus size={14} />
          New task
          <kbd>N</kbd>
        </button>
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
                  Gemini · {a.name}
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
