import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { createWorkspaceService } from '../../src/server/http.ts';
import { extractGoogleSignInUrl, validateLoginAnswer } from '../../src/runtime/providers/agy-login.ts';
import type { LoginSessionState, RuntimeStatus } from '../../shared/types/commands.ts';

function makeTempRoot(prefix = 'agentdeck-login-') {
  return realpathSync(mkdtempSync(join(tmpdir(), prefix)));
}

async function startService(root: string, options: { agyPath?: string | null; loginDeadlineMs?: number } = {}) {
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
  async startLoginRaw(accountId: string) {
    const res = await fetch(`${this.origin}/api/accounts/${encodeURIComponent(accountId)}/login/start`, {
      method: 'POST',
      headers: { Origin: this.origin, Cookie: this.cookie, 'Content-Type': 'application/json' },
      body: '{}',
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
