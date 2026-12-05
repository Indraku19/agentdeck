import { getMaxConcurrency } from '../../shared/domain/concurrency.ts';
import { DeckError } from '../core/errors.ts';
import type { WorkspaceStore } from '../server/store.ts';
import type { RunningTurnHandle, RuntimeAdapter, StartTurnInput } from './providers/agy-adapter.ts';

/** The synchronous admission/launch boundary shared by task and room workflows. */
export class ExecutionService {
  private readonly leases = new Map<string, { accountId: string; cwd: string; handle?: RunningTurnHandle; stopping: boolean }>();
  private closed = false;
  private readonly store: WorkspaceStore;
  private readonly adapter: RuntimeAdapter;
  constructor(store: WorkspaceStore, adapter: RuntimeAdapter) { this.store = store; this.adapter = adapter; }

  start(input: StartTurnInput): RunningTurnHandle {
    if (this.closed) throw new DeckError('SERVICE_ERROR', 'Execution service is shutting down.');
    if (this.leases.has(input.runId)) throw new DeckError('RUN_BUSY', 'This execution identity is already active.');
    const state = this.store.snapshot().state;
    const account = state.accounts.find(a => a.id === input.accountId && a.profileId === input.profileId);
    if (account?.authState === 'collision-detected') throw new DeckError('AUTH_COLLISION', 'Account identity collision requires verification.');
    if (!account || account.authState !== 'user-confirmed') throw new DeckError('AUTH_UNVERIFIED', 'Confirm the provider account identity before execution.');
    if (account.provider !== input.provider) throw new DeckError('INVALID_COMMAND', 'Provider does not match the assigned account.');
    if (account.quotaStatus === 'limited') throw new DeckError('ACCOUNT_LIMITED', 'The assigned account is rate limited.');
    if (this.leases.size >= getMaxConcurrency(state)) throw new DeckError('CAPACITY', 'All configured agent slots are busy.');
    if ([...this.leases.values()].some(l => l.accountId === input.accountId)) throw new DeckError('ACCOUNT_BUSY', 'This account already has an active execution.');
    if ([...this.leases.values()].some(l => l.cwd === input.cwd)) throw new DeckError('WORKDIR_COLLISION', 'Executions require separate working directories.');
    const operationId = `provider:${input.dispatchId}`;
    const lease = { accountId: input.accountId, cwd: input.cwd, stopping: false, handle: undefined as RunningTurnHandle | undefined };
    this.leases.set(input.runId, lease);
    let finished = false, failed = false, begun = false;
    try {
      this.store.beginOperation({ id: operationId, kind: 'provider', subjectId: input.taskId, accountId: input.accountId });
      begun = true;
      lease.handle = this.adapter.startTurn({ ...input, onEvent: event => {
        if (finished) return;
        if (event.type === 'error' || event.type === 'rate-limit') failed = true;
        if (event.type === 'exit') {
          finished = true;
          this.leases.delete(input.runId);
          if (!this.closed) {
            try { this.store.finishOperation(operationId, lease.stopping ? 'cancelled' : failed || event.code !== 0 ? 'failed' : 'completed'); }
            catch { input.onEvent({ type: 'error', message: 'Execution evidence could not be persisted. Inspect this run before retrying.' }); }
          }
        }
        input.onEvent(event);
      } });
      return { stop: () => { lease.stopping = true; lease.handle?.stop(); } };
    } catch (error) {
      this.leases.delete(input.runId);
      if (begun && !finished) this.store.finishOperation(operationId, 'failed');
      throw error;
    }
  }

  close() {
    this.closed = true;
    for (const lease of this.leases.values()) { lease.stopping = true; lease.handle?.stop(); }
    this.leases.clear();
  }
}
