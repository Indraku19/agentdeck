import { ChevronRight, MessageSquare } from "lucide-react";
import type { AccountProfile, Task } from "../../model";
import { Avatar, PageHeading } from "../../components/common/ui";

export function ConversationsPage({
  tasks,
  accounts,
  onOpenTask,
  onGoToBoard,
}: {
  tasks: Task[];
  accounts: AccountProfile[];
  onOpenTask: (taskId: string, initialTab?: string) => void;
  onGoToBoard: () => void;
}) {
  return (
    <div className="content-page">
      <PageHeading
        eyebrow="TASK THREADS"
        title="Conversations"
        description="Instructions, decisions, and handoffs stay attached to each task."
      />
      {tasks
        .filter((t) => t.messages.length)
        .map((t) => (
          <button
            className="conversation-row"
            key={t.id}
            onClick={() => onOpenTask(t.id, "Conversation")}
          >
            <Avatar account={t.account} accountsList={accounts} />
            <div>
              <strong>{t.title}</strong>
              <p>{t.messages.at(-1)?.text.slice(0, 110)}</p>
            </div>
            <span className="badge neutral">{t.id}</span>
            <ChevronRight size={17} />
          </button>
        ))}
      {!tasks.some((t) => t.messages.length) && (
        <div className="large-empty">
          <MessageSquare size={30} />
          <h2>No conversations yet</h2>
          <p>Open a task and give its agent an instruction.</p>
          <button className="button" onClick={onGoToBoard}>
            Go to board
          </button>
        </div>
      )}
    </div>
  );
}
