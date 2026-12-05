import { randomUUID } from 'node:crypto';
import { artifactWorkspace } from '../../src/runtime/artifacts.ts';
import type { WorkspaceCommand } from '../../shared/types/commands.ts';
// Synthetic browser workspace: no live provider adapter or user data.
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createWorkspaceService } from '../../src/server/http.ts';
const root = realpathSync(mkdtempSync(join(tmpdir(), 'agentdeck-browser-')));
const service = createWorkspaceService({ root, assets: resolve('dist/web'), runtimeAdapter: {
  mode: 'agy-print',
  capabilities: () => ({ agyAvailable: false, agyVersion: null, acpSupported: false, printSupported: false, cmuxAvailable: false, cmuxSocketReachable: false }),
  startTurn() { throw new Error('Live provider execution is disabled in browser fixtures.'); },
} });
const command = (action: WorkspaceCommand) => service.store.command({ id: randomUUID(), baseVersion: service.store.snapshot().version, action });
command({ type: 'project.create', name: 'Artifact demo', description: 'Synthetic local artifacts', repositories: [], workflowMode: 'Manual workflow' });
const res = command({ type: 'task.create', project: 'artifact-demo', kind: 'artifact', title: 'Launch brief', repo: 'artifacts', account: 'work', agentId: 'backend', reviewerAgentId: 'reviewer' });
const task = res.state.tasks.at(-1)!;
writeFileSync(join(artifactWorkspace(root, task.id), 'launch-brief.md'), '# Launch brief\nSynthetic browser export.\n');
command({ type: 'artifact.submit', taskId: task.id });
service.server.listen(5186, '127.0.0.1');
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { void service.close().then(() => { rmSync(root, { recursive: true, force: true }); process.exit(0); }); });
