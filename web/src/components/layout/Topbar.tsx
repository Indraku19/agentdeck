import {
  ChevronRight,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
} from "lucide-react";
import type { Page, Project } from "../../model";
import type { ConnectionState } from "../../api/useWorkspace";

export function Topbar({
  collapsed,
  onToggleCollapse,
  onOpenNavigation,
  project,
  page,
  connection,
  runtimeConnected,
  activeRunsCount,
  maxConcurrency,
  onReconnect,
  onOpenAgentsModal,
  studioTitle,
}: {
  collapsed: boolean;
  onToggleCollapse: () => void;
  onOpenNavigation: () => void;
  project: Project;
  page: Page;
  connection: ConnectionState;
  runtimeConnected: boolean;
  activeRunsCount: number;
  maxConcurrency: number;
  onReconnect: () => void;
  onOpenAgentsModal: () => void;
  studioTitle?: string;
}) {
  const pageTitle = studioTitle ?? (page === "Agent presets" ? "Agents" : page === "Team room" ? "Discussion" : page);
  const isWorkspacePage =
    page === "Accounts" ||
    page === "Agent presets" ||
    page === "Activity" ||
    page === "Docs" ||
    page === "Settings";
  return (
    <header className="topbar">
      <div className="breadcrumbs">
        <button type="button" className="icon-button mobile-navigation-trigger" onClick={onOpenNavigation} aria-label="Open navigation">
          <Menu size={18} />
        </button>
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
          title="View agent capacity and availability"
          aria-label={`Agent capacity: ${activeRunsCount} of ${maxConcurrency} execution slots in use`}
        >
          <span className="status-pill-dot" />
          {connection === "connected"
              ? runtimeConnected || activeRunsCount > 0
                ? `${activeRunsCount}/${maxConcurrency} slots in use`
                : "Set up agents"
              : connection === "connecting"
                ? "Connecting…"
                : "Service offline"}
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
