import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WorkspaceStore } from '../../src/server/store.ts';
import { previewSkill } from '../../src/server/skills.ts';
import type { WorkspaceCommand } from '../../shared/types/commands.ts';

test('skill library and assignments persist, preserve roles, reject missing packages and survive workspace reset', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'agentdeck-skill-store-')));
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'agentdeck-skill-package-')));
  let store = new WorkspaceStore(root);
  const command = (action: WorkspaceCommand) => store.command({ id: randomUUID(), baseVersion: store.snapshot().version, action });
  try {
    writeFileSync(join(folder, 'SKILL.md'), '---\nname: copy-review\ndescription: Use to review a draft.\n---\nReview only supplied facts.');
    const skill = await previewSkill({ kind: 'local', path: folder });
    command({ type: 'skill.import', skill });
    assert.throws(() => command({ type: 'skill.import', skill }), /already/);
    command({ type: 'agent.update', agentId: 'backend', skillIds: [skill.id, 'builtin-copywriting'] });
    assert.equal(store.snapshot().state.agents.find(a => a.id === 'backend')!.role, 'developer');
    assert.throws(() => command({ type: 'skill.delete', skillId: skill.id }), /Remove this skill/);
    const version = store.snapshot().version;
    assert.throws(() => command({ type: 'agent.update', agentId: 'backend', name: 'Should not save', skillIds: ['missing-skill'] }), /library/);
    assert.equal(store.snapshot().version, version);
    store.close(); store = new WorkspaceStore(root);
    assert.equal(store.snapshot().state.skills?.[0].version, skill.version);
    assert.deepEqual(store.snapshot().state.agents.find(a => a.id === 'backend')!.skillIds, [skill.id, 'builtin-copywriting']);
    command({ type: 'workspace.reset' });
    assert.equal(store.snapshot().state.skills?.[0].id, skill.id);
    assert.deepEqual(store.snapshot().state.agents.find(a => a.id === 'backend')!.skillIds, [skill.id, 'builtin-copywriting']);
    command({ type: 'agent.update', agentId: 'backend', skillIds: [] });
    command({ type: 'skill.delete', skillId: skill.id });
    assert.equal(store.snapshot().state.skills!.length, 0);
    assert.throws(() => command({ type: 'agent.create', name: 'Missing', handle: 'missing', accountId: 'work', role: 'developer', skillIds: [skill.id] }), /library/);
    command({ type: 'agent.create', name: 'Writer', handle: 'writer', accountId: 'work', role: 'developer', skillIds: ['builtin-copywriting'], systemPrompt: 'a'.repeat(3000) });
    assert.equal(store.snapshot().state.agents.at(-1)!.systemPrompt.length, 3000);
  } finally { store.close(); rmSync(root, { recursive: true, force: true }); rmSync(folder, { recursive: true, force: true }); }
});

test('skill preview uses the authenticated local API and never saves a package before confirmation', async () => {
  const { createWorkspaceService } = await import('../../src/server/http.ts');
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'agentdeck-skill-http-')));
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'agentdeck-skill-http-package-')));
  const service = createWorkspaceService({ root, allowedRepoRoots: [folder] });
  try {
    writeFileSync(join(folder, 'SKILL.md'), '---\nname: http-skill\ndescription: Use when drafting a note.\n---\nCheck the facts.');
    await new Promise<void>(resolve => service.server.listen(0, '127.0.0.1', resolve));
    const address = service.server.address() as import('node:net').AddressInfo;
    const origin = `http://127.0.0.1:${address.port}`;
    const request = (path: string, body: unknown, cookie = '', requestOrigin = origin) => fetch(origin + path, { method: 'POST', headers: { Origin: requestOrigin, Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const source = { kind: 'local', path: folder };
    assert.equal((await request('/api/skills/preview', source)).status, 401);
    const login = await request('/api/session', {});
    const cookie = login.headers.get('set-cookie')!.split(';')[0];
    assert.equal((await request('/api/skills/preview', source, cookie, 'https://example.invalid')).status, 403);
    const before = service.store.snapshot();
    const preview = await request('/api/skills/preview', source, cookie);
    assert.equal(preview.status, 200);
    const skill = await preview.json();
    assert.equal(service.store.snapshot().version, before.version);
    assert.equal(service.store.snapshot().state.skills?.length ?? 0, 0);
    const saved = await request('/api/commands', { id: randomUUID(), baseVersion: before.version, action: { type: 'skill.import', skill } }, cookie);
    assert.equal(saved.status, 200);
    assert.equal(service.store.snapshot().state.skills?.[0].id, skill.id);
    assert.equal((await request('/api/skills/preview', { kind: 'local', path: root }, cookie)).status, 400);
    assert.equal((await request('/api/skills/preview', { kind: 'github', url: 'http://127.0.0.1/private' }, cookie)).status, 400);
  } finally { await service.close(); rmSync(root, { recursive: true, force: true }); rmSync(folder, { recursive: true, force: true }); }
});
