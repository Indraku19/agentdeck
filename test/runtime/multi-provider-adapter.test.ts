import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { createWorkspaceService } from '../../src/server/http.ts';
import { parseClaudeStreamLine } from '../../src/runtime/providers/claude-adapter.ts';
import { parseCodexStreamLine } from '../../src/runtime/providers/codex-adapter.ts';
import { parseAgyModelsOutput, parseCodexModelsCache, parseCodexModelsList } from '../../src/runtime/providers/provider-models.ts';
import type { AccountModelsResponse, RuntimeStatus, WorkspaceCommand, WorkspaceEnvelope } from '../../shared/types/commands.ts';

function makeTempRoot(prefix = 'agentdeck-multi-') {
  return realpathSync(mkdtempSync(join(tmpdir(), prefix)));
}

test('parseClaudeStreamLine and parseCodexStreamLine normalize JSONL events and redact secrets', () => {
  const claudeAssistant = parseClaudeStreamLine(
    JSON.stringify({
      type: 'assistant',
      session_id: 'claude-sess-1',
      message: {
        role: 'assistant',
        content: [
          { type: 'tool_use', name: 'Bash' },
          { type: 'text', text: 'Done with sk-ant-secret_token_1234567890' },
        ],
      },
    }),
  );
  assert.deepEqual(claudeAssistant, [
    { type: 'conversation', conversationId: 'claude-sess-1' },
    { type: 'progress', summary: 'tool: Bash' },
    { type: 'assistant', text: 'Done with [credential redacted]' },
  ]);

  const claudeResult = parseClaudeStreamLine(
    JSON.stringify({
      type: 'result',
      session_id: 'claude-sess-1',
      duration_ms: 1450,
      model: 'claude-sonnet-4-6',
      usage: { input_tokens: 120, output_tokens: 45, cache_read_input_tokens: 10 },
      result: 'Final summary',
    }),
  );
  assert.equal(claudeResult.some((e) => e.type === 'usage' && e.totalTokens === 175 && e.durationMs === 1450), true);

  const codexStart = parseCodexStreamLine(JSON.stringify({ type: 'thread.started', thread_id: 'codex-thread-9' }));
  assert.deepEqual(codexStart, [{ type: 'conversation', conversationId: 'codex-thread-9' }]);

  const codexMsg = parseCodexStreamLine(
    JSON.stringify({
      type: 'item.completed',
      item: { type: 'agent_message', text: 'Patched file. Token sk-proj-secret_value_123456' },
    }),
  );
  assert.deepEqual(codexMsg, [{ type: 'assistant', text: 'Patched file. Token [credential redacted]' }]);

  const codexUsage = parseCodexStreamLine(
    JSON.stringify({
      type: 'turn.completed',
      model: 'gpt-5-codex',
      usage: { input_tokens: 200, output_tokens: 80, cached_input_tokens: 20 },
    }),
  );
  assert.deepEqual(codexUsage, [
    { type: 'usage', inputTokens: 200, outputTokens: 80, cacheReadTokens: 20, totalTokens: 280, model: 'gpt-5-codex' },
  ]);
});

test('MultiProviderAdapter routes Claude and Codex accounts in parallel with env-i isolation and Team room replies', async () => {
  const root = makeTempRoot();
  const stubDir = makeTempRoot('agentdeck-multi-stub-');
  const prevAnthropic = process.env.ANTHROPIC_API_KEY;
  const prevOpenAi = process.env.OPENAI_API_KEY;
  process.env.ANTHROPIC_API_KEY = 'sk-ant-must-not-inherit';
  process.env.OPENAI_API_KEY = 'sk-proj-must-not-inherit';

  try {
    const claudeCapture = join(stubDir, 'claude-exec.json');
    const codexCapture = join(stubDir, 'codex-exec.json');
    const claudeJs = join(stubDir, 'claude-stub.mjs');
    const codexJs = join(stubDir, 'codex-stub.mjs');
    const claudeBin = join(stubDir, 'claude');
    const codexBin = join(stubDir, 'codex');

    writeFileSync(
      claudeJs,
      `
      import { readFileSync, writeFileSync } from 'node:fs';
      const args = process.argv.slice(2);
      if (args.includes('--version')) {
        console.log('2.1.283 (Claude Code)');
        process.exit(0);
      }
      const prompt = readFileSync(0, 'utf8');
      writeFileSync(${JSON.stringify(claudeCapture)}, JSON.stringify({
        args,
        claudeConfigDir: process.env.CLAUDE_CONFIG_DIR,
        hasAnthropicKey: Boolean(process.env.ANTHROPIC_API_KEY),
        promptLen: prompt.length,
      }));
      console.log(JSON.stringify({
        type: 'assistant',
        session_id: 'claude-conv-42',
        message: { role: 'assistant', content: [{ type: 'text', text: 'Claude completed task.' }] },
      }));
      console.log(JSON.stringify({
        type: 'result',
        session_id: 'claude-conv-42',
        duration_ms: 400,
        model: 'claude-sonnet-4-6',
        usage: { input_tokens: 100, output_tokens: 50 },
        result: 'Claude completed task.',
      }));
      `,
    );
    writeFileSync(
      codexJs,
      `
      import { readFileSync, writeFileSync } from 'node:fs';
      const args = process.argv.slice(2);
      if (args.includes('--version')) {
        console.log('codex-cli 0.168.0');
        process.exit(0);
      }
      const prompt = readFileSync(0, 'utf8');
      writeFileSync(${JSON.stringify(codexCapture)}, JSON.stringify({
        args,
        codexHome: process.env.CODEX_HOME,
        hasOpenAiKey: Boolean(process.env.OPENAI_API_KEY),
        promptLen: prompt.length,
      }));
      console.log(JSON.stringify({ type: 'thread.started', thread_id: 'codex-thread-77' }));
      console.log(JSON.stringify({
        type: 'item.completed',
        item: { type: 'agent_message', text: 'Codex completed task.' },
      }));
      console.log(JSON.stringify({
        type: 'turn.completed',
        model: 'gpt-5-codex',
        usage: { input_tokens: 150, output_tokens: 60 },
      }));
      `,
    );
    writeFileSync(claudeBin, `#!/bin/sh\nexec "${process.execPath}" "${claudeJs}" "$@"\n`);
    writeFileSync(codexBin, `#!/bin/sh\nexec "${process.execPath}" "${codexJs}" "$@"\n`);
    chmodSync(claudeBin, 0o755);
    chmodSync(codexBin, 0o755);

    const service = createWorkspaceService({
      root,
      agyPath: null,
      claudePath: claudeBin,
      codexPath: codexBin,
    });
    await new Promise<void>((resolve) => service.server.listen(0, '127.0.0.1', resolve));
    const { port } = service.server.address() as AddressInfo;
    const origin = `http://127.0.0.1:${port}`;

    try {
      const sessionRes = await fetch(`${origin}/api/session`, {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: '{}',
      });
      assert.equal(sessionRes.status, 200);
      const cookie = sessionRes.headers.get('set-cookie')!.split(';')[0];

      const cmd = async (baseVersion: number, action: WorkspaceCommand): Promise<WorkspaceEnvelope> => {
        const res = await fetch(`${origin}/api/commands`, {
          method: 'POST',
          headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: randomUUID(), baseVersion, action }),
        });
        assert.equal(res.status, 200);
        return (await res.json()) as WorkspaceEnvelope;
      };

      let snap = (await (await fetch(`${origin}/api/workspace`, { headers: { Cookie: cookie } })).json()) as WorkspaceEnvelope;
      snap = await cmd(snap.version, {
        type: 'account.auth.set',
        accountId: 'personal',
        authState: 'user-confirmed',
        provider: 'claude',
        cliVersion: '2.1.283',
      });
      snap = await cmd(snap.version, {
        type: 'account.auth.set',
        accountId: 'work',
        authState: 'user-confirmed',
        provider: 'codex',
        cliVersion: '0.168.0',
      });

      const statusRes = await fetch(`${origin}/api/runtime/status`, { headers: { Cookie: cookie } });
      const status = (await statusRes.json()) as RuntimeStatus;
      assert.equal(status.connected, true);
      assert.equal(status.mode, 'multi-provider');
      assert.equal(status.providers.claude.available, true);
      assert.equal(status.providers.codex.available, true);

      // Queue instructions on AD-26 (personal -> claude) and AD-25 (work -> codex)
      snap = await cmd(snap.version, { type: 'instruction.queue', taskId: 'AD-26', text: 'Run Claude task' });
      const claudeDispatchId = snap.state.tasks.find((t) => t.id === 'AD-26')!.messages.at(-1)!.id;
      snap = await cmd(snap.version, { type: 'instruction.queue', taskId: 'AD-25', text: 'Run Codex task' });
      const codexDispatchId = snap.state.tasks.find((t) => t.id === 'AD-25')!.messages.at(-1)!.id;

      const parallelRes = await fetch(`${origin}/api/runtime/dispatch-parallel`, {
        method: 'POST',
        headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: [
            { taskId: 'AD-26', dispatchId: claudeDispatchId },
            { taskId: 'AD-25', dispatchId: codexDispatchId },
          ],
        }),
      });
      assert.equal(parallelRes.status, 200);
      const parallelBody = (await parallelRes.json()) as { runs: Array<{ mode: string; provider: string }> };
      assert.deepEqual(
        parallelBody.runs.map((r) => ({ mode: r.mode, provider: r.provider })),
        [
          { mode: 'claude-print', provider: 'claude' },
          { mode: 'codex-exec', provider: 'codex' },
        ],
      );

      // Wait for both stub runs to finish
      for (let i = 0; i < 40; i += 1) {
        const cur = (await (await fetch(`${origin}/api/workspace`, { headers: { Cookie: cookie } })).json()) as WorkspaceEnvelope;
        const ad26 = cur.state.tasks.find((t) => t.id === 'AD-26');
        const ad25 = cur.state.tasks.find((t) => t.id === 'AD-25');
        if (ad26?.status === 'Review' && ad25?.status === 'Review') {
          snap = cur;
          break;
        }
        await new Promise((r) => setTimeout(r, 50));
      }

      const ad26 = snap.state.tasks.find((t) => t.id === 'AD-26')!;
      const ad25 = snap.state.tasks.find((t) => t.id === 'AD-25')!;
      assert.equal(ad26.status, 'Review');
      assert.equal(ad26.conversationId, 'claude-conv-42');
      assert.equal(ad26.messages.at(-1)?.text, 'Claude completed task.');
      assert.equal(ad25.status, 'Review');
      assert.equal(ad25.conversationId, 'codex-thread-77');
      assert.equal(ad25.messages.at(-1)?.text, 'Codex completed task.');

      const claudeRun = JSON.parse(readFileSync(claudeCapture, 'utf8')) as {
        args: string[];
        claudeConfigDir: string;
        hasAnthropicKey: boolean;
      };
      assert.equal(claudeRun.args.includes('--output-format'), true);
      assert.equal(claudeRun.args.includes('stream-json'), true);
      assert.ok(claudeRun.claudeConfigDir.endsWith('/profiles/account-a/.claude'));
      assert.equal(claudeRun.hasAnthropicKey, false);

      const codexRun = JSON.parse(readFileSync(codexCapture, 'utf8')) as {
        args: string[];
        codexHome: string;
        hasOpenAiKey: boolean;
      };
      assert.equal(codexRun.args[0], 'exec');
      assert.equal(codexRun.args.includes('--json'), true);
      assert.ok(codexRun.codexHome.endsWith('/profiles/account-b/.codex'));
      assert.equal(codexRun.hasOpenAiKey, false);
    } finally {
      await service.close();
    }
  } finally {
    if (prevAnthropic === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = prevAnthropic;
    if (prevOpenAi === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = prevOpenAi;
    rmSync(root, { recursive: true, force: true });
    rmSync(stubDir, { recursive: true, force: true });
  }
});

test('parseAgyModelsOutput, parseCodexModelsList/Cache, GET /api/accounts/:id/models, and per-agent distinct model flags on shared account', async () => {
  const parsed = parseAgyModelsOutput(
    '\r⠋ Fetching available models...\r\x1b[2Kgemini-4-neon-xhigh            Gemini 4 Neon (XHigh)\ngemini-3.8-flash-high          Gemini 3.8 Flash (High)\n',
  );
  assert.deepEqual(parsed, [
    { id: 'gemini-4-neon-xhigh', label: 'Gemini 4 Neon (XHigh)', source: 'cli' },
    { id: 'gemini-3.8-flash-high', label: 'Gemini 3.8 Flash (High)', source: 'cli' },
  ]);

  const codexRpcParsed = parseCodexModelsList({
    data: [
      { id: 'gpt-6.2-sol', model: 'gpt-6.2-sol', displayName: 'GPT-6.2-Sol', isDefault: true, hidden: false },
      { id: 'gpt-reserve', model: 'gpt-reserve', displayName: 'GPT-Reserve', isDefault: false, hidden: true },
      { id: 'gpt-6.1-terra', model: 'gpt-6.1-terra', displayName: 'GPT-6.1 Terra', isDefault: false, hidden: false },
    ],
  });
  assert.deepEqual(codexRpcParsed, [
    { id: 'gpt-6.2-sol', label: 'GPT-6.2-Sol (default)', source: 'cli' },
    { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra', source: 'cli' },
  ]);

  const codexCacheParsed = parseCodexModelsCache(
    JSON.stringify({
      models: [
        { slug: 'gpt-6.2-astra', display_name: 'GPT-6.2-Astra', visibility: 'list' },
        { slug: 'codex-auto-review', display_name: 'Codex Auto Review', visibility: 'hide' },
      ],
    }),
  );
  assert.deepEqual(codexCacheParsed, [{ id: 'gpt-6.2-astra', label: 'GPT-6.2-Astra', source: 'cli' }]);

  const root = makeTempRoot();
  const stubDir = makeTempRoot('agentdeck-model-flag-');
  try {
    const agyLog = join(stubDir, 'agy-calls.jsonl');
    const claudeLog = join(stubDir, 'claude-calls.jsonl');
    const codexLog = join(stubDir, 'codex-calls.jsonl');
    const agyJs = join(stubDir, 'agy.mjs');
    const claudeJs = join(stubDir, 'claude.mjs');
    const codexJs = join(stubDir, 'codex.mjs');
    const agyBin = join(stubDir, 'agy');
    const claudeBin = join(stubDir, 'claude');
    const codexBin = join(stubDir, 'codex');

    writeFileSync(
      agyJs,
      `
      import { appendFileSync, readFileSync } from 'node:fs';
      const args = process.argv.slice(2);
      if (args.includes('--version')) { console.log('1.5.18'); process.exit(0); }
      if (args.includes('--help')) { console.log('--print acp'); process.exit(0); }
      if (args[0] === 'models') {
        console.log('gemini-4-neon-xhigh            Gemini 4 Neon (XHigh)');
        console.log('gemini-3.8-flash-high          Gemini 3.8 Flash (High)');
        process.exit(0);
      }
      readFileSync(0, 'utf8');
      appendFileSync(${JSON.stringify(agyLog)}, JSON.stringify(args) + '\\n');
      const modelIdx = args.indexOf('--model');
      const model = modelIdx >= 0 ? args[modelIdx + 1] : 'default';
      console.log(JSON.stringify({ event: 'result', result: { status: 'SUCCESS', response: 'Reply from ' + model, usage: { input_tokens: 10, output_tokens: 5 } } }));
      `,
    );
    writeFileSync(
      claudeJs,
      `
      import { appendFileSync, readFileSync } from 'node:fs';
      const args = process.argv.slice(2);
      if (args.includes('--version')) { console.log('2.1.283 (Claude Code)'); process.exit(0); }
      readFileSync(0, 'utf8');
      appendFileSync(${JSON.stringify(claudeLog)}, JSON.stringify(args) + '\\n');
      console.log(JSON.stringify({ type: 'result', session_id: 'c1', result: 'Claude model ok', usage: { input_tokens: 5, output_tokens: 5 } }));
      `,
    );
    writeFileSync(
      codexJs,
      `
      import { appendFileSync, readFileSync } from 'node:fs';
      import * as readline from 'node:readline';
      const args = process.argv.slice(2);
      if (args.includes('--version')) { console.log('codex-cli 0.168.0'); process.exit(0); }
      if (args[0] === 'app-server') {
        const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
        rl.on('line', (line) => {
          const msg = JSON.parse(line);
          if (msg.id === 1) {
            console.log(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { userAgent: 'codex-stub' } }));
          } else if (msg.id === 2) {
            console.log(JSON.stringify({
              jsonrpc: '2.0',
              id: 2,
              result: {
                data: [
                  { id: 'gpt-6.2-sol', model: 'gpt-6.2-sol', displayName: 'GPT-6.2-Sol', isDefault: true, hidden: false },
                  { id: 'gpt-6.2-astra', model: 'gpt-6.2-astra', displayName: 'GPT-6.2-Astra', isDefault: false, hidden: false },
                ],
              },
            }));
            rl.close();
          }
        });
      } else {
        readFileSync(0, 'utf8');
        appendFileSync(${JSON.stringify(codexLog)}, JSON.stringify(args) + '\\n');
        console.log(JSON.stringify({ type: 'thread.started', thread_id: 't1' }));
        console.log(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'Codex model ok' } }));
        console.log(JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 5, output_tokens: 5 } }));
      }
      `,
    );
    writeFileSync(agyBin, `#!/bin/sh\nexec "${process.execPath}" "${agyJs}" "$@"\n`);
    writeFileSync(claudeBin, `#!/bin/sh\nexec "${process.execPath}" "${claudeJs}" "$@"\n`);
    writeFileSync(codexBin, `#!/bin/sh\nexec "${process.execPath}" "${codexJs}" "$@"\n`);
    chmodSync(agyBin, 0o755);
    chmodSync(claudeBin, 0o755);
    chmodSync(codexBin, 0o755);

    const service = createWorkspaceService({
      root,
      agyPath: agyBin,
      claudePath: claudeBin,
      codexPath: codexBin,
    });
    await new Promise<void>((resolve) => service.server.listen(0, '127.0.0.1', resolve));
    const { port } = service.server.address() as AddressInfo;
    const origin = `http://127.0.0.1:${port}`;

    try {
      const sessionRes = await fetch(`${origin}/api/session`, {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: '{}',
      });
      const cookie = sessionRes.headers.get('set-cookie')!.split(';')[0];

      const cmd = async (baseVersion: number, action: WorkspaceCommand): Promise<WorkspaceEnvelope> => {
        const res = await fetch(`${origin}/api/commands`, {
          method: 'POST',
          headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: randomUUID(), baseVersion, action }),
        });
        assert.equal(res.status, 200);
        return (await res.json()) as WorkspaceEnvelope;
      };

      const agyModelsRes = await fetch(`${origin}/api/accounts/personal/models`, { headers: { Cookie: cookie } });
      assert.equal(agyModelsRes.status, 200);
      const agyModels = (await agyModelsRes.json()) as AccountModelsResponse;
      assert.equal(agyModels.provider, 'antigravity');
      assert.equal(agyModels.models[0].id, 'gemini-4-neon-xhigh');
      assert.equal(agyModels.models[0].source, 'cli');

      let snap = (await (await fetch(`${origin}/api/workspace`, { headers: { Cookie: cookie } })).json()) as WorkspaceEnvelope;
      snap = await cmd(snap.version, {
        type: 'account.auth.set',
        accountId: 'personal',
        authState: 'user-confirmed',
        provider: 'antigravity',
      });
      snap = await cmd(snap.version, {
        type: 'agent.update',
        agentId: 'pm',
        accountId: 'personal',
        model: 'gemini-4-neon-xhigh',
      });
      snap = await cmd(snap.version, {
        type: 'agent.update',
        agentId: 'reviewer',
        accountId: 'personal',
        model: 'gemini-3.8-flash-high',
      });

      const roomRes = await fetch(`${origin}/api/projects/commerce/room/messages`, {
        method: 'POST',
        headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: '@pm @reviewer please check', autoDelegate: false }),
      });
      assert.equal(roomRes.status, 200);

      for (let i = 0; i < 60; i += 1) {
        const msgsRes = await fetch(`${origin}/api/projects/commerce/room`, { headers: { Cookie: cookie } });
        const body = (await msgsRes.json()) as { messages: Array<{ senderHandle?: string; text: string }> };
        if (
          body.messages.some((m) => m.senderHandle === 'pm' && m.text.includes('gemini-4-neon-xhigh')) &&
          body.messages.some((m) => m.senderHandle === 'reviewer' && m.text.includes('gemini-3.8-flash-high'))
        ) {
          break;
        }
        await new Promise((r) => setTimeout(r, 50));
      }

      const agyCalls = readFileSync(agyLog, 'utf8')
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l) as string[]);
      assert.equal(agyCalls.length, 2);
      assert.ok(agyCalls.some((args) => args.includes('--model') && args.includes('gemini-4-neon-xhigh')));
      assert.ok(agyCalls.some((args) => args.includes('--model') && args.includes('gemini-3.8-flash-high')));

      snap = (await (await fetch(`${origin}/api/workspace`, { headers: { Cookie: cookie } })).json()) as WorkspaceEnvelope;
      snap = await cmd(snap.version, {
        type: 'account.create',
        id: 'claude-acc',
        name: 'Claude Acc',
        provider: 'claude',
      });
      snap = await cmd(snap.version, {
        type: 'account.auth.set',
        accountId: 'claude-acc',
        authState: 'user-confirmed',
        provider: 'claude',
      });
      snap = await cmd(snap.version, {
        type: 'account.create',
        id: 'codex-acc',
        name: 'Codex Acc',
        provider: 'codex',
      });
      snap = await cmd(snap.version, {
        type: 'account.auth.set',
        accountId: 'codex-acc',
        authState: 'user-confirmed',
        provider: 'codex',
      });

      const claudeModelsRes = await fetch(`${origin}/api/accounts/claude-acc/models`, { headers: { Cookie: cookie } });
      const claudeModels = (await claudeModelsRes.json()) as AccountModelsResponse;
      assert.ok(claudeModels.models.some((m) => m.id === 'opus'));

      const codexModelsRes = await fetch(`${origin}/api/accounts/codex-acc/models`, { headers: { Cookie: cookie } });
      const codexModels = (await codexModelsRes.json()) as AccountModelsResponse;
      assert.ok(codexModels.models.some((m) => m.id === 'gpt-6.2-sol' && m.source === 'cli'));
      assert.ok(codexModels.models.some((m) => m.id === 'gpt-6.2-astra' && m.source === 'cli'));

      snap = await cmd(snap.version, {
        type: 'agent.create',
        id: 'claude-opus',
        handle: 'claudeopus',
        name: 'Claude Opus Agent',
        role: 'developer',
        accountId: 'claude-acc',
        model: 'opus',
      });
      snap = await cmd(snap.version, {
        type: 'agent.create',
        id: 'codex-fast',
        handle: 'codexfast',
        name: 'Codex Fast Agent',
        role: 'developer',
        accountId: 'codex-acc',
        model: 'gpt-6.2-sol',
      });

      snap = await cmd(snap.version, {
        type: 'task.create',
        project: 'commerce',
        title: 'Claude model task',
        repo: 'storefront',
        account: null,
        agentId: 'claude-opus',
      });
      const claudeTaskId = snap.state.tasks.at(-1)!.id;
      snap = await cmd(snap.version, {
        type: 'task.create',
        project: 'commerce',
        title: 'Codex model task',
        repo: 'commerce-api',
        account: null,
        agentId: 'codex-fast',
      });
      const codexTaskId = snap.state.tasks.at(-1)!.id;

      snap = await cmd(snap.version, { type: 'instruction.queue', taskId: claudeTaskId, text: 'Run claude' });
      const cDispatchId = snap.state.tasks.find((t) => t.id === claudeTaskId)!.messages.at(-1)!.id;
      snap = await cmd(snap.version, { type: 'instruction.queue', taskId: codexTaskId, text: 'Run codex' });
      const xDispatchId = snap.state.tasks.find((t) => t.id === codexTaskId)!.messages.at(-1)!.id;

      const parallelRes = await fetch(`${origin}/api/runtime/dispatch-parallel`, {
        method: 'POST',
        headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: [
            { taskId: claudeTaskId, dispatchId: cDispatchId },
            { taskId: codexTaskId, dispatchId: xDispatchId },
          ],
        }),
      });
      assert.equal(parallelRes.status, 200);
      const parallelJson = (await parallelRes.json()) as { runs: Array<{ model?: string }> };
      assert.deepEqual(
        parallelJson.runs.map((r) => r.model),
        ['opus', 'gpt-6.2-sol'],
      );

      for (let i = 0; i < 40; i += 1) {
        const cur = (await (await fetch(`${origin}/api/workspace`, { headers: { Cookie: cookie } })).json()) as WorkspaceEnvelope;
        if (
          cur.state.tasks.find((t) => t.id === claudeTaskId)?.status === 'Review' &&
          cur.state.tasks.find((t) => t.id === codexTaskId)?.status === 'Review'
        ) {
          break;
        }
        await new Promise((r) => setTimeout(r, 50));
      }

      const claudeArgs = JSON.parse(readFileSync(claudeLog, 'utf8').trim()) as string[];
      assert.ok(claudeArgs.includes('--model') && claudeArgs.includes('opus'));
      const codexArgs = JSON.parse(readFileSync(codexLog, 'utf8').trim()) as string[];
      const mIdx = codexArgs.indexOf('-m');
      assert.ok(mIdx >= 0 && codexArgs[mIdx + 1] === 'gpt-6.2-sol');
    } finally {
      await service.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(stubDir, { recursive: true, force: true });
  }
});
