import { roleLabel } from "../../lib/productLanguage";
import { useEffect, useState } from "react";
import type { ReactNode, RefObject } from "react";
import {
  LoaderCircle,
  Plus,
  Send,
  Sparkles,
  Square,
  Trash2,
  Users,
} from "lucide-react";
import { parseMentions } from "../../model";
import type { AccountProfile, Project, WorkspaceAgent } from "../../model";
import type {
  ActiveRoomTurnSummary,
  RoomMessage,
} from "../../../../shared/types/commands.ts";
import { Avatar } from "../../components/common/ui";
import { ChatMarkdown } from "../../components/chat/ChatMarkdown";
import { formatTime } from "../../lib/format";
import { TeamRoster } from "./TeamRoster";

export type MentionSuggestion = {
  id: string;
  handle: string;
  name: string;
  role: string;
  accountId: string;
};

export function TeamRoomPage({
  roomName,
  controls,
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
  onSaveResult,
  focusedMessageId,
  timezone,
}: {
  roomName: string;
  controls: ReactNode;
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
  onSaveResult?: (message: RoomMessage) => void;
  focusedMessageId?: string;
  timezone?: string;
}) {
  useEffect(()=>{if(focusedMessageId)document.getElementById("room-message-"+focusedMessageId)?.scrollIntoView({block:"center",behavior:"auto"});},[focusedMessageId,roomMessages.length]);
  const [confirmClear, setConfirmClear] = useState(false);
  const [rosterOpen, setRosterOpen] = useState(false);
  const [mentionIdx, setMentionIdx] = useState(0);
  const [mentionDismissed, setMentionDismissed] = useState(false);

  useEffect(() => {
    setMentionIdx(0);
    setMentionDismissed(false);
  }, [mentionPrefix, mentionSuggestions.length]);

  const showSuggestions = !mentionDismissed && mentionPrefix !== null && mentionSuggestions.length > 0;
  const activeMentionIndex = mentionSuggestions.length > 0 ? Math.min(mentionIdx, mentionSuggestions.length - 1) : 0;

  return (
    <div className={`team-room-shell ${rosterOpen ? "roster-open" : ""}`}>
      <div className="room-main">
        <header className="room-header">
          <div className="room-title-inline">
            <h1 className="room-title">{roomName}</h1>
            {controls}
            <span className="room-subtitle">
              {currentProject ? `${currentProject.name} · ` : ""}
              {currentProject?.workflowMode === "Automatic" ? "Autonomous division · " : ""}{activeAgents.length} enabled agents · {accounts.length}{" "}
              {accounts.length === 1 ? "account" : "accounts"}
            </span>
          </div>
          <div className="room-header-actions">
            <button type="button" className="button subtle sm" aria-expanded={rosterOpen} aria-controls="room-roster-panel" onClick={() => setRosterOpen(!rosterOpen)}><Users size={14} />{rosterOpen ? "Hide agents" : "Show agents"}</button>
            <label
              className="checkbox-label room-auto-toggle"
              title={currentProject?.workflowMode === "Automatic" ? "Apply validated PM plans to the Board and dispatch assigned developers" : "When enabled, PM mentions trigger developer replies (max depth 1)"}
            >
              <input
                type="checkbox"
                checked={roomAutoDelegate}
                onChange={(e) => onSetRoomAutoDelegate(e.target.checked)}
              />
              {currentProject?.workflowMode === "Automatic" ? "Auto-assign tasks" : "Auto-trigger @devs"}
            </label>
            <button
              className="button primary sm"
              disabled={saving || roomSending}
              onClick={onOpenDelegateModal}
            >
              <Sparkles size={13} />
              Delegate
            </button>
            {projectActiveRoomTurns.length > 0 && (
              <button
                className="button danger sm"
                disabled={saving}
                onClick={async () => {
                  await onStopRoomTurns(projectId);
                  await onRefreshRoom(projectId);
                }}
              >
                <Square size={12} />
                Stop
              </button>
            )}
            {roomMessages.length > 0 && (
              confirmClear ? (
                <div style={{ display: "inline-flex", gap: 6 }}>
                  <button
                    type="button"
                    className="button danger sm"
                    disabled={saving}
                    onClick={async () => {
                      const ok = await onClearRoomMessages(projectId);
                      setConfirmClear(false);
                      if (ok) onToast("Messages cleared.");
                    }}
                  >
                    Confirm clear
                  </button>
                  <button
                    type="button"
                    className="button subtle sm"
                    disabled={saving}
                    onClick={() => setConfirmClear(false)}
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="button subtle sm"
                  disabled={saving}
                  onClick={() => setConfirmClear(true)}
                >
                  <Trash2 size={13} />
                  Clear
                </button>
              )
            )}
          </div>
        </header>

        <div className="room-feed" ref={roomFeedRef}>
          {roomLoading && roomMessages.length === 0 && (
            <div className="large-empty">
              <LoaderCircle size={22} className="spin" />
              <p>Loading messages…</p>
            </div>
          )}
          {!roomLoading && roomMessages.length === 0 && (
            <div className="large-empty room-empty">
              <Users size={28} />
              <h2>What should your team work on?</h2>
              <p>Describe an outcome to @pm, or mention an agent to discuss a specific part of the project.</p>
              <div className="room-empty-actions">
                <button
                  type="button"
                  className="button"
                  disabled={roomSending}
                  onClick={() =>
                    void onSendRoomMessage(
                      "@all Hello everyone! Please introduce your role and focus for this project.",
                      false,
                    )
                  }
                >
                  <Send size={14} />
                  Greet team
                </button>
                <button className="button primary" onClick={onOpenDelegateModal}>
                  <Sparkles size={14} />
                  Delegate to @pm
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
              ((m.text.includes("```agentdeck") && /"tasks"\s*:/.test(m.text)) || m.mentions.some((h) =>
                activeAgents.some((a) => a.handle === h && ["developer", "custom"].includes(a.role)),
              ));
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
                id={"room-message-"+m.id}
                className={`room-msg ${focusedMessageId===m.id?"studio-source-highlight":""} ${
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
                        {m.senderRole === "orchestrator" ? "PM" : m.senderRole}
                      </span>
                    )}
                    {m.senderType === "system" ? (
                      <span className="badge neutral">System</span>
                    ) : (
                      senderAcc && (
                        <span className="badge neutral">{senderAcc.name}</span>
                      )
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
                {onSaveResult && m.text.trim() && <button type="button" className="button subtle sm room-save-result" disabled={saving || ['running','queued'].includes(m.delivery ?? '')} onClick={() => onSaveResult(m)}><Plus size={12}/>Save as Result</button>}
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
                        className="button sm"
                        disabled={roomCreatingTaskMsgId === m.id}
                        onClick={() => void onCreateTasksFromRoomMessage(m.id)}
                      >
                        <Plus size={13} />
                        {roomCreatingTaskMsgId === m.id
                          ? "Creating…"
                          : currentProject?.workflowMode === "Plan & approve" ? "Approve plan" : "Create tasks"}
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
                    {formatTime(m.time,timezone)}
                  </time>
                </div>
              </article>
            );
          })}
          {projectActiveRoomTurns.length > 0 && (
            <div className="room-live-strip" role="status">
              <LoaderCircle size={14} className="spin" />
              <span>
                Active:{" "}
                {projectActiveRoomTurns
                  .map((t) => `@${t.agentHandle} (${t.state})`)
                  .join(" · ")}
              </span>
            </div>
          )}
        </div>

        <div className="room-composer">
          <p className="room-routing-hint">{parseMentions(roomInput).length > 0 ? "Mentions select recipients. @all addresses active room members." : currentProject?.workflowMode === "Automatic" ? "Without a mention, this message goes to the PM." : "Without a mention, this message addresses active room members."} {roomAutoDelegate ? currentProject?.workflowMode === "Automatic" ? "Validated PM plans can create tasks and start work automatically." : "PM mentions can trigger developer replies." : "Automatic delegation is off."}</p>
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
          {showSuggestions && (
            <div className="room-autocomplete" role="listbox" aria-label="Mention suggestions">
              {mentionSuggestions.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={idx === activeMentionIndex}
                  className={`room-autocomplete-item ${idx === activeMentionIndex ? "is-active" : ""}`}
                  onClick={() => onInsertMention(item.handle)}
                >
                  <span className="agent-handle-tag">@{item.handle}</span>
                  <strong>{item.name}</strong>
                  <span className="muted">{roleLabel(item.role)}</span>
                </button>
              ))}
            </div>
          )}
          <textarea
            ref={roomComposerRef}
            aria-label="Message Team room"
            placeholder="Message @pm or @backend…"
            value={roomInput}
            onChange={(e) => onSetRoomInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (showSuggestions) {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setMentionIdx((prev) => (prev + 1) % mentionSuggestions.length);
                  return;
                }
                if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setMentionIdx((prev) => (prev - 1 + mentionSuggestions.length) % mentionSuggestions.length);
                  return;
                }
                if (e.key === "Escape") {
                  e.preventDefault();
                  setMentionDismissed(true);
                  return;
                }
                if (e.key === "Tab") {
                  e.preventDefault();
                  onInsertMention(mentionSuggestions[activeMentionIndex].handle);
                  return;
                }
              }
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void onSendRoomMessage();
              }
            }}
          />
          <div className="composer-footer">
            <span>
              {showSuggestions
                ? "↑/↓ choose · Tab to complete · Esc dismiss · Enter to send"
                : "Enter to send · Shift+↵ new line · @ to mention"}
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

      <div id="room-roster-panel" className="room-roster-panel" hidden={!rosterOpen}><TeamRoster accounts={accounts} agents={agents} turns={projectActiveRoomTurns}
        onInsertMention={onInsertMention} onManageAgents={onManageAgents} /></div>
    </div>
  );
}
