import { AlertCircle, Compass, CornerDownLeft, FolderGit2, Search } from "lucide-react";
import type { Page, Project, Task } from "../../model";
import type { CommandResult } from "../../api/useWorkspace";
import type { WorkspaceCommand } from "../../../../shared/types/commands.ts";
import { Modal, StatusIcon } from "../../components/common/ui";

const PALETTE_PAGES: Array<{ page: Page; label: string; scope: string }> = [
  { page: "Team room", label: "Rooms", scope: "Project" },
  { page: "Board", label: "Board", scope: "Project" },
  { page: "Workflow", label: "Workflow", scope: "Project" },
  { page: "Context", label: "Context", scope: "Project" },
  { page: "Accounts", label: "Accounts", scope: "Workspace" },
  { page: "Agent presets", label: "Agents", scope: "Workspace" },
  { page: "Activity", label: "Activity", scope: "Workspace" },
  { page: "Docs", label: "Docs", scope: "Workspace" },
  { page: "Settings", label: "Settings", scope: "Workspace" },
];

export function WorkspaceModals({
  dialog,
  tasks,
  projects,
  paletteSearch,
  saving,
  error,
  onClose,
  onPaletteSearchChange,
  onSelectSearchTask,
  onSelectProject,
  onSelectPage,
  onExecute,
  onResetComplete,
  onToast,
}: {
  dialog: string | null;
  tasks: Task[];
  projects: Project[];
  paletteSearch: string;
  saving: boolean;
  error: string;
  onClose: () => void;
  onPaletteSearchChange: (value: string) => void;
  onSelectSearchTask: (task: Task) => void;
  onSelectProject: (projectId: string) => void;
  onSelectPage: (page: Page) => void;
  onExecute: (cmd: WorkspaceCommand) => Promise<CommandResult>;
  onResetComplete: () => void;
  onToast: (message: string) => void;
}) {
  const q = paletteSearch.trim().toLowerCase();
  const matchingProjects = projects
    .filter((proj) => !q || `${proj.name} ${proj.id} ${proj.repos.join(" ")}`.toLowerCase().includes(q))
    .slice(0, 4);
  const matchingPages = PALETTE_PAGES.filter(
    (item) => !q || `${item.label} ${item.page} ${item.scope}`.toLowerCase().includes(q),
  ).slice(0, 5);
  const matchingTasks = tasks
    .filter((t) => !q || `${t.title} ${t.id} ${t.repo}`.toLowerCase().includes(q))
    .slice(0, 8);
  const hasAnyMatch =
    matchingProjects.length > 0 || matchingPages.length > 0 || matchingTasks.length > 0;

  return (
    <>
      <Modal
        open={dialog === "search"}
        onClose={onClose}
        title="Command palette"
      >
        <label className="command-input">
          <Search size={18} />
          <input
            autoFocus
            aria-label="Search tasks, projects, and pages"
            placeholder="Search tasks, projects, pages…"
            value={paletteSearch}
            onChange={(e) => onPaletteSearchChange(e.target.value)}
          />
          <kbd>ESC</kbd>
        </label>
        <div className="command-results">
          {matchingProjects.length > 0 && (
            <>
              <div className="command-section-label">Projects</div>
              {matchingProjects.map((proj) => (
                <button
                  key={`proj-${proj.id}`}
                  onClick={() => onSelectProject(proj.id)}
                >
                  <FolderGit2 size={14} />
                  <span>
                    {proj.name}
                    <small>{proj.repos.join(" · ")}</small>
                  </span>
                  <CornerDownLeft size={14} />
                </button>
              ))}
            </>
          )}
          {matchingPages.length > 0 && (
            <>
              <div className="command-section-label">Pages</div>
              {matchingPages.map((item) => (
                <button
                  key={`page-${item.page}`}
                  onClick={() => onSelectPage(item.page)}
                >
                  <Compass size={14} />
                  <span>
                    {item.label}
                    <small>{item.scope}</small>
                  </span>
                  <CornerDownLeft size={14} />
                </button>
              ))}
            </>
          )}
          {matchingTasks.length > 0 && (
            <>
              <div className="command-section-label">Tasks</div>
              {matchingTasks.map((t) => (
                <button
                  key={t.id}
                  onClick={() => onSelectSearchTask(t)}
                >
                  <StatusIcon status={t.status} />
                  <span>
                    {t.title}
                    <small>
                      {projects.find((proj) => proj.id === t.project)?.name} · {t.id}
                    </small>
                  </span>
                  <CornerDownLeft size={14} />
                </button>
              ))}
            </>
          )}
          {!hasAnyMatch && <p className="muted">No matching tasks, projects, or pages.</p>}
        </div>
      </Modal>
      <Modal
        open={dialog === "shortcuts"}
        onClose={onClose}
        title="Keyboard shortcuts"
      >
        <div className="shortcut-row">
          <span>Open command palette</span>
          <kbd>⌘ K</kbd>
        </div>
        <div className="shortcut-row">
          <span>New task</span>
          <kbd>N</kbd>
        </div>
        <div className="shortcut-row">
          <span>Keyboard shortcuts</span>
          <kbd>?</kbd>
        </div>
        <div className="shortcut-row">
          <span>Close dialog or task drawer</span>
          <kbd>ESC</kbd>
        </div>
        <div className="shortcut-row">
          <span>Send message or queue instruction</span>
          <kbd>Enter</kbd>
        </div>
        <div className="shortcut-row">
          <span>Insert new line in composer</span>
          <kbd>⇧ Enter</kbd>
        </div>
      </Modal>
      <Modal
        open={dialog === "reset"}
        onClose={onClose}
        title="Reset workspace"
        description="Restores sample projects and tasks. Accounts, CLI profiles, and local repositories are untouched."
      >
        {error && (
          <div className="dialog-alert" role="alert">
            <AlertCircle size={15} />
            <span>{error}</span>
          </div>
        )}
        <div className="dialog-footer">
          <button className="button" onClick={onClose}>
            Keep my changes
          </button>
          <button
            className="button danger"
            disabled={saving}
            onClick={async () => {
              const res = await onExecute({ type: "workspace.reset" });
              if (!res.ok) return;
              onResetComplete();
              onClose();
              onToast("Sample workspace restored in workspace.db.");
            }}
          >
            {saving ? "Resetting…" : "Reset sample data"}
          </button>
        </div>
      </Modal>
    </>
  );
}
