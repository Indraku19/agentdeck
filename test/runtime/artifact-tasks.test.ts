import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, realpathSync, rmSync, writeFileSync, symlinkSync, linkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { WorkspaceStore } from '../../src/server/store.ts';
import { WorkspaceRuntime } from '../../src/runtime/runtime.ts';
import { artifactWorkspace, inspectArtifacts } from '../../src/runtime/artifacts.ts';
import { ACTION_FILE } from '../../src/runtime/agent-protocol.ts';
import type { RuntimeAdapter, StartTurnInput } from '../../src/runtime/providers/agy-adapter.ts';
import type { WorkspaceCommand } from '../../shared/types/commands.ts';
import type { WorkflowMode } from '../../shared/types/workspace.ts';

async function until(check: () => boolean, details?: () => unknown) {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) { if (check()) return; await new Promise(r => setTimeout(r, 10)); }
  assert.fail('Artifact workflow did not reach the expected state: ' + JSON.stringify(details?.()));
}
function setup(mode: WorkflowMode) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'agentdeck-artifacts-')));
  const store = new WorkspaceStore(root);
  const command = (action: WorkspaceCommand) => store.command({ id: randomUUID(), baseVersion: store.snapshot().version, action });
  const state = store.snapshot().state;
  for (const a of state.accounts) command({ type: 'account.auth.set', accountId: a.id, authState: 'user-confirmed' });
  command({ type: 'project.create', name: 'Business', description: 'Business artifacts', workflowMode: mode, repositories: [] });
  const author = state.agents.find(a => a.role === 'developer')!;
  const reviewer = state.agents.find(a => a.role === 'reviewer')!;
  const res = command({ type: 'task.create', kind: 'artifact', project: 'business', title: 'Write launch copy', repo: 'artifacts', account: author.accountId, agentId: author.id, reviewerAgentId: reviewer.id });
  const taskId = res.state.tasks.at(-1)!.id;
  const turns: StartTurnInput[] = [];
  const adapter: RuntimeAdapter = {
    mode: 'agy-print', capabilities: () => ({ agyAvailable: true, agyVersion: 'test', acpSupported: false, printSupported: true, cmuxAvailable: false, cmuxSocketReachable: false }),
    startTurn(input) { turns.push(input); return { stop: () => input.onEvent({ type: 'exit', code: null, signal: 'SIGTERM' }) }; },
  };
  const runtime = new WorkspaceRuntime({ store, adapter });
  const task = () => store.snapshot().state.tasks.find(t => t.id === taskId)!;
  const finish = (turn: StartTurnInput, action: string) => {
    writeFileSync(join(turn.cwd, ACTION_FILE), JSON.stringify({ action, generation: task().automation!.generation, summary: 'Inspected the actual output against acceptance criteria.' }));
    turn.onEvent({ type: 'exit', code: 0, signal: null });
  };
  return { root, store, runtime, command, taskId, task, turns, author, reviewer, finish, async close() { await runtime.close(); store.close(); rmSync(root, { recursive: true, force: true }); } };
}

for (const mode of ['Manual workflow', 'Plan & approve', 'Automatic'] as const) test(`artifact acceptance requires independent exact-version review in ${mode}`, async () => {
  const t = setup(mode);
  try {
    t.command({ type: 'instruction.queue', taskId: t.taskId, text: 'Produce launch-copy.md with the agreed copy.' });
    t.runtime.dispatch({ taskId: t.taskId });
    const authorTurn = t.turns[0];
    assert.equal(authorTurn.cwd, artifactWorkspace(t.root, t.taskId));
    assert.equal(t.task().worktree, undefined);
    writeFileSync(join(authorTurn.cwd, 'launch-copy.md'), '# Launch\nA real local deliverable.\n');
    t.finish(authorTurn, 'review');
    await until(() => t.task().automation?.phase === 'reviewing');
    assert.equal(t.task().artifacts!.length, 1);
    assert.equal(t.task().artifacts![0].version, 1);
    assert.equal(t.task().artifacts![0].review, undefined);
    assert.throws(() => t.command({ type: 'task.update', taskId: t.taskId, patch: { acceptance: ['Changed after submission'] } }), /replacement instructions|reopen/);
    assert.throws(() => t.command({ type: 'task.move', taskId: t.taskId, status: 'Done' }), /independent review|Stop the running/);
    if (mode !== 'Automatic') {
      assert.equal(t.turns.length, 1, 'review dispatch stays explicit outside Automatic');
      t.runtime.dispatch({ taskId: t.taskId });
    } else await until(() => t.turns.length === 2);
    const reviewTurn = t.turns[1];
    assert.equal(t.task().agentId, t.reviewer.id);
    t.finish(reviewTurn, 'approve');
    await until(() => t.task().status === 'Done', () => t.task().automation);
    const artifact = t.task().artifacts![0];
    assert.equal(artifact.review?.reviewerAgentId, t.reviewer.id);
    assert.notEqual(artifact.authorAgentId, artifact.review?.reviewerAgentId);
    assert.equal(artifact.review?.digest, artifact.digest);
    assert.equal(t.task().automation?.integratedCommit, undefined);
    assert.equal(t.store.taskChecks(t.taskId).filter(c => c.status === 'passed').length, 2);
    writeFileSync(join(authorTurn.cwd, 'launch-copy.md'), 'Later edits do not change an exported version.');
    assert.equal(t.store.artifactFile(t.taskId, artifact.id, 0).data.toString(), '# Launch\nA real local deliverable.\n');
  } finally { await t.close(); }
});

test('PM can plan repository-free artifact work and complete it through the automatic scheduler', async () => {
  const t = setup('Automatic');
  try {
    t.command({ type: 'task.delete', taskId: t.taskId });
    await t.runtime.delegateViaPmInRoom('business', 'Prepare a launch brief.', true);
    const pm = t.turns[0];
    pm.onEvent({ type: 'assistant', text: '```agentdeck\n' + JSON.stringify({ tasks: [{ kind: 'artifact', key: 'brief', title: 'Launch brief', agent: t.author.handle, description: 'Write launch.md with the launch brief.', acceptance: ['A complete launch brief exists.'], dependsOn: [] }] }) + '\n```' });
    pm.onEvent({ type: 'exit', code: 0, signal: null });
    await until(() => t.turns.length === 2);
    const planned = () => t.store.snapshot().state.tasks.find(task => task.project === 'business')!;
    assert.equal(planned().kind, 'artifact');
    assert.equal(planned().worktree, undefined);
    writeFileSync(join(t.turns[1].cwd, 'launch.md'), '# Launch\nA complete synthetic brief.');
    const finish = (turn: StartTurnInput, action: string) => {
      writeFileSync(join(turn.cwd, ACTION_FILE), JSON.stringify({ action, generation: planned().automation!.generation, summary: 'Verified the launch brief.' }));
      turn.onEvent({ type: 'exit', code: 0, signal: null });
    };
    finish(t.turns[1], 'review');
    await until(() => t.turns.length === 3);
    finish(t.turns[2], 'approve');
    await until(() => planned().status === 'Done', () => planned().automation);
    assert.ok(planned().artifacts![0].review);
  } finally { await t.close(); }
});

test('artifact review refuses changed files and never accepts an empty submission', async () => {
  const t = setup('Manual workflow');
  try {
    assert.throws(() => t.command({ type: 'artifact.submit', taskId: t.taskId }), /real output files/);
    const cwd = artifactWorkspace(t.root, t.taskId);
    writeFileSync(join(cwd, 'brief.md'), 'First version');
    t.command({ type: 'artifact.submit', taskId: t.taskId });
    t.runtime.onWorkspaceChanged();
    await until(() => t.task().automation?.phase === 'reviewing');
    t.runtime.dispatch({ taskId: t.taskId });
    writeFileSync(join(cwd, 'brief.md'), 'Changed by reviewer');
    t.finish(t.turns[0], 'approve');
    await until(() => t.task().automation?.phase === 'blocked');
    assert.equal(t.task().artifacts![0].review, undefined);
    assert.notEqual(t.task().status, 'Done');
  } finally { await t.close(); }
});

test('artifact collection rejects symlinks and hard links and preserves immutable download hashes', async () => {
  const t = setup('Manual workflow');
  try {
    const cwd = artifactWorkspace(t.root, t.taskId), outside = join(t.root, 'outside.md');
    writeFileSync(outside, 'Unrelated synthetic file');
    symlinkSync(outside, join(cwd, 'link.md'));
    assert.throws(() => inspectArtifacts(t.root, t.taskId), /symlink/);
    rmSync(join(cwd, 'link.md'));
    linkSync(outside, join(cwd, 'hard.md'));
    assert.throws(() => inspectArtifacts(t.root, t.taskId), /regular files/);
    rmSync(join(cwd, 'hard.md'));
    writeFileSync(join(cwd, 'safe.md'), 'Safe output');
    t.command({ type: 'artifact.submit', taskId: t.taskId });
    const artifact = t.task().artifacts![0];
    writeFileSync(join(t.root, 'artifacts', artifact.id, '0'), 'Tampered snapshot');
    assert.throws(() => t.store.artifactFile(t.taskId, artifact.id, 0), /changed/);
  } finally { await t.close(); }
});

test('artifact submission replay and restart preserve the version and immutable files', async () => {
  const t = setup('Manual workflow');
  try {
    writeFileSync(join(artifactWorkspace(t.root, t.taskId), 'brief.md'), 'Persisted output');
    const request = { id: randomUUID(), baseVersion: t.store.snapshot().version, action: { type: 'artifact.submit', taskId: t.taskId } };
    t.store.command(request);
    const artifact = t.task().artifacts![0];
    assert.equal(t.store.command(request).duplicate, true);
    assert.equal(t.task().artifacts!.length, 1);
    const reopened = new WorkspaceStore(t.root);
    try {
      assert.deepEqual(reopened.snapshot().state.tasks.find(task => task.id === t.taskId)!.artifacts, [artifact]);
      assert.equal(reopened.artifactFile(t.taskId, artifact.id, 0).data.toString(), 'Persisted output');
    } finally { reopened.close(); }
  } finally { await t.close(); }
});
