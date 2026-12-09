import { useEffect, useState } from "react";
import {
  FileText,
  FolderGit2,
  GitBranch,
  LoaderCircle,
  LockKeyhole,
  Pencil,
  ShieldCheck,
  Workflow,
} from "lucide-react";
import { resolveProjectContext } from "../../model";
import type { Project, Task } from "../../model";
import type { ProjectIndexReport, WorkspaceCommand } from "../../../../shared/types/commands.ts";
import type { CommandResult } from "../../api/useWorkspace";
import { PageHeading } from "../../components/common/ui";

export function ContextPage({
  project,
  projectRevision,
  tasks,
  projectIndex,
  indexLoading,
  saving,
  onClearError,
  onOpenEditProject,
  onExecute,
  onToast,
}: {
  project: Project;
  projectRevision: number;
  tasks: Task[];
  projectIndex: ProjectIndexReport | null;
  indexLoading: boolean;
  saving: boolean;
  onClearError: () => void;
  onOpenEditProject: () => void;
  onExecute: (cmd: WorkspaceCommand) => Promise<CommandResult>;
  onToast: (message: string) => void;
}) {
  const [editingContext, setEditingContext] = useState(false);
  const [ctxBrief, setCtxBrief] = useState("");
  const [ctxRules, setCtxRules] = useState("");
  const [ctxArch, setCtxArch] = useState("");
  const [ctxExclusions, setCtxExclusions] = useState("");

  useEffect(() => {
    setEditingContext(false);
  }, [project.id]);

  const openContextEditor = () => {
    onClearError();
    const resolved = resolveProjectContext(project);
    setCtxBrief(resolved.brief);
    setCtxRules(resolved.workingRules.join("\n"));
    setCtxArch(resolved.architectureDecisions);
    setCtxExclusions(resolved.exclusions.join("\n"));
    setEditingContext(true);
  };

  const saveProjectContext = async (publishRevision: boolean) => {
    const brief = ctxBrief.trim();
    if (!brief || saving) return;
    const workingRules = ctxRules
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const exclusions = ctxExclusions
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const res = await onExecute({
      type: "context.update",
      project: project.id,
      brief,
      workingRules,
      architectureDecisions: ctxArch.trim(),
      exclusions,
      publishRevision,
    });
    if (!res.ok) return;
    setEditingContext(false);
    const nextRev = res.envelope.state.contextRevisions[project.id];
    onToast(
      publishRevision
        ? `Published revision ${nextRev}.`
        : "Context saved.",
    );
  };

  const resolvedContext = resolveProjectContext(project);
  const hasCustomContext = Boolean(project.context);
  const isIndexedRepo = projectIndex?.sourceStatus === "indexed-repository";
  const contextCards = [
    {
      icon: <FileText />,
      title: "Project brief",
      tag: hasCustomContext ? "Custom" : isIndexedRepo ? "Project config" : "Sample",
      custom: hasCustomContext,
      editable: true,
      body: <p>{resolvedContext.brief}</p>,
    },
    {
      icon: <FolderGit2 />,
      title: "Repository map",
      tag: isIndexedRepo
        ? `${project.repos.length} ${project.repos.length === 1 ? "repo" : "repos"}`
        : `${project.repos.length} fixture ${project.repos.length === 1 ? "repo" : "repos"}`,
      custom: false,
      editable: false,
      body: <p>{project.repos.join(" · ")}</p>,
    },
    {
      icon: <ShieldCheck />,
      title: "Working rules",
      tag: hasCustomContext ? "Custom" : "Default",
      custom: hasCustomContext,
      editable: true,
      body:
        resolvedContext.workingRules.length > 0 ? (
          <ul className="knowledge-list">
            {resolvedContext.workingRules.map((rule, idx) => (
              <li key={idx}>{rule}</li>
            ))}
          </ul>
        ) : (
          <p className="muted">No working rules</p>
        ),
    },
    {
      icon: <GitBranch />,
      title: "Decisions and constraints",
      tag: hasCustomContext ? "Custom" : isIndexedRepo ? "Editable" : "Sample",
      custom: hasCustomContext,
      editable: true,
      body: resolvedContext.architectureDecisions ? (
        <p>{resolvedContext.architectureDecisions}</p>
      ) : (
        <p className="muted">No architecture decisions</p>
      ),
    },
    {
      icon: <Workflow />,
      title: "Work memory",
      tag: "Board state",
      custom: false,
      editable: false,
      body: (
        <p>
          {tasks.filter((t) => t.status === "Done").length} completed ·{" "}
          {tasks.filter((t) => t.status === "In progress").length} in progress
        </p>
      ),
    },
    {
      icon: <LockKeyhole />,
      title: "Excluded by default",
      tag: hasCustomContext ? "Custom" : "Private",
      custom: hasCustomContext,
      editable: true,
      body:
        resolvedContext.exclusions.length > 0 ? (
          <p>{resolvedContext.exclusions.join(" · ")}</p>
        ) : (
          <p className="muted">No exclusions</p>
        ),
    },
  ];

  return (
    <div className="content-page context-page">
      <PageHeading
        title="Project knowledge"
        description="Give your team the brief, decisions, and working rules it needs for this project."
        badge={<span className="badge mint">Rev. {projectRevision}</span>}
        actions={
          <>
            <button
              type="button"
              className="button primary"
              disabled={saving}
              onClick={() =>
                editingContext ? setEditingContext(false) : openContextEditor()
              }
            >
              <Pencil size={13} />
              {editingContext ? "Close editor" : "Edit context"}
            </button>
            <button
              type="button"
              className="button"
              disabled={saving}
              onClick={async () => {
                const res = await onExecute({
                  type: "context.publish",
                  project: project.id,
                });
                if (res.ok) {
                  onToast(
                    `Published revision ${res.envelope.state.contextRevisions[project.id]}.`,
                  );
                }
              }}
            >
              Share updated knowledge
            </button>
          </>
        }
      />

      <div className="context-revision-note"><strong>Save updates the shared knowledge.</strong> Sharing also records a new version. Tasks already running keep their captured knowledge.</div>
      {editingContext ? (
        <form
          className="context-editor"
          onSubmit={(e) => {
            e.preventDefault();
            void saveProjectContext(false);
          }}
        >
          <div className="context-editor-head">
            <h3>Edit context · {project.name}</h3>
            <p>Keep the brief specific and decisions explicit. Publishing creates a new context revision.</p>
          </div>
          <div className="context-editor-grid">
            <label>
              Project brief
              <textarea
                rows={4}
                value={ctxBrief}
                onChange={(e) => setCtxBrief(e.target.value)}
                placeholder="Goal, product scope, and quality bar…"
                required
                maxLength={4000}
              />
            </label>
            <label>
              Decisions and constraints
              <textarea
                rows={4}
                value={ctxArch}
                onChange={(e) => setCtxArch(e.target.value)}
                placeholder="Product decisions, technical choices, and constraints…"
                maxLength={4000}
              />
            </label>
            <label>
              Working rules (one per line)
              <textarea
                rows={4}
                value={ctxRules}
                onChange={(e) => setCtxRules(e.target.value)}
                placeholder="One rule per line…"
              />
            </label>
            <label>
              Excluded by default (one per line)
              <textarea
                rows={4}
                value={ctxExclusions}
                onChange={(e) => setCtxExclusions(e.target.value)}
                placeholder="One exclusion per line…"
              />
            </label>
          </div>
          <div className="context-editor-footer">
            <div className="dialog-footer-actions ml-auto">
              <button
                type="button"
                className="button"
                disabled={saving}
                onClick={() => setEditingContext(false)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="button"
                disabled={saving || !ctxBrief.trim()}
              >
                Save changes
              </button>
              <button
                type="button"
                className="button primary"
                disabled={saving || !ctxBrief.trim()}
                onClick={() => void saveProjectContext(true)}
              >
                Save and share with the team
              </button>
            </div>
          </div>
        </form>
      ) : (
        <>
          <div className="context-index-strip">
            {indexLoading ? (
              <>
                <LoaderCircle size={15} className="spin" />
                <span>Indexing repositories…</span>
              </>
            ) : projectIndex?.sourceStatus === "indexed-repository" ? (
              <>
                <FolderGit2 size={15} />
                <span>
                  {projectIndex.repositories.length} linked{" "}
                  {projectIndex.repositories.length === 1 ? "repository" : "repositories"} indexed · sensitive files excluded
                </span>
              </>
            ) : (
              <>
                <FolderGit2 size={15} />
                <span>{project.isSample && !project.repositories.some(repo => repo.path) ? "Sample project · no repository linked" : "Repository index unavailable"}</span>
                <button
                  type="button"
                  className="button sm ml-auto"
                  onClick={onOpenEditProject}
                >
                  Link local repository
                </button>
              </>
            )}
          </div>
          {projectIndex?.sourceStatus === "indexed-repository" && (
            <div className="indexed-repo-list">
              {projectIndex.repositories.map((repo) => (
                <section className="knowledge-card" key={repo.repo}>
                  <div className="knowledge-card-head">
                    <span className="knowledge-icon">
                      <FolderGit2 />
                    </span>
                    <span className="meta-tag" title={`${repo.branch} · ${repo.headSha ?? "unborn"}`}>
                      {repo.branch} · {repo.headSha ?? "unborn"}
                    </span>
                  </div>
                  <h3>{repo.repo}</h3>
                  <p>
                    {repo.files.length} files
                    {repo.skippedSensitiveCount > 0
                      ? ` · ${repo.skippedSensitiveCount} skipped`
                      : ""}
                  </p>
                  <p className="muted-sm">{repo.repoPath}</p>
                </section>
              ))}
            </div>
          )}
          <div className="knowledge-grid">
            {contextCards.map((item) => (
              <section className={`knowledge-card ${item.title === "Project brief" ? "context-brief-card" : ""}`} key={item.title}>
                <div className="knowledge-card-head">
                  <span className="knowledge-icon">{item.icon}</span>
                  <div className="knowledge-card-tags">
                    <span className={`meta-tag ${item.custom ? "is-custom" : ""}`}>
                      {item.tag}
                    </span>
                    {item.editable && (
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={`Edit ${item.title}`}
                        title={`Edit ${item.title}`}
                        onClick={openContextEditor}
                      >
                        <Pencil size={12} />
                      </button>
                    )}
                  </div>
                </div>
                <h3>{item.title}</h3>
                {item.body}
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
