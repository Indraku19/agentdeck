import { useState } from "react";
import { Activity as ActivityIcon, Search, X } from "lucide-react";
import type { Activity, Task } from "../../model";
import { PageHeading } from "../../components/common/ui";
import { formatTime } from "../../lib/format";

export function ActivityPage({ activity, tasks, onOpenTask }: { activity: Activity[]; tasks: Task[]; onOpenTask: (task: Task) => void }) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const visible = q
    ? activity.filter((ev) => `${ev.title} ${ev.detail}`.toLowerCase().includes(q))
    : activity;

  return (
    <div className="content-page">
      <PageHeading
        title="Activity"
        description="Trace workspace changes and open the related task when it is available."
        badge={<span className="badge neutral">{activity.length}</span>}
        actions={
          activity.length > 0 ? (
            <div className="board-search">
              <Search size={13} />
              <input
                aria-label="Filter activity"
                placeholder="Filter activity…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {query && (
                <button
                  type="button"
                  className="icon-button"
                  onClick={() => setQuery("")}
                  aria-label="Clear activity filter"
                >
                  <X size={12} />
                </button>
              )}
            </div>
          ) : undefined
        }
      />
      {visible.length === 0 ? (
        <div className="large-empty">
          <ActivityIcon size={28} />
          <h2>{activity.length === 0 ? "No activity yet" : "No matching activity"}</h2>
          <p>
            {activity.length === 0
              ? "Workspace events appear here as tasks, accounts, and agents change."
              : "Try a different keyword or clear the filter."}
          </p>
        </div>
      ) : (
        <div className="activity-list">
          {visible.map((event) => {
            const tokens = new Set(`${event.title} ${event.detail}`.split(/[^A-Za-z0-9_-]+/));
            const relatedTask = tasks.find(task => tokens.has(task.id));
            return (
            <div className="activity-event" key={event.id}>
              <span className="event-icon">
                <ActivityIcon size={15} />
              </span>
              <div>
                <strong>{event.title}</strong>
                <p>{event.detail}</p>
                {relatedTask && <button type="button" className="text-button activity-task-link" onClick={() => onOpenTask(relatedTask)}>Open {relatedTask.id}</button>}
              </div>
              <time title={event.time}>{formatTime(event.time)}</time>
            </div>
          ); })}
        </div>
      )}
    </div>
  );
}
