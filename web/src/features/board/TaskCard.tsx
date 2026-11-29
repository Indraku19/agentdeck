import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCheck,
  FolderGit2,
  GitBranch,
  MessageSquare,
  MoreHorizontal,
} from "lucide-react";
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
  accountsList,
  agentsList,
  isRunning,
  unresolvedDependencies,
  selected,
  onOpen,
  onDrag,
  onMove,
}: {
  task: Task;
  accountsList: AccountProfile[];
  agentsList: WorkspaceAgent[];
  isRunning: boolean;
  unresolvedDependencies: string[];
  selected: boolean;
  onOpen: () => void;
  onDrag: (id: string | null) => void;
  onMove: (status: Status) => void;
}) {
  const assignedAgent = task.agentId
    ? agentsList.find((a) => a.id === task.agentId)
    : undefined;
  const assignedAccount = task.account
    ? accountsList.find((a) => a.id === task.account)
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
                ? `${providerDisplayName(assignedAccount.provider)} · ${assignedAccount.letter}`
                : task.account
                  ? task.account
                  : "Unassigned"}
          </span>
          <span className="toolbar-spacer" />
          {isRunning || task.status === "In progress" ? (
            <span className="working-label">
              <span />
              {isRunning ? "Running" : "Working"}
            </span>
          ) : task.checks > 0 ? (
            <span className="check-label" title={`${task.checks} recorded checks`}>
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
          aria-label={`Move ${task.id} to another column`}
          title="Move task"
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
        </div>
      </details>
    </article>
  );
}
