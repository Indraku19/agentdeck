import { BookOpen, Command, GitBranch } from "lucide-react";
import type { ConnectionState } from "../../api/useWorkspace";

export function StatusBar({
  connection,
  saving,
  runtimeConnected,
  agyVersion,
  projectName,
  projectRevision,
  repoCount,
  onOpenShortcuts,
}: {
  connection: ConnectionState;
  saving: boolean;
  runtimeConnected: boolean;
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
          ? "Saving…"
          : connection === "connected"
            ? runtimeConnected
              ? `Connected · ${agyVersion ?? "agy"}`
              : "Connected · standby"
            : connection === "connecting"
              ? "Connecting…"
              : "Offline"}
      </span>
      <span className="footer-context">
        <GitBranch size={11} />
        {repoCount} {repoCount === 1 ? "repo" : "repos"}
        <span className="footer-divider" />
        <BookOpen size={11} />
        {projectName} rev. {projectRevision}
      </span>
      <button onClick={onOpenShortcuts} title="Keyboard shortcuts">
        <Command size={11} />
        Shortcuts
      </button>
    </footer>
  );
}
