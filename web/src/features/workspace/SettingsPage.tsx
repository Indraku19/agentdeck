import type { ConnectionState, CommandResult } from "../../api/useWorkspace";
import type { RuntimeStatus, WorkspaceCommand } from "../../../../shared/types/commands.ts";
import { AgentDeckLogo } from "../../components/common/BrandMark";
import { PageHeading } from "../../components/common/ui";
import { DEFAULT_MAX_CONCURRENCY, MAX_CONFIGURABLE_CONCURRENCY } from "../../model";

export function SettingsPage({
  compact,
  notifications,
  saving,
  connection,
  runtime,
  onExecute,
  onOpenReset,
}: {
  compact: boolean;
  notifications: boolean;
  saving: boolean;
  connection: ConnectionState;
  runtime: RuntimeStatus;
  onExecute: (cmd: WorkspaceCommand) => Promise<CommandResult>;
  onOpenReset: () => void;
}) {
  return (
    <div className="content-page settings-page">
      <PageHeading title="Settings" description="Set workspace preferences and check that your local service is available." />
      <section className="settings-section settings-brand-card" aria-label="About AgentDeck">
        <AgentDeckLogo size={44} variant="tile" className="settings-brand-logo" />
        <div className="settings-brand-copy">
          <div className="settings-brand-title">
            <strong>
              Agent<span>Deck</span>
            </strong>
            <span className="badge neutral">local</span>
          </div>
          <p>Manage your AI team, follow its work, and review the results in one local workspace.</p>
        </div>
      </section>
      <section className="settings-section">
        <h2>Workspace preferences</h2>
        <div className="settings-row">
          <div>
            <strong>Compact board</strong>
            <p>Tighter task card spacing.</p>
          </div>
          <button
            className={`switch ${compact ? "on" : ""}`}
            role="switch"
            aria-checked={compact}
            aria-label="Compact board"
            disabled={saving}
            onClick={() =>
              void onExecute({
                type: "preferences.update",
                compact: !compact,
              })
            }
          >
            <span />
          </button>
        </div>
        <div className="settings-row">
          <div>
            <strong>In-app feedback</strong>
            <p>Show a brief confirmation after your actions.</p>
          </div>
          <button
            className={`switch ${notifications ? "on" : ""}`}
            role="switch"
            aria-checked={notifications}
            aria-label="In-app feedback"
            disabled={saving}
            onClick={() =>
              void onExecute({
                type: "preferences.update",
                notifications: !notifications,
              })
            }
          >
            <span />
          </button>
        </div>
      </section>
      <section className="settings-section">
        <h2>Work capacity</h2>
        <div className="settings-row">
          <div>
            <strong>Workspace service</strong>
            <p>Local application state</p>
          </div>
          <span
            className={`badge ${connection === "connected" ? "mint" : connection === "offline" ? "amber" : "neutral"}`}
          >
            {connection === "connected"
              ? "Connected"
              : connection === "connecting"
                ? "Connecting…"
                : "Offline"}
          </span>
        </div>
        <div className="settings-row">
          <div>
            <strong>Simultaneous jobs</strong>
            <p id="concurrency-help">The maximum jobs running across all tasks and discussions. Each account runs one job at a time. Existing jobs finish when you lower the limit.</p>
          </div>
          <select
            aria-label="Simultaneous jobs"
            aria-describedby="concurrency-help"
            value={runtime.maxConcurrency}
            disabled={saving || connection !== "connected"}
            onChange={(event) => void onExecute({ type: "preferences.update", maxConcurrency: Number(event.target.value) })}
          >
            {Array.from({ length: MAX_CONFIGURABLE_CONCURRENCY }, (_, index) => index + 1).map(limit => (
              <option key={limit} value={limit}>{limit} {limit === 1 ? "slot" : "slots"}{limit === DEFAULT_MAX_CONCURRENCY ? " (default)" : ""}</option>
            ))}
          </select>
        </div>
        <div className="settings-row">
          <div>
            <strong>Provider runtime</strong>
            <p>{runtime.reason}</p>
          </div>
          <span className={`badge ${runtime.connected ? "mint" : "amber"}`}>
            {runtime.connected
              ? `Ready (${runtime.mode})`
              : Object.values(runtime.providers).some((p) => p.available && p.cli !== "http")
                ? "Login unconfirmed"
                : "Not connected"}
          </span>
        </div>
      </section>
      <section className="settings-section">
        <h2>Workspace maintenance</h2>
        <div className="settings-row">
          <div>
            <strong>Reset workspace</strong>
            <p>
              Restores sample projects and tasks. Accounts and local repo files stay intact.
            </p>
          </div>
          <button
            className="button danger"
            disabled={saving}
            onClick={onOpenReset}
          >
            Reset sample data
          </button>
        </div>
      </section>
    </div>
  );
}
