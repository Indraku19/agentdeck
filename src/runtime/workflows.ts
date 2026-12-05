import { DeckError } from '../core/errors.ts';
import { randomUUID } from 'node:crypto';
import { generalRoomId } from '../../shared/domain/rooms.ts';
import type { WorkflowEvent } from '../../shared/types/commands.ts';
import type { Task, WorkspaceAgent } from '../../shared/types/workspace.ts';
import type { RoomMessage } from '../../shared/types/commands.ts';
import { readAgentDecision } from './agent-protocol.ts';
import { artifactWorkspace } from './artifacts.ts';
import { TaskWorkflowActions } from './task-workflow.ts';
import type { WorkflowHooks } from './task-workflow.ts';
import { DurableWorkflowEngine, WORKFLOW_DEFINITION_VERSION } from './workflow-engine.ts';

export class WorkflowCoordinator {
  private readonly actions: TaskWorkflowActions;
  private readonly engine: DurableWorkflowEngine;
  private readonly hooks: WorkflowHooks;
  constructor(hooks: WorkflowHooks) {
    this.hooks = hooks; this.actions = new TaskWorkflowActions(hooks);
    const completed = (event: WorkflowEvent) => {
      const task = hooks.store.snapshot().state.tasks.find(t => t.id === event.taskId);
      if (!task) return;
      const cwd = task.kind === 'artifact' ? artifactWorkspace(hooks.store.root, task.id) : task.worktree?.path;
      if (!cwd) throw new Error('Workflow work directory is unavailable.');
      this.actions.onCompleted(task.id, event.generation, cwd, '', event.payload.decision);
    };
    const checked = (event: WorkflowEvent) => {
      if (event.payload.checkId) {
        const check = hooks.store.taskChecks(event.taskId!).find(c => c.id === event.payload.checkId);
        if (!check || (check.status === 'passed') !== event.payload.passed) throw new Error('Recorded verification does not match the workflow event.');
      }
      this.actions.onChecked(event.taskId!, event.generation, event.payload.passed === true);
    };
    this.engine = new DurableWorkflowEngine({ store: hooks.store, changed: () => hooks.changed(hooks.store.snapshot().version), route: event => {
      if (event.kind === 'recover') return 'recover';
      if (event.kind === 'plan') return 'plan';
      const task = hooks.store.snapshot().state.tasks.find(t => t.id === event.taskId);
      if (!task?.automation || task.automation.generation !== event.generation) { hooks.store.setWorkflowEvent(event.id, 'superseded', 'A newer task generation owns this work.'); return 'ignore'; }
      if (!hooks.store.bindWorkflow(task.id, event.generation)) return 'ignore';
      if (event.kind === 'attention') return 'attention';
      if (event.kind === 'completed') return task.automation.phase === 'reviewing' ? event.payload.decision?.action === 'revise' ? 'revise' : 'review' : 'submit';
      if (!event.payload.passed) return 'revise';
      return task.automation.verdict === 'approve' ? task.kind === 'artifact' ? 'accept_artifact' : 'integrate' : 'assign_review';
    }, handlers: {
      plan: event => {
        const state = hooks.store.snapshot().state, agent = state.agents.find(a => a.id === event.payload.agentId);
        if (!agent) throw new Error('Plan author is unavailable.');
        const message = hooks.store.findRoomMessage(event.projectId, event.roomId!, event.payload.messageId!);
        this.actions.onPlan({ projectId: event.projectId, agent, message, depth: event.payload.depth ?? 0, autoDelegate: event.payload.autoDelegate ?? false, approved: event.payload.approved });
      },
      submit: completed, review: completed,
      revise: event => event.kind === 'completed' ? completed(event) : checked(event),
      verify: checked, integrate: checked, accept_artifact: checked, assign_review: checked,
      attention: event => { const task = hooks.store.snapshot().state.tasks.find(t => t.id === event.taskId); if (task) this.actions.block(task, event.payload.summary ?? 'Workflow needs attention.'); },
      recover: event => this.actions.resume(event.projectId),
    } });
  }
  private submit(kind: WorkflowEvent['kind'], task: Task, payload: WorkflowEvent['payload'], id: string = randomUUID()) {
    void this.engine.run({ id, kind, projectId: task.project, roomId: task.roomId ?? generalRoomId(task.project), taskId: task.id, scopeId: `task:${task.id}`, generation: task.automation?.generation ?? 0, definitionVersion: WORKFLOW_DEFINITION_VERSION, payload });
  }
  onPlan(input: { projectId: string; agent: WorkspaceAgent; message: RoomMessage; depth: number; autoDelegate: boolean }) {
    void this.engine.run({ id: `plan:${input.message.id}`, kind: 'plan', projectId: input.projectId, roomId: input.message.roomId ?? generalRoomId(input.projectId), scopeId: `room:${input.message.roomId ?? generalRoomId(input.projectId)}`, generation: 0, definitionVersion: 1, payload: { messageId: input.message.id, agentId: input.agent.id, depth: input.depth, autoDelegate: input.autoDelegate } });
  }
  async approvePlan(projectId: string, roomId: string, messageId: string) {
    const message = this.hooks.store.findRoomMessage(projectId, roomId, messageId);
    if (message.senderType !== 'agent' || message.senderRole !== 'orchestrator' || message.delivery !== 'completed' || !message.agentId) throw new DeckError('INVALID_COMMAND', 'Only a completed coordinator plan can be approved.');
    await this.engine.run({ id: `approved-plan:${messageId}`, kind: 'plan', projectId, roomId, scopeId: `room:${roomId}`, generation: 0, definitionVersion: 1, payload: { messageId, agentId: message.agentId, approved: true, autoDelegate: true, depth: 0 } });
    const updated = this.hooks.store.findRoomMessage(projectId, roomId, messageId);
    if (!updated.delegatedTaskIds?.length) throw new DeckError('INVALID_COMMAND', 'Plan needs attention. Inspect the coordinator feedback before approving again.');
    return { message: updated, createdTasks: this.hooks.store.snapshot().state.tasks.filter(t => updated.delegatedTaskIds!.includes(t.id)) };
  }
  beforeTurn(task: Task, cwd: string) {
    if (task.automation?.definitionVersion !== undefined && task.automation.definitionVersion !== 1) throw new Error('Stored workflow definition requires attention before dispatch.');
    return this.actions.beforeTurn(task, cwd);
  }
  onCompleted(taskId: string, generation: number | undefined, cwd: string, text: string, dispatchId?: string) {
    const task = this.hooks.store.snapshot().state.tasks.find(t => t.id === taskId);
    if (!task?.automation || task.automation.generation !== generation) return;
    try {
      const decision = readAgentDecision(cwd, text);
      if (!decision) throw new Error('Agent did not submit a current Board decision. Work remains unaccepted.');
      this.submit('completed', task, { decision }, `completed:${dispatchId ?? randomUUID()}`);
    } catch (error) { this.block(task, error instanceof Error ? error.message : 'Agent decision needs attention.'); }
  }
  onChecked(taskId: string, generation: number | undefined, passed: boolean, checkId?: string) {
    const task = this.hooks.store.snapshot().state.tasks.find(t => t.id === taskId);
    if (task?.automation && task.automation.generation === generation) this.submit('checked', task, { passed, checkId }, `checked:${checkId ?? randomUUID()}`);
  }
  announce(projectId: string, text: string, taskIds: string[] = [], roomId?: string) { this.actions.announce(projectId, text, taskIds, roomId); }
  block(task: Task, summary: string) { this.submit('attention', task, { summary }); }
  resume(projectId?: string) {
    for (const event of [...this.hooks.store.workflowEvents()].reverse()) {
      if (event.kind === 'room-message' || (projectId && event.projectId !== projectId)) continue;
      if (event.state === 'queued') void this.engine.run(event);
      if (event.state === 'attention' && event.taskId) { const task = this.hooks.store.snapshot().state.tasks.find(t => t.id === event.taskId); if (task?.automation && task.status !== 'Done' && task.automation.generation === event.generation) this.actions.block(task, event.detail ?? 'Previous workflow action needs attention.'); }
    }
    for (const project of this.hooks.store.snapshot().state.projects.filter(p => !projectId || p.id === projectId)) void this.engine.run({ id: `recover:${project.id}:${randomUUID()}`, projectId: project.id, scopeId: `project:${project.id}`, generation: 0, definitionVersion: 1, kind: 'recover', payload: {} });
  }
  pumpReviews() { this.actions.pumpReviews(); }
  close() { return this.engine.close(); }
}
