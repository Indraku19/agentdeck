import { Annotation, END, START, StateGraph } from '@langchain/langgraph';
import type { WorkflowEvent } from '../../shared/types/commands.ts';
import type { WorkspaceStore } from '../server/store.ts';
import { WorkspaceCheckpointer } from './sqlite-checkpointer.ts';

export const WORKFLOW_DEFINITION_VERSION = 1;
type Node = 'plan' | 'submit' | 'review' | 'revise' | 'verify' | 'integrate' | 'accept_artifact' | 'assign_review' | 'attention' | 'recover' | 'enqueue_room';
type Handler = (event: WorkflowEvent) => void | Promise<void>;
const GraphState = Annotation.Root({ eventId: Annotation<string> });

/** Durable events select one versioned graph action; the workspace remains business truth. */
export class DurableWorkflowEngine {
  private readonly store: WorkspaceStore;
  private readonly graph;
  private readonly pending = new Map<string, Promise<void>>();
  private closed = false;
  private readonly changed?: () => void;
  constructor(options: { store: WorkspaceStore; route: (event: WorkflowEvent) => Node | 'ignore'; handlers: Partial<Record<Node, Handler>>; changed?: () => void }) {
    this.store = options.store; this.changed = options.changed;
    const event = (state: typeof GraphState.State) => {
      const record = this.store.workflowEvent(state.eventId);
      if (!record) throw new Error('Workflow event no longer exists.');
      if (this.closed) throw new Error('Workflow interrupted during service shutdown.');
      return record;
    };
    const act = (node: Node) => async (state: typeof GraphState.State) => {
      const record = event(state);
      if (record.state === 'running') await options.handlers[node]?.(record);
      return {};
    };
    this.graph = new StateGraph(GraphState)
      .addNode('route', () => ({}))
      .addNode('plan', act('plan')).addNode('submit', act('submit')).addNode('review', act('review'))
      .addNode('revise', act('revise')).addNode('verify', act('verify')).addNode('integrate', act('integrate'))
      .addNode('accept_artifact', act('accept_artifact')).addNode('assign_review', act('assign_review'))
      .addNode('attention', act('attention')).addNode('recover', act('recover')).addNode('enqueue_room', act('enqueue_room'))
      .addEdge(START, 'route')
      .addConditionalEdges('route', state => options.route(event(state)), { plan: 'plan', submit: 'submit', review: 'review', revise: 'revise', verify: 'verify', integrate: 'integrate', accept_artifact: 'accept_artifact', assign_review: 'assign_review', attention: 'attention', recover: 'recover', enqueue_room: 'enqueue_room', ignore: END })
      .addEdge('plan', END).addEdge('submit', END).addEdge('review', END).addEdge('revise', END)
      .addEdge('verify', END).addEdge('integrate', END).addEdge('accept_artifact', END).addEdge('assign_review', END)
      .addEdge('attention', END).addEdge('recover', END).addEdge('enqueue_room', END)
      .compile({ checkpointer: new WorkspaceCheckpointer(options.store.db) });
  }
  run(input: Omit<WorkflowEvent, 'state' | 'createdAt'>): Promise<void> {
    if (this.closed) return Promise.resolve();
    const record = this.store.enqueueWorkflowEvent(input);
    if (record.state !== 'queued') return Promise.resolve();
    const previous = this.pending.get(record.scopeId) ?? Promise.resolve();
    const work = previous.catch(() => {}).then(async () => {
      if (this.closed || this.store.workflowEvent(record.id)?.state !== 'queued') return;
      if (record.definitionVersion !== WORKFLOW_DEFINITION_VERSION) {
        this.store.setWorkflowEvent(record.id, 'attention', 'Stored workflow definition is incompatible. Inspect before continuing.');
        this.changed?.(); return;
      }
      this.store.setWorkflowEvent(record.id, 'running');
      try {
        // A checkpoint resumes graph decisions, never certifies the outcome of an effect.
        await this.graph.invoke({ eventId: record.id }, { configurable: { thread_id: `workflow:v${record.definitionVersion}:${record.id}` }, callbacks: [] });
        if (this.store.workflowEvent(record.id)?.state === 'running') this.store.setWorkflowEvent(record.id, 'completed');
      } catch (error) {
        this.store.setWorkflowEvent(record.id, 'attention', error instanceof Error ? error.message : 'Workflow needs attention.');
      }
      this.changed?.();
    });
    this.pending.set(record.scopeId, work);
    void work.finally(() => { if (this.pending.get(record.scopeId) === work) this.pending.delete(record.scopeId); });
    return work;
  }
  async close() { this.closed = true; await Promise.allSettled([...this.pending.values()]); }
}
