import type { Task } from '../../../../shared/types/workspace.ts';
import type { WorkspaceCommand } from '../../../../shared/types/commands.ts';
import type { CommandResult } from '../../api/useWorkspace';

export function ArtifactResults({ task, saving, onExecute }: { task: Task; saving: boolean; onExecute: (command: WorkspaceCommand) => Promise<CommandResult> }) {
  const canSubmit = ['implementing', 'revising'].includes(task.automation?.phase ?? '') && !task.messages.some(m => ['queued', 'running', 'dispatching'].includes(m.delivery ?? ''));
  return <section className="artifact-results">
    <div className="page-heading"><div><h3>Deliverable versions</h3><p className="muted-sm">Local files remain available after review. Export downloads a verified copy of that version.</p></div>
      <button className="button" type="button" disabled={saving || !canSubmit} onClick={() => void onExecute({ type: 'artifact.submit', taskId: task.id })}>Submit files for review</button>
    </div>
    {!task.artifacts?.length && <p className="notice">The author must create real output files in the task workspace before submitting. Each version requires an independent review.</p>}
    {[...(task.artifacts ?? [])].reverse().map(a => <article key={a.id} className="artifact-version">
      <h4>Version {a.version} <span className={`badge ${a.review ? 'mint' : 'neutral'}`}>{a.review ? 'Accepted locally' : a.generation === task.automation?.generation ? 'Awaiting review' : 'Superseded'}</span></h4>
      <p className="muted-sm">{a.files.length} file(s) · {new Date(a.createdAt).toLocaleString()}</p>
      {a.files.map((f, index) => <div className="file-row" key={f.path}><a href={`/api/tasks/${encodeURIComponent(task.id)}/artifacts/${encodeURIComponent(a.id)}/files/${index}`} download>{f.path}</a><span className="muted-sm">{f.bytes.toLocaleString()} bytes</span></div>)}
      {a.review && <p className="muted-sm">Reviewed version {a.version} · {new Date(a.review.approvedAt).toLocaleString()}</p>}
    </article>)}
  </section>;
}
