import type { ConnectionState, CommandResult } from "../../api/useWorkspace";
import type { RuntimeStatus, WorkspaceCommand } from "../../../../shared/types/commands.ts";
import { PageHeading } from "../../components/common/ui";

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
      <PageHeading
        eyebrow="PREFERENCES"
        title="Settings"
        description="Local workspace preferences persisted in workspace.db."
      />
      <section className="settings-section">
        <h2>Appearance</h2>
        <div className="settings-row">
          <div>
            <strong>Compact board</strong>
            <p>Use a little less space between task cards.</p>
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
            <p>Show action confirmations in this window.</p>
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
        <h2>Runtime</h2>
        <div className="settings-row">
          <div>
            <strong>Workspace service</strong>
            <p>Local HTTP + SQLite service (workspace.db).</p>
          </div>
          <span
            className={`badge ${connection === "connected" ? "mint" : connection === "offline" ? "amber" : "neutral"}`}
          >
            {connection === "connected"
              ? "Connected · SQLite"
              : connection === "connecting"
                ? "Connecting…"
                : "Offline"}
          </span>
        </div>
        <div className="settings-row">
          <div>
            <strong>Concurrent agent limit</strong>
            <p>Planner and worker sessions share the same two slots.</p>
          </div>
          <span className="badge neutral">2 agents</span>
        </div>
        <div className="settings-row">
          <div>
            <strong>Provider runtime</strong>
            <p>{runtime.reason}</p>
          </div>
          <span className={`badge ${runtime.connected ? "mint" : "amber"}`}>
            {runtime.connected
              ? `Ready (${runtime.mode})`
              : runtime.agyAvailable
                ? "Login unconfirmed"
                : "Not connected"}
          </span>
        </div>
      </section>
      <section className="settings-section">
        <h2>Sample data</h2>
        <div className="settings-row">
          <div>
            <strong>Reset workspace</strong>
            <p>
              Restore the sample board in workspace.db only. CLI
              profiles and metadata.db are untouched.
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
