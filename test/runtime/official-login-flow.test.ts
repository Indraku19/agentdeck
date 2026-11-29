import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { createWorkspaceService } from '../../src/server/http.ts';
import {
  extractClaudeSignInUrl,
  extractCodexDeviceCode,
  extractCodexSignInUrl,
  extractGoogleSignInUrl,
  validateClaudeLoginAnswer,
  validateLoginAnswer,
} from '../../src/runtime/providers/agy-login.ts';
import type { LoginSessionState, RuntimeStatus, WorkspaceCommand, WorkspaceEnvelope } from '../../shared/types/commands.ts';

function makeTempRoot(prefix = 'agentdeck-login-') {
  return realpathSync(mkdtempSync(join(tmpdir(), prefix)));
}

async function startService(
  root: string,
  options: { agyPath?: string | null; claudePath?: string | null; codexPath?: string | null; loginDeadlineMs?: number } = {},
) {
  const service = createWorkspaceService({ root, ...options });
  await new Promise<void>((resolve) => service.server.listen(0, '127.0.0.1', resolve));
  const { port } = service.server.address() as AddressInfo;
  return { service, port, origin: `http://127.0.0.1:${port}` };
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
  async runtimeStatus(): Promise<RuntimeStatus> {
    const res = await fetch(`${this.origin}/api/runtime/status`, { headers: { Cookie: this.cookie } });
    assert.equal(res.status, 200);
    return (await res.json()) as RuntimeStatus;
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
    assert.equal(res.status, 200);
    return (await res.json()) as WorkspaceEnvelope;
  }
  async startLoginRaw(accountId: string, body: unknown = {}) {
    const res = await fetch(`${this.origin}/api/accounts/${encodeURIComponent(accountId)}/login/start`, {
      method: 'POST',
      headers: { Origin: this.origin, Cookie: this.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  }
  async getLoginStatus(accountId: string): Promise<{ flow: LoginSessionState | null }> {
    const res = await fetch(`${this.origin}/api/accounts/${encodeURIComponent(accountId)}/login/status`, {
      headers: { Cookie: this.cookie },
    });
    assert.equal(res.status, 200);
    return (await res.json()) as { flow: LoginSessionState | null };
  }
  async completeLoginRaw(accountId: string, body: unknown) {
    const res = await fetch(`${this.origin}/api/accounts/${encodeURIComponent(accountId)}/login/complete`, {
      method: 'POST',
      headers: { Origin: this.origin, Cookie: this.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  }
  async cancelLoginRaw(accountId: string, body: unknown = {}) {
    const res = await fetch(`${this.origin}/api/accounts/${encodeURIComponent(accountId)}/login/cancel`, {
      method: 'POST',
      headers: { Origin: this.origin, Cookie: this.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  }
}

test('extractGoogleSignInUrl and validateLoginAnswer strictly accept official Google auth & callback formats', () => {
  const validAuth =
    'https://accounts.google.com/o/oauth2/v2/auth?client_id=test-client&redirect_uri=https%3A%2F%2Fantigravity.google%2Foauth-callback&response_type=code&scope=openid&state=abc_123';
  const legacyAuth =
    'https://accounts.google.com/o/oauth2/auth?client_id=test-client&redirect_uri=https%3A%2F%2Fantigravity.google%2Foauth-callback&response_type=code&state=xyz';

  assert.equal(extractGoogleSignInUrl(`  ${validAuth}  `), validAuth);
  assert.equal(extractGoogleSignInUrl(legacyAuth), legacyAuth);
  assert.equal(extractGoogleSignInUrl('Open browser to continue'), null);
  assert.equal(
    extractGoogleSignInUrl('https://evil.example.com/o/oauth2/auth?response_type=code&redirect_uri=https%3A%2F%2Fantigravity.google%2Foauth-callback&state=abc'),
    null,
  );
  assert.equal(
    extractGoogleSignInUrl('https://accounts.google.com/o/oauth2/v2/auth?response_type=code&redirect_uri=https%3A%2F%2Fevil.example.com%2Fcb&state=abc'),
    null,
  );
  assert.equal(
    extractGoogleSignInUrl('https://accounts.google.com/o/oauth2/v2/auth?response_type=token&redirect_uri=https%3A%2F%2Fantigravity.google%2Foauth-callback&state=abc'),
    null,
  );
  assert.equal(
    extractGoogleSignInUrl('https://accounts.google.com/o/oauth2/v2/auth?response_type=code&redirect_uri=https%3A%2F%2Fantigravity.google%2Foauth-callback#frag'),
    null,
  );

  assert.equal(validateLoginAnswer('  4/0AeanS0TestCode  '), '4/0AeanS0TestCode');
  assert.equal(
    validateLoginAnswer('https://antigravity.google/oauth-callback?state=abc_123&code=4%2F0AeanS0TestCode'),
    'https://antigravity.google/oauth-callback?state=abc_123&code=4%2F0AeanS0TestCode',
  );
  assert.equal(validateLoginAnswer('line1\nline2'), null);
  assert.equal(validateLoginAnswer('has spaces inside'), null);
  assert.equal(validateLoginAnswer('https://evil.example.com/oauth-callback?code=123'), null);
  assert.equal(validateLoginAnswer('https://antigravity.google/oauth-callback?state=abc_123'), null);
});

test('in-app Google sign-in spawns isolated agy acp --login, protects authUrl by session, completes, and stores zero OAuth secrets', async () => {
  const root = makeTempRoot();
  const stubDir = makeTempRoot('agentdeck-login-stub-');
  const prevOpenAi = process.env.OPENAI_API_KEY;
  const prevGoogle = process.env.GOOGLE_API_KEY;
  process.env.OPENAI_API_KEY = 'sk-host-secret-must-not-leak';
  process.env.GOOGLE_API_KEY = 'AIzaSyHostSecretMustNotLeak123456';

  try {
    const captureFile = join(stubDir, 'captured.json');
    const stubJs = join(stubDir, 'agy-login-stub.mjs');
    const stubBin = join(stubDir, 'agy');
    const expectedUrl =
      'https://accounts.google.com/o/oauth2/v2/auth?client_id=agentdeck&redirect_uri=https%3A%2F%2Fantigravity.google%2Foauth-callback&response_type=code&state=state_secret_987';

    writeFileSync(
      stubJs,
      `
      import { writeFileSync } from 'node:fs';
      import * as readline from 'node:readline';

      const args = process.argv.slice(2);
      if (args.includes('--version')) {
        console.log('agy 1.5.18');
        process.exit(0);
      }
      if (args.includes('--help')) {
        console.log('acp --print stream-json');
        process.exit(0);
      }
      if (args[0] === 'acp' && args[1] === '--login') {
        console.log('Visit the URL below to sign in:');
        console.log(${JSON.stringify(expectedUrl)});
        const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
        rl.once('line', (line) => {
          writeFileSync(${JSON.stringify(captureFile)}, JSON.stringify({
            args,
            home: process.env.HOME,
            geminiHome: process.env.GEMINI_HOME,
            hasOpenAI: Boolean(process.env.OPENAI_API_KEY),
            hasGoogle: Boolean(process.env.GOOGLE_API_KEY),
            answer: line,
          }));
          rl.close();
          process.exit(0);
        });
      } else {
        process.exit(0);
      }
      `,
    );
    writeFileSync(stubBin, `#!/bin/sh\nexec "${process.execPath}" "${stubJs}" "$@"\n`);
    chmodSync(stubBin, 0o755);

    const { service, origin } = await startService(root, { agyPath: stubBin });
    try {
      const clientA = new Client(origin);
      const clientB = new Client(origin);
      await clientA.login();
      await clientB.login();

      const startRes = await clientA.startLoginRaw('personal');
      assert.equal(startRes.status, 200);
      const flow = startRes.body as LoginSessionState;
      assert.equal(flow.accountId, 'personal');
      assert.equal(flow.profileId, 'account-a');
      assert.equal(flow.phase, 'waiting-code');
      assert.equal(flow.authUrl, expectedUrl);

      // Runtime status exposes minimal activeLogin without authUrl or flowId
      const status = await clientA.runtimeStatus();
      assert.deepEqual(status.activeLogin, {
        accountId: 'personal',
        profileId: 'account-a',
        provider: 'antigravity',
        phase: 'waiting-code',
      });
      assert.equal(JSON.stringify(status).includes(expectedUrl), false);
      assert.equal(JSON.stringify(status).includes(flow.flowId), false);

      // Different session cannot inspect authUrl or hijack login
      const otherStatus = await clientB.getLoginStatus('personal');
      assert.equal(otherStatus.flow, null);

      const concurrentRes = await clientB.startLoginRaw('work');
      assert.equal(concurrentRes.status, 409);
      assert.equal((concurrentRes.body as { code: string }).code, 'LOGIN_IN_PROGRESS');

      // Malformed answer returns 400 without terminating the active flow
      const badComplete = await clientA.completeLoginRaw('personal', {
        flowId: flow.flowId,
        answer: 'https://evil.example.com/oauth-callback?code=bad',
      });
      assert.equal(badComplete.status, 400);
      const stillWaiting = await clientA.getLoginStatus('personal');
      assert.equal(stillWaiting.flow?.phase, 'waiting-code');

      // Valid callback URL completes flow cleanly
      const callbackAnswer = 'https://antigravity.google/oauth-callback?state=state_secret_987&code=4%2F0TestCodeValue';
      const completeRes = await clientA.completeLoginRaw('personal', {
        flowId: flow.flowId,
        answer: callbackAnswer,
      });
      assert.equal(completeRes.status, 200);
      const doneFlow = completeRes.body as LoginSessionState;
      assert.equal(doneFlow.phase, 'signed-in');
      assert.equal(doneFlow.authUrl, undefined);

      const captured = JSON.parse(readFileSync(captureFile, 'utf8')) as {
        args: string[];
        home: string;
        geminiHome: string;
        hasOpenAI: boolean;
        hasGoogle: boolean;
        answer: string;
      };
      assert.deepEqual(captured.args, ['acp', '--login']);
      assert.ok(captured.home.endsWith('/profiles/account-a'));
      assert.ok(captured.geminiHome.endsWith('/profiles/account-a/.gemini'));
      assert.equal(captured.hasOpenAI, false);
      assert.equal(captured.hasGoogle, false);
      assert.equal(captured.answer, callbackAnswer);

      // Confirm no OAuth URL, state, or code was written to workspace.db
      const dbRaw = readFileSync(join(root, 'workspace.db'), 'latin1');
      assert.equal(dbRaw.includes('state_secret_987'), false);
      assert.equal(dbRaw.includes('0TestCodeValue'), false);
      assert.equal(dbRaw.includes('accounts.google.com'), false);
    } finally {
      await service.close();
    }
  } finally {
    if (prevOpenAi === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = prevOpenAi;
    if (prevGoogle === undefined) delete process.env.GOOGLE_API_KEY;
    else process.env.GOOGLE_API_KEY = prevGoogle;
    rmSync(root, { recursive: true, force: true });
    rmSync(stubDir, { recursive: true, force: true });
  }
});

test('in-app Google sign-in supports cancel and redacts sensitive output on failure', async () => {
  const root = makeTempRoot();
  const stubDir = makeTempRoot('agentdeck-login-fail-');
  try {
    const stubJs = join(stubDir, 'agy-login-fail.mjs');
    const stubBin = join(stubDir, 'agy');
    writeFileSync(
      stubJs,
      `
      const args = process.argv.slice(2);
      if (args[0] === 'acp' && args[1] === '--login') {
        if (process.env.HOME?.includes('account-b')) {
          console.error('Auth failed: token ya29.super_secret_leaked_token and https://accounts.google.com/o/oauth2/v2/auth?state=leak');
          process.exit(1);
        }
        console.log('https://accounts.google.com/o/oauth2/v2/auth?client_id=agentdeck&redirect_uri=https%3A%2F%2Fantigravity.google%2Foauth-callback&response_type=code&state=cancel_state');
        setTimeout(() => process.exit(0), 20000);
      } else {
        process.exit(0);
      }
      `,
    );
    writeFileSync(stubBin, `#!/bin/sh\nexec "${process.execPath}" "${stubJs}" "$@"\n`);
    chmodSync(stubBin, 0o755);

    const { service, origin } = await startService(root, { agyPath: stubBin });
    try {
      const client = new Client(origin);
      await client.login();

      // Cancel flow cleanly terminates child and clears activeLogin
      const started = await client.startLoginRaw('personal');
      assert.equal(started.status, 200);
      const flowId = (started.body as LoginSessionState).flowId;
      const cancelled = await client.cancelLoginRaw('personal', { flowId });
      assert.equal(cancelled.status, 200);
      assert.equal((cancelled.body as { cancelled: boolean }).cancelled, true);

      const statusAfterCancel = await client.runtimeStatus();
      assert.equal(statusAfterCancel.activeLogin, null);

      // Failed flow on work (account-b) redacts tokens & never leaks OAuth URLs
      const failedStart = await client.startLoginRaw('work');
      assert.equal(failedStart.status, 200);
      const failedFlow = failedStart.body as LoginSessionState;
      assert.equal(failedFlow.phase, 'failed');
      assert.equal(failedFlow.message.includes('ya29.super_secret_leaked_token'), false);
      assert.equal(failedFlow.message.includes('accounts.google.com'), false);
      assert.ok(failedFlow.message.includes('[credential redacted]') || failedFlow.message.includes('Auth failed'));
    } finally {
      await service.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(stubDir, { recursive: true, force: true });
  }
});

test('Claude and Codex URL & device-code extractors strictly accept official provider links', () => {
  const claudeCodeUrl =
    'https://claude.com/cai/oauth/authorize?code=true&client_id=test&response_type=code&redirect_uri=https%3A%2F%2Fplatform.claude.com%2Foauth%2Fcode%2Fcallback&state=claude_state_1';
  assert.deepEqual(extractClaudeSignInUrl(`If the browser didn't open, visit: ${claudeCodeUrl}`), {
    authUrl: claudeCodeUrl,
    needsCodeInput: true,
  });
  const claudeLocalUrl =
    'https://claude.ai/oauth/authorize?client_id=test&response_type=code&redirect_uri=http%3A%2F%2F127.0.0.1%3A54321%2Fcallback&state=local_state';
  assert.deepEqual(extractClaudeSignInUrl(claudeLocalUrl), {
    authUrl: claudeLocalUrl,
    needsCodeInput: false,
  });
  assert.equal(
    extractClaudeSignInUrl('https://evil.example.com/cai/oauth/authorize?response_type=code&redirect_uri=https%3A%2F%2Fplatform.claude.com%2Foauth%2Fcode%2Fcallback&state=x'),
    null,
  );
  assert.equal(validateClaudeLoginAnswer('code_abc#state_xyz'), 'code_abc#state_xyz');
  assert.equal(
    validateClaudeLoginAnswer('https://platform.claude.com/oauth/code/callback?code=abc&state=xyz'),
    'https://platform.claude.com/oauth/code/callback?code=abc&state=xyz',
  );
  assert.equal(validateClaudeLoginAnswer('https://evil.example.com/oauth/code/callback?code=abc'), null);

  const codexBrowserUrl =
    'https://auth.openai.com/oauth/authorize?response_type=code&client_id=app_test&redirect_uri=http%3A%2F%2F127.0.0.1%3A1455%2Fauth%2Fcallback&state=codex_state_1';
  assert.deepEqual(extractCodexSignInUrl(codexBrowserUrl), {
    authUrl: codexBrowserUrl,
    isDeviceAuth: false,
  });
  assert.deepEqual(extractCodexSignInUrl('   \x1b[94mhttps://auth.openai.com/codex/device\x1b[0m'), {
    authUrl: 'https://auth.openai.com/codex/device',
    isDeviceAuth: true,
  });
  assert.equal(extractCodexSignInUrl('https://evil.example.com/codex/device'), null);
  assert.equal(extractCodexDeviceCode('   \x1b[94m7KVL-V63LP\x1b[0m\n'), '7KVL-V63LP');
  assert.equal(extractCodexDeviceCode('not a device code'), null);
});

test('in-app Claude sign-in spawns isolated claude auth login, protects session, and stores zero OAuth secrets', async () => {
  const root = makeTempRoot();
  const stubDir = makeTempRoot('agentdeck-claude-login-stub-');
  const prevAnthropic = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = 'sk-ant-host-secret-must-not-leak';

  try {
    const captureFile = join(stubDir, 'claude-captured.json');
    const stubJs = join(stubDir, 'claude-login-stub.mjs');
    const stubBin = join(stubDir, 'claude');
    const expectedUrl =
      'https://claude.com/cai/oauth/authorize?code=true&client_id=agentdeck&response_type=code&redirect_uri=https%3A%2F%2Fplatform.claude.com%2Foauth%2Fcode%2Fcallback&state=claude_secret_state';

    writeFileSync(
      stubJs,
      `
      import { writeFileSync } from 'node:fs';
      import * as readline from 'node:readline';

      const args = process.argv.slice(2);
      if (args.includes('--version')) {
        console.log('2.1.283 (Claude Code)');
        process.exit(0);
      }
      if (args[0] === 'auth' && args[1] === 'login') {
        console.log('Opening browser to sign in…');
        console.log('If the browser did not open, visit: ' + ${JSON.stringify(expectedUrl)});
        process.stdout.write('Paste code here if prompted > ');
        const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
        rl.once('line', (line) => {
          writeFileSync(${JSON.stringify(captureFile)}, JSON.stringify({
            args,
            home: process.env.HOME,
            claudeConfigDir: process.env.CLAUDE_CONFIG_DIR,
            hasAnthropicKey: Boolean(process.env.ANTHROPIC_API_KEY),
            answer: line,
          }));
          rl.close();
          process.exit(0);
        });
      } else {
        process.exit(0);
      }
      `,
    );
    writeFileSync(stubBin, `#!/bin/sh\nexec "${process.execPath}" "${stubJs}" "$@"\n`);
    chmodSync(stubBin, 0o755);

    const { service, origin } = await startService(root, { claudePath: stubBin });
    try {
      const client = new Client(origin);
      await client.login();
      let snap = await client.workspace();
      snap = await client.command(snap.version, {
        type: 'account.create',
        id: 'claude-main',
        name: 'Claude Pro',
        provider: 'claude',
      });
      const created = snap.state.accounts.find((a) => a.id === 'claude-main');
      assert.equal(created?.provider, 'claude');

      const startRes = await client.startLoginRaw('claude-main', { provider: 'claude' });
      assert.equal(startRes.status, 200);
      const flow = startRes.body as LoginSessionState;
      assert.equal(flow.provider, 'claude');
      assert.equal(flow.phase, 'waiting-code');
      assert.equal(flow.needsCodeInput, true);
      assert.equal(flow.authUrl, expectedUrl);

      const completeRes = await client.completeLoginRaw('claude-main', {
        flowId: flow.flowId,
        answer: 'auth_code_123#claude_secret_state',
      });
      assert.equal(completeRes.status, 200);
      const doneFlow = completeRes.body as LoginSessionState;
      assert.equal(doneFlow.phase, 'signed-in');
      assert.equal(doneFlow.authUrl, undefined);

      const captured = JSON.parse(readFileSync(captureFile, 'utf8')) as {
        args: string[];
        home: string;
        claudeConfigDir: string;
        hasAnthropicKey: boolean;
        answer: string;
      };
      assert.deepEqual(captured.args, ['auth', 'login']);
      assert.ok(captured.claudeConfigDir.endsWith(`/${created?.profileId}/.claude`));
      assert.equal(captured.hasAnthropicKey, false);
      assert.equal(captured.answer, 'auth_code_123#claude_secret_state');

      const dbRaw = readFileSync(join(root, 'workspace.db'), 'latin1');
      assert.equal(dbRaw.includes('claude_secret_state'), false);
      assert.equal(dbRaw.includes('auth_code_123'), false);
    } finally {
      await service.close();
    }
  } finally {
    if (prevAnthropic === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = prevAnthropic;
    rmSync(root, { recursive: true, force: true });
    rmSync(stubDir, { recursive: true, force: true });
  }
});

test('in-app Codex sign-in supports browser OAuth, device-code ANSI parsing, and provider switching', async () => {
  const root = makeTempRoot();
  const stubDir = makeTempRoot('agentdeck-codex-login-stub-');
  const prevOpenAi = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = 'sk-proj-host-secret-must-not-leak';

  try {
    const captureFile = join(stubDir, 'codex-captured.json');
    const stubJs = join(stubDir, 'codex-login-stub.mjs');
    const stubBin = join(stubDir, 'codex');
    const browserUrl =
      'https://auth.openai.com/oauth/authorize?response_type=code&client_id=app_test&redirect_uri=http%3A%2F%2F127.0.0.1%3A1455%2Fauth%2Fcallback&state=codex_secret_state';

    writeFileSync(
      stubJs,
      `
      import { existsSync, writeFileSync } from 'node:fs';
      const args = process.argv.slice(2);
      if (args.includes('--version')) {
        console.log('codex-cli 0.168.0');
        process.exit(0);
      }
      if (args[0] === 'login' && args[1] === '--device-auth') {
        console.log('1. Open this link in your browser and sign in to your account');
        console.log('   \\x1b[94mhttps://auth.openai.com/codex/device\\x1b[0m');
        console.log('2. Enter this one-time code');
        console.log('   \\x1b[94m7KVL-V63LP\\x1b[0m');
        setTimeout(() => process.exit(0), 250);
      } else if (args[0] === 'login') {
        writeFileSync(${JSON.stringify(captureFile)}, JSON.stringify({
          args,
          codexHome: process.env.CODEX_HOME,
          codexHomeExists: existsSync(process.env.CODEX_HOME || ''),
          hasOpenAiKey: Boolean(process.env.OPENAI_API_KEY),
        }));
        console.error(${JSON.stringify(browserUrl)});
        setTimeout(() => process.exit(0), 250);
      } else {
        process.exit(0);
      }
      `,
    );
    writeFileSync(stubBin, `#!/bin/sh\nexec "${process.execPath}" "${stubJs}" "$@"\n`);
    chmodSync(stubBin, 0o755);

    const { service, origin } = await startService(root, { codexPath: stubBin });
    try {
      const client = new Client(origin);
      await client.login();

      // Switch existing account during login to codex browser OAuth
      const startBrowser = await client.startLoginRaw('personal', { provider: 'codex', method: 'browser' });
      assert.equal(startBrowser.status, 200);
      const browserFlow = startBrowser.body as LoginSessionState;
      assert.equal(browserFlow.provider, 'codex');
      assert.equal(browserFlow.phase, 'waiting-browser');
      assert.equal(browserFlow.needsCodeInput, false);
      assert.equal(browserFlow.authUrl, browserUrl);

      // Wait for child to finish and verify polling reports signed-in
      await new Promise((r) => setTimeout(r, 400));
      const afterBrowser = await client.getLoginStatus('personal');
      assert.equal(afterBrowser.flow?.phase, 'signed-in');
      assert.equal(afterBrowser.flow?.authUrl, undefined);

      const captured = JSON.parse(readFileSync(captureFile, 'utf8')) as {
        args: string[];
        codexHome: string;
        codexHomeExists: boolean;
        hasOpenAiKey: boolean;
      };
      assert.deepEqual(captured.args, ['login']);
      assert.ok(captured.codexHome.endsWith('/profiles/account-a/.codex'));
      assert.equal(captured.codexHomeExists, true);
      assert.equal(captured.hasOpenAiKey, false);

      // Device-code flow captures deviceCode and auto-completes
      const startDevice = await client.startLoginRaw('work', { provider: 'codex', method: 'device-code' });
      assert.equal(startDevice.status, 200);
      const deviceFlow = startDevice.body as LoginSessionState;
      assert.equal(deviceFlow.provider, 'codex');
      assert.equal(deviceFlow.method, 'device-code');
      assert.equal(deviceFlow.phase, 'waiting-browser');
      assert.equal(deviceFlow.authUrl, 'https://auth.openai.com/codex/device');
      assert.equal(deviceFlow.deviceCode, '7KVL-V63LP');

      await new Promise((r) => setTimeout(r, 400));
      const afterDevice = await client.getLoginStatus('work');
      assert.equal(afterDevice.flow?.phase, 'signed-in');
      assert.equal(afterDevice.flow?.deviceCode, undefined);

      // Confirm provider switch via account.auth.set
      const snap = await client.workspace();
      const updated = await client.command(snap.version, {
        type: 'account.auth.set',
        accountId: 'personal',
        authState: 'user-confirmed',
        provider: 'codex',
        cliVersion: '0.168.0',
      });
      const personal = updated.state.accounts.find((a) => a.id === 'personal');
      assert.equal(personal?.provider, 'codex');
      assert.equal(personal?.cliVersion, '0.168.0');
      assert.equal(personal?.authState, 'user-confirmed');

      const dbRaw = readFileSync(join(root, 'workspace.db'), 'latin1');
      assert.equal(dbRaw.includes('codex_secret_state'), false);
    } finally {
      await service.close();
    }
  } finally {
    if (prevOpenAi === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = prevOpenAi;
    rmSync(root, { recursive: true, force: true });
    rmSync(stubDir, { recursive: true, force: true });
  }
});
