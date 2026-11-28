import { Activity as ActivityIcon } from "lucide-react";
import type { Activity } from "../../model";
import { PageHeading } from "../../components/common/ui";
import { formatTime } from "../../lib/format";

export function ActivityPage({ activity }: { activity: Activity[] }) {
  return (
    <div className="content-page">
      <PageHeading title="Activity" />
      <div className="activity-list">
        {activity.map((event) => (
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
    </div>
  );
}
