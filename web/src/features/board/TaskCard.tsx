import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCheck,
  FolderGit2,
  GitBranch,
  MessageSquare,
  MoreHorizontal,
  Trash2,
} from "lucide-react";
import type { TaskSignal } from "../../lib/workspaceGuidance";
import { columns, providerDisplayName } from "../../model";
import type {
  AccountProfile,
  Status,
  Task,
  WorkspaceAgent,
} from "../../model";
import { Avatar, StatusIcon } from "../../components/common/ui";

export function TaskCard({
  task,
  divisionLabel,
  initiativeLabel,
  signal,
  accountsList,
  agentsList,
  isRunning,
  isCheckRunning,
  unresolvedDependencies,
  selected,
  onOpen,
  onDrag,
  onMove,
  onDelete,
}: {
  task: Task;
  divisionLabel?: string;
  initiativeLabel?: string;
  signal: TaskSignal;
  accountsList: AccountProfile[];
  agentsList: WorkspaceAgent[];
  isRunning: boolean;
  isCheckRunning: boolean;
  unresolvedDependencies: string[];
  selected: boolean;
  onOpen: () => void;
  onDrag: (id: string | null) => void;
  onMove: (status: Status) => void;
  onDelete: () => void;
}) {
  const assignedAgent = task.agentId
    ? agentsList.find((a) => a.id === task.agentId)
    : undefined;
  const assignedAccount = task.account
    ? accountsList.find((a) => a.id === task.account)
    : undefined;
  const hasPendingMessages = task.messages.some(
    (m) => m.delivery === "queued" || m.delivery === "running",
  );
  const deleteBlockedReason =
    isRunning || task.status === "In progress"
      ? "Pause or move out of In progress before deleting"
      : isCheckRunning
        ? "Stop or wait for running check before deleting"
        : hasPendingMessages
          ? "Cancel queued instructions before deleting"
          : undefined;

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
        {(divisionLabel || initiativeLabel) && <div className="card-tags studio-card-scope">{divisionLabel && <span className="tag"># {divisionLabel}</span>}{initiativeLabel && <span className="tag">{initiativeLabel}</span>}</div>}
        <div className="studio-card-kind">{task.kind === 'artifact' ? 'Document / artifact' : 'Code'}{task.artifacts?.length ? ` · ${task.artifacts.length} output version(s)` : task.automation?.integratedCommit ? ' · Integrated locally' : ''}</div>
        <div className={`card-signal ${signal.tone}`} title={signal.detail}>{signal.title}</div>

        {task.tags.length > 0 && (
          <div className="card-tags">
            {task.tags.map((tag) => (
              <span
                key={tag}
                className={`tag ${
                  tag === "Tests"
                    ? "tag-blue"
                    : tag === "UI" || tag === "UX"
                      ? "tag-purple"
                      : tag === "Backend" || tag === "Architecture"
                        ? "tag-amber"
                        : ""
                }`}
              >
                {tag}
              </span>
            ))}
          </div>
        )}

        {task.blocked && (
          <div className="blocked-label">
            <AlertCircle size={12} />
            {task.blocked}
          </div>
        )}

        {unresolvedDependencies.length > 0 && (
          <div className="dependency-label">
            <GitBranch size={12} />
            Waiting on {unresolvedDependencies[0]}
          </div>
        )}

        <div className="card-repo">
          <FolderGit2 size={12} />
          {task.repo}
        </div>

        <div className="card-footer">
          <Avatar account={task.account} accountsList={accountsList} small />
          <span className="card-assignee">
            {assignedAgent
              ? `@${assignedAgent.handle}`
              : assignedAccount
                ? `${providerDisplayName(assignedAccount.provider)} · ${assignedAccount.name}`
                : task.account
                  ? `Removed account (${task.account})`
                  : "Unassigned"}
          </span>
          <span className="toolbar-spacer" />
          {isRunning || isCheckRunning ? (
            <span className="working-label">
              <span />
              {isCheckRunning ? "Verifying" : signal.title}
            </span>
          ) : task.checks > 0 ? (
            <span className="recorded-check-label" title={`${task.checks} recorded checks; inspect results in Changes`}>
              <CheckCheck size={12} />
              {task.checks}
            </span>
          ) : task.messages.length > 0 ? (
            <span className="comment-label" title={`${task.messages.length} messages`}>
              <MessageSquare size={12} />
              {task.messages.length}
            </span>
          ) : null}
        </div>
      </button>

      <details className="card-menu">
        <summary
          aria-label={`Task actions for ${task.id}`}
          title="Task actions"
        >
          <MoreHorizontal size={14} />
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
          <div className="card-menu-divider" role="separator" />
          <button
            type="button"
            className="card-menu-danger"
            disabled={Boolean(deleteBlockedReason)}
            title={deleteBlockedReason ?? "Delete task"}
            onClick={(e) => {
              e.currentTarget.closest("details")?.removeAttribute("open");
              onDelete();
            }}
          >
            <Trash2 size={13} />
            Delete task
          </button>
        </div>
      </details>
    </article>
  );
}
