import { workflowModeLabel, workflowModeDescription } from "../../lib/productLanguage";
import { useEffect, useState } from "react";
import type { Room } from "../../../../shared/types/workspace.ts";
import type { FormEvent } from "react";
import {
  AlertCircle,
  BookOpen,
  Check,
  GitBranch,
  Play,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { providerDisplayName } from "../../model";
import type {
  AccountId,
  AccountProfile,
  ActiveRunSummary,
  Draft,
  Project,
  RuntimeStatus,
  Task,
  WorkflowMode,
  WorkspaceAgent,
} from "./boardTypes";
import type { CommandResult } from "../../api/useWorkspace";
import type { WorkspaceCommand } from "../../../../shared/types/commands.ts";
import { Avatar, Modal } from "../../components/common/ui";

export function BoardModals({
  defaultRoomId,
  defaultWorkKind,
  rooms,
  dialog,
  current,
  currentProject,
  project,
  accounts,
  agents,
  tasks,
  taskProjectRevision,
  runtime,
  saving,
  error,
  editDescription,
  editCriteria,
  editDependencies,
  newTitle,
  effectiveNewRepo,
  newAccount,
  goal,
  mode,
  effectivePlannerAccount,
  drafts,
  defaultPrimaryAccount,
  handoffAgentId,
  handoffText,
  deleteTarget,
  deleteDirtyWarning,
  deleteForceWorktree,
  onClose,
  onEditDescriptionChange,
  onEditCriteriaChange,
  onEditDependenciesChange,
  onNewTitleChange,
  onNewRepoChange,
  onNewAccountChange,
  onCreateTask,
  onGoalChange,
  onModeChange,
  onPlannerAccountChange,
  onGeneratePlan,
  onDraftsChange,
  onApprovePlan,
  onHandoffAgentChange,
  onHandoffTextChange,
  onConfirmHandoff,
  onDeleteForceWorktreeChange,
  onConfirmDeleteTask,
  onExecute,
  onStopRun,
  onDispatchParallel,
  onNavigateToAccounts,
  onToast,
}: {
  defaultRoomId?: string;
  defaultWorkKind?: 'coding' | 'artifact';
  rooms: Room[];
  dialog: string | null;
  current: Task | undefined;
  currentProject: Project;
  project: Project;
  accounts: AccountProfile[];
  agents: WorkspaceAgent[];
  tasks: Task[];
  taskProjectRevision: number;
  runtime: RuntimeStatus;
  saving: boolean;
  error: string;
  editDescription: string;
  editCriteria: string;
  editDependencies: string[];
  newTitle: string;
  effectiveNewRepo: string;
  newAccount: AccountId | null;
  goal: string;
  mode: WorkflowMode;
  effectivePlannerAccount: AccountId;
  drafts: Draft[];
  defaultPrimaryAccount: AccountId;
  handoffAgentId: string;
  handoffText: string;
  deleteTarget: Task | null;
  deleteDirtyWarning: boolean;
  deleteForceWorktree: boolean;
  onClose: () => void;
  onEditDescriptionChange: (value: string) => void;
  onEditCriteriaChange: (value: string) => void;
  onEditDependenciesChange: (updater: (prev: string[]) => string[]) => void;
  onNewTitleChange: (value: string) => void;
  onNewRepoChange: (value: string) => void;
  onNewAccountChange: (value: AccountId | null) => void;
  onCreateTask: (e: FormEvent, options?: { kind: "coding" | "artifact"; roomId: string; agentId?: string; reviewerAgentId?: string }) => Promise<void>;
  onGoalChange: (value: string) => void;
  onModeChange: (value: WorkflowMode) => void;
  onPlannerAccountChange: (value: AccountId) => void;
  onGeneratePlan: (e: FormEvent) => void;
  onDraftsChange: (updater: (prev: Draft[]) => Draft[]) => void;
  onApprovePlan: () => Promise<void>;
  onHandoffAgentChange: (value: string) => void;
  onHandoffTextChange: (value: string) => void;
  onConfirmHandoff: () => Promise<void>;
  onDeleteForceWorktreeChange: (value: boolean) => void;
  onConfirmDeleteTask: () => Promise<void>;
  onExecute: (cmd: WorkspaceCommand) => Promise<CommandResult>;
  onStopRun: (runId: string) => Promise<boolean>;
  onDispatchParallel: (items: { taskId: string; dispatchId: string }[]) => Promise<ActiveRunSummary[] | null>;
  onNavigateToAccounts: () => void;
  onToast: (message: string) => void;
}) {
  const [kind, setKind] = useState<'coding' | 'artifact'>('coding');
  const [originRoomId, setOriginRoomId] = useState('');
  const [authorId, setAuthorId] = useState('');
  const [reviewerId, setReviewerId] = useState('');
  useEffect(()=>{if(dialog==='new'){setOriginRoomId(defaultRoomId??'');setKind(defaultWorkKind??'coding');setAuthorId('');setReviewerId('');}},[dialog,defaultRoomId,defaultWorkKind]);
  const taskKind = project.repos.length ? kind : 'artifact';
  const originRoom = rooms.find(r => r.id === originRoomId && !r.archived) ?? rooms.find(r => !r.archived);
  const members = agents.filter(a => a.active && originRoom?.members.some(m => m.agentId === a.id));
  return (
    <>
      <Modal
        open={dialog === "edit-task"}
        onClose={onClose}
        title="Edit task brief"
      >
        <form
          className="dialog-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!current || saving) return;
            const res = await onExecute({
              type: "task.update",
              taskId: current.id,
              patch: {
                description: editDescription.trim(),
                acceptance: editCriteria
                  .split("\n")
                  .map((v) => v.trim())
                  .filter(Boolean),
                ...(current.status !== "Done" ? { dependencies: editDependencies } : {}),
              },
            });
            if (!res.ok) return;
            onClose();
            onToast("Task brief saved.");
          }}
        >
          {error && (
            <div className="dialog-alert" role="alert">
              <AlertCircle size={15} />
              <span>{error}</span>
            </div>
          )}
          <label>
            Description
            <textarea
              value={editDescription}
              onChange={(e) => onEditDescriptionChange(e.target.value)}
              required
            />
          </label>
          <label>
            Completion requirements · one per line
            <textarea
              value={editCriteria}
              onChange={(e) => onEditCriteriaChange(e.target.value)}
              required
            />
          </label>
          {current && current.status !== "Done" && (
            <div className="dep-picker">
              <span className="dep-picker-label">Tasks that must finish first</span>
              <div className="dep-picker-list">
                {tasks
                  .filter((item) => item.project === current.project && item.id !== current.id)
                  .map((item) => {
                    const checked = editDependencies.includes(item.id);
                    return (
                      <label className="checkbox-label" key={item.id}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            onEditDependenciesChange((prev) =>
                              e.target.checked
                                ? [...prev, item.id]
                                : prev.filter((id) => id !== item.id),
                            )
                          }
                        />
                        <span>
                          <code>{item.id}</code> · {item.title} ({item.status})
                        </span>
                      </label>
                    );
                  })}
                {tasks.filter((item) => item.project === current.project && item.id !== current.id).length === 0 && (
                  <p className="muted-sm">No other tasks in this project yet.</p>
                )}
              </div>
            </div>
          )}
          <div className="dialog-footer">
            <div className="dialog-footer-actions ml-auto">
              <button type="button" className="button" onClick={onClose}>
                Cancel
              </button>
              <button
                className="button primary"
                disabled={saving || !editDescription.trim() || !editCriteria.trim()}
                type="submit"
              >
                {saving ? "Saving…" : "Save brief"}
              </button>
            </div>
          </div>
        </form>
      </Modal>
      <Modal
        open={dialog === "new"}
        onClose={onClose}
        title="New task"
      >
        <form onSubmit={(e) => void onCreateTask(e, { kind: taskKind, roomId: originRoom!.id, ...(taskKind === "artifact" ? { agentId: authorId, reviewerAgentId: reviewerId || originRoom?.reviewerId || undefined } : {}) })} className="dialog-form">
          {error && (
            <div className="dialog-alert" role="alert">
              <AlertCircle size={15} />
              <span>{error}</span>
            </div>
          )}
          <label>
            Task title
            <input
              autoFocus
              placeholder="What needs to get done?"
              value={newTitle}
              onChange={(e) => onNewTitleChange(e.target.value)}
              required
              maxLength={160}
            />
          </label>
          <div className="form-grid">
            <label>Type of work<select aria-label="Type of work" value={taskKind} onChange={e => setKind(e.target.value as 'coding' | 'artifact')}><option value="coding" disabled={!project.repos.length}>Code &amp; project files</option><option value="artifact">Documents &amp; deliverables</option></select></label>
            <label>Room<select aria-label="Task room" value={originRoom?.id ?? ''} onChange={e => { setOriginRoomId(e.target.value); setAuthorId(''); setReviewerId(''); }}>{rooms.filter(r => !r.archived).map(r => <option value={r.id} key={r.id}>{r.name}</option>)}</select></label>
          </div>
          {taskKind === 'artifact' ? <div className="form-grid">
            <label>Author<select aria-label="Artifact author" required value={authorId} onChange={e => setAuthorId(e.target.value)}><option value="">Choose author</option>{members.filter(a => ['developer', 'custom'].includes(a.role)).map(a => <option value={a.id} key={a.id}>@{a.handle} · {a.jobRole ?? a.role}</option>)}</select></label>
            <label>Reviewer<select aria-label="Artifact reviewer" required value={reviewerId || originRoom?.reviewerId || ''} onChange={e => setReviewerId(e.target.value)}><option value="">Choose reviewer</option>{members.filter(a => a.role === 'reviewer').map(a => <option value={a.id} key={a.id}>@{a.handle}</option>)}</select></label>
          </div> : <div className="form-grid">
            <label>
              Repository
              <select
                value={effectiveNewRepo}
                onChange={(e) => onNewRepoChange(e.target.value)}
              >
                {project.repos.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </label>
            <label>
              Account
              <select
                value={newAccount ?? ""}
                onChange={(e) =>
                  onNewAccountChange((e.target.value || null) as AccountId | null)
                }
              >
                <option value="">Assign later</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {providerDisplayName(a.provider)} · {a.name}
                  </option>
                ))}
              </select>
            </label>
          </div>}
          <div className="dialog-footer">
            <div className="dialog-footer-actions ml-auto">
              <button type="button" className="button" onClick={onClose}>
                Cancel
              </button>
              <button
                className="button primary"
                disabled={saving || !newTitle.trim()}
                type="submit"
              >
                <Plus size={14} />
                {saving ? "Creating…" : "Create task"}
              </button>
            </div>
          </div>
        </form>
      </Modal>
      <Modal
        open={dialog === "plan"}
        onClose={onClose}
        title="Plan work"
      >
        <form onSubmit={onGeneratePlan} className="dialog-form">
          <label>
            Project goal
            <textarea
              autoFocus
              placeholder="e.g. Prepare a launch plan with product updates, customer messages, and a review checklist…"
              value={goal}
              onChange={(e) => onGoalChange(e.target.value)}
              required
              maxLength={500}
            />
          </label>
          <div className="form-grid">
            <label>
              Workflow mode
              <select
                value={mode}
                onChange={(e) =>
                  onModeChange(
                    e.target.value as
                      | "Plan & approve"
                      | "Manual workflow"
                      | "Automatic",
                  )
                }
              >
                {["Plan & approve", "Manual workflow", "Automatic"].map((m) => (
                  <option key={m} value={m}>{workflowModeLabel(m as "Plan & approve" | "Manual workflow" | "Automatic")}</option>
                ))}
              </select>
            </label>
            <label>
              Planner account
              <select
                value={effectivePlannerAccount}
                onChange={(e) => onPlannerAccountChange(e.target.value as AccountId)}
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {providerDisplayName(a.provider)} · {a.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="permission-preview">
            <ShieldCheck size={15} />
            <span>
              {workflowModeDescription(mode)} Publishing content and pushing code remain separate actions.
            </span>
          </div>
          <div className="dialog-footer">
            <div className="dialog-footer-actions ml-auto">
              <button type="button" className="button" onClick={onClose}>
                Cancel
              </button>
              <button
                className="button primary"
                disabled={!goal.trim()}
                type="submit"
              >
                Create draft plan
              </button>
            </div>
          </div>
        </form>
      </Modal>
      <Modal
        wide
        open={dialog === "review-plan"}
        onClose={onClose}
        title="Review execution plan"
      >
        {error && (
          <div className="dialog-alert" role="alert">
            <AlertCircle size={15} />
            <span>{error}</span>
          </div>
        )}
        <div className="plan-goal">
          <Sparkles size={16} />
          <span>{goal}</span>
          <span className="badge neutral">{workflowModeLabel(mode)}</span>
        </div>
        <div className="draft-list">
          {drafts.map((d, index) => (
            <div className="draft-item" key={index}>
              <span className="draft-number">{index + 1}</span>
              <div>
                <input
                  aria-label={`Task ${index + 1} title`}
                  value={d.title}
                  onChange={(e) =>
                    onDraftsChange((ds) =>
                      ds.map((item, i) =>
                        i === index ? { ...item, title: e.target.value } : item,
                      ),
                    )
                  }
                />
                <div className="draft-options">
                  <select
                    aria-label={`Task ${index + 1} repository`}
                    value={d.repo}
                    onChange={(e) =>
                      onDraftsChange((ds) =>
                        ds.map((item, i) =>
                          i === index
                            ? { ...item, repo: e.target.value }
                            : item,
                        ),
                      )
                    }
                  >
                    {project.repos.map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                  </select>
                  <select
                    aria-label={`Task ${index + 1} account`}
                    value={d.account}
                    onChange={(e) =>
                      onDraftsChange((ds) =>
                        ds.map((item, i) =>
                          i === index
                            ? { ...item, account: e.target.value as AccountId }
                            : item,
                        ),
                      )
                    }
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {providerDisplayName(a.provider)} · {a.name}
                      </option>
                    ))}
                  </select>
                  {index > 0 && (
                    <label className="checkbox-label">
                      <input
                        type="checkbox"
                        checked={d.depends}
                        onChange={(e) =>
                          onDraftsChange((ds) =>
                            ds.map((item, i) =>
                              i === index
                                ? { ...item, depends: e.target.checked }
                                : item,
                            ),
                          )
                        }
                      />
                      After task 1
                    </label>
                  )}
                </div>
              </div>
              <button
                className="icon-button"
                aria-label={`Remove draft task ${index + 1}`}
                onClick={() =>
                  onDraftsChange((ds) => ds.filter((_, i) => i !== index))
                }
              >
                <Trash2 size={15} />
              </button>
            </div>
          ))}
        </div>
        <button
          className="text-button add-draft"
          onClick={() =>
            onDraftsChange((ds) => [
              ...ds,
              {
                title: "New task",
                repo: project.repos[0],
                account: defaultPrimaryAccount,
                depends: false,
              },
            ])
          }
        >
          <Plus size={14} />
          Add another task
        </button>
        <div className="dialog-footer">
          <div className="dialog-footer-actions ml-auto">
            <button type="button" className="button" onClick={onClose}>
              Cancel
            </button>
            <button
              className="button primary"
              disabled={saving || !drafts.length || drafts.some((d) => !d.title.trim())}
              onClick={() => void onApprovePlan()}
            >
              <Check size={15} />
              {saving ? "Saving…" : `Approve ${drafts.length} tasks`}
            </button>
          </div>
        </div>
      </Modal>
      <Modal
        wide
        open={dialog === "handoff"}
        onClose={onClose}
        title="Hand off task"
        description="Native history and credentials are never transferred."
      >
        <div className="dialog-form">
          {error && (
            <div className="dialog-alert" role="alert">
              <AlertCircle size={15} />
              <span>{error}</span>
            </div>
          )}
          {current?.messages.some((m) => m.delivery === "queued" || m.delivery === "running") && (
            <div className="dialog-alert" role="alert">
              <AlertCircle size={15} />
              <span>
                This task has active or queued instructions bound to the current account.
                Wait for or cancel pending instructions before approving a handoff.
              </span>
            </div>
          )}
          <label>
            Destination agent
            <select
              value={handoffAgentId}
              onChange={(e) => onHandoffAgentChange(e.target.value)}
            >
              {agents
                .filter((ag) => {
                  if (ag.id === current?.agentId || ag.role === "orchestrator") return false;
                  if (!current?.automation) return true;
                  if (ag.role === "reviewer") return ag.id !== current.automation.developerAgentId;
                  return ["developer", "custom"].includes(ag.role) && ag.id !== current.automation.reviewerAgentId;
                })
                .map((ag) => {
                  const hostAcc = accounts.find((a) => a.id === ag.accountId);
                  return (
                    <option key={ag.id} value={ag.id}>
                      @{ag.handle} · {ag.name} (
                      {hostAcc
                        ? `${providerDisplayName(hostAcc.provider)} · ${hostAcc.name}`
                        : "Account missing"}
                      {ag.model ? ` · ${ag.model}` : ""}
                      {ag.active ? "" : " · Paused"})
                    </option>
                  );
                })}
            </select>
          </label>
          <label>
            Handoff context
            <textarea
              className="handoff-text"
              value={handoffText}
              onChange={(e) => onHandoffTextChange(e.target.value)}
            />
          </label>
          <div className="dialog-footer">
            <span>
              <BookOpen size={14} />
              {currentProject.name} revision {taskProjectRevision}
            </span>
            <div className="dialog-footer-actions">
              <button type="button" className="button" onClick={onClose}>
                Cancel
              </button>
              <button
                type="button"
                className="button primary"
                onClick={() => void onConfirmHandoff()}
                disabled={
                  saving ||
                  !handoffAgentId ||
                  !handoffText.trim() ||
                  Boolean(current?.messages.some((m) => m.delivery === "queued" || m.delivery === "running"))
                }
              >
                {saving ? "Saving…" : "Approve handoff context"}
              </button>
            </div>
          </div>
        </div>
      </Modal>
      <Modal
        wide
        open={dialog === "agents"}
        onClose={onClose}
        title="Parallel slots & token monitor"
      >
        <div className="agent-list">
          {accounts.map((a) => {
            const run = runtime.activeRuns.find((r) => r.accountId === a.id);
            const usage = runtime.usageByAccount[a.id];
            return (
              <div className="agent-row" key={a.id}>
                <Avatar account={a.id} accountsList={accounts} />
                <div>
                  <strong>
                    {providerDisplayName(a.provider)} · {a.name} ({a.profileId})
                  </strong>
                  <span>
                    {run
                      ? `${run.taskId} · ${run.repo} · ${run.lastEvent ?? "Running"}`
                      : a.authState === "user-confirmed"
                        ? `Idle · ${usage?.totalTokens.toLocaleString() ?? 0} tokens used`
                        : "Auth unverified — confirm login in Accounts"}
                  </span>
                </div>
                {run ? (
                  <button
                    className="button subtle"
                    onClick={async () => {
                      if (await onStopRun(run.runId)) {
                        onToast(`Stopped ${run.taskId} on ${a.name}.`);
                      }
                    }}
                  >
                    Stop
                  </button>
                ) : (
                  <span
                    className={`badge ${
                      a.quotaStatus === "limited"
                        ? "amber"
                        : a.authState === "user-confirmed"
                          ? "mint"
                          : "neutral"
                    }`}
                  >
                    {a.quotaStatus === "limited"
                      ? "Limited"
                      : a.authState === "user-confirmed"
                        ? "Ready"
                        : "Unverified"}
                  </span>
                )}
              </div>
            );
          })}
        </div>
        {(() => {
          const runningRoomTurns = runtime.activeRoomTurns.filter((t) => t.state === "running");
          const runningSlots = runtime.activeRuns.length + runningRoomTurns.length;
          const candidates: { taskId: string; dispatchId: string; accountId: string }[] = [];
          const seenAccounts = new Set([
            ...runtime.activeRuns.map((r) => r.accountId),
            ...runningRoomTurns.map((t) => t.accountId),
          ]);
          for (const t of tasks) {
            if (candidates.length >= runtime.maxConcurrency - runningSlots) break;
            if (!t.account || t.blocked || seenAccounts.has(t.account)) continue;
            const acc = accounts.find((a) => a.id === t.account);
            if (!acc || acc.authState !== "user-confirmed" || acc.quotaStatus === "limited") continue;
            if (!runtime.providers[acc.provider]?.available) continue;
            const queuedMsg = [...t.messages].reverse().find((m) => m.delivery === "queued");
            if (!queuedMsg) continue;
            seenAccounts.add(t.account);
            candidates.push({ taskId: t.id, dispatchId: queuedMsg.id, accountId: t.account });
          }
          const readyProviders = Object.values(runtime.providers)
            .filter((p) => p.available && p.cli !== "http")
            .map((p) => `${p.cli}${p.version ? ` ${p.version}` : ""}`)
            .join(" · ");
          return (
            <div className="dialog-footer">
              <span>
                {runningSlots}/{runtime.maxConcurrency} slots running ·{" "}
                {readyProviders || "no CLI runtime detected"}
              </span>
              <div className="dialog-footer-actions">
                {candidates.length >= 2 && (
                  <button
                    className="button primary"
                    onClick={async () => {
                      const runs = await onDispatchParallel(
                        candidates.map((c) => ({ taskId: c.taskId, dispatchId: c.dispatchId })),
                      );
                      if (runs) {
                        onClose();
                        onToast(`Started ${runs.length} agents in parallel.`);
                      }
                    }}
                  >
                    <Play size={14} />
                    Run {candidates.length} queued tasks in parallel
                  </button>
                )}
                <button
                  className="button"
                  onClick={() => {
                    onClose();
                    onNavigateToAccounts();
                  }}
                >
                  Manage accounts
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>
      <Modal
        open={dialog === "delete-task" && !!deleteTarget}
        onClose={onClose}
        title="Delete task"
      >
        {deleteTarget && (() => {
          const dependents = tasks.filter((item) => item.dependencies.includes(deleteTarget.id));
          return (
            <div className="dialog-form">
              {error && (
                <div className="dialog-alert" role="alert">
                  <AlertCircle size={15} />
                  <span>{error}</span>
                </div>
              )}
              <p className="muted-sm">
                Permanently delete <strong>{deleteTarget.id} · {deleteTarget.title}</strong> ({deleteTarget.status})? This removes the task card, its conversation history, and any recorded check runs.
              </p>
              {dependents.length > 0 && (
                <p className="muted-sm">
                  Dependencies referencing this task on{" "}
                  <strong>{dependents.map((item) => item.id).join(", ")}</strong> will be cleared automatically.
                </p>
              )}
              {deleteTarget.worktree?.path && (
                <div className="permission-preview">
                  <GitBranch size={15} />
                  <span>
                    The isolated Git worktree <code>{deleteTarget.worktree.branch}</code> will also be removed from disk.
                  </span>
                </div>
              )}
              {deleteDirtyWarning && (
                <div className="dialog-alert" role="alert">
                  <AlertCircle size={15} />
                  <div>
                    <p style={{ margin: "0 0 8px" }}>
                      This worktree has uncommitted changes that have not been merged.
                    </p>
                    <label className="checkbox-label">
                      <input
                        type="checkbox"
                        checked={deleteForceWorktree}
                        onChange={(e) => onDeleteForceWorktreeChange(e.target.checked)}
                      />
                      <span>Discard uncommitted changes and force-remove the worktree</span>
                    </label>
                  </div>
                </div>
              )}
              <div className="dialog-footer">
                <span />
                <div className="dialog-footer-actions">
                  <button
                    type="button"
                    className="button"
                    disabled={saving}
                    onClick={onClose}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="button danger"
                    disabled={saving || (deleteDirtyWarning && !deleteForceWorktree)}
                    onClick={() => void onConfirmDeleteTask()}
                  >
                    <Trash2 size={14} />
                    {saving ? "Deleting…" : "Delete task"}
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
      </Modal>
    </>
  );
}
