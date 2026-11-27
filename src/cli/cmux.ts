import { spawnSync } from 'node:child_process';
import { DeckError } from '../core/errors.ts';

export type Runner = (binary: string, args: string[]) => { status: number | null; stdout: string; stderr: string };
const run: Runner = (binary, args) => {
  const result = spawnSync(binary, args, { encoding: 'utf8', timeout: 10000, maxBuffer: 1024 * 1024 });
  return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function validUuid(value: unknown): value is string { return typeof value === 'string' && uuid.test(value); }
export type Target = { workspaceId: string; windowId: string; surfaceId: string };

export class Cmux {
  binary: string;
  runner: Runner;
  constructor(binary: string, runner: Runner = run) { this.binary=binary; this.runner=runner; }
  preflight() {
    const result = this.runner(this.binary, ['ping']);
    if (result.status !== 0) throw new DeckError('CMUX_UNAVAILABLE', 'Run AgentDeck inside a cmux terminal with socket access. Keep the default socket security policy.');
  }
  json(args: string[]): Record<string, unknown> {
    const result = this.runner(this.binary, ['--json','--id-format','uuids',...args]);
    if (result.status !== 0) throw new DeckError('CMUX_COMMAND_FAILED', 'cmux command failed or timed out. Outcome may be unknown; do not retry launch automatically.');
    try {
      const payload: unknown = JSON.parse(result.stdout);
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error();
      return payload as Record<string, unknown>;
    } catch { throw new DeckError('CMUX_PROTOCOL', 'Unexpected cmux JSON. Inspect the owned workspace manually; do not retry launch automatically.'); }
  }
  create(sessionId: string, cwd: string, command: string): Target {
    const payload = this.json(['workspace','create','--name',`AgentDeck:${sessionId}`,'--cwd',cwd,'--command',command]);
    if (![payload.workspace_id,payload.window_id,payload.surface_id].every(validUuid)) throw new DeckError('CMUX_PROTOCOL', 'cmux did not return stable workspace/window/surface UUIDs. Inspect manually.');
    return { workspaceId: payload.workspace_id as string, windowId: payload.window_id as string, surfaceId: payload.surface_id as string };
  }
  workspaces(windowId: string): Array<{ id: string; title: string }> {
    if (!validUuid(windowId)) throw new DeckError('INVALID_TARGET', 'Invalid window UUID.');
    const payload = this.json(['workspace','list','--window',windowId]);
    if (!Array.isArray(payload.workspaces)) throw new DeckError('CMUX_PROTOCOL', 'Unexpected cmux workspace list.');
    return payload.workspaces.map((row: unknown) => {
      if (!row || typeof row !== 'object') throw new DeckError('CMUX_PROTOCOL','Invalid workspace record.');
      const item = row as Record<string, unknown>;
      if (!validUuid(item.id) || typeof item.title !== 'string') throw new DeckError('CMUX_PROTOCOL','Workspace record lacks stable UUID/title.');
      return { id: item.id, title: item.title };
    });
  }
  action(action: 'select' | 'close', target: Target) {
    if (![target.workspaceId,target.windowId,target.surfaceId].every(validUuid)) throw new DeckError('INVALID_TARGET','Invalid session target.');
    this.json(['workspace',action,target.workspaceId,'--window',target.windowId]);
  }
}
