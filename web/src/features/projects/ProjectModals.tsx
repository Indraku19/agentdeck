import { workflowModeLabel, workflowModeDescription } from "../../lib/productLanguage";
import type { FormEvent } from "react";
import { AlertCircle, Check, FolderOpen, LoaderCircle, Plus, Trash2 } from "lucide-react";
import { workflowModes } from "../../model";
import type { Project, WorkflowMode } from "../../model";
import type { CommandResult } from "../../api/useWorkspace";
import type { WorkspaceCommand } from "../../../../shared/types/commands.ts";
import { Modal } from "../../components/common/ui";

export type RepoInputRow = {
  name: string;
  path: string;
  checkCommand: string;
  initGit?: boolean;
  isGitRepo?: boolean;
};

export function ProjectModals({
  dialog,
  project,
  isSchedulerActive,
  saving,
  error,
  pickingFolder,
  newProjectName,
  newProjectDesc,
  newProjectColor,
  newProjectMode,
  newProjectRepos,
  editProjectName,
  editProjectDesc,
  editProjectMode,
  editProjectRepos,
  onCloseDialog,
  onBrowseRepoFolder,
  onCreateProject,
  onSetNewProjectName,
  onSetNewProjectDesc,
  onSetNewProjectColor,
  onSetNewProjectMode,
  onSetNewProjectRepos,
  onSetEditProjectName,
  onSetEditProjectDesc,
  onSetEditProjectMode,
  onSetEditProjectRepos,
  onPauseScheduler,
  onExecute,
  onToast,
}: {
  dialog: string | null;
  project: Project;
  isSchedulerActive: boolean;
  saving: boolean;
  error: string;
  pickingFolder: string | null;
  newProjectName: string;
  newProjectDesc: string;
  newProjectColor: "mint" | "blue" | "purple";
  newProjectMode: WorkflowMode;
  newProjectRepos: RepoInputRow[];
  editProjectName: string;
  editProjectDesc: string;
  editProjectMode: WorkflowMode;
  editProjectRepos: RepoInputRow[];
  onCloseDialog: () => void;
  onBrowseRepoFolder: (mode: "new" | "edit", index: number, quickPick?: boolean) => Promise<void>;
  onCreateProject: (e: FormEvent) => Promise<void>;
  onSetNewProjectName: (value: string) => void;
  onSetNewProjectDesc: (value: string) => void;
  onSetNewProjectColor: (value: "mint" | "blue" | "purple") => void;
  onSetNewProjectMode: (value: WorkflowMode) => void;
  onSetNewProjectRepos: (updater: (prev: RepoInputRow[]) => RepoInputRow[]) => void;
  onSetEditProjectName: (value: string) => void;
  onSetEditProjectDesc: (value: string) => void;
  onSetEditProjectMode: (value: WorkflowMode) => void;
  onSetEditProjectRepos: (updater: (prev: RepoInputRow[]) => RepoInputRow[]) => void;
  onPauseScheduler: (projectId: string) => Promise<boolean>;
  onExecute: (cmd: WorkspaceCommand) => Promise<CommandResult>;
  onToast: (message: string) => void;
}) {
  return (
    <>
      <Modal
        wide
        open={dialog === "new-project"}
        onClose={onCloseDialog}
        title="Add project"
      >
        <form onSubmit={(e) => void onCreateProject(e)} className="dialog-form">
          {error && (
            <div className="dialog-alert" role="alert">
              <AlertCircle size={15} />
              <span>{error}</span>
            </div>
          )}
          <div className="finder-pick-bar">
            <div className="finder-pick-copy">
              <strong>Open from Finder</strong>
              <span>Auto-fills project name, repository path, and tests.</span>
            </div>
            <button
              type="button"
              className="button"
              disabled={saving || pickingFolder !== null}
              onClick={() => void onBrowseRepoFolder("new", 0, true)}
            >
              {pickingFolder === "new-0" ? (
                <LoaderCircle size={14} className="spin" />
              ) : (
                <FolderOpen size={14} />
              )}
              {pickingFolder === "new-0" ? "Opening Finder…" : "Choose folder…"}
            </button>
          </div>
          <div className="form-grid">
            <label>
              Project name
              <input
                autoFocus
                placeholder="e.g. AgentDeck Core"
                value={newProjectName}
                onChange={(e) => onSetNewProjectName(e.target.value)}
                required
                maxLength={80}
              />
            </label>
            <label>
              Accent color
              <select
                value={newProjectColor}
                onChange={(e) =>
                  onSetNewProjectColor(e.target.value as "mint" | "blue" | "purple")
                }
              >
                <option value="mint">Mint</option>
                <option value="blue">Blue</option>
                <option value="purple">Purple</option>
              </select>
            </label>
          </div>
          <label>
            Project brief
            <textarea
              placeholder="What are you building or running, who is it for, and what should your team achieve?"
              value={newProjectDesc}
              onChange={(e) => onSetNewProjectDesc(e.target.value)}
              required
              maxLength={500}
            />
          </label>
          <label>
            Workflow mode
            <select
              value={newProjectMode}
              onChange={(e) => onSetNewProjectMode(e.target.value as WorkflowMode)}
            >
              {workflowModes.map((m) => (
                <option key={m} value={m}>
                  {workflowModeLabel(m)}
                </option>
              ))}
            </select>
          </label>
          <p className="agent-identity-hint">{workflowModeDescription(newProjectMode)}</p>
          <label className="checkbox-label"><input type="checkbox" checked={newProjectRepos.length === 0} onChange={e => onSetNewProjectRepos(() => e.target.checked ? [] : [{ name: 'app', path: '', checkCommand: '' }])} />Start with documents and business work; add project folders later</label>
          <div className="repo-inputs">
            <div className="brief-heading">
              <h3>Project folders &amp; repositories</h3>
              <button
                type="button"
                className="text-button"
                onClick={() =>
                  onSetNewProjectRepos((prev) => [...prev, { name: "", path: "", checkCommand: "" }])
                }
              >
                <Plus size={13} />
                Add folder
              </button>
            </div>
            {newProjectRepos.map((repo, index) => (
              <div key={index} className="repo-row-group">
                <div className="repo-input-row repo-input-row-3">
                  <input
                    aria-label={`Repository ${index + 1} name`}
                    placeholder="folder-or-repo-name"
                    value={repo.name}
                    onChange={(e) =>
                      onSetNewProjectRepos((prev) =>
                        prev.map((item, i) =>
                          i === index ? { ...item, name: e.target.value } : item,
                        ),
                      )
                    }
                    required
                  />
                  <div className="repo-path-group">
                    <input
                      aria-label={`Repository ${index + 1} local path`}
                      placeholder="/abs/path/to/folder (Git optional)"
                      value={repo.path}
                      onChange={(e) =>
                        onSetNewProjectRepos((prev) =>
                          prev.map((item, i) =>
                            i === index ? { ...item, path: e.target.value, isGitRepo: undefined } : item,
                          ),
                        )
                      }
                    />
                    <button
                      type="button"
                      className="button sm repo-browse-btn"
                      aria-label={`Browse repository ${index + 1} folder from Finder`}
                      disabled={saving || pickingFolder !== null}
                      onClick={() => void onBrowseRepoFolder("new", index, false)}
                    >
                      <FolderOpen size={13} />
                      Browse
                    </button>
                  </div>
                  <input
                    aria-label={`Repository ${index + 1} default check command`}
                    placeholder="npm test (optional)"
                    value={repo.checkCommand}
                    onChange={(e) =>
                      onSetNewProjectRepos((prev) =>
                        prev.map((item, i) =>
                          i === index ? { ...item, checkCommand: e.target.value } : item,
                        ),
                      )
                    }
                  />
                  {newProjectRepos.length > 0 && (
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`Remove repository ${index + 1}`}
                      onClick={() =>
                        onSetNewProjectRepos((prev) => prev.filter((_, i) => i !== index))
                      }
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
                {repo.path.trim() && repo.isGitRepo !== true && (
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={Boolean(repo.initGit)}
                      onChange={(e) =>
                        onSetNewProjectRepos((prev) =>
                          prev.map((item, i) =>
                            i === index ? { ...item, initGit: e.target.checked } : item,
                          ),
                        )
                      }
                    />
                    Initialize local Git repository (empty folder only; otherwise runs Git-free)
                  </label>
                )}
              </div>
            ))}
          </div>
          <div className="dialog-footer">
            <div className="dialog-footer-actions ml-auto">
              <button type="button" className="button" onClick={onCloseDialog}>
                Cancel
              </button>
              <button
                className="button primary"
                disabled={saving || !newProjectName.trim() || !newProjectDesc.trim()}
                type="submit"
              >
                <Plus size={14} />
                {saving ? "Creating…" : "Create project"}
              </button>
            </div>
          </div>
        </form>
      </Modal>
      <Modal
        wide
        open={dialog === "edit-project"}
        onClose={onCloseDialog}
        title={`Project settings · ${project.name}`}
      >
        <form
          className="dialog-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!editProjectName.trim() || !editProjectDesc.trim() || saving) return;
            const repos = editProjectRepos
              .map((r) => ({
                name: r.name.trim(),
                path: r.path.trim() || null,
                checkCommand: r.checkCommand.trim() || null,
                ...(r.initGit ? { initGit: true } : {}),
              }))
              .filter((r) => r.name);
            const res = await onExecute({
              type: "project.update",
              projectId: project.id,
              name: editProjectName.trim(),
              description: editProjectDesc.trim(),
              workflowMode: editProjectMode,
              repositories: repos,
            });
            if (!res.ok) return;
            if (editProjectMode !== "Automatic" && isSchedulerActive) {
              await onPauseScheduler(project.id);
            }
            onCloseDialog();
            onToast(`Updated ${editProjectName.trim()}.`);
          }}
        >
          {error && (
            <div className="dialog-alert" role="alert">
              <AlertCircle size={15} />
              <span>{error}</span>
            </div>
          )}
          <div className="form-grid">
            <label>
              Project name
              <input
                autoFocus
                value={editProjectName}
                onChange={(e) => onSetEditProjectName(e.target.value)}
                required
                maxLength={80}
              />
            </label>
            <label>
              Workflow mode
              <select
                value={editProjectMode}
                onChange={(e) => onSetEditProjectMode(e.target.value as WorkflowMode)}
              >
                {workflowModes.map((m) => (
                  <option key={m} value={m}>
                    {workflowModeLabel(m)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label>
            Project brief
            <textarea
              value={editProjectDesc}
              onChange={(e) => onSetEditProjectDesc(e.target.value)}
              required
              maxLength={500}
            />
          </label>
          <div className="repo-inputs">
            <div className="brief-heading">
              <h3>Project folders &amp; default check commands</h3>
              <button
                type="button"
                className="text-button"
                onClick={() =>
                  onSetEditProjectRepos((prev) => [...prev, { name: "", path: "", checkCommand: "" }])
                }
              >
                <Plus size={13} />
                Add folder
              </button>
            </div>
            {editProjectRepos.map((repo, index) => (
              <div key={index} className="repo-row-group">
                <div className="repo-input-row repo-input-row-3">
                  <input
                    aria-label={`Edit repository ${index + 1} name`}
                    placeholder="folder-or-repo-name"
                    value={repo.name}
                    onChange={(e) =>
                      onSetEditProjectRepos((prev) =>
                        prev.map((item, i) => (i === index ? { ...item, name: e.target.value } : item)),
                      )
                    }
                    required
                  />
                  <div className="repo-path-group">
                    <input
                      aria-label={`Edit repository ${index + 1} local path`}
                      placeholder="/abs/path/to/folder (Git optional)"
                      value={repo.path}
                      onChange={(e) =>
                        onSetEditProjectRepos((prev) =>
                          prev.map((item, i) =>
                            i === index ? { ...item, path: e.target.value, isGitRepo: undefined } : item,
                          ),
                        )
                      }
                    />
                    <button
                      type="button"
                      className="button sm repo-browse-btn"
                      aria-label={`Browse edit repository ${index + 1} folder from Finder`}
                      disabled={saving || pickingFolder !== null}
                      onClick={() => void onBrowseRepoFolder("edit", index, false)}
                    >
                      <FolderOpen size={13} />
                      Browse
                    </button>
                  </div>
                  <input
                    aria-label={`Edit repository ${index + 1} check command`}
                    placeholder="npm test (optional)"
                    value={repo.checkCommand}
                    onChange={(e) =>
                      onSetEditProjectRepos((prev) =>
                        prev.map((item, i) =>
                          i === index ? { ...item, checkCommand: e.target.value } : item,
                        ),
                      )
                    }
                  />
                  {editProjectRepos.length > 0 && (
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`Remove repository ${index + 1}`}
                      onClick={() =>
                        onSetEditProjectRepos((prev) => prev.filter((_, i) => i !== index))
                      }
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
                {repo.path.trim() && repo.isGitRepo !== true && (
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={Boolean(repo.initGit)}
                      onChange={(e) =>
                        onSetEditProjectRepos((prev) =>
                          prev.map((item, i) =>
                            i === index ? { ...item, initGit: e.target.checked } : item,
                          ),
                        )
                      }
                    />
                    Initialize local Git repository (empty folder only; otherwise runs Git-free)
                  </label>
                )}
              </div>
            ))}
          </div>
          <div className="dialog-footer">
            <div className="dialog-footer-actions ml-auto">
              <button type="button" className="button" onClick={onCloseDialog}>
                Cancel
              </button>
              <button
                className="button primary"
                disabled={saving || !editProjectName.trim() || !editProjectDesc.trim()}
                type="submit"
              >
                <Check size={14} />
                {saving ? "Saving…" : "Save project"}
              </button>
            </div>
          </div>
        </form>
      </Modal>
    </>
  );
}
