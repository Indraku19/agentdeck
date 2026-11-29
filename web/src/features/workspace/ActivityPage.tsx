import { useState } from "react";
import { Activity as ActivityIcon, Search, X } from "lucide-react";
import type { Activity } from "../../model";
import { PageHeading } from "../../components/common/ui";
import { formatTime } from "../../lib/format";

export function ActivityPage({ activity }: { activity: Activity[] }) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const visible = q
    ? activity.filter((ev) => `${ev.title} ${ev.detail}`.toLowerCase().includes(q))
    : activity;

  return (
    <div className="content-page">
      <PageHeading
        title="Activity"
        badge={<span className="badge neutral">{activity.length}</span>}
        actions={
          activity.length > 0 ? (
            <label className="board-search">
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
            </label>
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
          {visible.map((event) => (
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
      )}
    </div>
  );
}
