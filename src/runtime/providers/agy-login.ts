import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import type { ActiveLoginSummary, LoginFlowPhase, LoginMethod, LoginSessionState } from '../../../shared/types/commands.ts';
import { isApiKeyProvider, providerDisplayName } from '../../../shared/types/workspace.ts';
import type { AccountProvider } from '../../../shared/types/workspace.ts';
import { executable } from '../../core/doctor.ts';
import { DeckError } from '../../core/errors.ts';
import { candidateEnvironment, prepareProfile } from '../../core/profiles.ts';
import { redactSecrets } from '../../server/validation.ts';

const MAX_AUTH_CHARS = 16_384;
const MAX_ERROR_TAIL_CHARS = 4_096;
const DEFAULT_DEADLINE_MS = 5 * 60 * 1000;
const AGY_OAUTH_CALLBACK = 'https://antigravity.google/oauth-callback';
const GOOGLE_AUTH_PATHS = new Set(['/o/oauth2/auth', '/o/oauth2/v2/auth']);
const CLAUDE_AUTH_ORIGINS = new Set([
  'https://claude.com',
  'https://claude.ai',
  'https://platform.claude.com',
  'https://console.anthropic.com',
]);
const CLAUDE_AUTH_PATHS = new Set(['/cai/oauth/authorize', '/oauth/authorize']);
const CLAUDE_CODE_CALLBACKS = new Set([
  'https://platform.claude.com/oauth/code/callback',
  'https://console.anthropic.com/oauth/code/callback',
]);

export const ISOLATION_WARNING =
  'Separate HOME isolates files only, not macOS Keychain. Never weaken cmux socket security or copy raw OAuth tokens.';

function isActivePhase(phase: LoginFlowPhase): boolean {
  return phase === 'starting' || phase === 'waiting-code' || phase === 'waiting-browser' || phase === 'verifying';
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref();
  });
}

/** Strips ANSI CSI/OSC escape sequences from CLI output lines. */
export function stripAnsi(raw: string): string {
  return raw
    .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '');
}

function findHttpsToken(line: string): string | null {
  const cleaned = stripAnsi(line).trim();
  if (!cleaned) return null;
  const match = /https:\/\/\S+/i.exec(cleaned);
  return match ? match[0].replace(/[),.;]+$/, '') : null;
}

function isLocalhostCallback(rawUri: string): boolean {
  if (!URL.canParse(rawUri)) return false;
  const parsed = new URL(rawUri);
  return (
    parsed.protocol === 'http:' &&
    (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') &&
    Boolean(parsed.port)
  );
}

/** Extracts an official Google OAuth authorization link emitted by `agy acp --login`. */
export function extractGoogleSignInUrl(line: string): string | null {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > MAX_AUTH_CHARS || /\s/.test(trimmed) || !URL.canParse(trimmed)) {
    return null;
  }
  const url = new URL(trimmed);
  const singleParam = (key: string): string => {
    const values = url.searchParams.getAll(key);
    return values.length === 1 ? values[0] ?? '' : '';
  };
  if (
    url.origin !== 'https://accounts.google.com' ||
    !GOOGLE_AUTH_PATHS.has(url.pathname) ||
    url.username ||
    url.password ||
    url.hash ||
    singleParam('response_type') !== 'code' ||
    singleParam('redirect_uri') !== AGY_OAUTH_CALLBACK ||
    !/^\S{1,512}$/.test(singleParam('state'))
  ) {
    return null;
  }
  return trimmed;
}

/** Extracts an official Anthropic OAuth authorization link emitted by `claude auth login`. */
export function extractClaudeSignInUrl(line: string): { authUrl: string; needsCodeInput: boolean } | null {
  const candidate = findHttpsToken(line);
  if (!candidate || candidate.length > MAX_AUTH_CHARS || /\s/.test(candidate) || !URL.canParse(candidate)) {
    return null;
  }
  const url = new URL(candidate);
  const singleParam = (key: string): string => {
    const values = url.searchParams.getAll(key);
    return values.length === 1 ? values[0] ?? '' : '';
  };
  const redirectUri = singleParam('redirect_uri');
  const validRedirect = CLAUDE_CODE_CALLBACKS.has(redirectUri) || isLocalhostCallback(redirectUri);
  if (
    !CLAUDE_AUTH_ORIGINS.has(url.origin) ||
    !CLAUDE_AUTH_PATHS.has(url.pathname) ||
    url.username ||
    url.password ||
    url.hash ||
    singleParam('response_type') !== 'code' ||
    !validRedirect ||
    !/^\S{1,512}$/.test(singleParam('state'))
  ) {
    return null;
  }
  return {
    authUrl: candidate,
    needsCodeInput: !isLocalhostCallback(redirectUri),
  };
}

/** Extracts an official OpenAI/Codex OAuth or device-code link emitted by `codex login`. */
export function extractCodexSignInUrl(line: string): { authUrl: string; isDeviceAuth: boolean } | null {
  const candidate = findHttpsToken(line);
  if (!candidate || candidate.length > MAX_AUTH_CHARS || /\s/.test(candidate) || !URL.canParse(candidate)) {
    return null;
  }
  const url = new URL(candidate);
  if (url.origin !== 'https://auth.openai.com' || url.username || url.password || url.hash) {
    return null;
  }
  if (url.pathname === '/codex/device' && !url.search) {
    return { authUrl: candidate, isDeviceAuth: true };
  }
  const singleParam = (key: string): string => {
    const values = url.searchParams.getAll(key);
    return values.length === 1 ? values[0] ?? '' : '';
  };
  const redirectUri = singleParam('redirect_uri');
  if (
    url.pathname !== '/oauth/authorize' ||
    singleParam('response_type') !== 'code' ||
    !isLocalhostCallback(redirectUri) ||
    !/^\S{1,512}$/.test(singleParam('state'))
  ) {
    return null;
  }
  const parsedRedirect = new URL(redirectUri);
  if (parsedRedirect.pathname !== '/auth/callback') {
    return null;
  }
  return { authUrl: candidate, isDeviceAuth: false };
}

/** Extracts a standalone one-time device code emitted by `codex login --device-auth`. */
export function extractCodexDeviceCode(line: string): string | null {
  const cleaned = stripAnsi(line).trim();
  const match = /^([A-Z0-9]{4,5}-[A-Z0-9]{4,5})$/.exec(cleaned);
  return match ? match[1] : null;
}

/** Validates either a pasted authorization code or the full Antigravity OAuth callback URL. */
export function validateLoginAnswer(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_AUTH_CHARS) {
    return null;
  }
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      return null;
    }
  }
  if (!URL.canParse(trimmed)) {
    return /\s/.test(trimmed) ? null : trimmed;
  }
  const url = new URL(trimmed);
  if (`${url.origin}${url.pathname}` !== AGY_OAUTH_CALLBACK) {
    return null;
  }
  const authCode = url.searchParams.get('code')?.trim() ?? '';
  return authCode.length > 0 ? trimmed : null;
}

/** Validates a pasted Anthropic authorization code (`code` or `code#state`) or official callback URL. */
export function validateClaudeLoginAnswer(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_AUTH_CHARS) {
    return null;
  }
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      return null;
    }
  }
  if (!URL.canParse(trimmed)) {
    return /\s/.test(trimmed) ? null : trimmed;
  }
  const url = new URL(trimmed);
  if (!CLAUDE_CODE_CALLBACKS.has(`${url.origin}${url.pathname}`)) {
    return null;
  }
  const authCode = url.searchParams.get('code')?.trim() ?? '';
  return authCode.length > 0 ? trimmed : null;
}

/** Collapses and redacts any diagnostic error tail before surfacing to API/UI. */
export function sanitizeLoginError(raw: string, fallback: string): string {
  const cleaned = redactSecrets(stripAnsi(raw).replace(/\s+/g, ' ').trim());
  if (!cleaned) return fallback;
  return cleaned.slice(0, 240);
}

type FlowRecord = {
  id: string;
  accountId: string;
  profileId: string;
  provider: AccountProvider;
  method: LoginMethod;
  ownerSession: string;
  phase: LoginFlowPhase;
  authUrl?: string;
  deviceCode?: string;
  message: string;
  child: ChildProcessWithoutNullStreams;
  answered: boolean;
  errorTail: string;
  deadlineTimer?: ReturnType<typeof setTimeout>;
  killTimer?: ReturnType<typeof setTimeout>;
  readyResolve: () => void;
  readyPromise: Promise<void>;
  doneResolve: () => void;
  donePromise: Promise<void>;
};

export class OfficialLoginManager {
  private readonly dataRoot: string;
  private readonly agyPath?: string | null;
  private readonly claudePath?: string | null;
  private readonly codexPath?: string | null;
  private readonly deadlineMs: number;
  private readonly onStateChange?: () => void;
  private active: FlowRecord | null = null;

  constructor(options: {
    dataRoot: string;
    agyPath?: string | null;
    claudePath?: string | null;
    codexPath?: string | null;
    deadlineMs?: number;
    onStateChange?: () => void;
  }) {
    this.dataRoot = options.dataRoot;
    this.agyPath = options.agyPath;
    this.claudePath = options.claudePath;
    this.codexPath = options.codexPath;
    this.deadlineMs = options.deadlineMs ?? DEFAULT_DEADLINE_MS;
    this.onStateChange = options.onStateChange;
  }

  summary(): ActiveLoginSummary | null {
    if (!this.active || !isActivePhase(this.active.phase)) return null;
    return {
      accountId: this.active.accountId,
      profileId: this.active.profileId,
      provider: this.active.provider,
      phase: this.active.phase,
    };
  }

  private toSessionState(flow: FlowRecord, ownerSession: string): LoginSessionState {
    const canSeeSecret =
      flow.ownerSession === ownerSession &&
      (flow.phase === 'waiting-code' || flow.phase === 'waiting-browser');
    return {
      flowId: flow.id,
      accountId: flow.accountId,
      profileId: flow.profileId,
      provider: flow.provider,
      phase: flow.phase,
      needsCodeInput: flow.phase === 'waiting-code',
      method: flow.method,
      ...(canSeeSecret && flow.authUrl ? { authUrl: flow.authUrl } : {}),
      ...(canSeeSecret && flow.deviceCode ? { deviceCode: flow.deviceCode } : {}),
      message: flow.message,
      warning: ISOLATION_WARNING,
    };
  }

  private terminateChild(flow: FlowRecord) {
    if (flow.killTimer) clearTimeout(flow.killTimer);
    try {
      flow.child.kill('SIGTERM');
    } catch {
      return;
    }
    flow.killTimer = setTimeout(() => {
      try {
        flow.child.kill('SIGKILL');
      } catch {
        // Ignore already-exited child.
      }
    }, 2000);
    flow.killTimer.unref();
  }

  private resolveBinaryAndArgs(provider: AccountProvider, method: LoginMethod): { binary: string; args: string[] } {
    if (isApiKeyProvider(provider)) {
      throw new DeckError('INVALID_COMMAND', 'API-key providers are configured with an API key, not CLI sign-in.');
    }
    if (provider === 'claude') {
      const binary = this.claudePath === undefined ? executable('claude') : this.claudePath;
      if (!binary) {
        throw new DeckError('RUNTIME_UNAVAILABLE', 'Official claude CLI is not available on this machine.');
      }
      return { binary, args: ['auth', 'login'] };
    }
    if (provider === 'codex') {
      const binary = this.codexPath === undefined ? executable('codex') : this.codexPath;
      if (!binary) {
        throw new DeckError('RUNTIME_UNAVAILABLE', 'Official codex CLI is not available on this machine.');
      }
      return { binary, args: method === 'device-code' ? ['login', '--device-auth'] : ['login'] };
    }
    const binary = this.agyPath === undefined ? executable('agy') : this.agyPath;
    if (!binary) {
      throw new DeckError('RUNTIME_UNAVAILABLE', 'Official agy CLI is not available on this machine.');
    }
    return { binary, args: ['acp', '--login'] };
  }

  async start(input: {
    accountId: string;
    profileId: string;
    provider?: AccountProvider;
    method?: LoginMethod;
    ownerSession: string;
    waitMs?: number;
  }): Promise<LoginSessionState> {
    const provider = input.provider ?? 'antigravity';
    const method: LoginMethod = provider === 'codex' ? (input.method ?? 'browser') : 'browser';

    if (this.active && isActivePhase(this.active.phase)) {
      if (
        this.active.accountId === input.accountId &&
        this.active.ownerSession === input.ownerSession &&
        this.active.provider === provider &&
        this.active.method === method
      ) {
        return this.toSessionState(this.active, input.ownerSession);
      }
      throw new DeckError(
        'LOGIN_IN_PROGRESS',
        `Another ${providerDisplayName(this.active.provider)} sign-in is already in progress. Finish or cancel it first.`,
      );
    }

    const { binary, args } = this.resolveBinaryAndArgs(provider, method);
    const paths = prepareProfile(this.dataRoot, input.profileId);
    const baseEnv = candidateEnvironment(this.dataRoot, input.profileId, process.env);
    const env =
      provider === 'antigravity'
        ? baseEnv
        : { ...baseEnv, BROWSER: '/usr/bin/false' };

    let readyResolve!: () => void;
    const readyPromise = new Promise<void>((resolve) => {
      readyResolve = resolve;
    });
    let doneResolve!: () => void;
    const donePromise = new Promise<void>((resolve) => {
      doneResolve = resolve;
    });

    const child = spawn(binary, args, {
      cwd: paths.workspace,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    child.stdin.on('error', () => {
      // Ignore EPIPE when CLI exits early.
    });

    const displayName = providerDisplayName(provider);
    const flow: FlowRecord = {
      id: randomUUID(),
      accountId: input.accountId,
      profileId: input.profileId,
      provider,
      method,
      ownerSession: input.ownerSession,
      phase: 'starting',
      message:
        provider === 'antigravity'
          ? 'Preparing official Google sign-in…'
          : `Preparing official ${displayName} sign-in…`,
      child,
      answered: false,
      errorTail: '',
      readyResolve,
      readyPromise,
      doneResolve,
      donePromise,
    };
    this.active = flow;
    this.onStateChange?.();

    const handleLine = (line: string) => {
      if (!isActivePhase(flow.phase)) return;

      if (flow.provider === 'antigravity') {
        const link = extractGoogleSignInUrl(line);
        if (link) {
          if (flow.authUrl && link !== flow.authUrl) {
            flow.phase = 'failed';
            flow.authUrl = undefined;
            flow.message = 'Antigravity emitted more than one sign-in request.';
            flow.readyResolve();
            this.terminateChild(flow);
            this.onStateChange?.();
            return;
          }
          if (!flow.authUrl) {
            flow.authUrl = link;
            flow.phase = 'waiting-code';
            flow.message = 'Open Google sign-in, then paste the verification code or callback URL below.';
            flow.readyResolve();
            this.onStateChange?.();
          }
          return;
        }
      } else if (flow.provider === 'claude') {
        const extracted = extractClaudeSignInUrl(line);
        if (extracted) {
          if (flow.authUrl && extracted.authUrl !== flow.authUrl) {
            flow.phase = 'failed';
            flow.authUrl = undefined;
            flow.message = 'Claude emitted more than one sign-in request.';
            flow.readyResolve();
            this.terminateChild(flow);
            this.onStateChange?.();
            return;
          }
          if (!flow.authUrl) {
            flow.authUrl = extracted.authUrl;
            flow.phase = extracted.needsCodeInput ? 'waiting-code' : 'waiting-browser';
            flow.message = extracted.needsCodeInput
              ? 'Open Claude sign-in, then paste the verification code or callback URL below.'
              : 'Open Claude sign-in in your browser and approve access. Waiting for completion…';
            flow.readyResolve();
            this.onStateChange?.();
          }
          return;
        }
      } else if (flow.provider === 'codex') {
        const extractedUrl = extractCodexSignInUrl(line);
        if (extractedUrl) {
          if (flow.authUrl && extractedUrl.authUrl !== flow.authUrl) {
            flow.phase = 'failed';
            flow.authUrl = undefined;
            flow.deviceCode = undefined;
            flow.message = 'Codex emitted more than one sign-in request.';
            flow.readyResolve();
            this.terminateChild(flow);
            this.onStateChange?.();
            return;
          }
          if (!flow.authUrl) {
            flow.authUrl = extractedUrl.authUrl;
            flow.phase = 'waiting-browser';
            flow.message = extractedUrl.isDeviceAuth
              ? 'Open the OpenAI device link and enter the one-time code shown below.'
              : 'Open OpenAI sign-in in your browser. Waiting for local callback…';
            if (!extractedUrl.isDeviceAuth || flow.deviceCode) {
              flow.readyResolve();
            }
            this.onStateChange?.();
          }
          return;
        }
        if (flow.method === 'device-code') {
          const code = extractCodexDeviceCode(line);
          if (code && !flow.deviceCode) {
            flow.deviceCode = code;
            if (flow.authUrl) {
              flow.phase = 'waiting-browser';
              flow.readyResolve();
            }
            this.onStateChange?.();
            return;
          }
        }
      }

      const redactedLine = redactSecrets(stripAnsi(line).trim());
      if (
        redactedLine &&
        !/accounts\.google\.com|oauth-callback|claude\.com|claude\.ai|platform\.claude\.com|console\.anthropic\.com|auth\.openai\.com/i.test(
          redactedLine,
        ) &&
        !/^[A-Z0-9]{4,5}-[A-Z0-9]{4,5}$/.test(redactedLine)
      ) {
        flow.errorTail = `${flow.errorTail}\n${redactedLine}`.slice(-MAX_ERROR_TAIL_CHARS);
      }
    };

    let stdoutPending = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdoutPending += chunk;
      const lines = stdoutPending.split(/\r?\n/);
      stdoutPending = lines.pop() ?? '';
      for (const line of lines) handleLine(line);
    });

    let stderrPending = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      stderrPending += chunk;
      const lines = stderrPending.split(/\r?\n/);
      stderrPending = lines.pop() ?? '';
      for (const line of lines) handleLine(line);
    });

    flow.deadlineTimer = setTimeout(() => {
      if (!isActivePhase(flow.phase)) return;
      flow.phase = 'expired';
      flow.authUrl = undefined;
      flow.deviceCode = undefined;
      flow.message = `${displayName} sign-in session expired before completion. Start a new sign-in.`;
      flow.readyResolve();
      this.terminateChild(flow);
      this.onStateChange?.();
    }, this.deadlineMs);
    flow.deadlineTimer.unref();

    child.on('error', (err) => {
      if (flow.deadlineTimer) clearTimeout(flow.deadlineTimer);
      if (flow.killTimer) clearTimeout(flow.killTimer);
      flow.authUrl = undefined;
      flow.deviceCode = undefined;
      if (isActivePhase(flow.phase)) {
        flow.phase = 'failed';
        flow.message = sanitizeLoginError(err.message, `Failed to launch official ${displayName} login.`);
      }
      flow.readyResolve();
      flow.doneResolve();
      this.onStateChange?.();
    });

    child.on('close', (code) => {
      if (flow.deadlineTimer) clearTimeout(flow.deadlineTimer);
      if (flow.killTimer) clearTimeout(flow.killTimer);
      if (stdoutPending.trim()) handleLine(stdoutPending);
      if (stderrPending.trim()) handleLine(stderrPending);
      stdoutPending = '';
      stderrPending = '';
      flow.authUrl = undefined;
      flow.deviceCode = undefined;

      if (isActivePhase(flow.phase)) {
        if (code === 0) {
          flow.phase = 'signed-in';
          flow.message = `${displayName} sign-in completed. Confirm this account to enable runtime dispatch.`;
        } else {
          flow.phase = 'failed';
          flow.message = sanitizeLoginError(
            flow.errorTail,
            `Official ${displayName} login exited with status ${code ?? 'unknown'}.`,
          );
        }
      }
      flow.readyResolve();
      flow.doneResolve();
      this.onStateChange?.();
    });

    await Promise.race([flow.readyPromise, delay(input.waitMs ?? 4500)]);
    return this.toSessionState(flow, input.ownerSession);
  }

  status(input: { accountId: string; ownerSession: string }): LoginSessionState | null {
    if (!this.active || this.active.accountId !== input.accountId || this.active.ownerSession !== input.ownerSession) {
      return null;
    }
    return this.toSessionState(this.active, input.ownerSession);
  }

  async complete(input: {
    accountId: string;
    ownerSession: string;
    flowId: string;
    answer: string;
    waitMs?: number;
  }): Promise<LoginSessionState> {
    const flow = this.active;
    if (!flow || flow.accountId !== input.accountId || flow.ownerSession !== input.ownerSession || flow.id !== input.flowId) {
      throw new DeckError('LOGIN_NOT_ACTIVE', 'This sign-in session is no longer active. Start a new sign-in.');
    }
    if (flow.answered) {
      throw new DeckError('LOGIN_IN_PROGRESS', 'Verification code was already submitted. Waiting for CLI to finish.');
    }
    if (flow.phase !== 'waiting-code') {
      throw new DeckError('LOGIN_NOT_ACTIVE', 'Sign-in is not waiting for a verification code.');
    }

    const validated =
      flow.provider === 'claude'
        ? validateClaudeLoginAnswer(input.answer)
        : flow.provider === 'antigravity'
          ? validateLoginAnswer(input.answer)
          : null;
    if (!validated) {
      throw new DeckError(
        'INVALID_COMMAND',
        flow.provider === 'claude'
          ? 'Paste the verification code shown by Claude, or the full callback URL.'
          : 'Paste the verification code shown by Google, or the full https://antigravity.google/oauth-callback URL.',
      );
    }

    flow.answered = true;
    flow.phase = 'verifying';
    flow.authUrl = undefined;
    flow.deviceCode = undefined;
    flow.message = `Verifying sign-in with official ${providerDisplayName(flow.provider)} CLI…`;
    flow.child.stdin.write(`${validated}\n`);
    flow.child.stdin.end();
    this.onStateChange?.();

    await Promise.race([flow.donePromise, delay(input.waitMs ?? 8000)]);
    return this.toSessionState(flow, input.ownerSession);
  }

  async cancel(input: {
    accountId: string;
    ownerSession: string;
    flowId?: string;
  }): Promise<{ cancelled: boolean; flowId: string }> {
    const flow = this.active;
    if (
      !flow ||
      flow.accountId !== input.accountId ||
      flow.ownerSession !== input.ownerSession ||
      (input.flowId && flow.id !== input.flowId)
    ) {
      throw new DeckError('LOGIN_NOT_ACTIVE', 'No active sign-in session to cancel.');
    }
    if (!isActivePhase(flow.phase)) {
      return { cancelled: true, flowId: flow.id };
    }

    if (flow.deadlineTimer) clearTimeout(flow.deadlineTimer);
    flow.phase = 'cancelled';
    flow.authUrl = undefined;
    flow.deviceCode = undefined;
    flow.message = 'Sign-in cancelled.';
    this.terminateChild(flow);
    await flow.donePromise;
    this.onStateChange?.();
    return { cancelled: true, flowId: flow.id };
  }

  close() {
    const flow = this.active;
    if (!flow) return;
    if (flow.deadlineTimer) clearTimeout(flow.deadlineTimer);
    if (isActivePhase(flow.phase)) {
      flow.phase = 'cancelled';
      flow.authUrl = undefined;
      flow.deviceCode = undefined;
      this.terminateChild(flow);
    }
    this.active = null;
  }
}
