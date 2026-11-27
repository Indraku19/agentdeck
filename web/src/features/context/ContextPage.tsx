import { useEffect, useState } from "react";
import {
  BookOpen,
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
        ? `Saved ${project.name} context and published revision ${nextRev}.`
        : `Saved ${project.name} context. Click Publish revision when ready to bump revision.`,
    );
  };

  const resolvedContext = resolveProjectContext(project);
  const hasCustomContext = Boolean(project.context);
  const isIndexedRepo = projectIndex?.sourceStatus === "indexed-repository";
  const contextCards = [
    {
      icon: <FileText />,
      title: "Project brief",
      tag: hasCustomContext ? "Custom" : isIndexedRepo ? "Project config" : "Sample fixture",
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
      tag: hasCustomContext ? "Custom" : "Default rules",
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
          <p className="muted">No working rules configured.</p>
        ),
    },
    {
      icon: <GitBranch />,
      title: "Architecture decisions",
      tag: hasCustomContext ? "Custom" : isIndexedRepo ? "Editable" : "Sample fixture",
      custom: hasCustomContext,
      editable: true,
      body: resolvedContext.architectureDecisions ? (
        <p>{resolvedContext.architectureDecisions}</p>
      ) : (
        <p className="muted">
          No architecture notes yet. Click Edit context to document API contracts, modules, or invariants.
        </p>
      ),
    },
    {
      icon: <Workflow />,
      title: "Work memory",
      tag: "Derived from board",
      custom: false,
      editable: false,
      body: (
        <p>
          {tasks.filter((t) => t.status === "Done").length} completed tasks,{" "}
          {tasks.filter((t) => t.status === "In progress").length} in progress. Unmerged work remains a reference, not an integrated change.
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
          <p className="muted">No exclusions configured.</p>
        ),
    },
  ];

  return (
    <div className="content-page">
      <PageHeading
        eyebrow="KNOWLEDGE"
        title="Project Context"
        description="Context revisions are tracked per project and attached as immutable packets to queued instructions."
      />
      <div className="context-summary">
        <span className="context-orb">
          <BookOpen size={23} />
        </span>
        <div>
          <h2>
            Project context{" "}
            <span className="badge mint">
              Revision {projectRevision}
            </span>
          </h2>
          <p>
            Edit the brief, working rules, architecture decisions, and exclusions used by agents across tasks and Team room.
          </p>
        </div>
        <div className="context-summary-actions">
          <button
            type="button"
            className="button"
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
                  `Published ${project.name} context revision ${res.envelope.state.contextRevisions[project.id]}. Existing packets stay unchanged.`,
                );
              }
            }}
          >
            Publish revision
          </button>
        </div>
      </div>
      {editingContext ? (
        <form
          className="context-editor"
          onSubmit={(e) => {
            e.preventDefault();
            void saveProjectContext(false);
          }}
        >
          <div className="context-editor-head">
            <div>
              <h3>Edit project context · {project.name}</h3>
              <p>
                Changes apply to new ContextPackets and Team room prompts; already queued packets keep their captured snapshot.
              </p>
            </div>
          </div>
          <div className="context-editor-grid">
            <label>
              Project brief
              <textarea
                rows={4}
                value={ctxBrief}
                onChange={(e) => setCtxBrief(e.target.value)}
                placeholder="Goal, product scope, and quality bar for agents working on this project…"
                required
                maxLength={4000}
              />
            </label>
            <label>
              Architecture decisions
              <textarea
                rows={4}
                value={ctxArch}
                onChange={(e) => setCtxArch(e.target.value)}
                placeholder="Key boundaries, API contracts, shared modules, or technical invariants…"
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
            <span className="muted">Current revision: {projectRevision}</span>
            <div className="dialog-footer-actions">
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
                Save &amp; publish revision
              </button>
            </div>
          </div>
        </form>
      ) : (
        <>
          {indexLoading ? (
            <div className="notice">
              <LoaderCircle size={17} />
              <p>Indexing linked repositories…</p>
            </div>
          ) : projectIndex?.sourceStatus === "indexed-repository" ? (
            <div className="notice">
              <FolderGit2 size={17} />
              <p>
                Indexed from local repositories ({projectIndex.repositories.length} linked).
                Sensitive files and symlinks are excluded automatically.
              </p>
            </div>
          ) : (
            <div className="notice">
              <BookOpen size={17} />
              <p>
                Sample fixture — repository indexing not connected. You can still edit the brief, rules, and architecture notes manually, or link a local Git repo in Project settings.
              </p>
            </div>
          )}
          {projectIndex?.sourceStatus === "indexed-repository" && (
            <div className="indexed-repo-list">
              {projectIndex.repositories.map((repo) => (
                <section className="knowledge-card" key={repo.repo}>
                  <span className="knowledge-icon">
                    <FolderGit2 />
                  </span>
                  <span className="meta-tag">
                    {repo.branch} · {repo.headSha ?? "unborn"}
                  </span>
                  <h3>{repo.repo}</h3>
                  <p>
                    {repo.files.length} indexed files
                    {repo.skippedSensitiveCount > 0
                      ? ` · ${repo.skippedSensitiveCount} sensitive/symlink skipped`
                      : ""}
                  </p>
                  <p className="muted-sm">
                    {repo.repoPath}
                  </p>
                </section>
              ))}
            </div>
          )}
          <div className="knowledge-grid">
            {contextCards.map((item) => (
              <section className="knowledge-card" key={item.title}>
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
