import {
  Bell,
  ChevronRight,
  Command,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import type { Page, Project } from "../../model";
import type { ConnectionState } from "../../api/useWorkspace";

export function Topbar({
  collapsed,
  onToggleCollapse,
  project,
  page,
  connection,
  saving,
  runtimeConnected,
  activeRunsCount,
  maxConcurrency,
  onReconnect,
  onOpenActivity,
  onOpenShortcuts,
}: {
  collapsed: boolean;
  onToggleCollapse: () => void;
  project: Project;
  page: Page;
  connection: ConnectionState;
  saving: boolean;
  runtimeConnected: boolean;
  activeRunsCount: number;
  maxConcurrency: number;
  onReconnect: () => void;
  onOpenActivity: () => void;
  onOpenShortcuts: () => void;
}) {
  const pageTitle = page === "Agent presets" ? "Agents" : page;
  return (
    <header className="topbar">
      <div className="breadcrumbs">
        <button
          className="icon-button"
          onClick={onToggleCollapse}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? (
            <PanelLeftOpen size={16} />
          ) : (
            <PanelLeftClose size={16} />
          )}
        </button>
        <span className={`project-symbol ${project.color}`}>
          {project.short}
        </span>
        <span>{project.name}</span>
        <ChevronRight size={13} />
        <strong>{pageTitle}</strong>
      </div>

      <div className="topbar-actions">
        <span
          className={`status-pill ${
            connection === "connected"
              ? `connected ${activeRunsCount > 0 ? "is-active" : ""}`
              : connection === "offline"
                ? "offline"
                : "connecting"
          }`}
        >
          <span className="status-pill-dot" />
          {saving
            ? "Saving…"
            : connection === "connected"
              ? runtimeConnected
                ? `Runtime ready · ${activeRunsCount}/${maxConcurrency} slots`
                : "SQLite connected"
              : connection === "connecting"
                ? "Connecting…"
                : "Offline"}
        </span>
        {connection === "offline" && (
          <button className="button sm" onClick={onReconnect}>
            Reconnect
          </button>
        )}
        <button
          className="icon-button"
          aria-label="Keyboard shortcuts"
          title="Keyboard shortcuts"
          onClick={onOpenShortcuts}
        >
          <Command size={15} />
        </button>
        <button
          className="icon-button"
          aria-label="Open activity log"
          title="Activity"
          onClick={onOpenActivity}
        >
          <Bell size={15} />
        </button>
      </div>
    </header>
  );
}
