import { BookOpen, Command, GitBranch } from "lucide-react";
import type { ConnectionState } from "../../api/useWorkspace";
import type { RuntimeStatus } from "../../../../shared/types/commands.ts";

export function StatusBar({
  connection,
  saving,
  runtimeConnected,
  runtime,
  projectName,
  projectRevision,
  repoCount,
  onOpenShortcuts,
}: {
  connection: ConnectionState;
  saving: boolean;
  runtimeConnected: boolean;
  runtime: RuntimeStatus;
  projectName: string;
  projectRevision: number;
  repoCount: number;
  onOpenShortcuts: () => void;
}) {
  const readyClis = Object.values(runtime.providers)
    .filter((p) => p.available && p.cli !== "http")
    .map((p) => p.cli)
    .join(" · ");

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
              ? `Connected · ${readyClis || "runtime"}`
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
