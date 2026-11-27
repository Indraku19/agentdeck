import { AlertCircle, CornerDownLeft, Search } from "lucide-react";
import type { Project, Task } from "../../model";
import type { CommandResult } from "../../api/useWorkspace";
import type { WorkspaceCommand } from "../../../../shared/types/commands.ts";
import { Modal, StatusIcon } from "../../components/common/ui";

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
  onExecute: (cmd: WorkspaceCommand) => Promise<CommandResult>;
  onResetComplete: () => void;
  onToast: (message: string) => void;
}) {
  return (
    <>
      <Modal
        open={dialog === "search"}
        onClose={onClose}
        title="Command palette"
        description="Jump to any task across your local projects."
      >
        <label className="command-input">
          <Search size={18} />
          <input
            autoFocus
            placeholder="Search tasks, projects…"
            value={paletteSearch}
            onChange={(e) => onPaletteSearchChange(e.target.value)}
          />
          <kbd>ESC</kbd>
        </label>
        <div className="command-results">
          {tasks
            .filter((t) =>
              `${t.title} ${t.id}`
                .toLowerCase()
                .includes(paletteSearch.toLowerCase()),
            )
            .slice(0, 8)
            .map((t) => (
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
          {!tasks.some((t) =>
            `${t.title} ${t.id}`
              .toLowerCase()
              .includes(paletteSearch.toLowerCase()),
          ) && <p className="muted">No matching tasks.</p>}
        </div>
      </Modal>
      <Modal
        open={dialog === "shortcuts"}
        onClose={onClose}
        title="Keyboard shortcuts"
        description="Quick navigation and task actions."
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
          <span>Send or queue instruction</span>
          <kbd>⌘ Enter</kbd>
        </div>
      </Modal>
      <Modal
        open={dialog === "reset"}
        onClose={onClose}
        title="Reset workspace"
        description="This restores sample projects, tasks, conversations, queues, check runs, and context packets in workspace.db. Your registered accounts, login confirmations, CLI profiles, and repository files are preserved."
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
