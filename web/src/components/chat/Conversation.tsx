import {
  AlertCircle,
  BookOpen,
  GitBranch,
  MessageSquare,
  Send,
  ShieldCheck,
} from "lucide-react";
import type { AccountProfile, Task } from "../../model";
import type { ActiveRunSummary } from "../../../../shared/types/commands.ts";
import { formatTime } from "../../lib/format";
import { GeminiMark } from "../common/ui";

export function Conversation({
  task,
  accountsList,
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
  const canDispatch = runtimeConnected && taskAccount?.authState === "user-confirmed";

  return (
    <div className="conversation">
      <div className="conversation-notice">
        <ShieldCheck size={14} />
        {activeRun
          ? `Running on Gemini · ${taskAccount?.name ?? task.account} (${activeRun.lastEvent ?? "working"})`
          : canDispatch
            ? `Antigravity ready for ${taskAccount.name} — queue an instruction then click Run now or use Parallel Slots`
            : "Local queue · Account not confirmed for live dispatch — instructions are queued, never simulated"}
      </div>

      <div className="message-list">
        {task.messages.map((m) => (
          <div className={`message ${m.role}`} key={m.id}>
            <div className="message-heading">
              {m.role === "agent" ? (
                <>
                  <GeminiMark />
                  <strong>
                    Gemini ·{" "}
                    {accountsList.find((a) => a.id === m.account)?.name ??
                      "Unassigned"}
                  </strong>
                </>
              ) : m.role === "user" ? (
                <>
                  <span className="user-avatar small">AD</span>
                  <strong>
                    You
                    {m.account
                      ? ` → Gemini · ${accountsList.find((a) => a.id === m.account)?.name ?? m.account}`
                      : ""}
                  </strong>
                </>
              ) : (
                <>
                  <GitBranch size={14} />
                  <strong>
                    {m.delivery === "context-approved"
                      ? "Handoff checkpoint"
                      : "Runtime event"}
                    {m.account
                      ? ` · Gemini · ${accountsList.find((a) => a.id === m.account)?.name ?? m.account}`
                      : ""}
                  </strong>
                </>
              )}
              <time title={m.time}>{formatTime(m.time)}</time>
            </div>
            <p>{m.text}</p>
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
        ))}
        {!task.messages.length && (
          <div className="large-empty">
            <MessageSquare size={26} />
            <h3>No instructions yet</h3>
            <p>
              Queued instructions capture an immutable project context packet
              for this task before dispatching to the assigned Antigravity
              account.
            </p>
          </div>
        )}
      </div>

      {task.blocked ? (
        <div className="blocked-composer">
          <AlertCircle size={18} />
          <div>
            <strong>{task.blocked}</strong>
            <p>Review a handoff to continue with another account.</p>
          </div>
          <button className="button" onClick={onHandoff}>
            Review handoff
          </button>
        </div>
      ) : (
        <div className="composer">
          <div className="composer-route">
            <GeminiMark />
            <strong>
              To: Gemini · {taskAccount?.name ?? "Unassigned"}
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
            placeholder="Queue an instruction for this task… (⌘↵ to queue)"
            value={draft}
            onChange={(e) => onDraftChange(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                void send();
              }
            }}
          />
          <div className="composer-footer">
            <span>
              {canDispatch
                ? "Saved to local queue. Ready to run on confirmed Antigravity profile."
                : "Saved to local queue. Runtime standby; instructions are never simulated."}
            </span>
            <button
              className="send-button"
              aria-label="Queue instruction"
              disabled={saving || !draft.trim()}
              onClick={() => void send()}
            >
              <Send size={14} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
