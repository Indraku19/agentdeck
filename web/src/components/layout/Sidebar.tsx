import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  Check,
  ChevronsUpDown,
  Plus,
  Search,
} from "lucide-react";
import type { Page, Project, Task } from "../../model";
import { AgentDeckLogo } from "../common/BrandMark";

const projectPages: Page[] = [
  "Board",
  "Team room",
  "Workflow",
  "Context",
];
const workspacePages: Page[] = ["Accounts", "Agent presets", "Activity", "Docs", "Settings"];

export function Sidebar({
  projects,
  activeProjectId,
  page,
  tasks,
  projectActiveRoomTurnsCount,
  accountsCount,
  agentsCount,
  navIcon,
  onNavigate,
  onSwitchProject,
  onAddProject,
  onOpenSearch,
  studioNavigation,
}: {
  projects: Project[];
  activeProjectId: string;
  page: Page;
  tasks: Task[];
  projectActiveRoomTurnsCount: number;
  accountsCount: number;
  agentsCount: number;
  navIcon: Record<Page, ReactNode>;
  onNavigate: (page: Page) => void;
  onSwitchProject: (projectId: string) => void;
  onAddProject: () => void;
  onOpenSearch: () => void;
  studioNavigation?: ReactNode;
}) {
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [switcherPosition, setSwitcherPosition] = useState({ left: 0, top: 0, width: 224 });
  const switcherRef = useRef<HTMLDivElement>(null);
  const switcherTriggerRef = useRef<HTMLButtonElement>(null);
  const activeProject =
    projects.find((item) => item.id === activeProjectId) ?? projects[0];

  useEffect(() => {
    if (!switcherOpen) return;
    switcherRef.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus();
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
        switcherTriggerRef.current?.focus();
      }
    };
    const closeOnResize = () => setSwitcherOpen(false);
    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", closeOnResize);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", closeOnResize);
    };
  }, [switcherOpen]);

  function toggleSwitcher() {
    const rect = switcherTriggerRef.current?.getBoundingClientRect();
    if (rect) {
      const compact = rect.width < 100;
      setSwitcherPosition({ left: compact ? rect.right + 10 : rect.left, top: Math.max(8, Math.min(compact ? rect.top : rect.bottom + 6, window.innerHeight - 320)), width: Math.max(224, rect.width) });
    }
    setSwitcherOpen(!switcherOpen);
  }

  return (
    <aside className="sidebar" aria-label="Workspace sidebar">
      <button
        className="brand"
        onClick={() => onNavigate("Board")}
        title="AgentDeck workspace"
      >
        <span className="brand-mark">
          <AgentDeckLogo size={26} variant="tile" />
        </span>
        <span className="brand-wordmark">
          Agent<span className="brand-wordmark-deck">Deck</span>
        </span>
        <span className="brand-meta">local</span>
      </button>

      <button
        className="workspace-search"
        onClick={onOpenSearch}
        title="Command palette (⌘K)"
      >
        <Search size={14} />
        <span>Search…</span>
        <kbd>⌘K</kbd>
      </button>

      <div className="project-switcher-wrap" ref={switcherRef}>
        <button
          type="button"
          className={`project-switcher-trigger ${switcherOpen ? "open" : ""}`}
          ref={switcherTriggerRef}
          aria-haspopup="listbox"
          aria-expanded={switcherOpen}
          onClick={toggleSwitcher}
          onKeyDown={(event) => {
            if (!switcherOpen && (event.key === "ArrowDown" || event.key === "ArrowUp")) { event.preventDefault(); toggleSwitcher(); }
          }}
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
            style={{ position: "fixed", ...switcherPosition, right: "auto" }}
          >
            <div className="project-switcher-menu-head">Switch project</div>
            <div
              className="project-switcher-list"
              role="listbox"
              aria-label="Switch project"
              onKeyDown={(event) => {
                const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]'));
                const index = options.indexOf(document.activeElement as HTMLButtonElement);
                const next = event.key === "Home" ? 0 : event.key === "End" ? options.length - 1 : event.key === "ArrowDown" ? (index + 1) % options.length : event.key === "ArrowUp" ? (index - 1 + options.length) % options.length : null;
                if (next !== null && options[next]) { event.preventDefault(); options[next].focus(); }
              }}
            >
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
                      switcherTriggerRef.current?.focus();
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

      {studioNavigation ?? <><div className="nav-label">Project</div>
      <nav className="project-scope-nav" aria-label="Project navigation">
        {projectPages.map((item) => (
          <button
            key={item}
            className={`nav-link ${page === item ? "active" : ""}`}
            aria-current={page === item ? "page" : undefined}
            onClick={() => onNavigate(item)}
            title={item === "Team room" ? "Discussions" : item === "Context" ? "Project knowledge" : item === "Workflow" ? "Work progress" : item === "Docs" ? "Help & guides" : item}
          >
            {navIcon[item]}
            <span>{item === "Team room" ? "Discussions" : item === "Context" ? "Project knowledge" : item === "Workflow" ? "Work progress" : item === "Docs" ? "Help & guides" : item}</span>
            {item === "Board" && (
              <span className="nav-count">
                {tasks.filter((t) => t.status !== "Done").length}
              </span>
            )}
            {item === "Team room" && projectActiveRoomTurnsCount > 0 && (
              <span className="nav-count">{projectActiveRoomTurnsCount}</span>
            )}
          </button>
        ))}
      </nav>
      </>}
      <div className="sidebar-rule" />

      <div className="nav-label workspace-label">Workspace</div>
      <nav aria-label="Workspace navigation">
        {workspacePages.map((item) => (
          <button
            key={item}
            className={`nav-link ${page === item ? "active" : ""}`}
            aria-current={page === item ? "page" : undefined}
            onClick={() => onNavigate(item)}
            title={item === "Agent presets" ? "Agents" : item === "Team room" ? "Discussions" : item === "Context" ? "Project knowledge" : item === "Workflow" ? "Work progress" : item === "Docs" ? "Help & guides" : item}
          >
            {navIcon[item]}
            <span>{item === "Agent presets" ? "Agents" : item === "Team room" ? "Discussions" : item === "Context" ? "Project knowledge" : item === "Workflow" ? "Work progress" : item === "Docs" ? "Help & guides" : item}</span>
            {item === "Accounts" && (
              <span className="nav-count">{accountsCount}</span>
            )}
            {item === "Agent presets" && (
              <span className="nav-count">{agentsCount}</span>
            )}
          </button>
        ))}
      </nav>
      <div className="sidebar-note"><span className="status-dot connected-dot" /><span>Local workspace</span></div>
    </aside>
  );
}
