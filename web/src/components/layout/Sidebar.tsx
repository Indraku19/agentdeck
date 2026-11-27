import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  Check,
  ChevronsUpDown,
  Layers,
  MoreHorizontal,
  Plus,
  Search,
} from "lucide-react";
import type { Page, Project, Task } from "../../model";

const projectPages: Page[] = [
  "Board",
  "Team room",
  "Conversations",
  "Context",
  "Activity",
];
const workspacePages: Page[] = ["Accounts", "Agent presets", "Settings"];

export function Sidebar({
  projects,
  activeProjectId,
  page,
  tasks,
  projectActiveRoomTurnsCount,
  accountsCount,
  agentsCount,
  runtimeConnected,
  runtimeMode,
  activeRunsCount,
  maxConcurrency,
  navIcon,
  onNavigate,
  onSwitchProject,
  onAddProject,
  onOpenSearch,
}: {
  projects: Project[];
  activeProjectId: string;
  page: Page;
  tasks: Task[];
  projectActiveRoomTurnsCount: number;
  accountsCount: number;
  agentsCount: number;
  runtimeConnected: boolean;
  runtimeMode: string;
  activeRunsCount: number;
  maxConcurrency: number;
  navIcon: Record<Page, ReactNode>;
  onNavigate: (page: Page) => void;
  onSwitchProject: (projectId: string) => void;
  onAddProject: () => void;
  onOpenSearch: () => void;
}) {
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const switcherRef = useRef<HTMLDivElement>(null);
  const activeProject =
    projects.find((item) => item.id === activeProjectId) ?? projects[0];

  useEffect(() => {
    if (!switcherOpen) return;
    const handleMouseDown = (event: MouseEvent) => {
      if (
        switcherRef.current &&
        !switcherRef.current.contains(event.target as Node)
      ) {
        setSwitcherOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSwitcherOpen(false);
      }
    };
    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [switcherOpen]);

  return (
    <aside className="sidebar" aria-label="Workspace sidebar">
      <button
        className="brand"
        onClick={() => onNavigate("Board")}
        title="AgentDeck workspace"
      >
        <span className="brand-mark">
          <Layers size={15} />
        </span>
        <span>AgentDeck</span>
        <span className="brand-meta">local</span>
      </button>

      <button
        className="workspace-search"
        onClick={onOpenSearch}
        title="Open command palette (⌘K)"
      >
        <Search size={14} />
        <span>Search…</span>
        <kbd>⌘K</kbd>
      </button>

      <div className="project-switcher-wrap" ref={switcherRef}>
        <button
          type="button"
          className={`project-switcher-trigger ${switcherOpen ? "open" : ""}`}
          aria-haspopup="listbox"
          aria-expanded={switcherOpen}
          onClick={() => setSwitcherOpen((prev) => !prev)}
          title={
            activeProject
              ? `${activeProject.name} · Switch project`
              : "Switch project"
          }
        >
          <span className={`project-symbol ${activeProject?.color ?? "mint"}`}>
            {activeProject?.short ?? "P"}
          </span>
          <span className="project-switcher-info">
            <strong>{activeProject?.name ?? "Select project"}</strong>
            <small>
              {activeProject
                ? `${activeProject.repos.length} ${activeProject.repos.length === 1 ? "repo" : "repos"}`
                : "No project"}
            </small>
          </span>
          <ChevronsUpDown size={14} className="project-switcher-chevron" />
        </button>

        {switcherOpen && (
          <div
            className="project-switcher-menu"
            role="listbox"
            aria-label="Switch project"
          >
            <div className="project-switcher-menu-head">Switch project</div>
            <div className="project-switcher-list">
              {projects.map((item) => {
                const isSelected = item.id === activeProjectId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`project-switcher-item ${isSelected ? "selected" : ""}`}
                    onClick={() => {
                      onSwitchProject(item.id);
                      setSwitcherOpen(false);
                    }}
                  >
                    <span className={`project-symbol ${item.color}`}>
                      {item.short}
                    </span>
                    <span className="project-switcher-item-name">
                      {item.name}
                    </span>
                    <span className="project-switcher-repo-count">
                      {item.repos.length}
                    </span>
                    {isSelected && <Check size={13} />}
                  </button>
                );
              })}
            </div>
            <div className="project-switcher-divider" />
            <button
              type="button"
              className="project-switcher-add"
              onClick={() => {
                setSwitcherOpen(false);
                onAddProject();
              }}
            >
              <Plus size={13} />
              <span>New project</span>
            </button>
          </div>
        )}
      </div>

      <nav className="project-scope-nav" aria-label="Project navigation">
        {projectPages.map((item) => (
          <button
            key={item}
            className={`nav-link ${page === item ? "active" : ""}`}
            onClick={() => onNavigate(item)}
            title={item}
          >
            {navIcon[item]}
            <span>{item}</span>
            {item === "Board" && (
              <span className="nav-count">
                {tasks.filter((t) => t.status !== "Done").length}
              </span>
            )}
            {item === "Team room" && projectActiveRoomTurnsCount > 0 && (
              <span className="nav-count">{projectActiveRoomTurnsCount}</span>
            )}
            {item === "Activity" && <span className="nav-dot" />}
          </button>
        ))}
      </nav>

      <div className="sidebar-rule" />

      <div className="nav-label workspace-label">Workspace</div>
      <nav aria-label="Workspace navigation">
        {workspacePages.map((item) => (
          <button
            key={item}
            className={`nav-link ${page === item ? "active" : ""}`}
            onClick={() => onNavigate(item)}
            title={item === "Agent presets" ? "Agents" : item}
          >
            {navIcon[item]}
            <span>{item === "Agent presets" ? "Agents" : item}</span>
            {item === "Accounts" && (
              <span className="nav-count">{accountsCount}</span>
            )}
            {item === "Agent presets" && (
              <span className="nav-count">{agentsCount}</span>
            )}
          </button>
        ))}
      </nav>

      <div className="sidebar-bottom">
        <button
          className="profile-button"
          onClick={() => onNavigate("Settings")}
          title="Workspace settings"
        >
          <span className="user-avatar">AD</span>
          <span>
            <strong>Local Workspace</strong>
            <small>
              {runtimeConnected
                ? `${runtimeMode} · ${activeRunsCount}/${maxConcurrency} active`
                : "SQLite · standby"}
            </small>
          </span>
          <MoreHorizontal size={15} />
        </button>
      </div>
    </aside>
  );
}
