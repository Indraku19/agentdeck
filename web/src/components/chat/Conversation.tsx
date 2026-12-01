import {
  AlertCircle,
  BookOpen,
  GitBranch,
  MessageSquare,
  Send,
} from "lucide-react";
import { providerDisplayName } from "../../model";
import type { AccountProfile, Task, WorkspaceAgent } from "../../model";
import type { ActiveRunSummary } from "../../../../shared/types/commands.ts";
import { formatTime } from "../../lib/format";
import { ChatMarkdown } from "./ChatMarkdown";
import { formatAccountLabel, resolveMessageHeading } from "./conversationLabels";
import { GeminiMark } from "../common/ui";

export function Conversation({
  task,
  accountsList,
  agentsList,
  activeRun,
  runtimeConnected,
  revision,
  saving,
  draft,
  onDraftChange,
  onSend,
  onRun,
  onStop,
  onCancel,
  onInspect,
  onInspectPacket,
  onHandoff,
}: {
  task: Task;
  accountsList: AccountProfile[];
  agentsList: WorkspaceAgent[];
  activeRun: ActiveRunSummary | null;
  runtimeConnected: boolean;
  revision: number;
  saving: boolean;
  draft: string;
  onDraftChange: (value: string) => void;
  onSend: (text: string) => Promise<boolean>;
  onRun: (instructionId: string) => void;
  onStop: (runId: string) => void;
  onCancel: (instructionId: string) => void;
  onInspect: () => void;
  onInspectPacket: (contextId: string) => void;
  onHandoff: () => void;
}) {
  const send = async () => {
    if (await onSend(draft)) onDraftChange("");
  };
  const taskAccount = accountsList.find((a) => a.id === task.account);
  const taskAgent = task.agentId
    ? agentsList.find((a) => a.id === task.agentId)
    : undefined;
  const pmHandle =
    agentsList.find((a) => a.active && a.role === "orchestrator")?.handle ?? "pm";
  const canDispatch = runtimeConnected && taskAccount?.authState === "user-confirmed";

  return (
    <div className="conversation">
      <div className="message-list">
        {task.messages.map((m) => {
          const msgAccountLabel = formatAccountLabel(m.account, accountsList);
          const headingText = resolveMessageHeading(m, task, accountsList, agentsList);
          return (
          <div className={`message ${m.role}`} key={m.id}>
            <div className="message-heading">
              {m.role === "agent" ? (
                <>
                  <GeminiMark />
                  <strong title={msgAccountLabel ?? undefined}>{headingText}</strong>
                </>
              ) : m.role === "user" ? (
                <>
                  <span className="user-avatar small">AD</span>
                  <strong title={msgAccountLabel ?? undefined}>{headingText}</strong>
                </>
              ) : (
                <>
                  <GitBranch size={14} />
                  <strong title={msgAccountLabel ?? undefined}>{headingText}</strong>
                </>
              )}
              <time title={m.time}>{formatTime(m.time)}</time>
            </div>
            <ChatMarkdown text={m.text} />
            <div className="message-meta-row">
              {m.contextId ? (
                <button
                  type="button"
                  className="message-context context-packet-button"
                  onClick={() => onInspectPacket(m.contextId!)}
                >
                  <BookOpen size={11} />
                  Context rev. {m.revision} · Inspect packet
                </button>
              ) : (
                <span className="message-context">
                  <BookOpen size={11} />
                  Context rev. {m.revision}
                </span>
              )}
              {m.usage && (
                <span className="message-context">
                  {m.usage.inputTokens.toLocaleString()} in ·{" "}
                  {m.usage.outputTokens.toLocaleString()} out ·{" "}
                  {m.usage.totalTokens.toLocaleString()} total
                </span>
              )}
              {m.delivery === "queued" && (
                <span className="message-status queued">
                  {canDispatch ? "Queued" : "Queued — standby"}
                  {canDispatch && !activeRun && (
                    <button
                      type="button"
                      className="run-queue-button"
                      disabled={saving}
                      onClick={() => onRun(m.id)}
                    >
                      Run now
                    </button>
                  )}
                  <button
                    type="button"
                    className="cancel-queue-button"
                    disabled={saving}
                    onClick={() => onCancel(m.id)}
                  >
                    Cancel
                  </button>
                </span>
              )}
              {m.delivery === "running" && (
                <span className="message-status approved">
                  Running
                  {activeRun && activeRun.dispatchId === m.id && (
                    <button
                      type="button"
                      className="cancel-queue-button"
                      onClick={() => onStop(activeRun.runId)}
                    >
                      Stop
                    </button>
                  )}
                </span>
              )}
              {m.delivery === "rate-limited" && (
                <span className="message-status queued">Rate limited</span>
              )}
              {m.delivery === "failed" && (
                <span className="message-status cancelled">Failed</span>
              )}
              {m.delivery === "cancelled" && (
                <span className="message-status cancelled">Cancelled</span>
              )}
              {m.delivery === "context-approved" && (
                <span className="message-status approved">
                  Context approved
                </span>
              )}
            </div>
          </div>
          );
        })}
        {!task.messages.length && (
          <div className="large-empty">
            <MessageSquare size={26} />
            <h3>No instructions yet</h3>
          </div>
        )}
      </div>

      {task.blocked && (
        <div className="blocked-composer">
          <AlertCircle size={18} />
          <div>
            <strong>{task.blocked}</strong>
            <p>
              {task.blocked === "Account limit"
                ? "Review a handoff to continue with another account."
                : "Send a new instruction below to retry, or review a handoff."}
            </p>
          </div>
          <button type="button" className="button" onClick={onHandoff}>
            Review handoff
          </button>
        </div>
      )}
        <div className="composer">
          <div className="composer-route">
            <GeminiMark />
            <strong>
              To: {taskAgent ? `@${taskAgent.handle} · ` : ""}
              {providerDisplayName(taskAccount?.provider)} · {taskAccount?.name ?? "Unassigned"}
            </strong>
            <span className={`badge ${taskAccount?.authState === "user-confirmed" ? "mint" : "neutral"}`}>
              {taskAccount?.authState === "user-confirmed"
                ? "Confirmed"
                : "Queue only"}
            </span>
          </div>
          <button className="composer-context" onClick={onInspect}>
            <BookOpen size={12} />
            Context attached · revision {revision}
            <span>Inspect</span>
          </button>
          <textarea
            aria-label="Instruction to task agent"
            placeholder={`Direct this task, or @${pmHandle} to change the plan…`}
            value={draft}
            onChange={(e) => onDraftChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
          />
          <div className="composer-footer">
            <span>{activeRun ? "Enter to interrupt & send" : task.automation ? "Enter to send" : "Enter to queue"} · @{pmHandle} to direct PM · Shift+↵ new line</span>
            <button
              type="button"
              className="send-button"
              aria-label={activeRun ? "Interrupt and send" : task.automation ? "Send instruction" : "Queue instruction"}
              disabled={saving || !draft.trim()}
              onClick={() => void send()}
            >
              <Send size={14} />
            </button>
          </div>
        </div>
    </div>
  );
}
