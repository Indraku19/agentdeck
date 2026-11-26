import { randomUUID } from 'node:crypto';
import { existsSync, realpathSync } from 'node:fs';
import { Cmux } from '../cmux.ts';
import { executable } from '../doctor.ts';
import { DeckError } from '../errors.ts';
import { candidateCommand, shellQuote } from '../poc.ts';
import { prepareProfile, profilePaths } from '../profiles.ts';
import type { ActiveRunSummary, LoginLaunchResult, LoginSessionState, RuntimeStatus } from '../../shared/commands.ts';
import { formatTurnPrompt } from './agy-adapter.ts';
import type { RunningTurnHandle, RuntimeAdapter } from './agy-adapter.ts';
import { OfficialLoginManager } from './login.ts';
import type { WorkspaceStore } from './store.ts';

type ActiveRunRecord = {
  summary: ActiveRunSummary;
  handle: RunningTurnHandle;
  stopping: boolean;
};

export class WorkspaceRuntime {
  private readonly store: WorkspaceStore;
  private readonly adapter: RuntimeAdapter;
  private readonly cmuxFactory?: (binary: string) => Cmux;
  private readonly onStateChange?: (version: number) => void;
  private readonly loginManager: OfficialLoginManager;
  private readonly activeRuns = new Map<string, ActiveRunRecord>();

  constructor(options: {
    store: WorkspaceStore;
    adapter: RuntimeAdapter;
    agyPath?: string | null;
    loginDeadlineMs?: number;
    cmuxFactory?: (binary: string) => Cmux;
    onStateChange?: (version: number) => void;
    onRuntimeChange?: () => void;
  }) {
    this.store = options.store;
    this.adapter = options.adapter;
    this.cmuxFactory = options.cmuxFactory;
    this.onStateChange = options.onStateChange;
    this.loginManager = new OfficialLoginManager({
      dataRoot: options.store.root,
      agyPath: options.agyPath,
      deadlineMs: options.loginDeadlineMs,
      onStateChange: options.onRuntimeChange,
    });
  }

  status(): RuntimeStatus {
    const caps = this.adapter.capabilities();
    const snap = this.store.snapshot();
    const usageByAccount = this.store.usageSummaries();
    const confirmedCount = snap.state.accounts.filter((a) => a.authState === 'user-confirmed').length;
    const connected = caps.agyAvailable && confirmedCount > 0;
    const mode = connected ? this.adapter.mode : 'standby';

    let reason: string;
    if (!caps.agyAvailable) {
      reason = 'Official agy CLI was not detected on this machine. Instructions remain queued.';
    } else if (confirmedCount === 0) {
      reason = 'agy CLI detected, but no Antigravity account login is confirmed yet. Sign in with Google in Accounts.';
    } else {
      reason = `Runtime ready (${this.adapter.mode}) · ${confirmedCount} confirmed account${confirmedCount === 1 ? '' : 's'} · max 2 concurrent slots.`;
    }

    return {
      connected,
      mode,
      reason,
      agyAvailable: caps.agyAvailable,
      agyVersion: caps.agyVersion,
      acpSupported: caps.acpSupported,
      printSupported: caps.printSupported,
      cmuxAvailable: caps.cmuxAvailable,
      cmuxSocketReachable: caps.cmuxSocketReachable,
      maxConcurrency: 2,
      activeRuns: Array.from(this.activeRuns.values()).map((r) => ({ ...r.summary })),
      activeLogin: this.loginManager.summary(),
      usageByAccount,
    };
  }

  private resolveAccount(accountId: string) {
    const account = this.store.snapshot().state.accounts.find((a) => a.id === accountId);
    if (!account) throw new DeckError('ACCOUNT_NOT_FOUND', 'Account not found.');
    return account;
  }

  async startOfficialLogin(accountId: string, ownerSession: string): Promise<LoginSessionState> {
    const account = this.resolveAccount(accountId);
    return this.loginManager.start({
      accountId: account.id,
      profileId: account.profileId,
      ownerSession,
    });
  }

  getOfficialLoginStatus(accountId: string, ownerSession: string): LoginSessionState | null {
    const account = this.resolveAccount(accountId);
    return this.loginManager.status({
      accountId: account.id,
      ownerSession,
    });
  }

  async completeOfficialLogin(
    accountId: string,
    ownerSession: string,
    flowId: string,
    answer: string,
  ): Promise<LoginSessionState> {
    const account = this.resolveAccount(accountId);
    return this.loginManager.complete({
      accountId: account.id,
      ownerSession,
      flowId,
      answer,
    });
  }

  async cancelOfficialLogin(
    accountId: string,
    ownerSession: string,
    flowId?: string,
  ): Promise<{ cancelled: boolean; flowId: string }> {
    const account = this.resolveAccount(accountId);
    return this.loginManager.cancel({
      accountId: account.id,
      ownerSession,
      flowId,
    });
  }

  launchOfficialLogin(accountId: string): LoginLaunchResult {
    const snap = this.store.snapshot();
    const account = snap.state.accounts.find((a) => a.id === accountId);
    if (!account) throw new DeckError('ACCOUNT_NOT_FOUND', 'Account not found.');

    const paths = prepareProfile(this.store.root, account.profileId);
    const agyBinary = executable('agy') ?? '/usr/local/bin/agy';
    const command = candidateCommand(this.store.root, account.profileId, agyBinary, { cwd: paths.workspace });
    const sessionLabel = `AgentDeck:login:${account.profileId}`;
    const cmuxCommand = `cmux new-workspace --name ${shellQuote(sessionLabel)} --cwd ${shellQuote(paths.workspace)} --command ${shellQuote(command)}`;
    const warning =
      'Separate HOME isolates files only, not macOS Keychain. Never weaken cmux socket security or copy raw OAuth tokens.';

    const cmuxBin = executable('cmux') ?? (this.cmuxFactory ? '/opt/homebrew/bin/cmux' : null);
    if (cmuxBin) {
      try {
        const cmux = this.cmuxFactory ? this.cmuxFactory(cmuxBin) : new Cmux(cmuxBin);
        cmux.preflight();
        const target = cmux.create(`login-${account.profileId}-${randomUUID().slice(0, 8)}`, paths.workspace, command);
        return {
          accountId: account.id,
          profileId: account.profileId,
          launched: true,
          mode: 'cmux',
          command,
          cmuxCommand,
          cwd: paths.workspace,
          warning,
          reason: 'Official agy login terminal launched in cmux. Complete sign-in there, then confirm identity in Accounts.',
          target,
        };
      } catch {
        // Fall through to honest manual command output without weakening socket policy.
      }
    }

    return {
      accountId: account.id,
      profileId: account.profileId,
      launched: false,
      mode: 'manual-command',
      command,
      cmuxCommand,
      cwd: paths.workspace,
      warning,
      reason: 'cmux socket is unavailable from this server process. Run the isolated command inside a cmux terminal, then confirm identity in Accounts.',
    };
  }

  private prepareDispatch(input: { taskId?: string; dispatchId?: string; workflowMode?: 'plan' | 'accept-edits' | 'auto' }) {
    const snap = this.store.snapshot();
    const dispatches = this.store.queue();
    const targetDispatch = input.dispatchId
      ? dispatches.find((d) => d.id === input.dispatchId && d.state === 'queued')
      : [...dispatches].reverse().find((d) => d.taskId === input.taskId && d.state === 'queued');
    if (!targetDispatch) {
      throw new DeckError('NOT_QUEUED', 'No queued instruction found to dispatch.');
    }

    const task = snap.state.tasks.find((t) => t.id === targetDispatch.taskId);
    if (!task) throw new DeckError('TASK_NOT_FOUND', 'Task not found.');
    const account = snap.state.accounts.find((a) => a.id === targetDispatch.account);
    if (!account) throw new DeckError('ACCOUNT_NOT_FOUND', 'Account not found.');
    const proj = snap.state.projects.find((p) => p.id === task.project);
    if (!proj) throw new DeckError('PROJECT_NOT_FOUND', 'Project not found.');

    if (account.authState === 'collision-detected') {
      throw new DeckError('AUTH_COLLISION', 'Identity collision was reported for this account. Re-verify isolation before dispatching.');
    }
    if (account.authState !== 'user-confirmed') {
      throw new DeckError('AUTH_UNVERIFIED', 'Complete official login for this account and confirm its identity before dispatching.');
    }
    if (account.quotaStatus === 'limited') {
      throw new DeckError('ACCOUNT_LIMITED', 'This account hit a provider rate limit. Wait for reset, clear the limit, or hand off the task explicitly.');
    }
    if (task.blocked) {
      throw new DeckError('TASK_BLOCKED', 'This task is blocked. Resolve the blocker or review a handoff first.');
    }
    if (!this.adapter.capabilities().agyAvailable) {
      throw new DeckError('RUNTIME_UNAVAILABLE', 'Official agy CLI is not available on this machine.');
    }

    const packet = this.store.context(targetDispatch.contextId);
    const userMsg = task.messages.find((m) => m.id === targetDispatch.id);
    if (!userMsg) throw new DeckError('NOT_QUEUED', 'Queued instruction message not found.');

    const repoEntry = proj.repositories.find((r) => r.name === task.repo);
    const rawCwd = task.worktree?.path ?? repoEntry?.path ?? prepareProfile(this.store.root, account.profileId).workspace;
    if (!existsSync(rawCwd)) {
      throw new DeckError('INVALID_GIT_REPO', 'Working directory for this task does not exist on disk.');
    }
    const cwd = realpathSync(rawCwd);

    return {
      dispatch: targetDispatch,
      task,
      account,
      packet,
      instruction: userMsg.text,
      cwd,
      workflowMode: input.workflowMode ?? 'accept-edits',
    };
  }

  private launchPrepared(prepared: ReturnType<WorkspaceRuntime['prepareDispatch']>): ActiveRunSummary {
    const runId = randomUUID();
    const startedAt = new Date().toISOString();
    const summary: ActiveRunSummary = {
      runId,
      dispatchId: prepared.dispatch.id,
      taskId: prepared.task.id,
      projectId: prepared.task.project,
      repo: prepared.task.repo,
      accountId: prepared.account.id,
      profileId: prepared.account.profileId,
      mode: this.adapter.mode,
      state: 'running',
      cwd: prepared.cwd,
      startedAt,
      lastEvent: 'Started',
    };

    const versionAfterStart = this.store.markDispatchRunning(prepared.dispatch.id, prepared.task.id, startedAt);
    this.onStateChange?.(versionAfterStart);

    const assistantChunks: string[] = [];
    let conversationId = prepared.task.conversationId;
    let lastUsage: { inputTokens: number; outputTokens: number; cacheReadTokens?: number; totalTokens?: number; model?: string; durationMs?: number } | undefined;
    let rateLimit: { message: string; resetAt?: string | null } | undefined;
    let errorMessage: string | undefined;

    const record: ActiveRunRecord = {
      summary,
      handle: { stop: () => {} },
      stopping: false,
    };
    this.activeRuns.set(runId, record);

    const prompt = formatTurnPrompt(prepared.packet, prepared.instruction);
    try {
      record.handle = this.adapter.startTurn({
        runId,
        dispatchId: prepared.dispatch.id,
        taskId: prepared.task.id,
        accountId: prepared.account.id,
        profileId: prepared.account.profileId,
        cwd: prepared.cwd,
        prompt,
        workflowMode: prepared.workflowMode,
        conversationId,
        onEvent: (event) => {
          if (event.type === 'conversation') {
            conversationId = event.conversationId;
            return;
          }
          if (event.type === 'progress') {
            record.summary.lastEvent = event.summary;
            return;
          }
          if (event.type === 'assistant') {
            assistantChunks.push(event.text);
            record.summary.lastEvent = 'Responding';
            return;
          }
          if (event.type === 'usage') {
            lastUsage = {
              inputTokens: event.inputTokens,
              outputTokens: event.outputTokens,
              ...(event.cacheReadTokens !== undefined ? { cacheReadTokens: event.cacheReadTokens } : {}),
              totalTokens: event.totalTokens ?? event.inputTokens + event.outputTokens,
              ...(event.model ? { model: event.model } : {}),
              ...(event.durationMs !== undefined ? { durationMs: event.durationMs } : {}),
            };
            return;
          }
          if (event.type === 'rate-limit') {
            rateLimit = { message: event.message, resetAt: event.resetAt };
            record.summary.lastEvent = 'Rate limited';
            return;
          }
          if (event.type === 'error') {
            errorMessage = event.message;
            record.summary.lastEvent = 'Error';
            return;
          }
          if (event.type === 'exit') {
            this.activeRuns.delete(runId);
            const outcome = record.stopping
              ? 'cancelled'
              : rateLimit
                ? 'rate-limited'
                : event.code === 0 && !errorMessage
                  ? 'completed'
                  : 'failed';
            const assistantText = assistantChunks.join('\n\n').trim() || undefined;
            try {
              const nextVersion = this.store.finishDispatch({
                dispatchId: prepared.dispatch.id,
                taskId: prepared.task.id,
                accountId: prepared.account.id,
                contextId: prepared.packet.id,
                revision: prepared.packet.revision,
                outcome,
                assistantText,
                errorMessage: rateLimit?.message ?? errorMessage,
                conversationId,
                usage: lastUsage,
                resetAt: rateLimit?.resetAt ?? null,
              });
              this.onStateChange?.(nextVersion);
            } catch {
              // Ensure slot is never leaked even if DB write fails during shutdown.
            }
          }
        },
      });
    } catch (error) {
      this.activeRuns.delete(runId);
      const nextVersion = this.store.finishDispatch({
        dispatchId: prepared.dispatch.id,
        taskId: prepared.task.id,
        accountId: prepared.account.id,
        contextId: prepared.packet.id,
        revision: prepared.packet.revision,
        outcome: 'failed',
        errorMessage: error instanceof DeckError ? error.message : 'Failed to start provider process.',
      });
      this.onStateChange?.(nextVersion);
      throw error;
    }

    return { ...summary };
  }

  dispatch(input: { taskId?: string; dispatchId?: string; workflowMode?: 'plan' | 'accept-edits' | 'auto' }): ActiveRunSummary {
    if (this.activeRuns.size >= 2) {
      throw new DeckError('CAPACITY', 'Both agent slots (2/2) are currently running. Wait for a run to finish or stop one first.');
    }
    const prepared = this.prepareDispatch(input);
    for (const active of this.activeRuns.values()) {
      if (active.summary.accountId === prepared.account.id) {
        throw new DeckError('ACCOUNT_BUSY', 'This account already has an active run.');
      }
      if (active.summary.cwd === prepared.cwd) {
        throw new DeckError('WORKDIR_COLLISION', 'Another active run is already using this working directory. Create an isolated Git worktree for each task first.');
      }
    }
    return this.launchPrepared(prepared);
  }

  dispatchParallel(items: Array<{ taskId?: string; dispatchId?: string; workflowMode?: 'plan' | 'accept-edits' | 'auto' }>): ActiveRunSummary[] {
    if (!Array.isArray(items) || items.length < 1 || items.length > 2) {
      throw new DeckError('INVALID_COMMAND', 'Parallel dispatch accepts 1 or 2 instructions.');
    }
    if (this.activeRuns.size + items.length > 2) {
      throw new DeckError('CAPACITY', 'Not enough free agent slots (max 2 concurrent runs).');
    }
    const preparedList = items.map((item) => this.prepareDispatch(item));
    const seenAccounts = new Set<string>(Array.from(this.activeRuns.values()).map((r) => r.summary.accountId));
    const seenCwds = new Set<string>(Array.from(this.activeRuns.values()).map((r) => r.summary.cwd));
    const seenDispatches = new Set<string>();

    for (const prepared of preparedList) {
      if (seenDispatches.has(prepared.dispatch.id)) {
        throw new DeckError('INVALID_COMMAND', 'Duplicate instruction in parallel batch.');
      }
      seenDispatches.add(prepared.dispatch.id);
      if (seenAccounts.has(prepared.account.id)) {
        throw new DeckError('ACCOUNT_BUSY', 'Parallel runs require distinct accounts.');
      }
      seenAccounts.add(prepared.account.id);
      if (seenCwds.has(prepared.cwd)) {
        throw new DeckError('WORKDIR_COLLISION', 'Parallel runs require isolated working directories (use separate Git worktrees).');
      }
      seenCwds.add(prepared.cwd);
    }

    return preparedList.map((prepared) => this.launchPrepared(prepared));
  }

  stopRun(runId: string): { stopped: boolean; runId: string } {
    const active = this.activeRuns.get(runId);
    if (!active) throw new DeckError('RUN_NOT_FOUND', 'Active run not found.');
    active.stopping = true;
    active.handle.stop();
    return { stopped: true, runId };
  }

  close() {
    this.loginManager.close();
    for (const active of this.activeRuns.values()) {
      active.stopping = true;
      active.handle.stop();
    }
    this.activeRuns.clear();
  }
}
