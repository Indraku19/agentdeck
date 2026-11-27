import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import type { ActiveLoginSummary, LoginFlowPhase, LoginSessionState } from '../../../shared/types/commands.ts';
import { executable } from '../../core/doctor.ts';
import { DeckError } from '../../core/errors.ts';
import { candidateEnvironment, prepareProfile } from '../../core/profiles.ts';
import { redactSecrets } from '../../server/validation.ts';

const MAX_AUTH_CHARS = 16_384;
const MAX_ERROR_TAIL_CHARS = 4_096;
const DEFAULT_DEADLINE_MS = 5 * 60 * 1000;
const AGY_OAUTH_CALLBACK = 'https://antigravity.google/oauth-callback';
const GOOGLE_AUTH_PATHS = new Set(['/o/oauth2/auth', '/o/oauth2/v2/auth']);

export const ISOLATION_WARNING =
  'Separate HOME isolates files only, not macOS Keychain. Never weaken cmux socket security or copy raw OAuth tokens.';

function isActivePhase(phase: LoginFlowPhase): boolean {
  return phase === 'starting' || phase === 'waiting-code' || phase === 'verifying';
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref();
  });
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

/** Collapses and redacts any diagnostic error tail before surfacing to API/UI. */
export function sanitizeLoginError(raw: string, fallback: string): string {
  const cleaned = redactSecrets(raw.replace(/\s+/g, ' ').trim());
  if (!cleaned) return fallback;
  return cleaned.slice(0, 240);
}

type FlowRecord = {
  id: string;
  accountId: string;
  profileId: string;
  ownerSession: string;
  phase: LoginFlowPhase;
  authUrl?: string;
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
  private readonly deadlineMs: number;
  private readonly onStateChange?: () => void;
  private active: FlowRecord | null = null;

  constructor(options: {
    dataRoot: string;
    agyPath?: string | null;
    deadlineMs?: number;
    onStateChange?: () => void;
  }) {
    this.dataRoot = options.dataRoot;
    this.agyPath = options.agyPath;
    this.deadlineMs = options.deadlineMs ?? DEFAULT_DEADLINE_MS;
    this.onStateChange = options.onStateChange;
  }

  summary(): ActiveLoginSummary | null {
    if (!this.active || !isActivePhase(this.active.phase)) return null;
    return {
      accountId: this.active.accountId,
      profileId: this.active.profileId,
      phase: this.active.phase,
    };
  }

  private toSessionState(flow: FlowRecord, ownerSession: string): LoginSessionState {
    const canSeeUrl = flow.ownerSession === ownerSession && flow.phase === 'waiting-code' && Boolean(flow.authUrl);
    return {
      flowId: flow.id,
      accountId: flow.accountId,
      profileId: flow.profileId,
      phase: flow.phase,
      ...(canSeeUrl ? { authUrl: flow.authUrl } : {}),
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

  async start(input: {
    accountId: string;
    profileId: string;
    ownerSession: string;
    waitMs?: number;
  }): Promise<LoginSessionState> {
    if (this.active && isActivePhase(this.active.phase)) {
      if (this.active.accountId === input.accountId && this.active.ownerSession === input.ownerSession) {
        return this.toSessionState(this.active, input.ownerSession);
      }
      throw new DeckError(
        'LOGIN_IN_PROGRESS',
        'Another Antigravity sign-in is already in progress. Finish or cancel it first.',
      );
    }

    const agyBinary = this.agyPath === undefined ? executable('agy') : this.agyPath;
    if (!agyBinary) {
      throw new DeckError('RUNTIME_UNAVAILABLE', 'Official agy CLI is not available on this machine.');
    }

    const paths = prepareProfile(this.dataRoot, input.profileId);
    const env = candidateEnvironment(this.dataRoot, input.profileId, process.env);

    let readyResolve!: () => void;
    const readyPromise = new Promise<void>((resolve) => {
      readyResolve = resolve;
    });
    let doneResolve!: () => void;
    const donePromise = new Promise<void>((resolve) => {
      doneResolve = resolve;
    });

    const child = spawn(agyBinary, ['acp', '--login'], {
      cwd: paths.workspace,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    child.stdin.on('error', () => {
      // Ignore EPIPE when CLI exits early.
    });

    const flow: FlowRecord = {
      id: randomUUID(),
      accountId: input.accountId,
      profileId: input.profileId,
      ownerSession: input.ownerSession,
      phase: 'starting',
      message: 'Preparing official Google sign-in…',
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
      const link = extractGoogleSignInUrl(line);
      if (link) {
        if (!isActivePhase(flow.phase)) return;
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

      const redactedLine = redactSecrets(line.trim());
      if (redactedLine && !/accounts\.google\.com|oauth-callback/i.test(redactedLine)) {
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
      flow.message = 'Google sign-in session expired before completion. Start a new sign-in.';
      flow.readyResolve();
      this.terminateChild(flow);
      this.onStateChange?.();
    }, this.deadlineMs);
    flow.deadlineTimer.unref();

    child.on('error', (err) => {
      if (flow.deadlineTimer) clearTimeout(flow.deadlineTimer);
      if (flow.killTimer) clearTimeout(flow.killTimer);
      flow.authUrl = undefined;
      if (isActivePhase(flow.phase)) {
        flow.phase = 'failed';
        flow.message = sanitizeLoginError(err.message, 'Failed to launch official agy login.');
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

      if (isActivePhase(flow.phase)) {
        if (code === 0) {
          flow.phase = 'signed-in';
          flow.message = 'Google sign-in completed. Confirm this account to enable runtime dispatch.';
        } else {
          flow.phase = 'failed';
          flow.message = sanitizeLoginError(
            flow.errorTail,
            `Official agy login exited with status ${code ?? 'unknown'}.`,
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
      throw new DeckError('LOGIN_IN_PROGRESS', 'Verification code was already submitted. Waiting for Antigravity to finish.');
    }
    if (flow.phase !== 'waiting-code') {
      throw new DeckError('LOGIN_NOT_ACTIVE', 'Sign-in is not waiting for a verification code.');
    }

    const validated = validateLoginAnswer(input.answer);
    if (!validated) {
      throw new DeckError(
        'INVALID_COMMAND',
        'Paste the verification code shown by Google, or the full https://antigravity.google/oauth-callback URL.',
      );
    }

    flow.answered = true;
    flow.phase = 'verifying';
    flow.authUrl = undefined;
    flow.message = 'Verifying sign-in with official Antigravity CLI…';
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
      this.terminateChild(flow);
    }
    this.active = null;
  }
}
