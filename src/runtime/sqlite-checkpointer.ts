import type { DatabaseSync } from 'node:sqlite';
import type { RunnableConfig } from '@langchain/core/runnables';
import { BaseCheckpointSaver, WRITES_IDX_MAP, compareWritesSortKeys, writesSortKey } from '@langchain/langgraph-checkpoint';
import type { ChannelVersions, Checkpoint, CheckpointListOptions, CheckpointMetadata, CheckpointTuple, PendingWrite, SerializerProtocol } from '@langchain/langgraph-checkpoint';
import { DeckError } from '../core/errors.ts';

// Workflow checkpoints contain identifiers and decisions, never prompts or account secrets.
// Plain JSON deliberately avoids constructor hydration and environment secret lookup.
const jsonSerializer: SerializerProtocol = {
  async dumpsTyped(value) { return ['json', new TextEncoder().encode(JSON.stringify({ value }, (_, v) => v instanceof Error ? { name: v.name, message: v.message } : v))]; },
  async loadsTyped(type, bytes) { if (type !== 'json') throw new DeckError('DATA_INVALID', 'Unsupported checkpoint encoding.'); return JSON.parse(typeof bytes === 'string' ? bytes : new TextDecoder().decode(bytes)).value; },
};
type Row = { thread_id: string; namespace: string; checkpoint_id: string; parent_id: string | null; checkpoint: string; metadata: string };

export class WorkspaceCheckpointer extends BaseCheckpointSaver {
  private readonly db: DatabaseSync;
  constructor(db: DatabaseSync) { super(jsonSerializer); this.db = db; }
  private scope(config: RunnableConfig) {
    const thread = config.configurable?.thread_id, namespace = config.configurable?.checkpoint_ns ?? '';
    if (typeof thread !== 'string' || !thread || thread.length > 255 || typeof namespace !== 'string' || namespace.length > 512) throw new DeckError('INVALID_COMMAND', 'Invalid workflow checkpoint scope.');
    return { thread, namespace };
  }
  private config(row: Row): RunnableConfig { return { configurable: { thread_id: row.thread_id, checkpoint_ns: row.namespace, checkpoint_id: row.checkpoint_id } }; }
  private tuple(row: Row): CheckpointTuple {
    const writes = this.db.prepare('SELECT task_id,task_path,idx,channel,value FROM workflow_checkpoint_writes WHERE thread_id=? AND namespace=? AND checkpoint_id=?').all(row.thread_id, row.namespace, row.checkpoint_id) as { task_id: string; task_path: string; idx: number; channel: string; value: string }[];
    writes.sort((a, b) => compareWritesSortKeys(writesSortKey(a.task_path, a.task_id, a.idx), writesSortKey(b.task_path, b.task_id, b.idx)));
    return { config: this.config(row), checkpoint: JSON.parse(row.checkpoint).value, metadata: JSON.parse(row.metadata).value,
      ...(row.parent_id ? { parentConfig: { configurable: { thread_id: row.thread_id, checkpoint_ns: row.namespace, checkpoint_id: row.parent_id } } } : {}),
      pendingWrites: writes.map(w => [w.task_id, w.channel, JSON.parse(w.value).value]),
    };
  }
  async getTuple(config: RunnableConfig): Promise<CheckpointTuple | undefined> {
    const { thread, namespace } = this.scope(config), id = config.configurable?.checkpoint_id;
    const row = (id
      ? this.db.prepare('SELECT * FROM workflow_checkpoints WHERE thread_id=? AND namespace=? AND checkpoint_id=?').get(thread, namespace, String(id))
      : this.db.prepare('SELECT * FROM workflow_checkpoints WHERE thread_id=? AND namespace=? ORDER BY checkpoint_id DESC LIMIT 1').get(thread, namespace)) as Row | undefined;
    return row ? this.tuple(row) : undefined;
  }
  async *list(config: RunnableConfig, options: CheckpointListOptions = {}): AsyncGenerator<CheckpointTuple> {
    const { thread, namespace } = this.scope(config);
    const limit = options.limit ?? 1000;
    if (!Number.isSafeInteger(limit) || limit < 0 || limit > 1000) throw new DeckError('INVALID_COMMAND', 'Invalid checkpoint history limit.');
    const before = options.before?.configurable?.checkpoint_id;
    const rows = (before ? this.db.prepare('SELECT * FROM workflow_checkpoints WHERE thread_id=? AND namespace=? AND checkpoint_id < ? ORDER BY checkpoint_id DESC LIMIT 1000').all(thread, namespace, String(before)) : this.db.prepare('SELECT * FROM workflow_checkpoints WHERE thread_id=? AND namespace=? ORDER BY checkpoint_id DESC LIMIT 1000').all(thread, namespace)) as Row[];
    let yielded = 0;
    for (const row of rows) {
      if (yielded >= limit) break;
      if (before && row.checkpoint_id >= String(before)) continue;
      const tuple = this.tuple(row);
      if (options.filter && Object.entries(options.filter).some(([k, v]) => JSON.stringify((tuple.metadata as unknown as Record<string, unknown> | undefined)?.[k]) !== JSON.stringify(v))) continue;
      yielded++; yield tuple;
    }
  }
  async put(config: RunnableConfig, checkpoint: Checkpoint, metadata: CheckpointMetadata, _versions: ChannelVersions): Promise<RunnableConfig> {
    const { thread, namespace } = this.scope(config);
    const [, data] = await this.serde.dumpsTyped(checkpoint), [, meta] = await this.serde.dumpsTyped(metadata);
    this.db.prepare('INSERT INTO workflow_checkpoints(thread_id,namespace,checkpoint_id,parent_id,checkpoint,metadata) VALUES(?,?,?,?,?,?) ON CONFLICT(thread_id,namespace,checkpoint_id) DO UPDATE SET checkpoint=excluded.checkpoint,metadata=excluded.metadata').run(thread, namespace, checkpoint.id, config.configurable?.checkpoint_id ?? null, new TextDecoder().decode(data), new TextDecoder().decode(meta));
    return { configurable: { thread_id: thread, checkpoint_ns: namespace, checkpoint_id: checkpoint.id } };
  }
  async putWrites(config: RunnableConfig, writes: PendingWrite[], taskId: string, taskPath = ''): Promise<void> {
    const { thread, namespace } = this.scope(config), id = config.configurable?.checkpoint_id;
    if (!id) throw new DeckError('INVALID_COMMAND', 'Checkpoint ID is required for pending writes.');
    const encoded = await Promise.all(writes.map(async ([channel, value], index) => ({ channel, index: WRITES_IDX_MAP[channel] ?? index, value: new TextDecoder().decode((await this.serde.dumpsTyped(value))[1]) })));
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const write of encoded) {
        const conflict = write.index < 0 ? 'DO UPDATE SET value=excluded.value,channel=excluded.channel,task_path=excluded.task_path' : 'DO NOTHING';
        this.db.prepare(`INSERT INTO workflow_checkpoint_writes(thread_id,namespace,checkpoint_id,task_id,task_path,idx,channel,value) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(thread_id,namespace,checkpoint_id,task_id,idx) ${conflict}`).run(thread, namespace, String(id), taskId, taskPath, write.index, write.channel, write.value);
      }
      this.db.exec('COMMIT');
    } catch (error) { try { this.db.exec('ROLLBACK'); } catch {} throw error; }
  }
  async deleteThread(threadId: string): Promise<void> {
    this.scope({ configurable: { thread_id: threadId } });
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('DELETE FROM workflow_checkpoint_writes WHERE thread_id=?').run(threadId);
      this.db.prepare('DELETE FROM workflow_checkpoints WHERE thread_id=?').run(threadId);
      this.db.exec('COMMIT');
    } catch (error) { try { this.db.exec('ROLLBACK'); } catch {} throw error; }
  }
}
