import { BookOpen, Command, GitBranch } from "lucide-react";
import type { ConnectionState } from "../../api/useWorkspace";

export function StatusBar({
  connection,
  saving,
  runtimeConnected,
  activeRunsCount,
  maxConcurrency,
  agyVersion,
  projectName,
  projectRevision,
  repoCount,
  onOpenShortcuts,
}: {
  connection: ConnectionState;
  saving: boolean;
  runtimeConnected: boolean;
  activeRunsCount: number;
  maxConcurrency: number;
  agyVersion: string | null;
  projectName: string;
  projectRevision: number;
  repoCount: number;
  onOpenShortcuts: () => void;
}) {
  return (
    <footer className="statusbar">
      <span>
        <span
          className={`status-dot ${
            saving
              ? "saving-dot"
              : connection === "connected"
                ? "connected-dot"
                : connection === "offline"
                  ? "offline-dot"
                  : "neutral-dot"
          }`}
        />
        {saving
          ? "Saving to SQLite…"
          : connection === "connected"
            ? runtimeConnected
              ? `Service connected · ${activeRunsCount}/${maxConcurrency} running (${agyVersion ?? "agy"})`
              : "Service connected · runtime standby"
            : connection === "connecting"
              ? "Connecting to local service…"
              : "Offline · edits paused"}
      </span>
      <span className="footer-context">
        <GitBranch size={11} />
        {repoCount} {repoCount === 1 ? "repo" : "repos"}
        <span className="footer-divider" />
        <BookOpen size={11} />
        {projectName} rev. {projectRevision}
        <span className="footer-divider" />
        workspace.db
      </span>
      <button onClick={onOpenShortcuts} title="Keyboard shortcuts">
        <Command size={11} />
        Shortcuts
      </button>
    </footer>
  );
}
