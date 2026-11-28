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
      <PageHeading title="Conversations" />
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
          <MessageSquare size={28} />
          <h2>No task threads</h2>
          <button className="button" onClick={onGoToBoard}>
            Open board
          </button>
        </div>
      )}
    </div>
  );
}
