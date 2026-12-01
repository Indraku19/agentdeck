import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { createWorkspaceService } from '../../src/server/http.ts';
import { executeWorktreeTool } from '../../src/runtime/providers/worktree-tools.ts';
import type { AccountModelsResponse, WorkspaceCommand, WorkspaceEnvelope } from '../../shared/types/commands.ts';

function makeTempRoot(prefix = 'agentdeck-http-api-') {
  return realpathSync(mkdtempSync(join(tmpdir(), prefix)));
}

function initGitRepo(dir: string) {
  execFileSync('git', ['init', '-b', 'main'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'test@agentdeck.local'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'AgentDeck Test'], { cwd: dir, stdio: 'ignore' });
  writeFileSync(join(dir, 'src.ts'), 'export const value = 1;\n', 'utf8');
  execFileSync('git', ['add', '.'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: dir, stdio: 'ignore' });
}

async function waitFor<T>(fn: () => Promise<T | null | false>, timeoutMs = 5000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const val = await fn();
    if (val) return val;
    await new Promise((r) => setTimeout(r, 35));
  }
  throw new Error('Timed out waiting for condition.');
}

class Client {
  origin: string;
  cookie = '';
  constructor(origin: string) {
    this.origin = origin;
  }
  async login() {
    const res = await fetch(`${this.origin}/api/session`, {
      method: 'POST',
      headers: { Origin: this.origin, 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(res.status, 200);
    this.cookie = res.headers.get('set-cookie')!.split(';')[0];
  }
  async workspace(): Promise<WorkspaceEnvelope> {
    const res = await fetch(`${this.origin}/api/workspace`, { headers: { Cookie: this.cookie } });
    assert.equal(res.status, 200);
    return (await res.json()) as WorkspaceEnvelope;
  }
  async command(baseVersion: number, action: WorkspaceCommand): Promise<WorkspaceEnvelope> {
    const res = await fetch(`${this.origin}/api/commands`, {
      method: 'POST',
      headers: { Origin: this.origin, Cookie: this.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: randomUUID(), baseVersion, action }),
    });
    const body = (await res.json()) as WorkspaceEnvelope & { message?: string };
    assert.equal(res.status, 200, `Command ${action.type} failed (${res.status}): ${JSON.stringify(body)}`);
    return body;
  }
  async postJson(path: string, body: unknown) {
    const res = await fetch(`${this.origin}${path}`, {
      method: 'POST',
      headers: { Origin: this.origin, Cookie: this.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  }
  async getJson<T>(path: string): Promise<T> {
    const res = await fetch(`${this.origin}${path}`, { headers: { Cookie: this.cookie } });
    assert.equal(res.status, 200);
    return (await res.json()) as T;
  }
}

test('worktree tools sandbox file reads, writes, edits, and block traversal/secrets', async () => {
  const repoDir = makeTempRoot('agentdeck-tools-');
  const outsideDir = makeTempRoot('agentdeck-outside-');
  try {
    writeFileSync(join(repoDir, 'app.ts'), 'export const greeting = "hello";\n', 'utf8');
    writeFileSync(join(repoDir, '.env'), 'SECRET=topsecret\n', 'utf8');
    writeFileSync(join(repoDir, 'notes.txt'), 'token=sk-1234567890abcdefghij\n', 'utf8');
    writeFileSync(join(outsideDir, 'outside.txt'), 'outside-content\n', 'utf8');
    mkdirSync(join(repoDir, 'sub'), { recursive: true });
    symlinkSync(outsideDir, join(repoDir, 'link-dir'));
    symlinkSync(join(repoDir, '.env'), join(repoDir, 'alias.txt'));

    const listed = await executeWorktreeTool(repoDir, 'list_files', {});
    assert.match(listed, /app\.ts/);
    assert.doesNotMatch(listed, /\.env/);

    const readEnv = await executeWorktreeTool(repoDir, 'read_file', { path: '.env' });
    assert.match(readEnv, /blocked/i);

    const readSymlinkEnv = await executeWorktreeTool(repoDir, 'read_file', { path: 'alias.txt' });
    assert.match(readSymlinkEnv, /blocked/i);

    const readOutsideDir = await executeWorktreeTool(repoDir, 'read_file', { path: 'link-dir/outside.txt' });
    assert.match(readOutsideDir, /escapes working directory/i);

    const readNotes = await executeWorktreeTool(repoDir, 'read_file', { path: 'notes.txt' });
    assert.doesNotMatch(readNotes, /sk-1234567890abcdefghij/);

    const traversal = await executeWorktreeTool(repoDir, 'write_file', {
      path: '../escape.txt',
      content: 'nope',
    });
    assert.match(traversal, /escapes working directory/i);

    const edited = await executeWorktreeTool(repoDir, 'edit_file', {
      path: 'app.ts',
      old_text: '"hello"',
      new_text: '"world"',
    });
    assert.match(edited, /Updated app\.ts/);
    assert.equal(readFileSync(join(repoDir, 'app.ts'), 'utf8'), 'export const greeting = "world";\n');
  } finally {
    rmSync(repoDir, { recursive: true, force: true });
    rmSync(outsideDir, { recursive: true, force: true });
  }
});

test('3rd-party openai-compat & anthropic-compat accounts support secret storage, model probe, worktree coding, Team room, and 429 isolation', async () => {
  const root = makeTempRoot();
  const repoDir = makeTempRoot('agentdeck-http-repo-');
  initGitRepo(repoDir);

  const openAiCalls: Array<{ path: string; auth: string | undefined; body: Record<string, unknown> }> = [];
  const anthropicCalls: Array<{ path: string; key: string | undefined; body: Record<string, unknown> }> = [];
  let openAiRound = 0;
  let forceOpenAi429 = false;

  const mockProviderServer = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const raw = Buffer.concat(chunks).toString('utf8');
    const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};

    if (req.url === '/v1/models' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          data: [
            { id: 'deepseek-chat', name: 'DeepSeek Chat' },
            { id: 'openrouter/coder-pro', name: 'Coder Pro' },
          ],
        }),
      );
      return;
    }

    if (req.url === '/v1/chat/completions' && req.method === 'POST') {
      openAiCalls.push({
        path: req.url,
        auth: req.headers.authorization,
        body,
      });

      if (forceOpenAi429) {
        res.writeHead(429, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: '429 rate limit exceeded on third-party key' } }));
        return;
      }

      // Team room read-only call (no tools passed in plan mode)
      if (!Array.isArray(body.tools)) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            model: body.model,
            choices: [{ message: { role: 'assistant', content: 'Hello from OpenRouter key in Team room!' } }],
            usage: { prompt_tokens: 40, completion_tokens: 12, total_tokens: 52 },
          }),
        );
        return;
      }

      // Worktree coding multi-turn tool loop
      openAiRound += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (openAiRound === 1) {
        res.end(
          JSON.stringify({
            model: body.model,
            choices: [
              {
                message: {
                  role: 'assistant',
                  content: '',
                  tool_calls: [
                    {
                      id: 'call_edit_1',
                      type: 'function',
                      function: {
                        name: 'edit_file',
                        arguments: JSON.stringify({
                          path: 'src.ts',
                          old_text: 'export const value = 1;',
                          new_text: 'export const value = 42;',
                        }),
                      },
                    },
                    {
                      id: 'call_write_2',
                      type: 'function',
                      function: {
                        name: 'write_file',
                        arguments: JSON.stringify({
                          path: 'added.txt',
                          content: 'created by 3rd party key\n',
                        }),
                      },
                    },
                  ],
                },
              },
            ],
            usage: { prompt_tokens: 100, completion_tokens: 30, total_tokens: 130 },
          }),
        );
        return;
      }

      res.end(
        JSON.stringify({
          model: body.model,
          choices: [
            {
              message: {
                role: 'assistant',
                content: 'Updated src.ts to 42 and created added.txt inside the task worktree.',
              },
            },
          ],
          usage: { prompt_tokens: 150, completion_tokens: 20, total_tokens: 170 },
        }),
      );
      return;
    }

    if (req.url === '/v1/messages' && req.method === 'POST') {
      anthropicCalls.push({
        path: req.url,
        key: req.headers['x-api-key'] as string | undefined,
        body,
      });
      const msgs = Array.isArray(body.messages) ? body.messages : [];
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (msgs.length === 1) {
        res.end(
          JSON.stringify({
            model: body.model,
            content: [
              {
                type: 'tool_use',
                id: 'toolu_1',
                name: 'write_file',
                input: { path: 'anthropic-output.txt', content: 'written via anthropic-compat\n' },
              },
            ],
            usage: { input_tokens: 80, output_tokens: 25 },
          }),
        );
        return;
      }
      res.end(
        JSON.stringify({
          model: body.model,
          content: [{ type: 'text', text: 'Created anthropic-output.txt via Anthropic-compat API.' }],
          usage: { input_tokens: 95, output_tokens: 18 },
        }),
      );
      return;
    }

    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => mockProviderServer.listen(0, '127.0.0.1', resolve));
  const mockPort = (mockProviderServer.address() as AddressInfo).port;
  const mockBaseUrl = `http://127.0.0.1:${mockPort}/v1`;
  const mockAnthropicBase = `http://127.0.0.1:${mockPort}`;

  const service = createWorkspaceService({
    root,
    agyPath: null,
    claudePath: null,
    codexPath: null,
  });
  await new Promise<void>((resolve) => service.server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${(service.server.address() as AddressInfo).port}`;

  try {
    const client = new Client(origin);
    await client.login();

    // 1. Probe models from 3rd-party HTTP endpoint
    const probeRes = await client.postJson('/api/providers/probe-models', {
      provider: 'openai-compat',
      baseUrl: mockBaseUrl,
      apiKey: 'sk-thirdparty-probe-secret-1234',
    });
    assert.equal(probeRes.status, 200);
    const probedModels = probeRes.body.models as Array<{ id: string }>;
    assert.deepEqual(
      probedModels.map((m) => m.id),
      ['deepseek-chat', 'openrouter/coder-pro'],
    );

    // 2. Create openai-compat & anthropic-compat accounts + store private API keys
    let snap = await client.workspace();
    snap = await client.command(snap.version, {
      type: 'account.create',
      id: 'or-key',
      name: 'OpenRouter Key',
      provider: 'openai-compat',
      authMode: 'api-key',
      baseUrl: mockBaseUrl,
      availableModels: ['openrouter/coder-pro', 'deepseek-chat'],
    });
    const orSecret = 'sk-or-verysecret-key-9999';
    const saveOrRes = await client.postJson('/api/accounts/or-key/api-key', {
      apiKey: orSecret,
      baseUrl: mockBaseUrl,
      availableModels: ['openrouter/coder-pro', 'deepseek-chat'],
    });
    assert.equal(saveOrRes.status, 200);

    // Verify secret file permissions are 0600 and workspace JSON never leaks raw secret
    const secretFile = join(root, 'secrets', 'or-key.json');
    assert.equal(existsSync(secretFile), true);
    assert.equal(statSync(secretFile).mode & 0o777, 0o600);
    snap = await client.workspace();
    assert.equal(JSON.stringify(snap).includes(orSecret), false);
    const orAcc = snap.state.accounts.find((a) => a.id === 'or-key')!;
    assert.equal(orAcc.authState, 'user-confirmed');
    assert.equal(orAcc.apiKeyHint, 'sk-o…9999');
    assert.equal(snap.runtime.connected, true);

    const modelsPayload = await client.getJson<AccountModelsResponse>('/api/accounts/or-key/models');
    assert.deepEqual(
      modelsPayload.models.map((m) => m.id),
      ['openrouter/coder-pro', 'deepseek-chat'],
    );

    const exfilProbeRes = await client.postJson('/api/providers/probe-models', {
      provider: 'openai-compat',
      baseUrl: 'http://127.0.0.1:9/v1',
      accountId: 'or-key',
    });
    assert.equal(exfilProbeRes.status, 400);
    assert.match(String(exfilProbeRes.body.message), /Provide an API key/);

    // Create second API key account (anthropic-compat)
    snap = await client.command(snap.version, {
      type: 'account.create',
      id: 'ant-key',
      name: 'Anthropic 3P',
      provider: 'anthropic-compat',
      authMode: 'api-key',
      baseUrl: mockAnthropicBase,
      availableModels: ['claude-sonnet-4-5'],
    });
    const antSecret = 'sk-ant-thirdparty-7777';
    const saveAntRes = await client.postJson('/api/accounts/ant-key/api-key', {
      apiKey: antSecret,
      baseUrl: mockAnthropicBase,
      availableModels: ['claude-sonnet-4-5'],
    });
    assert.equal(saveAntRes.status, 200);

    // 3. Create agents bound to distinct API keys and models
    snap = await client.workspace();
    snap = await client.command(snap.version, {
      type: 'agent.create',
      id: 'or-coder',
      handle: 'orcoder',
      name: 'OR Coder',
      role: 'developer',
      accountId: 'or-key',
      model: 'openrouter/coder-pro',
    });
    snap = await client.command(snap.version, {
      type: 'agent.create',
      id: 'ant-coder',
      handle: 'antcoder',
      name: 'Ant Coder',
      role: 'developer',
      accountId: 'ant-key',
      model: 'claude-sonnet-4-5',
    });

    // 4. Link real Git repo project and run coding task on openai-compat agent -> edits real worktree files
    snap = await client.command(snap.version, {
      type: 'project.create',
      id: 'api-proj',
      name: 'API Proj',
      description: 'Test repo for 3rd-party API key coding',
      repositories: [{ name: 'app', path: repoDir }],
    });
    snap = await client.command(snap.version, {
      type: 'task.create',
      project: 'api-proj',
      title: 'Update value and add file',
      repo: 'app',
      account: 'or-key',
      agentId: 'or-coder',
    });
    const task1 = snap.state.tasks.find((t) => t.title === 'Update value and add file')!;
    snap = await client.command(snap.version, { type: 'task.worktree.create', taskId: task1.id });
    const wtPath1 = snap.state.tasks.find((t) => t.id === task1.id)!.worktree!.path;

    snap = await client.command(snap.version, {
      type: 'instruction.queue',
      taskId: task1.id,
      text: 'Change value to 42 in src.ts and create added.txt',
    });
    const msg1 = snap.state.tasks.find((t) => t.id === task1.id)!.messages[0];
    const disp1 = await client.postJson('/api/runtime/dispatch', {
      taskId: task1.id,
      dispatchId: msg1.id,
      workflowMode: 'accept-edits',
    });
    assert.equal(disp1.status, 200);

    const finished1 = await waitFor(async () => {
      const s = await client.workspace();
      const t = s.state.tasks.find((item) => item.id === task1.id)!;
      return t.messages.some((m) => m.role === 'agent') ? s : null;
    });

    assert.equal(readFileSync(join(wtPath1, 'src.ts'), 'utf8'), 'export const value = 42;\n');
    assert.equal(readFileSync(join(wtPath1, 'added.txt'), 'utf8'), 'created by 3rd party key\n');
    assert.equal(openAiCalls[0].auth, `Bearer ${orSecret}`);
    assert.equal(openAiCalls[0].body.model, 'openrouter/coder-pro');
    assert.equal(finished1.runtime.usageByAccount['or-key'].totalTokens, 300);

    // 5. Run coding task on anthropic-compat agent in a second worktree
    snap = await client.command(finished1.version, {
      type: 'task.create',
      project: 'api-proj',
      title: 'Write via anthropic compat',
      repo: 'app',
      account: 'ant-key',
      agentId: 'ant-coder',
    });
    const task2 = snap.state.tasks.find((t) => t.title === 'Write via anthropic compat')!;
    snap = await client.command(snap.version, { type: 'task.worktree.create', taskId: task2.id });
    const wtPath2 = snap.state.tasks.find((t) => t.id === task2.id)!.worktree!.path;
    snap = await client.command(snap.version, {
      type: 'instruction.queue',
      taskId: task2.id,
      text: 'Create anthropic-output.txt',
    });
    const msg2 = snap.state.tasks.find((t) => t.id === task2.id)!.messages[0];
    const disp2 = await client.postJson('/api/runtime/dispatch', {
      taskId: task2.id,
      dispatchId: msg2.id,
      workflowMode: 'accept-edits',
    });
    assert.equal(disp2.status, 200);

    const finished2 = await waitFor(async () => {
      const s = await client.workspace();
      const t = s.state.tasks.find((item) => item.id === task2.id)!;
      return t.messages.some((m) => m.role === 'agent') ? s : null;
    });
    assert.equal(readFileSync(join(wtPath2, 'anthropic-output.txt'), 'utf8'), 'written via anthropic-compat\n');
    assert.equal(anthropicCalls[0].key, antSecret);
    assert.equal(anthropicCalls[0].body.model, 'claude-sonnet-4-5');
    assert.equal(finished2.runtime.usageByAccount['ant-key'].totalTokens, 218);

    // 6. Team room chat with @orcoder runs in read-only mode (no coding tools)
    const roomPost = await client.postJson('/api/projects/api-proj/room/messages', {
      text: '@orcoder please summarize status',
      autoDelegate: false,
    });
    assert.equal(roomPost.status, 200);
    const roomDone = await waitFor(async () => {
      const r = await client.getJson<{ messages: Array<{ senderHandle?: string; delivery: string; text: string }> }>(
        '/api/projects/api-proj/room',
      );
      return r.messages.find((m) => m.senderHandle === 'orcoder' && m.delivery === 'completed') ?? null;
    });
    assert.match(roomDone.text, /Hello from OpenRouter key in Team room!/);

    // 7. HTTP 429 rate-limit isolates or-key without auto-rotation
    forceOpenAi429 = true;
    snap = await client.workspace();
    snap = await client.command(snap.version, {
      type: 'instruction.queue',
      taskId: task1.id,
      text: 'Trigger 429 check',
    });
    const msg3 = snap.state.tasks.find((t) => t.id === task1.id)!.messages.at(-1)!;
    await client.postJson('/api/runtime/dispatch', {
      taskId: task1.id,
      dispatchId: msg3.id,
      workflowMode: 'accept-edits',
    });
    const limitedSnap = await waitFor(async () => {
      const s = await client.workspace();
      const a = s.state.accounts.find((item) => item.id === 'or-key');
      return a?.quotaStatus === 'limited' ? s : null;
    });
    assert.equal(limitedSnap.state.tasks.find((t) => t.id === task1.id)!.blocked, 'Account limit');

    // 8. Deleting ant-key cleans up its secret file on disk
    snap = await client.command(limitedSnap.version, { type: 'agent.delete', agentId: 'ant-coder' });
    snap = await client.command(snap.version, { type: 'task.move', taskId: task2.id, status: 'Ready' });
    snap = await client.command(snap.version, { type: 'task.worktree.remove', taskId: task2.id, force: true });
    snap = await client.command(snap.version, { type: 'account.delete', accountId: 'ant-key' });
    assert.equal(existsSync(join(root, 'secrets', 'ant-key.json')), false);
  } finally {
    await service.close();
    await new Promise<void>((resolve) => mockProviderServer.close(() => resolve()));
    rmSync(root, { recursive: true, force: true });
    rmSync(repoDir, { recursive: true, force: true });
  }
});
