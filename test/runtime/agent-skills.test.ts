import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { previewSkill } from '../../src/server/skills.ts';
import { readAssignedSkill, skillCatalog, stageSkills } from '../../src/runtime/skills.ts';
import { HttpApiAdapter } from '../../src/runtime/providers/http-api-adapter.ts';
import { CodexExecAdapter } from '../../src/runtime/providers/codex-adapter.ts';
import { ClaudePrintAdapter } from '../../src/runtime/providers/claude-adapter.ts';
import { AgyPrintAdapter } from '../../src/runtime/providers/agy-adapter.ts';
import type { RuntimeAdapter, StartTurnInput, TurnEvent } from '../../src/runtime/providers/agy-adapter.ts';
import type { AgentSkill } from '../../shared/types/skills.ts';

const temp = () => realpathSync(mkdtempSync(join(tmpdir(), 'agentdeck-skill-runtime-')));
async function sampleSkill(folder: string) {
  writeFileSync(join(folder, 'SKILL.md'), '---\nname: sample-skill\ndescription: Use when writing a launch message.\n---\nONLY_LOADED_ON_DEMAND: Check the supplied facts.');
  writeFileSync(join(folder, 'support.md'), 'Supporting material.');
  return previewSkill({ kind: 'local', path: folder });
}
async function run(adapter: RuntimeAdapter, root: string, skill: AgentSkill, provider: StartTurnInput['provider'], extra: Partial<StartTurnInput> = {}) {
  const events: TurnEvent[] = [];
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Synthetic skill run timed out')), 5000);
    adapter.startTurn({ runId: 'synthetic-run', dispatchId: 'synthetic-dispatch', taskId: 'synthetic-task', accountId: 'synthetic', profileId: 'synthetic', provider, cwd: root, prompt: 'Write a launch message.', skills: [skill], workflowMode: 'plan', ...extra, onEvent: event => { events.push(event); if (event.type === 'exit') { clearTimeout(timer); resolve(); } } });
  });
  return events;
}

test('skill catalogs disclose metadata only, resource reads are scoped, and changed snapshots fail visibly', async () => {
  const root = temp(), folder = temp();
  try {
    const skill = await sampleSkill(folder);
    assert.doesNotMatch(skillCatalog([skill]), /ONLY_LOADED_ON_DEMAND/);
    assert.match(readAssignedSkill([skill], { skill_id: skill.id }), /ONLY_LOADED_ON_DEMAND/);
    assert.throws(() => readAssignedSkill([skill], { skill_id: 'unassigned' }), /assigned/);
    assert.throws(() => readAssignedSkill([skill], { skill_id: skill.id, path: '../outside' }), /assigned/);
    const staged = stageSkills(root, [skill]);
    const entry = join(staged.directory!, skill.id, 'SKILL.md');
    assert.equal(statSync(entry).mode & 0o777, 0o400);
    assert.equal(readFileSync(entry, 'utf8'), skill.files[0].content);
    chmodSync(entry, 0o600); writeFileSync(entry, 'tampered');
    assert.throws(() => stageSkills(root, [skill]), /snapshot changed/);
  } finally { rmSync(root, { recursive: true, force: true }); rmSync(folder, { recursive: true, force: true }); }
});

for (const provider of ['openai-compat', 'anthropic-compat'] as const) test(`${provider} reads assigned skills on demand in plan mode without coding or business tools`, async () => {
  const root = temp(), folder = temp();
  try {
    const skill = await sampleSkill(folder);
    const requests: Record<string, unknown>[] = [];
    const fetchFn = (async (_url: unknown, options: RequestInit) => {
      const body = JSON.parse(options.body as string); requests.push(body);
      assert.deepEqual(body.tools.map((tool: { name?: string; function?: { name: string } }) => tool.name ?? tool.function?.name), ['read_skill']);
      if (requests.length === 1) {
        assert.doesNotMatch(JSON.stringify(body.messages), /ONLY_LOADED_ON_DEMAND/);
        return provider === 'openai-compat'
          ? Response.json({ choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id: 'skill-read', type: 'function', function: { name: 'read_skill', arguments: JSON.stringify({ skill_id: skill.id }) } }] }, finish_reason: 'tool_calls' }] })
          : Response.json({ content: [{ type: 'tool_use', id: 'skill-read', name: 'read_skill', input: { skill_id: skill.id } }], stop_reason: 'tool_use' });
      }
      assert.match(JSON.stringify(body.messages), /ONLY_LOADED_ON_DEMAND/);
      return provider === 'openai-compat' ? Response.json({ choices: [{ message: { role: 'assistant', content: 'Checked the facts.' }, finish_reason: 'stop' }] }) : Response.json({ content: [{ type: 'text', text: 'Checked the facts.' }], stop_reason: 'end_turn' });
    }) as typeof fetch;
    const events = await run(new HttpApiAdapter({ dataRoot: root, fetchFn }), root, skill, provider, { baseUrl: 'http://127.0.0.1:12345', model: 'synthetic-model' });
    assert.equal(requests.length, 2);
    assert.ok(events.some(event => event.type === 'exit' && event.code === 0), JSON.stringify(events));
  } finally { rmSync(root, { recursive: true, force: true }); rmSync(folder, { recursive: true, force: true }); }
});

test('CLI adapters pass selected skill snapshots as on-demand references on new and resumed turns', async () => {
  const root = temp(), folder = temp(), cwd = temp();
  try {
    const skill = await sampleSkill(folder);
    for (const provider of ['codex', 'claude', 'antigravity'] as const) {
      const capture = join(root, `${provider}-capture.json`), binary = join(root, `${provider}-stub`);
      const result = provider === 'codex' ? { type: 'item.completed', item: { type: 'agent_message', text: 'Synthetic reply.' } } : provider === 'claude' ? { type: 'result', subtype: 'success', result: 'Synthetic reply.', session_id: 'synthetic' } : { type: 'result', subtype: 'success', result: 'Synthetic reply.' };
      writeFileSync(binary, `#!${process.execPath}\nconst fs=require('node:fs');let input='';process.stdin.on('data',chunk=>input+=chunk);process.stdin.on('end',()=>{fs.writeFileSync(${JSON.stringify(capture)},JSON.stringify({args:process.argv.slice(2),input}));process.stdout.write(JSON.stringify(${JSON.stringify(result)})+'\\n');});\n`, { mode: 0o700 });
      const adapter = provider === 'codex' ? new CodexExecAdapter({ dataRoot: root, codexPath: binary }) : provider === 'claude' ? new ClaudePrintAdapter({ dataRoot: root, claudePath: binary }) : new AgyPrintAdapter({ dataRoot: root, agyPath: binary });
      for (const conversationId of [undefined, 'resumed-synthetic']) {
        const events = await run(adapter, cwd, skill, provider, { conversationId });
        assert.ok(events.some(event => event.type === 'exit' && event.code === 0), JSON.stringify(events));
        const payload = JSON.parse(readFileSync(capture, 'utf8'));
        assert.match(payload.input, /Assigned skills/);
        assert.doesNotMatch(payload.input, /ONLY_LOADED_ON_DEMAND/);
        assert.match(payload.input, /skill-snapshots/);
        assert.equal(payload.args.some((arg: string) => arg.includes('dangerously')), false);
      }
    }
  } finally { for (const path of [root, folder, cwd]) rmSync(path, { recursive: true, force: true }); }
});

test('task dispatch and discussion routing carry only the assigned agent skill packages', async () => {
  const { createWorkspaceService } = await import('../../src/server/http.ts');
  const { randomUUID } = await import('node:crypto');
  const root = temp();
  const received: StartTurnInput[] = [];
  const adapter: RuntimeAdapter = {
    mode: 'agy-print',
    capabilities: () => ({ agyAvailable: true, agyVersion: 'synthetic', acpSupported: true, printSupported: true, cmuxAvailable: false, cmuxSocketReachable: false }),
    startTurn(input) { received.push(input); const timer = setTimeout(() => { input.onEvent({ type: 'assistant', text: 'Synthetic response.' }); input.onEvent({ type: 'exit', code: 0, signal: null }); }, 10); return { stop: () => clearTimeout(timer) }; },
  };
  const service = createWorkspaceService({ root, runtimeAdapter: adapter });
  const command = (action: import('../../shared/types/commands.ts').WorkspaceCommand) => service.store.command({ id: randomUUID(), baseVersion: service.store.snapshot().version, action });
  async function waitFor(predicate: () => boolean) { const deadline = Date.now() + 3000; while (!predicate()) { if (Date.now() > deadline) throw new Error('Synthetic dispatch did not arrive.'); await new Promise(resolve => setTimeout(resolve, 15)); } }
  try {
    command({ type: 'account.auth.set', accountId: 'work', authState: 'user-confirmed' });
    command({ type: 'agent.update', agentId: 'backend', skillIds: ['builtin-copywriting'] });
    command({ type: 'agent.update', agentId: 'frontend', skillIds: ['builtin-ux-writing'] });
    service.runtime.postRoomMessage('commerce', '@backend Draft a launch message.');
    await waitFor(() => received.length > 0);
    assert.deepEqual(received[0].skills?.map(skill => skill.id), ['builtin-copywriting']);
    await waitFor(() => service.runtime.status().activeRoomTurns.every(turn => turn.state !== 'running'));
    const snapshot = command({ type: 'task.create', project: 'commerce', title: 'Draft copy', kind: 'artifact', repo: 'artifacts', roomId: 'general-commerce', account: 'work', agentId: 'frontend', reviewerAgentId: 'reviewer' });
    const task = snapshot.state.tasks.at(-1)!;
    command({ type: 'instruction.queue', taskId: task.id, text: 'Draft interface labels.' });
    service.runtime.dispatch({ taskId: task.id });
    await waitFor(() => received.length > 1);
    assert.deepEqual(received[1].skills?.map(skill => skill.id), ['builtin-ux-writing']);
  } finally { await service.close(); rmSync(root, { recursive: true, force: true }); }
});
