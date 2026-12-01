import {
  ChevronRight,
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
  onOpenAgentsModal,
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
  onOpenAgentsModal: () => void;
}) {
  const pageTitle = page === "Agent presets" ? "Agents" : page;
  const isWorkspacePage =
    page === "Accounts" ||
    page === "Agent presets" ||
    page === "Activity" ||
    page === "Settings";
  return (
    <header className="topbar">
      <div className="breadcrumbs">
        <button
          type="button"
          className="icon-button sidebar-collapse-btn"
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
        {isWorkspacePage ? (
          <>
            <span>Workspace</span>
            <ChevronRight size={13} />
            <strong>{pageTitle}</strong>
          </>
        ) : (
          <>
            <span className={`project-symbol ${project.color}`}>
              {project.short}
            </span>
            <span>{project.name}</span>
            <ChevronRight size={13} />
            <strong>{pageTitle}</strong>
          </>
        )}
      </div>

      <div className="topbar-actions">
        <button
          type="button"
          className={`status-pill ${
            connection === "connected"
              ? `connected ${activeRunsCount > 0 ? "is-active" : ""}`
              : connection === "offline"
                ? "offline"
                : "connecting"
          }`}
          onClick={onOpenAgentsModal}
          title="Parallel agent slots"
        >
          <span className="status-pill-dot" />
          {saving
            ? "Saving…"
            : connection === "connected"
              ? runtimeConnected
                ? `${activeRunsCount}/${maxConcurrency} slots`
                : "Standby"
              : connection === "connecting"
                ? "Connecting…"
                : "Offline"}
        </button>
        {connection === "offline" && (
          <button className="button sm" onClick={onReconnect}>
            Reconnect
          </button>
        )}
      </div>
    </header>
  );
}
