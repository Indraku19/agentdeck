import { BookOpen, Command, GitBranch } from "lucide-react";
import type { ConnectionState } from "../../api/useWorkspace";

export function StatusBar({
  connection,
  saving,
  projectName,
  projectRevision,
  repoCount,
  onOpenShortcuts,
}: {
  connection: ConnectionState;
  saving: boolean;
  projectName: string;
  projectRevision: number;
  repoCount: number;
  onOpenShortcuts: () => void;
}) {
  return (
    <footer className="statusbar">
      {(saving || connection !== "connected") && <span role="status">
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
          : connection === "connecting"
              ? "Connecting…"
              : "Offline"}
      </span>}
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
