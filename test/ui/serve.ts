// Synthetic browser workspace: no live provider adapter or user data.
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createWorkspaceService } from '../../src/server/http.ts';
const root = realpathSync(mkdtempSync(join(tmpdir(), 'agentdeck-browser-')));
const service = createWorkspaceService({ root, assets: resolve('dist/web'), runtimeAdapter: {
  mode: 'agy-print',
  capabilities: () => ({ agyAvailable: false, agyVersion: null, acpSupported: false, printSupported: false, cmuxAvailable: false, cmuxSocketReachable: false }),
  startTurn() { throw new Error('Live provider execution is disabled in browser fixtures.'); },
} });
service.server.listen(5186, '127.0.0.1');
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { void service.close().then(() => { rmSync(root, { recursive: true, force: true }); process.exit(0); }); });
