import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WorkspaceCommand } from '../../shared/types/commands.ts';
import { ACTION_FILE } from '../../src/runtime/agent-protocol.ts';
import type { RuntimeAdapter, StartTurnInput, TurnEvent } from '../../src/runtime/providers/agy-adapter.ts';
import { HttpApiAdapter } from '../../src/runtime/providers/http-api-adapter.ts';
import { WorkspaceRuntime } from '../../src/runtime/runtime.ts';
import { WorkspaceStore } from '../../src/server/store.ts';

class SyntheticAdapter implements RuntimeAdapter {
  readonly mode = 'agy-print' as const;
  readonly turns: Array<{ input: StartTurnInput; finish: (text?: string, code?: number) => void }> = [];

  capabilities() {
    return {
      agyAvailable: true,
      agyVersion: 'synthetic',
      acpSupported: true,
      printSupported: true,
      cmuxAvailable: false,
      cmuxSocketReachable: false,
    };
  }

  startTurn(input: StartTurnInput) {
    let ended = false;
    const turn = {
      input,
      finish: (text = '', code = 0) => {
        if (ended) return;
        ended = true;
        if (text) input.onEvent({ type: 'assistant', text });
        input.onEvent({ type: 'exit', code, signal: null });
      },
    };
    this.turns.push(turn);
    return { stop: () => turn.finish('', 1) };
  }
}

const envelope = (value: unknown) => 'Plan\n```agentdeck\n' + JSON.stringify(value) + '\n```';

async function until(check: () => boolean, label: string, timeoutMs = 6000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.fail(`Timed out waiting for: ${label}`);
}

function makeProjectFixture(workflowMode: 'Manual workflow' | 'Plan & approve' | 'Automatic' = 'Plan & approve') {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'agentdeck-lg-')));
  const repo = join(root, 'repo');
  mkdirSync(repo);
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git('init', '-b', 'main');
  writeFileSync(join(repo, 'package.json'), '{"type":"module","scripts":{"test":"node --test"}}');
  git('add', '.');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', 'init');

  const dataRoot = join(root, 'data');
  const store = new WorkspaceStore(dataRoot);
  const command = (action: WorkspaceCommand) =>
    store.command({ id: randomUUID(), baseVersion: store.snapshot().version, action });
  command({ type: 'account.auth.set', accountId: 'personal', authState: 'user-confirmed' });
  command({ type: 'account.auth.set', accountId: 'work', authState: 'user-confirmed' });
  const created = command({
    type: 'project.create',
    id: 'lg-proj',
    name: 'LangGraph Project',
    description: 'Synthetic LangGraph workflow test',
    workflowMode,
    repositories: [{ name: 'app', path: repo, checkCommand: 'npm test' }],
  });
  const adapter = new SyntheticAdapter();
  const runtime = new WorkspaceRuntime({ store, adapter });
  return {
    root,
    dataRoot,
    repo,
    git,
    store,
    adapter,
    runtime,
    project: created.state.projects.find((p) => p.id === 'lg-proj')!,
    command,
    decision(turn: SyntheticAdapter['turns'][number], action: string, summary = 'Verified work') {
      const generation = Number(/"generation":(\d+)/.exec(turn.input.prompt)?.[1]);
      writeFileSync(join(turn.input.cwd, ACTION_FILE), JSON.stringify({ action, generation, summary }));
      turn.finish(summary);
    },
    async close() {
      await runtime.close();
      store.close();
      rmSync(root, { recursive: true, force: true });
    },
  };
}

test('Plan & approve waits for explicit plan approval, keeps dispatch explicit, and enforces independent review and checks before Done', async () => {
  const f = makeProjectFixture('Plan & approve');
  try {
    await f.runtime.delegateViaPmInRoom('lg-proj', 'Implement feature A', true);
    assert.equal(f.adapter.turns.length, 1);
    const spec = {
      key: 'a',
      title: 'Implement greeting',
      agent: 'backend',
      repo: 'app',
      description: 'Write greet.js and greet.test.js and verify tests.',
      acceptance: ['greeting test passes'],
      dependsOn: [],
    };
    f.adapter.turns[0].finish(envelope({ tasks: [spec] }));
    await new Promise((r) => setTimeout(r, 80));

    // Plan & approve must NOT auto-create tasks before explicit human approval.
    assert.equal(f.store.snapshot().state.tasks.filter((t) => t.project === 'lg-proj').length, 0);
    const pmMsg = f.store.roomMessages('lg-proj').find((m) => m.senderHandle === 'pm' && m.delivery === 'completed')!;
    assert.ok(pmMsg);

    const approved = await f.runtime.createTasksFromRoomMessage('lg-proj', pmMsg.id);
    assert.equal(approved.createdTasks.length, 1);
    const task = approved.createdTasks[0];
    assert.equal(task.automation?.engine, 'langgraph');
    assert.equal(task.automation?.definitionVersion, 1);
    assert.equal(task.automation?.manualReview, true);
    // Explicit dispatch remains required after approval.
    assert.equal(f.adapter.turns.length, 1);

    f.command({ type: 'task.worktree.create', taskId: task.id });
    f.command({ type: 'instruction.queue', taskId: task.id, text: 'Implement greeting module.' });
    f.runtime.dispatch({ taskId: task.id });
    await until(() => f.adapter.turns.length === 2, 'developer dispatched');
    const devTurn = f.adapter.turns[1];
    writeFileSync(join(devTurn.input.cwd, 'greet.js'), 'export const greet = () => "hi";\n');
    writeFileSync(
      join(devTurn.input.cwd, 'greet.test.js'),
      'import { test } from "node:test"; import assert from "node:assert/strict"; import { greet } from "./greet.js"; test("greet", () => assert.equal(greet(), "hi"));\n',
    );
    f.decision(devTurn, 'review');

    await until(() => f.store.snapshot().state.tasks.find((t) => t.id === task.id)?.automation?.phase === 'reviewing', 'handed to reviewer');
    // Still explicit in Plan & approve until dispatched.
    assert.equal(f.adapter.turns.length, 2);

    f.runtime.dispatch({ taskId: task.id });
    await until(() => f.adapter.turns.length === 3, 'reviewer dispatched');
    f.decision(f.adapter.turns[2], 'approve');

    await until(() => f.store.snapshot().state.tasks.find((t) => t.id === task.id)?.status === 'Done', 'checked and integrated into Done');
    const doneTask = f.store.snapshot().state.tasks.find((t) => t.id === task.id)!;
    assert.equal(doneTask.automation?.phase, 'approved');
    assert.ok(doneTask.automation?.integratedCommit);
  } finally {
    await f.close();
  }
});

test('persisted room turns resume across restart, running events become attention, and incompatible definitionVersion blocks safely', async () => {
  const f = makeProjectFixture('Automatic');
  try {
    // 1. Queue a room turn while the single concurrency slot is busy on a task, then restart before it runs.
    f.command({ type: 'preferences.update', maxConcurrency: 1 });
    const blockerTask = f.command({
      type: 'task.create',
      project: 'lg-proj',
      title: 'Hold slot',
      repo: 'app',
      account: 'personal',
    }).state.tasks.at(-1)!;
    f.command({ type: 'instruction.queue', taskId: blockerTask.id, text: 'Hold slot' });
    f.runtime.dispatch({ taskId: blockerTask.id });
    assert.equal(f.adapter.turns.length, 1);

    const posted = await f.runtime.postRoomMessage('lg-proj', '@backend queued across restart', false);
    assert.equal(posted.queuedAgents.length, 1);
    assert.equal(f.store.queuedRoomTurns().length, 1);

    // 2. Also insert a running workflow_event and an incompatible definitionVersion event + task.
    const attentionTask = f.command({
      type: 'task.create',
      project: 'lg-proj',
      title: 'Interrupted task',
      repo: 'app',
      account: 'work',
      agentId: 'backend',
    }).state.tasks.at(-1)!;
    f.store.updateAutomation(
      attentionTask.id,
      {
        engine: 'langgraph',
        definitionVersion: 1,
        developerAgentId: 'backend',
        reviewerAgentId: 'reviewer',
        generation: 1,
        round: 0,
        phase: 'implementing',
      },
      'Running automation',
    );
    f.store.enqueueWorkflowEvent({
      id: 'running-ev-1',
      projectId: 'lg-proj',
      scopeId: `task:${attentionTask.id}`,
      taskId: attentionTask.id,
      generation: 1,
      definitionVersion: 1,
      kind: 'completed',
      payload: {},
    });
    f.store.setWorkflowEvent('running-ev-1', 'running');

    const incompatTask = f.command({
      type: 'task.create',
      project: 'lg-proj',
      title: 'Future definition',
      repo: 'app',
      account: 'work',
      agentId: 'frontend',
    }).state.tasks.at(-1)!;
    f.store.updateAutomation(
      incompatTask.id,
      {
        engine: 'langgraph',
        definitionVersion: 99,
        developerAgentId: 'frontend',
        reviewerAgentId: 'reviewer',
        generation: 1,
        round: 0,
        phase: 'implementing',
      },
      'Future workflow version',
    );
    f.command({ type: 'task.worktree.create', taskId: incompatTask.id });
    f.command({ type: 'instruction.queue', taskId: incompatTask.id, text: 'Cannot run incompatible definition' });
    f.store.enqueueWorkflowEvent({
      id: 'incompat-ev-99',
      projectId: 'lg-proj',
      scopeId: `task:${incompatTask.id}`,
      taskId: incompatTask.id,
      generation: 1,
      definitionVersion: 99,
      kind: 'completed',
      payload: {},
    });

    // Restart service cleanly by closing runtime/store and reopening on same dataRoot.
    await f.runtime.close();
    f.store.close();

    const store2 = new WorkspaceStore(f.dataRoot);
    const adapter2 = new SyntheticAdapter();
    const runtime2 = new WorkspaceRuntime({ store: store2, adapter: adapter2 });
    try {
      // Running event became attention on reopen and resume() marks its task blocked without replaying.
      const evAfter = store2.workflowEvent('running-ev-1')!;
      assert.equal(evAfter.state, 'attention');
      await until(
        () => store2.snapshot().state.tasks.find((t) => t.id === attentionTask.id)?.automation?.phase === 'blocked',
        'resume marks attention task blocked',
      );
      const blockedTask = store2.snapshot().state.tasks.find((t) => t.id === attentionTask.id)!;
      assert.equal(blockedTask.automation?.phase, 'blocked');
      assert.ok(blockedTask.blocked);

      // Queued room turn survived restart and dispatches now that the slot is free!
      await until(() => adapter2.turns.length === 1, 'queued room turn resumed after restart');
      assert.match(adapter2.turns[0].input.prompt, /queued across restart/);
      assert.equal(adapter2.turns[0].input.taskId.startsWith('room:'), true);
      adapter2.turns[0].finish('Resumed reply');

      // Incompatible definitionVersion event is marked attention without resetting workspace data, and dispatch refuses it.
      await until(() => store2.workflowEvent('incompat-ev-99')?.state === 'attention', 'incompatible workflow event marked attention');
      assert.match(store2.workflowEvent('incompat-ev-99')?.detail ?? '', /incompatible/i);
      assert.throws(() => runtime2.dispatch({ taskId: incompatTask.id }), /definition/);
    } finally {
      await runtime2.close();
      store2.close();
    }
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test('legacy automation transfers to langgraph on matching generation and failed integration records failed operation', async () => {
  const f = makeProjectFixture('Automatic');
  try {
    const task = f.command({
      type: 'task.create',
      project: 'lg-proj',
      title: 'Legacy automation',
      repo: 'app',
      account: 'work',
      agentId: 'backend',
    }).state.tasks.at(-1)!;
    // Seed legacy automation without `engine` or `definitionVersion`.
    f.store.updateAutomation(
      task.id,
      {
        developerAgentId: 'backend',
        reviewerAgentId: 'reviewer',
        generation: 1,
        round: 0,
        phase: 'implementing',
      },
      'Legacy task',
    );
    f.command({ type: 'task.worktree.create', taskId: task.id });
    f.command({ type: 'instruction.queue', taskId: task.id, text: 'Build module' });
    f.runtime.dispatch({ taskId: task.id });
    await until(() => f.adapter.turns.length === 1, 'developer dispatched');
    const devTurn = f.adapter.turns[0];
    writeFileSync(join(devTurn.input.cwd, 'mod.js'), 'export const ok = true;\n');
    writeFileSync(
      join(devTurn.input.cwd, 'mod.test.js'),
      'import { test } from "node:test"; import assert from "node:assert/strict"; import { ok } from "./mod.js"; test("ok", () => assert.equal(ok, true));\n',
    );

    // Stale generation cannot transfer or bind.
    assert.equal(f.store.bindWorkflow(task.id, 99), false);
    assert.equal(f.store.snapshot().state.tasks.find((t) => t.id === task.id)?.automation?.engine, undefined);

    f.decision(devTurn, 'review');
    await until(() => f.adapter.turns.length === 2, 'reviewer dispatched after ownership transfer');
    const transferred = f.store.snapshot().state.tasks.find((t) => t.id === task.id)!;
    assert.equal(transferred.automation?.engine, 'langgraph');
    assert.equal(transferred.automation?.definitionVersion, 1);

    // Dirty the linked repo so Git integration fails; operation must be marked failed and never replayed.
    writeFileSync(join(f.repo, 'untracked-local.txt'), 'dirty repo');
    f.decision(f.adapter.turns[1], 'approve');

    await until(() => f.store.snapshot().state.tasks.find((t) => t.id === task.id)?.automation?.phase === 'blocked', 'dirty repo blocks integration');
    const ops = f.store.operations(task.id).filter((op) => op.kind === 'integration');
    assert.equal(ops.length, 1);
    assert.equal(ops[0].state, 'failed');
    assert.throws(
      () => f.store.beginOperation({ id: ops[0].id, kind: 'integration', subjectId: task.id }),
      /execution evidence/,
    );
  } finally {
    await f.close();
  }
});

test('LangChain HttpApiAdapter enforces MAX_TOOL_ROUNDS cleanly and aborts in-flight turns on stop()', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'agentdeck-lc-http-')));
  let toolCallsCount = 0;
  const holdResolvers: Array<() => void> = [];
  let holdMode = false;

  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    if (holdMode) {
      await new Promise<void>((resolve) => {
        holdResolvers.push(resolve);
        req.on('close', resolve);
      });
      return;
    }
    toolCallsCount += 1;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        model: 'gpt-4o-mini',
        choices: [
          {
            message: {
              role: 'assistant',
              content: '',
              tool_calls: [
                {
                  id: `call_${toolCallsCount}`,
                  type: 'function',
                  function: { name: 'list_files', arguments: '{}' },
                },
              ],
            },
          },
        ],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
      }),
    );
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  try {
    const adapter = new HttpApiAdapter({ dataRoot: root });

    // 1. Infinite tool call response stops cleanly at MAX_TOOL_ROUNDS (16) without throwing recursion error.
    const events1: TurnEvent[] = [];
    await new Promise<void>((resolve) => {
      adapter.startTurn({
        runId: 'run-max',
        dispatchId: 'disp-max',
        taskId: 'AA-1',
        accountId: 'local-loopback',
        profileId: 'local-loopback',
        provider: 'openai-compat',
        baseUrl,
        model: 'gpt-4o-mini',
        cwd: root,
        prompt: 'Keep listing files',
        workflowMode: 'accept-edits',
        onEvent(event) {
          events1.push(event);
          if (event.type === 'exit') resolve();
        },
      });
    });
    assert.equal(toolCallsCount, 16);
    const exit1 = events1.find((e) => e.type === 'exit');
    assert.deepEqual(exit1, { type: 'exit', code: 0, signal: null });
    assert.ok(events1.some((e) => e.type === 'assistant' && e.text.includes('Completed worktree changes')));

    // 2. stop() aborts an in-flight turn cleanly with SIGTERM.
    holdMode = true;
    const events2: TurnEvent[] = [];
    const exitPromise = new Promise<void>((resolve) => {
      const handle = adapter.startTurn({
        runId: 'run-abort',
        dispatchId: 'disp-abort',
        taskId: 'AA-2',
        accountId: 'local-loopback',
        profileId: 'local-loopback',
        provider: 'openai-compat',
        baseUrl,
        model: 'gpt-4o-mini',
        cwd: root,
        prompt: 'Hang',
        workflowMode: 'plan',
        onEvent(event) {
          events2.push(event);
          if (event.type === 'exit') resolve();
        },
      });
      setTimeout(() => handle.stop(), 40);
    });
    await exitPromise;
    for (const resolve of holdResolvers) resolve();
    assert.deepEqual(events2.find((e) => e.type === 'exit'), { type: 'exit', code: null, signal: 'SIGTERM' });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    rmSync(root, { recursive: true, force: true });
  }
});
