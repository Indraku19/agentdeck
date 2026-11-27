import type { RefObject } from "react";
import {
  LoaderCircle,
  Plus,
  Send,
  Sparkles,
  Square,
  Trash2,
  Users,
} from "lucide-react";
import type { AccountProfile, Project, WorkspaceAgent } from "../../model";
import type {
  ActiveRoomTurnSummary,
  RoomMessage,
} from "../../../../shared/types/commands.ts";
import { Avatar } from "../../components/common/ui";
import { ChatMarkdown } from "../../components/chat/ChatMarkdown";
import { formatTime } from "../../lib/format";

export type MentionSuggestion = {
  id: string;
  handle: string;
  name: string;
  role: string;
  accountId: string;
};

export function TeamRoomPage({
  projectId,
  currentProject,
  accounts,
  agents,
  activeAgents,
  roomMessages,
  roomLoading,
  roomInput,
  roomAutoDelegate,
  roomSending,
  saving,
  projectActiveRoomTurns,
  mentionPrefix,
  mentionSuggestions,
  roomCreatingTaskMsgId,
  roomFeedRef,
  roomComposerRef,
  onSetRoomAutoDelegate,
  onSetRoomInput,
  onOpenDelegateModal,
  onStopRoomTurns,
  onClearRoomMessages,
  onRefreshRoom,
  onSendRoomMessage,
  onInsertMention,
  onCreateTasksFromRoomMessage,
  onOpenDelegatedTask,
  onManageAgents,
  onToast,
}: {
  projectId: string;
  currentProject: Project | undefined;
  accounts: AccountProfile[];
  agents: WorkspaceAgent[];
  activeAgents: WorkspaceAgent[];
  roomMessages: RoomMessage[];
  roomLoading: boolean;
  roomInput: string;
  roomAutoDelegate: boolean;
  roomSending: boolean;
  saving: boolean;
  projectActiveRoomTurns: ActiveRoomTurnSummary[];
  mentionPrefix: string | null;
  mentionSuggestions: MentionSuggestion[];
  roomCreatingTaskMsgId: string | null;
  roomFeedRef: RefObject<HTMLDivElement | null>;
  roomComposerRef: RefObject<HTMLTextAreaElement | null>;
  onSetRoomAutoDelegate: (checked: boolean) => void;
  onSetRoomInput: (value: string) => void;
  onOpenDelegateModal: () => void;
  onStopRoomTurns: (projectId: string) => Promise<boolean>;
  onClearRoomMessages: (projectId: string) => Promise<boolean>;
  onRefreshRoom: (projectId?: string) => Promise<void>;
  onSendRoomMessage: (overrideText?: string, overrideAuto?: boolean) => Promise<void>;
  onInsertMention: (handle: string) => void;
  onCreateTasksFromRoomMessage: (messageId: string) => Promise<void>;
  onOpenDelegatedTask: (taskId: string) => void;
  onManageAgents: () => void;
  onToast: (message: string) => void;
}) {
  return (
    <div className="team-room-shell">
      <div className="room-main">
        <header className="room-header">
          <div>
            <div className="eyebrow">GROUP CHAT ROOM</div>
            <h1 className="room-title">
              Team room — {currentProject?.name ?? "Workspace"}
            </h1>
            <p className="room-subtitle">
              {activeAgents.length} active {activeAgents.length === 1 ? "agent" : "agents"} across{" "}
              {accounts.length} Gemini {accounts.length === 1 ? "account" : "accounts"}.
              Mention @all or target specific @handles.
            </p>
          </div>
          <div className="room-header-actions">
            <label className="checkbox-label room-auto-toggle" title="When enabled, @pm tagging developer handles automatically triggers their replies (max depth 1)">
              <input
                type="checkbox"
                checked={roomAutoDelegate}
                onChange={(e) => onSetRoomAutoDelegate(e.target.checked)}
              />
              Auto-trigger @mentioned devs
            </label>
            <button
              className="button primary"
              disabled={saving || roomSending}
              onClick={onOpenDelegateModal}
            >
              <Sparkles size={14} />
              Ask PM to delegate
            </button>
            {projectActiveRoomTurns.length > 0 && (
              <button
                className="button danger"
                disabled={saving}
                onClick={async () => {
                  await onStopRoomTurns(projectId);
                  await onRefreshRoom(projectId);
                }}
              >
                <Square size={13} />
                Stop
              </button>
            )}
            <button
              className="button"
              disabled={saving || roomMessages.length === 0}
              onClick={async () => {
                const ok = await onClearRoomMessages(projectId);
                if (ok) {
                  onToast("Team room messages cleared.");
                }
              }}
            >
              <Trash2 size={13} />
              Clear
            </button>
          </div>
        </header>

        <div className="room-feed" ref={roomFeedRef}>
          {roomLoading && roomMessages.length === 0 && (
            <div className="large-empty">
              <LoaderCircle size={24} className="spin" />
              <p>Loading Team room history…</p>
            </div>
          )}
          {!roomLoading && roomMessages.length === 0 && (
            <div className="large-empty room-empty">
              <Users size={30} />
              <h2>Start a conversation with your team</h2>
              <p>
                Send a greeting without tags (or use <code>@all</code>) so every active
                agent across your Gemini accounts introduces themselves, or ask{" "}
                <code>@pm</code> to break down a goal and tag developers.
              </p>
              <div className="room-empty-actions">
                <button
                  className="button primary"
                  disabled={roomSending}
                  onClick={() =>
                    void onSendRoomMessage(
                      "Hello everyone! Please introduce your role and focus for this project.",
                      false,
                    )
                  }
                >
                  <Send size={14} />
                  Greet all agents
                </button>
                <button
                  className="button"
                  onClick={onOpenDelegateModal}
                >
                  <Sparkles size={14} />
                  Ask PM to delegate
                </button>
              </div>
            </div>
          )}
          {roomMessages.map((m) => {
            const senderAcc = m.accountId
              ? accounts.find((a) => a.id === m.accountId)
              : undefined;
            const senderAgent = m.agentId
              ? agents.find((a) => a.id === m.agentId)
              : undefined;
            const canCreateTasks =
              m.senderRole === "orchestrator" &&
              m.delivery === "completed" &&
              (!m.delegatedTaskIds || m.delegatedTaskIds.length === 0) &&
              m.mentions.some((h) =>
                activeAgents.some((a) => a.handle === h && a.role !== "orchestrator"),
              );
            const deliveryBadge =
              m.delivery === "queued" ? (
                <span className="message-status queued">Queued</span>
              ) : m.delivery === "running" ? (
                <span className="message-status queued">Responding…</span>
              ) : m.delivery === "rate-limited" ? (
                <span className="message-status queued">429 Rate limited</span>
              ) : m.delivery === "failed" ? (
                <span className="message-status cancelled">Failed</span>
              ) : m.delivery === "cancelled" ? (
                <span className="message-status cancelled">Cancelled</span>
              ) : null;

            return (
              <article
                key={m.id}
                className={`room-msg ${
                  m.senderType === "user"
                    ? "is-user"
                    : m.senderType === "system"
                      ? "is-system"
                      : m.kind === "delegation"
                        ? "is-delegation"
                        : "is-agent"
                }`}
              >
                {m.senderType !== "user" && (
                  <div className="room-msg-head">
                    <span
                      className={`avatar small ${
                        m.senderType === "system"
                          ? "neutral"
                          : senderAgent?.color ?? senderAcc?.color ?? "blue"
                      }`}
                    >
                      {m.senderType === "system"
                        ? "S"
                        : m.senderName.trim()[0]?.toUpperCase() || "A"}
                    </span>
                    <strong>{m.senderName}</strong>
                    {m.senderHandle && (
                      <span className="agent-handle-tag">@{m.senderHandle}</span>
                    )}
                    {m.senderRole && (
                      <span className={`badge ${m.senderRole === "orchestrator" ? "mint" : "neutral"}`}>
                        {m.senderRole === "orchestrator"
                          ? "PM"
                          : m.senderRole}
                      </span>
                    )}
                    {senderAcc && (
                      <span className="badge neutral">{senderAcc.name}</span>
                    )}
                    {m.kind === "delegation" && (
                      <span className="badge mint">Delegation</span>
                    )}
                    {deliveryBadge}
                  </div>
                )}
                <div className="room-msg-body">
                  <ChatMarkdown text={m.text} />
                </div>
                {(m.delegatedTaskIds?.length || canCreateTasks) && (
                  <div className="room-msg-footer">
                    {m.delegatedTaskIds?.map((tid) => (
                      <button
                        key={tid}
                        type="button"
                        className="room-task-chip"
                        onClick={() => onOpenDelegatedTask(tid)}
                      >
                        {tid}
                      </button>
                    ))}
                    {canCreateTasks && (
                      <button
                        type="button"
                        className="button"
                        disabled={roomCreatingTaskMsgId === m.id}
                        onClick={() => void onCreateTasksFromRoomMessage(m.id)}
                      >
                        <Plus size={13} />
                        {roomCreatingTaskMsgId === m.id
                          ? "Creating…"
                          : "Create Kanban tasks"}
                      </button>
                    )}
                  </div>
                )}
                <div className="room-msg-meta">
                  {m.senderType === "user" && deliveryBadge}
                  {m.usage && m.usage.totalTokens > 0 && (
                    <span className="room-msg-usage">
                      {m.usage.totalTokens.toLocaleString()} tok
                    </span>
                  )}
                  <time className="room-msg-time" title={m.time}>
                    {formatTime(m.time)}
                  </time>
                </div>
              </article>
            );
          })}
          {projectActiveRoomTurns.length > 0 && (
            <div className="room-live-strip" role="status">
              <LoaderCircle size={14} className="spin" />
              <span>
                Active turns:{" "}
                {projectActiveRoomTurns
                  .map((t) => `@${t.agentHandle} (${t.state})`)
                  .join(" · ")}
              </span>
            </div>
          )}
        </div>

        <div className="room-composer">
          <div className="room-mention-chips">
            <button
              type="button"
              className="room-chip-btn"
              onClick={() => onInsertMention("all")}
            >
              @all
            </button>
            {activeAgents.map((ag) => (
              <button
                key={ag.id}
                type="button"
                className="room-chip-btn"
                onClick={() => onInsertMention(ag.handle)}
              >
                @{ag.handle}
              </button>
            ))}
          </div>
          {mentionPrefix !== null && mentionSuggestions.length > 0 && (
            <div className="room-autocomplete" role="listbox" aria-label="Mention suggestions">
              {mentionSuggestions.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="room-autocomplete-item"
                  onClick={() => onInsertMention(item.handle)}
                >
                  <span className="agent-handle-tag">@{item.handle}</span>
                  <strong>{item.name}</strong>
                  <span className="muted">{item.role}</span>
                </button>
              ))}
            </div>
          )}
          <textarea
            ref={roomComposerRef}
            aria-label="Message Team room"
            placeholder="Say hello to the team, @pm ask to split tasks, or @backend check API..."
            value={roomInput}
            onChange={(e) => onSetRoomInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Tab" && mentionSuggestions.length > 0) {
                e.preventDefault();
                onInsertMention(mentionSuggestions[0].handle);
              } else if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                void onSendRoomMessage();
              }
            }}
          />
          <div className="composer-footer">
            <span>
              No @tag or @all greets every active agent. Same-account agents run sequentially; different accounts run in parallel.
            </span>
            <button
              type="button"
              className="send-button"
              aria-label="Send team room message"
              disabled={roomSending || !roomInput.trim()}
              onClick={() => void onSendRoomMessage()}
            >
              <Send size={15} />
            </button>
          </div>
        </div>
      </div>

      <aside className="room-roster" aria-label="Multi-agent roster">
        <div className="room-roster-head">
          <strong>Active roster</strong>
          <button
            type="button"
            className="link-button"
            onClick={onManageAgents}
          >
            Manage agents
          </button>
        </div>
        {accounts.map((acc) => {
          const accountAgents = agents.filter((a) => a.accountId === acc.id);
          return (
            <section className="room-account-group" key={acc.id}>
              <div className="room-account-title">
                <Avatar account={acc.id} accountsList={accounts} small />
                <div>
                  <strong>{acc.name}</strong>
                  <span className="muted">{acc.profileId}</span>
                </div>
                <span
                  className={`badge ${
                    acc.quotaStatus === "limited"
                      ? "danger"
                      : acc.authState === "user-confirmed"
                        ? "mint"
                        : "neutral"
                  }`}
                >
                  {acc.quotaStatus === "limited"
                    ? "429 Limited"
                    : acc.authState === "user-confirmed"
                      ? "Verified"
                      : "Unverified"}
                </span>
              </div>
              <div className="room-agent-list">
                {accountAgents.map((ag) => {
                  const liveTurn = projectActiveRoomTurns.find(
                    (t) => t.agentId === ag.id,
                  );
                  return (
                    <button
                      key={ag.id}
                      type="button"
                      className={`room-agent-item ${ag.active ? "" : "is-paused"}`}
                      onClick={() => onInsertMention(ag.handle)}
                      title={`Click to tag @${ag.handle}`}
                    >
                      <div className="room-agent-top">
                        <span className="agent-handle-tag">@{ag.handle}</span>
                        <span className="badge neutral">{ag.role}</span>
                        {liveTurn && (
                          <span className="badge mint">{liveTurn.state}</span>
                        )}
                        {!ag.active && <span className="badge neutral">Paused</span>}
                      </div>
                      <span className="room-agent-name">{ag.name}</span>
                    </button>
                  );
                })}
                {accountAgents.length === 0 && (
                  <p className="muted room-empty-acct">No agents assigned.</p>
                )}
              </div>
            </section>
          );
        })}
      </aside>
    </div>
  );
}
