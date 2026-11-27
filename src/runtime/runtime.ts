import { randomUUID } from 'node:crypto';
import { existsSync, realpathSync } from 'node:fs';
import { Cmux } from '../cli/cmux.ts';
import { executable } from '../core/doctor.ts';
import { DeckError } from '../core/errors.ts';
import { candidateCommand, shellQuote } from '../cli/poc.ts';
import { prepareProfile, profilePaths } from '../core/profiles.ts';
import type { ActiveRunSummary, CheckRun, LiveAccountQuota, LoginLaunchResult, LoginSessionState, RoomMessage, RuntimeStatus, WorkspaceCommand, WorkflowStepResult } from '../../shared/types/commands.ts';
import type { Project, Task, WorkflowMode } from '../../shared/types/workspace.ts';
import { formatTurnPrompt } from './providers/agy-adapter.ts';
import type { RunningTurnHandle, RuntimeAdapter } from './providers/agy-adapter.ts';
import { CheckRunner } from './checks.ts';
import { OfficialLoginManager } from './providers/agy-login.ts';
import { fetchLiveAccountQuota } from './providers/agy-quota.ts';
import type { QuotaFetcher } from './providers/agy-quota.ts';
import { GroupRoomCoordinator } from './room.ts';
import type { QueuedAgentInfo } from './room.ts';
import type { WorkspaceStore } from '../server/store.ts';

type ActiveRunRecord = {
  summary: ActiveRunSummary;
  handle: RunningTurnHandle;
  stopping: boolean;
};

export class WorkspaceRuntime {
  private readonly store: WorkspaceStore;
  private readonly adapter: RuntimeAdapter;
  private readonly agyPath?: string | null;
  private readonly quotaFetcher: QuotaFetcher;
  private readonly cmuxFactory?: (binary: string) => Cmux;
  private readonly onStateChange?: (version: number) => void;
  private readonly onRuntimeChange?: () => void;
  private readonly loginManager: OfficialLoginManager;
  private readonly checkRunner: CheckRunner;
  private readonly room: GroupRoomCoordinator;
  private readonly activeRuns = new Map<string, ActiveRunRecord>();
  private readonly liveQuota = new Map<string, LiveAccountQuota>();
  private readonly quotaInFlight = new Map<string, Promise<LiveAccountQuota>>();
  private readonly activeSchedulerProjects = new Set<string>();
  private readonly schedulerTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly ticking = new Set<string>();
  private lastTickAt: string | null = null;
  private lastSummary: string | null = null;

  constructor(options: {
    store: WorkspaceStore;
    adapter: RuntimeAdapter;
    agyPath?: string | null;
    quotaFetcher?: QuotaFetcher;
    loginDeadlineMs?: number;
    checkTimeoutMs?: number;
    cmuxFactory?: (binary: string) => Cmux;
    onStateChange?: (version: number) => void;
    onRuntimeChange?: () => void;
  }) {
    this.store = options.store;
    this.adapter = options.adapter;
    this.agyPath = options.agyPath;
    this.quotaFetcher = options.quotaFetcher ?? fetchLiveAccountQuota;
    this.cmuxFactory = options.cmuxFactory;
    this.onStateChange = options.onStateChange;
    this.onRuntimeChange = options.onRuntimeChange;
    this.checkRunner = new CheckRunner({ timeoutMs: options.checkTimeoutMs });
    this.loginManager = new OfficialLoginManager({
      dataRoot: options.store.root,
      agyPath: options.agyPath,
      deadlineMs: options.loginDeadlineMs,
      onStateChange: options.onRuntimeChange,
    });
    this.room = new GroupRoomCoordinator({
      store: this.store,
      adapter: this.adapter,
      getActiveTaskRunsCount: () => this.activeRuns.size,
      isAccountBusyInTaskRun: (accountId) =>
        Array.from(this.activeRuns.values()).some((r) => r.summary.accountId === accountId),
      onStateChange: options.onStateChange,
      onRuntimeChange: options.onRuntimeChange,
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
      activeChecks: this.checkRunner.activeSummaries(),
      activeRoomTurns: this.room.activeSummaries(),
      scheduler: {
        activeProjectIds: Array.from(this.activeSchedulerProjects),
        lastTickAt: this.lastTickAt,
        lastSummary: this.lastSummary,
      },
      activeLogin: this.loginManager.summary(),
      usageByAccount,
      liveQuotaByAccount: Object.fromEntries(
        snap.state.accounts
          .map((a) => [a.id, this.liveQuota.get(a.id)] as const)
          .filter((entry): entry is readonly [string, LiveAccountQuota] => Boolean(entry[1])),
      ),
    };
  }

  async refreshAccountQuota(accountId?: string): Promise<Record<string, LiveAccountQuota>> {
    const snap = this.store.snapshot();
    const targets = accountId
      ? [this.resolveAccount(accountId)]
      : snap.state.accounts;

    await Promise.all(
      targets.map(async (acc) => {
        if (acc.authState !== 'user-confirmed') {
          const entry: LiveAccountQuota = {
            accountId: acc.id,
            profileId: acc.profileId,
            status: 'unauthenticated',
            fetchedAt: new Date().toISOString(),
            groups: [],
          };
          this.liveQuota.set(acc.id, entry);
          return entry;
        }

        const existing = this.quotaInFlight.get(acc.id);
        if (existing) return existing;

        const promise = this.quotaFetcher({
          dataRoot: this.store.root,
          accountId: acc.id,
          profileId: acc.profileId,
          agyPath: this.agyPath,
        })
          .then((result) => {
            this.liveQuota.set(acc.id, result);
            return result;
          })
          .finally(() => {
            this.quotaInFlight.delete(acc.id);
          });

        this.quotaInFlight.set(acc.id, promise);
        return promise;
      }),
    );

    this.onRuntimeChange?.();
    return this.status().liveQuotaByAccount;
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
              this.onRuntimeChange?.();
              if (outcome === 'completed' && this.activeSchedulerProjects.has(prepared.task.project)) {
                const freshSnap = this.store.snapshot();
                const freshProj = freshSnap.state.projects.find((p) => p.id === prepared.task.project);
                const freshRepo = freshProj?.repositories.find((r) => r.name === prepared.task.repo);
                if (freshProj && this.resolveWorkflowMode(freshProj) === 'Automatic' && freshRepo?.checkCommand?.trim()) {
                  try {
                    this.runTaskCheck(prepared.task.id, freshRepo.checkCommand.trim());
                  } catch {
                    // Leave manual check available if check slots are busy.
                  }
                }
              }
              this.onWorkspaceChanged();
              this.room.pumpQueue();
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
    if (this.activeRuns.size + this.room.runningCount() >= 2) {
      throw new DeckError('CAPACITY', 'Both agent slots (2/2) are currently running. Wait for a run to finish or stop one first.');
    }
    const prepared = this.prepareDispatch(input);
    if (this.room.isAccountBusy(prepared.account.id)) {
      throw new DeckError('ACCOUNT_BUSY', 'This account is currently replying in Team room.');
    }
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
    if (this.activeRuns.size + this.room.runningCount() + items.length > 2) {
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
      if (seenAccounts.has(prepared.account.id) || this.room.isAccountBusy(prepared.account.id)) {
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

  private resolveWorkflowMode(project: Project): WorkflowMode {
    return project.workflowMode ?? 'Plan & approve';
  }

  runTaskCheck(taskId: string, command?: string): CheckRun {
    const snap = this.store.snapshot();
    const task = snap.state.tasks.find((t) => t.id === taskId);
    if (!task) throw new DeckError('TASK_NOT_FOUND', 'Task not found.');
    const proj = snap.state.projects.find((p) => p.id === task.project);
    if (!proj) throw new DeckError('PROJECT_NOT_FOUND', 'Project not found.');
    const repoEntry = proj.repositories.find((r) => r.name === task.repo);
    const rawCwd = task.worktree?.path ?? repoEntry?.path ?? null;
    if (!rawCwd) {
      throw new DeckError('NO_LINKED_REPO', 'Link a local Git repository or create a task worktree before running checks.');
    }
    if (!existsSync(rawCwd)) {
      throw new DeckError('INVALID_GIT_REPO', 'Working directory for this task does not exist on disk.');
    }
    const cwd = realpathSync(rawCwd);
    const resolvedCmd = (command ?? repoEntry?.checkCommand ?? '').trim();
    if (!resolvedCmd) {
      throw new DeckError('INVALID_COMMAND', 'Provide a check command or configure a default check command on the repository.');
    }

    const check = this.checkRunner.startCheck({
      taskId: task.id,
      projectId: proj.id,
      repo: task.repo,
      command: resolvedCmd,
      cwd,
      onComplete: (result) => {
        try {
          const nextVersion = this.store.finishCheckRun(result);
          this.onStateChange?.(nextVersion);
        } catch {
          // Ignore DB errors during shutdown.
        }
        this.onRuntimeChange?.();
        this.onWorkspaceChanged();
      },
    });
    const version = this.store.startCheckRun(check);
    this.onStateChange?.(version);
    this.onRuntimeChange?.();
    return check;
  }

  stopCheck(checkId: string): { stopped: boolean; checkId: string } {
    const result = this.checkRunner.stopCheck(checkId);
    this.onRuntimeChange?.();
    return result;
  }

  runWorkflowStep(projectId: string, options?: { fromScheduler?: boolean }): WorkflowStepResult {
    const initialSnap = this.store.snapshot();
    const proj = initialSnap.state.projects.find((p) => p.id === projectId);
    if (!proj) throw new DeckError('PROJECT_NOT_FOUND', 'Project not found.');
    const mode = this.resolveWorkflowMode(proj);

    const promotedTaskIds: string[] = [];
    const worktreesCreated: string[] = [];
    const queuedTaskIds: string[] = [];
    const dispatchedRuns: ActiveRunSummary[] = [];
    const skipped: Array<{ taskId: string; reason: string }> = [];

    const priorityRank: Record<Task['priority'], number> = { High: 0, Medium: 1, Low: 2 };
    const candidates = initialSnap.state.tasks
      .filter((t) => t.project === projectId && (t.status === 'Backlog' || t.status === 'Ready'))
      .sort((a, b) => priorityRank[a.priority] - priorityRank[b.priority]);

    const usedAccounts = new Set(Array.from(this.activeRuns.values()).map((r) => r.summary.accountId));
    const usedCwds = new Set(Array.from(this.activeRuns.values()).map((r) => r.summary.cwd));
    let freeSlots = Math.max(0, 2 - this.activeRuns.size);

    const runStoreCommand = (action: WorkspaceCommand) => {
      const baseVersion = this.store.snapshot().version;
      const res = this.store.command({ id: randomUUID(), baseVersion, action });
      if (!res.duplicate) this.onStateChange?.(res.version);
      return res;
    };

    for (const candidate of candidates) {
      const latestSnap = this.store.snapshot();
      const task = latestSnap.state.tasks.find((t) => t.id === candidate.id);
      if (!task || (task.status !== 'Backlog' && task.status !== 'Ready')) continue;

      if (task.blocked) {
        skipped.push({ taskId: task.id, reason: 'Task is blocked' });
        continue;
      }
      if (!task.account) {
        skipped.push({ taskId: task.id, reason: 'No account assigned' });
        continue;
      }
      const unmetDep = task.dependencies.some(
        (depId) => latestSnap.state.tasks.find((t) => t.id === depId)?.status !== 'Done',
      );
      if (unmetDep) {
        skipped.push({ taskId: task.id, reason: 'Waiting on dependencies' });
        continue;
      }
      const acc = latestSnap.state.accounts.find((a) => a.id === task.account);
      if (!acc) {
        skipped.push({ taskId: task.id, reason: 'Assigned account not found' });
        continue;
      }
      if (acc.authState === 'collision-detected') {
        skipped.push({ taskId: task.id, reason: 'Account identity collision reported' });
        continue;
      }
      if (acc.authState !== 'user-confirmed') {
        skipped.push({ taskId: task.id, reason: 'Account auth unverified' });
        continue;
      }
      if (acc.quotaStatus === 'limited') {
        skipped.push({ taskId: task.id, reason: 'Account rate limited (no auto-rotation)' });
        continue;
      }
      if (usedAccounts.has(acc.id)) {
        skipped.push({ taskId: task.id, reason: 'Account busy' });
        continue;
      }
      if (freeSlots <= 0) {
        skipped.push({ taskId: task.id, reason: 'All 2 agent slots are busy' });
        continue;
      }

      if (task.status === 'Backlog') {
        runStoreCommand({ type: 'task.move', taskId: task.id, status: 'Ready' });
        promotedTaskIds.push(task.id);
      }

      const repoEntry = proj.repositories.find((r) => r.name === task.repo);
      let refreshedTask = this.store.snapshot().state.tasks.find((t) => t.id === task.id)!;
      if (repoEntry?.path && !refreshedTask.worktree) {
        try {
          runStoreCommand({ type: 'task.worktree.create', taskId: task.id });
          worktreesCreated.push(task.id);
        } catch (err) {
          skipped.push({
            taskId: task.id,
            reason: err instanceof DeckError ? err.message : 'Could not create isolated worktree',
          });
          continue;
        }
        refreshedTask = this.store.snapshot().state.tasks.find((t) => t.id === task.id)!;
      }

      const rawCwd = refreshedTask.worktree?.path ?? repoEntry?.path ?? prepareProfile(this.store.root, acc.profileId).workspace;
      if (!existsSync(rawCwd)) {
        skipped.push({ taskId: task.id, reason: 'Working directory does not exist on disk' });
        continue;
      }
      const cwd = realpathSync(rawCwd);
      if (usedCwds.has(cwd)) {
        skipped.push({ taskId: task.id, reason: 'Working directory busy' });
        continue;
      }

      let queuedMsg = [...refreshedTask.messages].reverse().find((m) => m.delivery === 'queued');
      if (!queuedMsg) {
        const dispatches = this.store.taskDispatches(refreshedTask.id);
        const hasPriorAttempt = dispatches.some((d) => d.state !== 'cancelled');
        if (hasPriorAttempt) {
          skipped.push({ taskId: task.id, reason: 'No new queued instruction' });
          continue;
        }
        const autoPrompt = `Execute task ${refreshedTask.id}: ${refreshedTask.title}\n\n${refreshedTask.description}\n\nAcceptance criteria:\n${refreshedTask.acceptance.map((a) => `- ${a}`).join('\n')}`;
        const queuedRes = runStoreCommand({ type: 'instruction.queue', taskId: refreshedTask.id, text: autoPrompt });
        const afterQueue = queuedRes.state.tasks.find((t) => t.id === refreshedTask.id)!;
        queuedMsg = [...afterQueue.messages].reverse().find((m) => m.delivery === 'queued');
        if (queuedMsg) queuedTaskIds.push(refreshedTask.id);
      }
      if (!queuedMsg) {
        skipped.push({ taskId: task.id, reason: 'No queued instruction' });
        continue;
      }

      const run = this.dispatch({ taskId: refreshedTask.id, dispatchId: queuedMsg.id, workflowMode: 'accept-edits' });
      dispatchedRuns.push(run);
      usedAccounts.add(acc.id);
      usedCwds.add(cwd);
      freeSlots -= 1;
    }

    if (dispatchedRuns.length > 0) {
      const postSnap = this.store.snapshot();
      const dispatchedTasks = dispatchedRuns
        .map((r) => postSnap.state.tasks.find((t) => t.id === r.taskId))
        .filter((t): t is Task => Boolean(t));
      this.room.announceDelegation({
        projectId,
        header: `Workflow dispatched ${dispatchedRuns.length} task${dispatchedRuns.length === 1 ? '' : 's'} (${mode}):`,
        tasks: dispatchedTasks,
      });
    }

    this.lastTickAt = new Date().toISOString();
    this.lastSummary = `${proj.name}: ${dispatchedRuns.length} dispatched, ${promotedTaskIds.length} promoted, ${skipped.length} skipped`;
    if (!options?.fromScheduler || dispatchedRuns.length > 0 || promotedTaskIds.length > 0) {
      this.onRuntimeChange?.();
    }

    return {
      projectId,
      mode,
      promotedTaskIds,
      worktreesCreated,
      queuedTaskIds,
      dispatchedRuns,
      skipped,
    };
  }

  startScheduler(projectId: string): WorkflowStepResult {
    const snap = this.store.snapshot();
    const proj = snap.state.projects.find((p) => p.id === projectId);
    if (!proj) throw new DeckError('PROJECT_NOT_FOUND', 'Project not found.');
    if (this.resolveWorkflowMode(proj) !== 'Automatic') {
      throw new DeckError('INVALID_COMMAND', 'Set the project workflow mode to Automatic before starting the scheduler.');
    }
    this.activeSchedulerProjects.add(projectId);
    const result = this.runWorkflowStep(projectId);
    return result;
  }

  pauseScheduler(projectId: string) {
    this.activeSchedulerProjects.delete(projectId);
    const timer = this.schedulerTimers.get(projectId);
    if (timer) {
      clearTimeout(timer);
      this.schedulerTimers.delete(projectId);
    }
    this.onRuntimeChange?.();
  }

  onWorkspaceChanged() {
    if (this.activeSchedulerProjects.size === 0) return;
    const snap = this.store.snapshot();
    let changed = false;
    for (const projectId of Array.from(this.activeSchedulerProjects)) {
      const proj = snap.state.projects.find((p) => p.id === projectId);
      if (!proj || this.resolveWorkflowMode(proj) !== 'Automatic') {
        this.activeSchedulerProjects.delete(projectId);
        const timer = this.schedulerTimers.get(projectId);
        if (timer) {
          clearTimeout(timer);
          this.schedulerTimers.delete(projectId);
        }
        changed = true;
        continue;
      }
      if (this.activeRuns.size >= 2 || this.ticking.has(projectId) || this.schedulerTimers.has(projectId)) {
        continue;
      }
      const timer = setTimeout(() => {
        this.schedulerTimers.delete(projectId);
        if (!this.activeSchedulerProjects.has(projectId) || this.ticking.has(projectId)) return;
        this.ticking.add(projectId);
        try {
          const latestProj = this.store.snapshot().state.projects.find((p) => p.id === projectId);
          if (latestProj && this.resolveWorkflowMode(latestProj) === 'Automatic') {
            this.runWorkflowStep(projectId, { fromScheduler: true });
          } else {
            this.activeSchedulerProjects.delete(projectId);
            this.onRuntimeChange?.();
          }
        } catch {
          // Non-fatal background scheduler tick error.
        } finally {
          this.ticking.delete(projectId);
        }
      }, 40);
      timer.unref();
      this.schedulerTimers.set(projectId, timer);
    }
    if (changed) {
      this.onRuntimeChange?.();
    }
  }

  postRoomMessage(projectId: string, text: string, autoDelegate?: boolean): { message: RoomMessage; queuedAgents: QueuedAgentInfo[] } {
    return this.room.postUserMessage({ projectId, text, autoDelegate });
  }

  delegateViaPmInRoom(projectId: string, goal: string, autoDelegate?: boolean) {
    return this.room.delegateViaPm({ projectId, goal, autoDelegate });
  }

  createTasksFromRoomMessage(projectId: string, messageId: string) {
    return this.room.createTasksFromMessage(projectId, messageId);
  }

  announcePlanDelegation(projectId: string, goal: string, tasks: Task[]): number | null {
    return this.room.announceDelegation({
      projectId,
      header: `Approved plan: ${goal}`,
      tasks,
    });
  }

  stopRoomTurns(projectId: string) {
    this.room.stopProjectTurns(projectId);
  }

  clearRoomMessages(projectId: string): number {
    this.room.stopProjectTurns(projectId);
    const version = this.store.clearRoomMessages(projectId);
    this.onStateChange?.(version);
    this.onRuntimeChange?.();
    return version;
  }

  close() {
    this.loginManager.close();
    this.checkRunner.close();
    this.room.close();
    for (const timer of this.schedulerTimers.values()) {
      clearTimeout(timer);
    }
    this.schedulerTimers.clear();
    this.activeSchedulerProjects.clear();
    for (const active of this.activeRuns.values()) {
      active.stopping = true;
      active.handle.stop();
    }
    this.activeRuns.clear();
  }
}
