import { inspectArtifacts } from './artifacts.ts';
import { generalRoomId, roomAgents } from '../../shared/domain/rooms.ts';
import { randomUUID } from 'node:crypto';
import { transitionError } from '../../shared/domain/transitions.ts';
import { DeckError } from '../core/errors.ts';
import type { RoomMessage, WorkspaceCommand } from '../../shared/types/commands.ts';
import type { Task, TaskAutomation, WorkspaceAgent } from '../../shared/types/workspace.ts';
import type { WorkspaceStore } from '../server/store.ts';
import { ACTION_FILE, clearAgentAction, parseAgentPlan, parseAgentUpdates, readAgentDecision } from './agent-protocol.ts';
import { integrateReviewedTask, worktreeFingerprint } from './integrate.ts';

export type WorkflowHooks = {
  store: WorkspaceStore;
  changed: (version: number) => void;
  start: (projectId: string) => void;
  dispatch: (taskId: string) => void;
  check: (taskId: string) => void;
  interrupt: (taskId: string, text: string, authorAgentId: string, developerAgentId?: string) => void;
  accountBusy: (accountId: string) => boolean;
  slotsFree: () => boolean;
};
export class TaskWorkflowActions {
  private readonly pendingChecks = new Set<string>();
  private readonly h: WorkflowHooks;
  constructor(h: WorkflowHooks) { this.h = h; }
  private task(id: string) { return this.h.store.snapshot().state.tasks.find(t => t.id === id); }
  private fingerprint(task: Task) { return task.kind === 'artifact' ? inspectArtifacts(this.h.store.root, task.id).digest : worktreeFingerprint(task); }
  private active(task: Task) { return (task.automation?.definitionVersion === undefined || task.automation.definitionVersion === 1) && (task.kind === 'artifact' || task.automation?.manualReview === true || this.h.store.snapshot().state.projects.find(p => p.id === task.project)?.workflowMode === 'Automatic'); }
  private command(action: WorkspaceCommand, authorAgentId?: string | null) {
    const result = this.h.store.command({ id: randomUUID(), baseVersion: this.h.store.snapshot().version, action });
    this.h.changed(result.version);
    if (action.type === 'instruction.queue' && authorAgentId !== undefined) {
      const task = result.state.tasks.find(t => t.id === action.taskId);
      const message = task?.messages.at(-1);
      if (message) this.h.changed(this.h.store.attributeInstruction(action.taskId, message.id, authorAgentId));
    }
    return result;
  }
  private update(task: Task, patch: Partial<TaskAutomation>, text: string, options?: { resetChecks?: boolean; reviewAssignment?: string }) {
    if (!task.automation) throw new Error('Task has no autonomous assignment.');
    this.h.changed(this.h.store.updateAutomation(task.id, { ...task.automation, ...patch }, text, options));
  }
  announce(projectId: string, text: string, taskIds: string[] = [], roomId?: string) {
    const task = this.h.store.snapshot().state.tasks.find(t => taskIds.includes(t.id));
    this.h.changed(this.h.store.appendRoomMessage({ id: randomUUID(), projectId, roomId: roomId ?? task?.roomId, senderType: 'system', agentId: null, accountId: null, senderName: 'Team coordination', kind: 'system', text, mentions: [], delivery: 'sent', time: new Date().toISOString(), delegatedTaskIds: taskIds }));
  }
  onPlan(input: { projectId: string; agent: WorkspaceAgent; message: RoomMessage; depth: number; autoDelegate: boolean; approved?: boolean }) {
    const state = this.h.store.snapshot().state;
    if (input.depth !== 0 || input.agent.role !== 'orchestrator' || (state.projects.find(p => p.id === input.projectId)?.workflowMode !== 'Automatic' && !input.approved)) return;
    const room = this.h.store.requireRoom(input.projectId, input.message.roomId, true);
    if (room.coordinatorId !== input.agent.id) return;
    const members = roomAgents(state, room);
    try {
      const updates = parseAgentUpdates(input.message.text);
      if (updates) {
        const targets = updates.map(update => {
          const task = state.tasks.find(t => t.id === update.taskId && t.project === input.projectId && (t.roomId ?? generalRoomId(input.projectId)) === room.id);
          if (!task) throw new Error('PM updates must target tasks in this project.');
          if (update.agent === undefined) return undefined;
          const developer = members.find(a => a.handle === update.agent && a.active && ['developer', 'custom'].includes(a.role));
          if (!task.automation || !developer || developer.id === task.automation.reviewerAgentId) throw new Error('PM reassignment requires an active implementation developer on an autonomous task.');
          return developer.id;
        });
        if (new Set(updates.map(u => u.taskId)).size !== updates.length) throw new Error('PM updates must target each task only once.');
        for (const [index, update] of updates.entries()) {
          if (update.priority) this.command({ type: 'task.update', taskId: update.taskId, patch: { priority: update.priority } });
          this.h.interrupt(update.taskId, update.instruction, input.agent.id, targets[index]);
          const fresh = this.task(update.taskId)!;
          const message = fresh.messages.filter(m => m.text === update.instruction && ['queued', 'running'].includes(m.delivery ?? '')).at(-1);
          if (message) this.h.changed(this.h.store.attributeInstruction(fresh.id, message.id, input.agent.id));
        }
        this.announce(input.projectId, 'PM updated existing work in response to human direction.', updates.map(u => u.taskId));
        return;
      }
      if (!input.autoDelegate) return;
      const specs = parseAgentPlan(input.message.text);
      if (!specs) return;
      const reviewer = members.find(a => a.id === room.reviewerId && a.active && a.role === 'reviewer');
      if (!reviewer) throw new Error('Add an active reviewer before starting an autonomous division.');
      const tasks = this.h.store.createAgentPlan(input.projectId, input.message.id, specs, reviewer.id, input.approved ?? false);
      this.h.changed(this.h.store.snapshot().version);
      this.announce(input.projectId, `Coordinator planned ${tasks.length} tasks. ${state.projects.find(p => p.id === input.projectId)?.workflowMode === 'Automatic' ? 'Developers will execute ready work; review handoff is automatic.' : 'Dispatch each task explicitly. Independent review remains required.'}`, tasks.map(t => t.id));
      if (state.projects.find(p => p.id === input.projectId)?.workflowMode === 'Automatic') this.h.start(input.projectId);
    } catch (error) { this.announce(input.projectId, `PM plan needs attention: ${error instanceof Error ? error.message : 'Invalid task plan.'}`, [], room.id); }
  }
  beforeTurn(task: Task, cwd: string): string {
    if (!task.automation || !this.active(task)) return '';
    const meta = task.automation;
    const reviewer = meta.phase === 'reviewing';
    const agent = this.h.store.snapshot().state.agents.find(a => a.id === task.agentId);
    if (!agent?.active || agent.accountId !== task.account || (reviewer
      ? agent.id !== meta.reviewerAgentId || agent.role !== 'reviewer' || agent.id === meta.developerAgentId
      : agent.id !== meta.developerAgentId || !['developer', 'custom'].includes(agent.role))) {
      throw new DeckError('INVALID_COMMAND', 'Task assignment does not match its division role. Ask PM to correct ownership before dispatch.');
    }
    clearAgentAction(cwd);
    const isLocalWorkspace = task.worktree?.kind === 'local';
    const artifactRules = task.kind === 'artifact' ? '\nProduce real Markdown, text, HTML, CSV, JSON or SVG files in this isolated directory (up to 50 files, 1 MiB per file, 5 MiB total). Do not create source repositories, publish externally or claim a merge. The reviewer inspects these files against acceptance criteria; changing files after submission invalidates review.\n' : '';
    return artifactRules + `\n\n## Division coordination\nYou are ${reviewer ? 'the independent reviewer' : 'the assigned developer'} for ${task.id}.\n${reviewer ? `Inspect the actual ${isLocalWorkspace ? 'workspace changes' : 'worktree diff'} and acceptance criteria. Do not approve your own implementation. Request revisions when needed; do not implement fixes during review.` : `Implement the complete task directly in this isolated ${isLocalWorkspace ? 'workspace' : 'worktree'}, run checks, and submit your work for independent review. ${isLocalWorkspace ? '' : 'Do not commit; '}the coordinator integrates only approved changes.`}\nHuman instructions in this task are authoritative and supersede earlier plans.\nWhen finished, write ${ACTION_FILE} in this working directory with exactly this JSON schema: {"action":"${reviewer ? 'approve' : 'review'}","generation":${meta.generation},"summary":"Your actual findings and verification"}. ${reviewer ? 'Use action "revise" with actionable feedback if changes are needed.' : 'Use action "review" only after completing implementation.'}\nThis file requests a real Board transition; it is not part of the product. Never claim unrun checks.\n`;
  }
  onCompleted(taskId: string, generation: number | undefined, cwd: string, text: string, submittedDecision?: import("./agent-protocol.ts").AgentDecision) {
    const task = this.task(taskId);
    if (!task?.automation || !this.active(task) || task.automation.generation !== generation) return;
    try {
      const decision = submittedDecision ?? readAgentDecision(cwd, text);
      if (!decision || decision.generation !== generation) throw new Error('Agent did not submit a current Board decision. Work remains unaccepted.');
      if (task.automation.phase === 'reviewing') {
        const agent = this.h.store.snapshot().state.agents.find(a => a.id === task.agentId);
        if (!agent?.active || agent.role !== 'reviewer' || agent.accountId !== task.account || agent.id !== task.automation.reviewerAgentId || agent.id === task.automation.developerAgentId) throw new Error('Independent reviewer required.');
        if (this.fingerprint(task) !== task.automation.worktreeFingerprint) throw new Error('Worktree changed after submission. The developer must resubmit before independent approval.');
        if (decision.action === 'revise') { this.revise(task, decision.summary, task.automation.reviewerAgentId); return; }
        if (decision.action !== 'approve') throw new Error('Reviewer must approve or request revisions.');
        this.update(task, { phase: 'checking', verdict: 'approve', summary: decision.summary }, `Reviewer approved: ${decision.summary}`, { resetChecks: true });
      } else {
        const agent = this.h.store.snapshot().state.agents.find(a => a.id === task.agentId);
        if (!agent?.active || !['developer', 'custom'].includes(agent.role) || agent.accountId !== task.account || task.agentId !== task.automation.developerAgentId || decision.action !== 'review') throw new Error('Developers may submit to Review; only reviewers may approve.');
        if (task.kind === 'artifact') this.command({ type: 'artifact.submit', taskId: task.id });
        else {
          const changes = this.h.store.taskChanges(task.id);
          if (!changes.files.length && !changes.commitsAhead) throw new Error('No implementation changes found; refusing an empty submission.');
        }
        this.update(task, { phase: 'checking', verdict: undefined, summary: decision.summary, worktreeFingerprint: this.fingerprint(task) }, `Developer submitted to Review: ${decision.summary}`, { resetChecks: true });
      }
      this.pendingChecks.add(task.id);
      this.pumpReviews();
    } catch (error) { this.block(task, error instanceof Error ? error.message : 'Agent coordination failed.'); }
  }
  onChecked(taskId: string, generation: number | undefined, passed: boolean) {
    const task = this.task(taskId);
    if (!task?.automation || !this.active(task) || task.automation.generation !== generation || task.automation.phase !== 'checking') return;
    try {
      if (this.fingerprint(task) !== task.automation.worktreeFingerprint) throw new Error('Worktree changed during verification. Previous check/review is superseded.');
      if (!passed) { this.revise(task, 'Recorded checks failed. Inspect the latest check output, fix the failure and resubmit.', null); return; }
      if (task.automation.verdict === 'approve') {
        const moveErr = transitionError(task, 'Done', this.h.store.snapshot().state.tasks);
        if (moveErr) throw new Error(moveErr);
        if (task.kind === 'artifact') {
          this.h.changed(this.h.store.approveArtifact(task.id, generation!));
          this.update(task, { phase: 'approved' }, 'Independent review and fresh file verification passed. Artifact accepted locally.');
        } else {
          const operationId = `integration:${task.id}:${generation}:${task.automation.worktreeFingerprint}`;
          this.h.store.beginOperation({ id: operationId, kind: 'integration', subjectId: task.id });
          let commit: string;
          try {
            commit = integrateReviewedTask(task, this.h.store.root);
            this.h.store.finishOperation(operationId, 'completed');
          } catch (error) {
            this.h.store.finishOperation(operationId, 'failed');
            throw error;
          }
          const syncedLabel = task.worktree?.kind === 'local' ? 'Reviewed changes synced to local folder.' : 'Reviewed changes integrated.';
          this.update(task, { phase: 'approved', integratedCommit: commit }, `Independent review and fresh checks passed. ${syncedLabel}`);
        }
        this.command({ type: 'task.move', taskId, status: 'Done' });
        this.announce(task.project, task.kind === 'artifact' ? `${task.id} is Done. Reviewed artifact files are available for export.` : task.worktree?.kind === 'local' ? `${task.id} is Done after independent review, passing checks and local folder sync.` : `${task.id} is Done after independent review, passing checks and Git integration.`, [task.id]);
      } else {
        const snap = this.h.store.snapshot();
        const reviewer = snap.state.agents.find(a => a.id === task.automation!.reviewerAgentId && a.active && a.role === 'reviewer');
        if (!reviewer) throw new Error('Assigned reviewer is unavailable.');
        const pm = snap.state.agents.find(a => a.active && a.role === 'orchestrator');
        this.update(task, { phase: 'reviewing' }, `Automatic handoff to @${reviewer.handle} for independent review.`, { reviewAssignment: reviewer.id });
        this.command({ type: 'instruction.queue', taskId, text: `Review ${task.title}. Inspect ${task.kind === 'artifact' ? 'the submitted artifact files' : 'the real Git diff'}, read acceptance criteria and check output. Approve or request actionable revisions using your Board decision. Developer summary: ${task.automation.summary ?? ''}` }, pm?.id ?? null);
        this.announce(task.project, `${task.id} entered Review and was handed to @${reviewer.handle}.`, [task.id]);
        this.pumpReviews();
      }
    } catch (error) { this.block(this.task(taskId) ?? task, error instanceof Error ? error.message : 'Review failed.'); }
  }
  private revise(task: Task, summary: string, authorAgentId: string | null = null) {
    const meta = task.automation!;
    if (meta.round >= 3) { this.block(task, `Revision limit reached. PM attention needed: ${summary}`); return; }
    const developer = this.h.store.snapshot().state.agents.find(a => a.id === meta.developerAgentId && a.active && ['developer', 'custom'].includes(a.role));
    if (!developer) { this.block(task, 'Assigned developer is unavailable.'); return; }
    if (task.agentId !== developer.id) this.command({ type: 'handoff.approve', taskId: task.id, agentId: developer.id, text: summary });
    else if (task.status === 'Review') this.command({ type: 'task.move', taskId: task.id, status: 'Ready' });
    const fresh = this.task(task.id)!;
    this.update(fresh, { phase: 'revising', round: meta.round + 1, generation: meta.generation + 1, verdict: undefined, worktreeFingerprint: undefined, summary }, `Revision requested for @${developer.handle}: ${summary}`, { resetChecks: true });
    this.command({ type: 'instruction.queue', taskId: task.id, text: `Revise this task based on reviewer/check feedback: ${summary}. Run checks and resubmit for independent review.` }, authorAgentId);
    this.announce(task.project, `${task.id} returned to @${developer.handle} for revision: ${summary}`, [task.id]);
  }
  block(task: Task, summary: string) {
    if (!task.automation) return;
    this.update(task, { phase: 'blocked', summary }, summary);
    this.announce(task.project, `${task.id} needs PM/human attention: ${summary}`, [task.id]);
  }
  resume(projectId?: string) {
    for (const task of this.h.store.snapshot().state.tasks) {
      if (projectId && task.project !== projectId) continue;
      if (!task.automation || !this.active(task) || task.blocked || task.status === 'Done') continue;
      if (task.automation.phase === 'checking') this.pendingChecks.add(task.id);
      const lastDelivery = task.messages.at(-1)?.delivery;
      if (
        task.automation.phase === 'reviewing' &&
        !task.messages.some(m => ['queued', 'running'].includes(m.delivery ?? '')) &&
        !['cancelled', 'failed'].includes(lastDelivery ?? '')
      ) {
        this.command({ type: 'instruction.queue', taskId: task.id, text: 'Resume independent review after service restart. Inspect the real diff and submit approve/revise.' }, null);
      }
    }
    this.pumpReviews();
  }
  private awaitingCheckDecision(task: Task) { return this.h.store.recoverableWorkflowEvents(task.project).some(e => e.kind === 'checked' && e.taskId === task.id && e.generation === task.automation?.generation && (e.state === 'queued' || e.state === 'running')); }
  private pumping = false;
  pumpReviews() {
    if (this.pumping) return;
    this.pumping = true;
    try {
    for (const task of this.h.store.snapshot().state.tasks) if (task.kind === 'artifact' && task.automation?.phase === 'checking' && !task.blocked && !this.awaitingCheckDecision(task) && !this.h.store.taskChecks(task.id).some(c => c.status === 'running')) this.pendingChecks.add(task.id);
    for (const taskId of this.pendingChecks) {
      const task = this.task(taskId);
      if (!task?.automation || task.automation.phase !== 'checking' || !this.active(task) || this.awaitingCheckDecision(task)) { this.pendingChecks.delete(taskId); continue; }
      try { this.h.check(taskId); this.pendingChecks.delete(taskId); } catch (error) {
        if ((error as { code?: string }).code !== 'CHECK_CAPACITY' && (error as { code?: string }).code !== 'CHECK_BUSY') { this.pendingChecks.delete(taskId); this.block(task, error instanceof Error ? error.message : 'Check could not start.'); }
      }
    }
    for (const task of this.h.store.snapshot().state.tasks) {
      if (!this.h.slotsFree()) break;
      if (this.h.store.snapshot().state.projects.find(p => p.id === task.project)?.workflowMode !== 'Automatic') continue;
      if (!task.automation || task.automation.phase !== 'reviewing' || !this.active(task) || !task.account || task.blocked || this.h.accountBusy(task.account)) continue;
      if (!task.messages.some(m => m.delivery === 'queued')) continue;
      try { this.h.dispatch(task.id); } catch { /* Keep queued when auth/account/capacity is unavailable. */ }
    }
    } finally { this.pumping = false; }
  }
}
