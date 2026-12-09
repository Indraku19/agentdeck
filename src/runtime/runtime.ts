import { assignedSkills, agentFocus, skillLibrary } from "../../shared/domain/skills.ts";
import { ExecutionService } from './execution-service.ts';
import { artifactWorkspace, inspectArtifacts } from './artifacts.ts';
import { generalRoomId } from '../../shared/domain/rooms.ts';
import { getMaxConcurrency, MAX_CONFIGURABLE_CONCURRENCY } from "../../shared/domain/concurrency.ts";
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { Cmux } from '../cli/cmux.ts';
import { executable } from '../core/doctor.ts';
import { DeckError } from '../core/errors.ts';
import { candidateCommand, providerLoginCommand, shellQuote } from '../cli/poc.ts';
import { prepareProfile, profilePaths } from '../core/profiles.ts';
import { readAccountApiKey, saveAccountApiKey } from '../core/secrets.ts';
import type { AccountModelsResponse, ActiveRunSummary, CheckRun, LiveAccountQuota, LoginLaunchResult, LoginMethod, LoginSessionState, ProviderCapability, ProviderModelOption, RoomMessage, RuntimeStatus, WorkspaceCommand, WorkflowStepResult } from '../../shared/types/commands.ts';
import { isApiKeyProvider, providerDisplayName } from '../../shared/types/workspace.ts';
import type { AccountProvider, Project, Task, WorkflowMode } from '../../shared/types/workspace.ts';
import { formatTurnPrompt } from './providers/agy-adapter.ts';
import type { RunningTurnHandle, RuntimeAdapter } from './providers/agy-adapter.ts';
import { CheckRunner } from './checks.ts';
import { OfficialLoginManager } from './providers/agy-login.ts';
import { fetchLiveAccountQuota } from './providers/agy-quota.ts';
import type { QuotaFetcher } from './providers/agy-quota.ts';
import { fetchAccountModels, fetchHttpProviderModels } from './providers/provider-models.ts';
import type { ModelFetcher } from './providers/provider-models.ts';
import { GroupRoomCoordinator } from './room.ts';
import { WorkflowCoordinator } from './workflows.ts';
import type { QueuedAgentInfo } from './room.ts';
import type { WorkspaceStore } from '../server/store.ts';
import { redactSecrets } from '../server/validation.ts';

function normalizeBaseUrl(url?: string | null): string {
  return (url ?? '').trim().replace(/\/+$/, '');
}

function sanitizeProviderError(err: unknown, apiKey?: string | null): string {
  const raw = err instanceof Error ? err.message : String(err);
  const redacted = redactSecrets(raw);
  return apiKey ? redacted.split(apiKey).join('[REDACTED]') : redacted;
}

type ActiveRunRecord = {
  summary: ActiveRunSummary;
  handle: RunningTurnHandle;
  stopping: boolean;
};

export class WorkspaceRuntime {
  private readonly store: WorkspaceStore;
  private readonly adapter: RuntimeAdapter;
  private readonly agyPath?: string | null;
  private readonly claudePath?: string | null;
  private readonly codexPath?: string | null;
  private readonly quotaFetcher: QuotaFetcher;
  private readonly modelFetcher: ModelFetcher;
  private readonly fetchFn?: typeof fetch;
  private readonly cmuxFactory?: (binary: string) => Cmux;
  private readonly onStateChange?: (version: number) => void;
  private readonly onRuntimeChange?: () => void;
  private readonly loginManager: OfficialLoginManager;
  private readonly checkRunner: CheckRunner;
  private readonly room: GroupRoomCoordinator;
  private readonly execution: ExecutionService;
  private readonly autonomy: WorkflowCoordinator;
  private readonly interruptedTasks = new Set<string>();
  private readonly activeRuns = new Map<string, ActiveRunRecord>();
  private readonly liveQuota = new Map<string, LiveAccountQuota>();
  private readonly quotaInFlight = new Map<string, Promise<LiveAccountQuota>>();
  private readonly modelsCache = new Map<string, { value: AccountModelsResponse; expiresAt: number }>();
  private readonly activeSchedulerProjects = new Set<string>();
  private readonly schedulerTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly ticking = new Set<string>();
  private closed = false;
  private lastTickAt: string | null = null;
  private lastSummary: string | null = null;
  private lastMaxConcurrency: number;

  constructor(options: {
    store: WorkspaceStore;
    adapter: RuntimeAdapter;
    agyPath?: string | null;
    claudePath?: string | null;
    codexPath?: string | null;
    quotaFetcher?: QuotaFetcher;
    modelFetcher?: ModelFetcher;
    fetchFn?: typeof fetch;
    loginDeadlineMs?: number;
    checkTimeoutMs?: number;
    cmuxFactory?: (binary: string) => Cmux;
    onStateChange?: (version: number) => void;
    onRuntimeChange?: () => void;
  }) {
    this.store = options.store;
    this.lastMaxConcurrency = getMaxConcurrency(this.store.snapshot().state);
    this.adapter = options.adapter;
    this.execution = new ExecutionService(this.store, this.adapter);
    this.agyPath = options.agyPath;
    this.claudePath = options.claudePath;
    this.codexPath = options.codexPath;
    this.quotaFetcher = options.quotaFetcher ?? fetchLiveAccountQuota;
    this.modelFetcher = options.modelFetcher ?? fetchAccountModels;
    this.fetchFn = options.fetchFn;
    this.cmuxFactory = options.cmuxFactory;
    this.onStateChange = options.onStateChange;
    this.onRuntimeChange = options.onRuntimeChange;
    this.checkRunner = new CheckRunner({ timeoutMs: options.checkTimeoutMs });
    this.loginManager = new OfficialLoginManager({
      dataRoot: options.store.root,
      agyPath: options.agyPath,
      claudePath: options.claudePath,
      codexPath: options.codexPath,
      deadlineMs: options.loginDeadlineMs,
      onStateChange: options.onRuntimeChange,
    });
    this.autonomy = new WorkflowCoordinator({
      store: this.store,
      changed: version => this.onStateChange?.(version),
      start: projectId => { this.startScheduler(projectId); },
      dispatch: taskId => { this.dispatch({ taskId }); },
      check: taskId => { this.runTaskCheck(taskId); },
      interrupt: (taskId, text, authorAgentId, developerAgentId) => { this.interruptTask(taskId, text, authorAgentId, developerAgentId); },
      accountBusy: accountId => this.room.isAccountBusy(accountId) || [...this.activeRuns.values()].some(r => r.summary.accountId === accountId),
      slotsFree: () => this.activeRuns.size + this.room.runningCount() < this.maxConcurrency(),
    });
    this.room = new GroupRoomCoordinator({
      store: this.store,
      adapter: this.adapter,
      execution: this.execution,
      approvePlan: (projectId, roomId, messageId) => this.autonomy.approvePlan(projectId, roomId, messageId),
      getProviderCapabilities: () => this.getProviderCapabilities(),
      getActiveTaskRunsCount: () => this.activeRuns.size,
      isAccountBusyInTaskRun: (accountId) =>
        Array.from(this.activeRuns.values()).some((r) => r.summary.accountId === accountId),
      onStateChange: options.onStateChange,
      onRuntimeChange: () => { options.onRuntimeChange?.(); this.onWorkspaceChanged(); },
      onAfterAgentReply: input => this.autonomy.onPlan(input),
    });
    this.store.setRoomBusyGuard(roomId => this.room.isRoomBusy(roomId));
    queueMicrotask(() => {
      if (this.closed) return;
      const projects = this.store.snapshot().state.projects.filter(p => p.workflowMode === 'Automatic' && this.store.snapshot().state.tasks.some(t => t.project === p.id && t.automation && t.status !== 'Done'));
      for (const project of projects) this.activeSchedulerProjects.add(project.id);
      this.autonomy.resume();
      this.onWorkspaceChanged();
    });
  }

  private getProviderCapabilities(): Record<AccountProvider, ProviderCapability> {
    if (this.adapter.providerCapabilities) {
      return this.adapter.providerCapabilities();
    }
    const caps = this.adapter.capabilities();
    return {
      antigravity: {
        provider: 'antigravity',
        available: caps.agyAvailable,
        version: caps.agyVersion,
        cli: 'agy',
        loginSupported: caps.agyAvailable,
        execSupported: caps.agyAvailable && caps.printSupported,
      },
      claude: {
        provider: 'claude',
        available: false,
        version: null,
        cli: 'claude',
        loginSupported: false,
        execSupported: false,
      },
      codex: {
        provider: 'codex',
        available: false,
        version: null,
        cli: 'codex',
        loginSupported: false,
        execSupported: false,
      },
      'openai-compat': {
        provider: 'openai-compat',
        available: true,
        version: null,
        cli: 'http',
        loginSupported: false,
        execSupported: true,
      },
      'anthropic-compat': {
        provider: 'anthropic-compat',
        available: true,
        version: null,
        cli: 'http',
        loginSupported: false,
        execSupported: true,
      },
    };
  }

  private maxConcurrency(): number {
    return getMaxConcurrency(this.store.snapshot().state);
  }

  status(): RuntimeStatus {
    const caps = this.adapter.capabilities();
    const providers = this.getProviderCapabilities();
    const snap = this.store.snapshot();
    const usageByAccount = this.store.usageSummaries();
    const confirmedAccounts = snap.state.accounts.filter((a) => a.authState === 'user-confirmed');
    const readyAccounts = confirmedAccounts.filter((a) => providers[a.provider]?.available);
    const anyCliAvailable = providers.antigravity.available || providers.claude.available || providers.codex.available;
    const connected = readyAccounts.length > 0;
    const mode = connected ? (this.adapter.mode === 'claude-print' || this.adapter.mode === 'codex-exec' || this.adapter.mode === 'http-api' ? 'multi-provider' : this.adapter.mode) : 'standby';

    let reason: string;
    if (!anyCliAvailable && confirmedAccounts.length === 0) {
      reason = 'No CLI detected and no API key account confirmed yet. Sign in or add an API key in Accounts.';
    } else if (confirmedAccounts.length === 0) {
      reason = 'Provider CLI detected, but no account login or API key is confirmed yet in Accounts.';
    } else if (readyAccounts.length === 0) {
      reason = 'Confirmed accounts are waiting for their matching provider runtime to become available.';
    } else {
      reason = `Runtime ready (${mode}) · ${readyAccounts.length} ready account${readyAccounts.length === 1 ? '' : 's'} · max ${this.maxConcurrency()} concurrent slots.`;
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
      providers,
      maxConcurrency: this.maxConcurrency(),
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
          provider: acc.provider,
          agyPath: this.agyPath,
          claudePath: this.claudePath,
          codexPath: this.codexPath,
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

  async listAccountModels(accountId: string): Promise<AccountModelsResponse> {
    const account = this.resolveAccount(accountId);
    const modelsSig = (account.availableModels ?? []).join(',');
    const cacheKey = `${account.id}:${account.provider}:${account.authState}:${account.baseUrl ?? ''}:${modelsSig}`;
    const cached = this.modelsCache.get(cacheKey);
    if (cached && Date.now() < cached.expiresAt) {
      return cached.value;
    }
    const storedApiKey = isApiKeyProvider(account.provider)
      ? readAccountApiKey(this.store.root, account.id)
      : null;
    const value = await this.modelFetcher({
      dataRoot: this.store.root,
      accountId: account.id,
      profileId: account.profileId,
      provider: account.provider,
      baseUrl: account.baseUrl,
      apiKey: storedApiKey,
      availableModels: account.availableModels,
      agyPath: this.agyPath,
      codexPath: this.codexPath,
      fetchFn: this.fetchFn,
    });
    this.modelsCache.set(cacheKey, { value, expiresAt: Date.now() + 5 * 60_000 });
    return value;
  }

  async configureAccountApiKey(
    accountId: string,
    input: { apiKey?: string; baseUrl?: string | null; availableModels?: string[]; verify?: boolean },
  ) {
    const existing = this.resolveAccount(accountId);
    if (!isApiKeyProvider(existing.provider)) {
      throw new DeckError('INVALID_COMMAND', 'API key configuration is only supported on API key providers.');
    }
    const nextBaseUrl = input.baseUrl !== undefined ? input.baseUrl : (existing.baseUrl ?? null);
    if (
      input.verify &&
      !input.apiKey &&
      nextBaseUrl &&
      normalizeBaseUrl(nextBaseUrl) !== normalizeBaseUrl(existing.baseUrl)
    ) {
      throw new DeckError('INVALID_COMMAND', 'Provide an API key when verifying a new base URL.');
    }
    const effectiveKey = input.apiKey ?? readAccountApiKey(this.store.root, existing.id);

    let probedModels: ProviderModelOption[] | undefined;
    if (input.verify && nextBaseUrl) {
      try {
        probedModels = await fetchHttpProviderModels({
          provider: existing.provider,
          baseUrl: nextBaseUrl,
          apiKey: effectiveKey,
          fetchFn: this.fetchFn,
        });
      } catch (err) {
        const msg = sanitizeProviderError(err, effectiveKey);
        throw new DeckError('INVALID_COMMAND', `Could not connect to provider endpoint: ${msg}`);
      }
    }

    const hint = input.apiKey
      ? saveAccountApiKey(this.store.root, existing.id, input.apiKey)
      : (existing.apiKeyHint ?? null);

    const nextModels =
      input.availableModels !== undefined
        ? input.availableModels
        : existing.availableModels && existing.availableModels.length > 0
          ? existing.availableModels
          : probedModels?.map((m) => m.id);

    let snap = this.store.snapshot();
    const labelNeedsUpdate =
      existing.email.includes('(unverified profile)') || existing.email.includes('(API key pending)');
    const patchAction: WorkspaceCommand = {
      type: 'account.update',
      accountId: existing.id,
      authMode: 'api-key',
      ...(nextBaseUrl !== undefined ? { baseUrl: nextBaseUrl } : {}),
      ...(hint !== undefined ? { apiKeyHint: hint } : {}),
      ...(nextModels !== undefined ? { availableModels: nextModels } : {}),
      ...(labelNeedsUpdate && nextBaseUrl ? { label: nextBaseUrl } : {}),
    };
    snap = this.store.command({ id: randomUUID(), baseVersion: snap.version, action: patchAction });

    if (hint || (nextBaseUrl && /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(?::\d+)?/i.test(nextBaseUrl))) {
      snap = this.store.command({
        id: randomUUID(),
        baseVersion: snap.version,
        action: {
          type: 'account.auth.set',
          accountId: existing.id,
          authState: 'user-confirmed',
          provider: existing.provider,
          cliVersion: 'http-api',
          note: hint ? `API key configured (${hint})` : 'Local HTTP endpoint configured',
        },
      });
    }

    for (const key of Array.from(this.modelsCache.keys())) {
      if (key.startsWith(`${existing.id}:`)) {
        this.modelsCache.delete(key);
      }
    }
    this.onStateChange?.(snap.version);
    this.onRuntimeChange?.();
    return {
      account: snap.state.accounts.find((a) => a.id === existing.id)!,
      workspace: { ...snap, runtime: this.status() },
      ...(probedModels ? { probedModels } : {}),
    };
  }

  async probeProviderModels(input: {
    provider: AccountProvider;
    baseUrl: string;
    apiKey?: string;
    accountId?: string;
  }) {
    if (!isApiKeyProvider(input.provider)) {
      throw new DeckError('INVALID_COMMAND', 'Model probing via URL is only supported for API key providers.');
    }
    let storedKey: string | undefined;
    if (!input.apiKey && input.accountId) {
      const acc = this.resolveAccount(input.accountId);
      if (acc.provider !== input.provider) {
        throw new DeckError('INVALID_COMMAND', 'Account provider does not match requested provider.');
      }
      if (normalizeBaseUrl(input.baseUrl) !== normalizeBaseUrl(acc.baseUrl)) {
        throw new DeckError('INVALID_COMMAND', 'Provide an API key when probing a different base URL.');
      }
      storedKey = readAccountApiKey(this.store.root, acc.id) ?? undefined;
    }
    const apiKey = input.apiKey ?? storedKey;
    try {
      const models = await fetchHttpProviderModels({
        provider: input.provider,
        baseUrl: input.baseUrl,
        apiKey,
        fetchFn: this.fetchFn,
      });
      return {
        provider: input.provider,
        baseUrl: input.baseUrl,
        models,
        fetchedAt: new Date().toISOString(),
      };
    } catch (err) {
      const msg = sanitizeProviderError(err, apiKey);
      throw new DeckError('INVALID_COMMAND', `Failed to fetch models: ${msg}`);
    }
  }

  async startOfficialLogin(
    accountId: string,
    ownerSession: string,
    options?: { provider?: AccountProvider; method?: LoginMethod },
  ): Promise<LoginSessionState> {
    const account = this.resolveAccount(accountId);
    return this.loginManager.start({
      accountId: account.id,
      profileId: account.profileId,
      provider: options?.provider ?? account.provider,
      method: options?.method,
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

  launchOfficialLogin(
    accountId: string,
    options?: { provider?: AccountProvider; method?: LoginMethod },
  ): LoginLaunchResult {
    const snap = this.store.snapshot();
    const account = snap.state.accounts.find((a) => a.id === accountId);
    if (!account) throw new DeckError('ACCOUNT_NOT_FOUND', 'Account not found.');

    const provider = options?.provider ?? account.provider;
    const paths = prepareProfile(this.store.root, account.profileId);
    let command: string;
    if (provider === 'claude') {
      const claudeBinary = this.claudePath ?? executable('claude') ?? `${process.env.HOME ?? homedir()}/.local/bin/claude`;
      command = providerLoginCommand(this.store.root, account.profileId, claudeBinary, ['auth', 'login'], { cwd: paths.workspace });
    } else if (provider === 'codex') {
      const codexBinary = this.codexPath ?? executable('codex') ?? '/opt/homebrew/bin/codex';
      const args = options?.method === 'device-code' ? ['login', '--device-auth'] : ['login'];
      command = providerLoginCommand(this.store.root, account.profileId, codexBinary, args, { cwd: paths.workspace });
    } else {
      const agyBinary = this.agyPath ?? executable('agy') ?? '/usr/local/bin/agy';
      command = candidateCommand(this.store.root, account.profileId, agyBinary, { cwd: paths.workspace });
    }

    const sessionLabel = `AgentDeck:login:${account.profileId}:${provider}`;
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
          provider,
          launched: true,
          mode: 'cmux',
          command,
          cmuxCommand,
          cwd: paths.workspace,
          warning,
          reason: `Official ${providerDisplayName(provider)} login terminal launched in cmux. Complete sign-in there, then confirm identity in Accounts.`,
          target,
        };
      } catch {
        // Fall through to honest manual command output without weakening socket policy.
      }
    }

    return {
      accountId: account.id,
      profileId: account.profileId,
      provider,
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

    if (task.roomId || task.agentId) {
      const room = this.store.requireRoom(proj.id, task.roomId, true);
      if (!task.agentId || !room.members.some(m => m.agentId === task.agentId)) throw new DeckError('AGENT_NOT_FOUND', 'Assign an active member of this room before dispatching.');
    }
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
    if (task.automation) {
      if (task.dependencies.some(id => snap.state.tasks.find(t => t.id === id)?.status !== 'Done')) throw new DeckError('TRANSITION_REJECTED', 'Complete task dependencies before dispatching updated instructions.');
      if (task.kind !== 'artifact' && !task.worktree) throw new DeckError('WORKTREE_NOT_FOUND', 'Automatic tasks require an isolated task workspace before dispatch.');
    }
    const providerCaps = this.getProviderCapabilities()[account.provider];
    if (!providerCaps?.available) {
      throw new DeckError(
        'RUNTIME_UNAVAILABLE',
        `Official ${providerCaps?.cli ?? account.provider} CLI for ${providerDisplayName(account.provider)} is not available on this machine.`,
      );
    }

    const packet = this.store.context(targetDispatch.contextId);
    const userMsg = task.messages.find((m) => m.id === targetDispatch.id);
    if (!userMsg) throw new DeckError('NOT_QUEUED', 'Queued instruction message not found.');

    const repoEntry = proj.repositories.find((r) => r.name === task.repo);
    const rawCwd = task.kind === 'artifact' ? artifactWorkspace(this.store.root, task.id) : task.worktree?.path ?? repoEntry?.path ?? prepareProfile(this.store.root, account.profileId).workspace;
    if (!existsSync(rawCwd)) {
      throw new DeckError('INVALID_GIT_REPO', 'Working directory for this task does not exist on disk.');
    }
    const cwd = realpathSync(rawCwd);

    const agent = task.agentId ? snap.state.agents.find((a) => a.id === task.agentId) : undefined;
    const model = agent?.model?.trim() || undefined;

    return {
      dispatch: targetDispatch,
      task,
      account,
      model,
      packet,
      instruction: userMsg.text,
      cwd,
      // Antigravity auto mode evaluates safe commands that need to leave the sandbox.
      // accept-edits still asks for approval there, which headless turns cannot answer.
      workflowMode: input.workflowMode ?? (proj.workflowMode === 'Automatic' && account.provider === 'antigravity' ? 'auto' : 'accept-edits'),
    };
  }

  private launchPrepared(prepared: ReturnType<WorkspaceRuntime['prepareDispatch']>): ActiveRunSummary {
    const coordinationPrompt = this.autonomy.beforeTurn(prepared.task, prepared.cwd);
    const runId = randomUUID();
    const startedAt = new Date().toISOString();
    const runMode: ActiveRunSummary['mode'] =
      prepared.account.provider === 'openai-compat' || prepared.account.provider === 'anthropic-compat'
        ? 'http-api'
        : prepared.account.provider === 'claude'
          ? 'claude-print'
          : prepared.account.provider === 'codex'
            ? 'codex-exec'
            : 'agy-print';
    const summary: ActiveRunSummary = {
      runId,
      dispatchId: prepared.dispatch.id,
      taskId: prepared.task.id,
      projectId: prepared.task.project,
      repo: prepared.task.repo,
      accountId: prepared.account.id,
      profileId: prepared.account.profileId,
      provider: prepared.account.provider,
      ...(prepared.model ? { model: prepared.model } : {}),
      mode: runMode,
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

    const generation = prepared.task.automation?.generation;
    const assignedAgent = this.store.snapshot().state.agents.find(a => a.id === prepared.task.agentId);
    const agentInstructions = assignedAgent ? `\n\n## Assigned agent\nRole: ${assignedAgent.role}\n@${assignedAgent.handle}: ${assignedAgent.systemPrompt}\nSpecialty: ${agentFocus(assignedAgent, skillLibrary(this.store.snapshot().state))}` : '';
    const agents = this.store.snapshot().state.agents;
    const directions = prepared.task.messages.filter(message => message.id !== prepared.dispatch.id &&
      message.delivery !== 'cancelled' &&
      !message.text.startsWith('Execute task ') &&
      !(prepared.task.automation && assignedAgent?.id !== prepared.task.automation.reviewerAgentId && message.targetAgentId === prepared.task.automation.reviewerAgentId) &&
      (message.role === 'user' || (message.authorAgentId && agents.some(a => a.id === message.authorAgentId && a.role === 'orchestrator')))).slice(-4);
    const directionHistory = directions.length ? `\n\n## Authoritative task directions (chronological)\nLatest human or PM direction supersedes earlier scope and acceptance wording.\n${directions.map(m => `${m.authorAgentId ? `@${agents.find(a => a.id === m.authorAgentId)?.handle ?? m.authorAgentId}` : 'Human'}: ${m.text}`).join('\n\n')}` : '';
    const businessRoomId=prepared.task.roomId??generalRoomId(prepared.task.project);
    const prompt = formatTurnPrompt(prepared.packet, prepared.instruction) + agentInstructions + directionHistory + coordinationPrompt + (assignedAgent ? this.store.studioPrompt(prepared.task.project,businessRoomId) : '');
    try {
      record.handle = this.execution.start({
        runId,
        dispatchId: prepared.dispatch.id,
        taskId: prepared.task.id,
        accountId: prepared.account.id,
        profileId: prepared.account.profileId,
        provider: prepared.account.provider,
        ...(prepared.account.baseUrl ? { baseUrl: prepared.account.baseUrl } : {}),
        ...(prepared.model ? { model: prepared.model } : {}),
        cwd: prepared.cwd,
        skills: assignedSkills(this.store.snapshot().state, assignedAgent),
        prompt,
        workflowMode: prepared.workflowMode,
        conversationId,
        ...(assignedAgent && this.store.studioBusinessEnabled(prepared.task.project,businessRoomId,assignedAgent.id) ? { proposeBusinessChanges: (input: unknown) => {
          if(record.stopping || this.closed) throw new DeckError("INVALID_COMMAND", "This task run was stopped.");
          const result=this.store.receiveStudioProposal(prepared.task.project,businessRoomId,assignedAgent.id,input,runId);
          this.onStateChange?.(this.store.snapshot().version);return result;
        }} : {}),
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
              if(!this.closed && outcome==='completed' && assistantText && assignedAgent && assistantText.includes('businessChanges')) {
                try {this.store.receiveStudioEnvelope(prepared.task.project,businessRoomId,assignedAgent.id,assistantText,prepared.dispatch.id,false,runId);this.onStateChange?.(this.store.snapshot().version);}
                catch(error){this.autonomy.announce(prepared.task.project,'Business proposal was not applied: '+(error instanceof Error?error.message:'Invalid proposal.'),[prepared.task.id],businessRoomId);}
              }
              if (!this.closed && outcome === 'completed' && prepared.task.automation) {
                this.autonomy.onCompleted(prepared.task.id, generation, prepared.cwd, assistantText ?? '', prepared.dispatch.id);
              } else if (!this.closed && outcome === 'completed' && this.activeSchedulerProjects.has(prepared.task.project)) {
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
              if (!this.closed && ['failed', 'rate-limited'].includes(outcome) && prepared.task.automation) {
                const task = this.store.snapshot().state.tasks.find(t => t.id === prepared.task.id);
                if (task && task.automation?.generation === generation) this.autonomy.block(task, rateLimit?.message ?? errorMessage ?? 'Provider run failed.');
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
      const errMsg = error instanceof DeckError ? error.message : 'Failed to start provider process.';
      const nextVersion = this.store.finishDispatch({
        dispatchId: prepared.dispatch.id,
        taskId: prepared.task.id,
        accountId: prepared.account.id,
        contextId: prepared.packet.id,
        revision: prepared.packet.revision,
        outcome: 'failed',
        errorMessage: errMsg,
      });
      this.onStateChange?.(nextVersion);
      this.onRuntimeChange?.();
      if (!this.closed && prepared.task.automation) {
        const fresh = this.store.snapshot().state.tasks.find(t => t.id === prepared.task.id);
        if (fresh && fresh.automation?.generation === generation) {
          this.autonomy.block(fresh, errMsg);
        }
      }
      throw error;
    }

    return { ...summary };
  }

  dispatch(input: { taskId?: string; dispatchId?: string; workflowMode?: 'plan' | 'accept-edits' | 'auto' }): ActiveRunSummary {
    if (this.closed) throw new DeckError('SERVICE_ERROR', 'The runtime is shutting down.');
    if (this.activeRuns.size + this.room.runningCount() >= this.maxConcurrency()) {
      throw new DeckError('CAPACITY', `All ${this.maxConcurrency()} agent slots are occupied. Wait for a run to finish or stop one first.`);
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
    if (this.closed) throw new DeckError('SERVICE_ERROR', 'The runtime is shutting down.');
    if (!Array.isArray(items) || items.length < 1 || items.length > MAX_CONFIGURABLE_CONCURRENCY) {
      throw new DeckError('INVALID_COMMAND', `Parallel dispatch accepts 1 to ${MAX_CONFIGURABLE_CONCURRENCY} instructions.`);
    }
    if (this.activeRuns.size + this.room.runningCount() + items.length > this.maxConcurrency()) {
      throw new DeckError('CAPACITY', `Not enough free agent slots (max ${this.maxConcurrency()} concurrent runs).`);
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
    if (this.closed) throw new DeckError('SERVICE_ERROR', 'The runtime is shutting down.');
    const snap = this.store.snapshot();
    const task = snap.state.tasks.find((t) => t.id === taskId);
    if (!task) throw new DeckError('TASK_NOT_FOUND', 'Task not found.');
    const proj = snap.state.projects.find((p) => p.id === task.project);
    if (!proj) throw new DeckError('PROJECT_NOT_FOUND', 'Project not found.');
    if (task.kind === 'artifact') {
      if (command) throw new DeckError('INVALID_COMMAND', 'Artifact checks validate files; no shell command is needed.');
      const generation = task.automation?.generation;
      const check = this.checkRunner.startValidation({ taskId, projectId: proj.id, repo: 'artifacts', cwd: artifactWorkspace(this.store.root, task.id),
        validate: () => {
          const latest = this.store.snapshot().state.tasks.find(t => t.id === taskId), artifact = latest?.artifacts?.at(-1);
          if (!artifact || artifact.generation !== generation || inspectArtifacts(this.store.root, taskId).digest !== artifact.digest) throw new DeckError('TRANSITION_REJECTED', 'Artifact files changed or have not been submitted.');
          artifact.files.forEach((_, index) => this.store.artifactFile(taskId, artifact.id, index));
          return `Verified ${artifact.files.length} file(s) against artifact version ${artifact.version}. Acceptance criteria require independent review.`;
        },
        onComplete: result => {
          const version = this.store.finishCheckRun(result);
          this.onStateChange?.(version);
          if (!this.closed) this.autonomy.onChecked(taskId, generation, result.status === 'passed', result.checkId);
          this.onRuntimeChange?.(); this.onWorkspaceChanged();
        },
      });
      const version = this.store.startCheckRun(check);
      this.onStateChange?.(version);
      this.onRuntimeChange?.();
      return check;
    }
    const repoEntry = proj.repositories.find((r) => r.name === task.repo);
    const rawCwd = task.worktree?.path ?? repoEntry?.path ?? null;
    if (!rawCwd) {
      throw new DeckError('NO_LINKED_REPO', 'Link a local Git repository or create a task worktree before running checks.');
    }
    if (!existsSync(rawCwd)) {
      throw new DeckError('INVALID_GIT_REPO', 'Working directory for this task does not exist on disk.');
    }
    const cwd = realpathSync(rawCwd);
    let fallbackCheckCmd = '';
    const pkgPath = join(cwd, 'package.json');
    if (!command && !repoEntry?.checkCommand && existsSync(pkgPath)) {
      try {
        const rawPkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { scripts?: Record<string, unknown> };
        const testScript = typeof rawPkg.scripts?.test === 'string' ? rawPkg.scripts.test.trim() : '';
        if (testScript && !/no test specified/i.test(testScript)) fallbackCheckCmd = 'npm test';
      } catch {
        // Ignore malformed package.json.
      }
    }
    const resolvedCmd = (command ?? repoEntry?.checkCommand ?? fallbackCheckCmd).trim();
    if (!resolvedCmd) {
      throw new DeckError('INVALID_COMMAND', 'Provide a check command or configure a default check command on the repository.');
    }

    const generation = task.automation?.generation;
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
          if (!this.closed) this.autonomy.onChecked(task.id, generation, result.status === 'passed', result.checkId);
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

  interruptTask(taskId: string, text: string, authorAgentId?: string, developerAgentId?: string) {
    if (!text.trim() || text.length > 16000) throw new DeckError('INVALID_COMMAND', 'Provide an instruction of at most 16000 characters.');
    let task = this.store.snapshot().state.tasks.find(t => t.id === taskId);
    if (!task) throw new DeckError('TASK_NOT_FOUND', 'Task not found.');
    if (developerAgentId !== undefined) {
      const developer = this.store.snapshot().state.agents.find(a => a.id === developerAgentId && a.active && ['developer', 'custom'].includes(a.role));
      if (!task.automation || !developer || developer.id === task.automation.reviewerAgentId) throw new DeckError('INVALID_COMMAND', 'Reassignment requires an active implementation developer.');
    }
    const originRoom = this.store.requireRoom(task.project, task.roomId);
    const pm = this.store.snapshot().state.agents.find(a => a.id === originRoom.coordinatorId && a.active && a.role === 'orchestrator');
    const escapedHandle = pm ? pm.handle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : '';
    if (!authorAgentId && pm && new RegExp(`^@${escapedHandle}(?=$|[\\s,:])`, 'i').test(text.trim())) {
      this.room.stopAgentTurns(task.project, pm.id, originRoom.id);
      const stripped = text.trim().replace(/^@[a-z0-9][a-z0-9_-]*[\s,:]*/i, '');
      return this.room.postUserMessage({ projectId: task.project, roomId: originRoom.id, text: `@${pm.handle} Human direction for ${task.id}: ${stripped}\nCurrent task: ${task.title}\nUpdate the existing plan; do not duplicate tasks.`, explicitHandles: [pm.handle], autoDelegate: false });
    }
    const command = (action: WorkspaceCommand) => {
      const result = this.store.command({ id: randomUUID(), baseVersion: this.store.snapshot().version, action });
      this.onStateChange?.(result.version);
    };
    if (task.status === 'Done') {
      command({ type: 'task.move', taskId, status: 'Backlog' });
      const reopenAgentId = developerAgentId ?? task.automation?.developerAgentId;
      if (task.automation && reopenAgentId && task.agentId !== reopenAgentId) {
        const targetExists = this.store.snapshot().state.agents.some(a => a.id === reopenAgentId && a.active && ['developer', 'custom'].includes(a.role));
        if (targetExists) {
          command({ type: 'handoff.approve', taskId, agentId: reopenAgentId, text: 'Reopened task for new implementation work.' });
        }
      }
      task = this.store.snapshot().state.tasks.find(t => t.id === taskId)!;
    }
    if (task.automation) {
      const reviewing = developerAgentId === undefined && task.agentId === task.automation.reviewerAgentId;
      const next = { ...task.automation, ...(developerAgentId ? { developerAgentId } : {}), generation: task.automation.generation + 1, round: 0, verdict: undefined, integratedCommit: undefined, worktreeFingerprint: reviewing ? task.automation.worktreeFingerprint : undefined, summary: text.trim().slice(0, 4000), phase: reviewing ? 'reviewing' as const : 'implementing' as const };
      const version = this.store.updateAutomation(task.id, next, `${authorAgentId ? 'PM' : 'Human'} interrupted this task. Earlier results are superseded.`, { resetChecks: true, resetConversation: true, developerAssignment: developerAgentId });
      this.onStateChange?.(version);
    }
    for (const message of task.messages.filter(m => m.delivery === 'queued')) command({ type: 'instruction.cancel', instructionId: message.id });
    command({ type: 'instruction.queue', taskId, text: text.trim() });
    if (authorAgentId) {
      const message = this.store.snapshot().state.tasks.find(t => t.id === taskId)?.messages.at(-1);
      if (message) { const version = this.store.attributeInstruction(taskId, message.id, authorAgentId); this.onStateChange?.(version); }
    }
    this.interruptedTasks.add(taskId);
    for (const check of this.checkRunner.activeSummaries().filter(c => c.taskId === taskId)) this.checkRunner.stopCheck(check.checkId);
    for (const run of [...this.activeRuns.values()].filter(r => r.summary.taskId === taskId)) this.stopRun(run.summary.runId);
    task = this.store.snapshot().state.tasks.find(t => t.id === taskId)!;
    if (task.automation && task.status === 'Review' && task.automation.phase !== 'reviewing') {
      const snapAfter = this.store.snapshot();
      const unmet = task.dependencies.some(depId => snapAfter.state.tasks.find(t => t.id === depId)?.status !== 'Done');
      command({ type: 'task.move', taskId, status: unmet ? 'Backlog' : 'Ready' });
    }
    this.autonomy.announce(task.project, `${authorAgentId ? 'PM' : 'Human'} direction for ${task.id}: ${text.trim()}`, [task.id]);
    this.onWorkspaceChanged();
    return { queued: true, interrupted: true };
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

    const providerCaps = this.getProviderCapabilities();
    const usedAccounts = new Set(Array.from(this.activeRuns.values()).map((r) => r.summary.accountId));
    const usedCwds = new Set(Array.from(this.activeRuns.values()).map((r) => r.summary.cwd));
    for (const turn of this.room.activeSummaries().filter(t => t.state === 'running')) usedAccounts.add(turn.accountId);
    let freeSlots = Math.max(0, this.maxConcurrency() - this.activeRuns.size - this.room.runningCount());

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
      if (!providerCaps[acc.provider]?.available) {
        skipped.push({ taskId: task.id, reason: `${providerDisplayName(acc.provider)} runtime unavailable` });
        continue;
      }
      if (usedAccounts.has(acc.id)) {
        skipped.push({ taskId: task.id, reason: 'Account busy' });
        continue;
      }
      if (freeSlots <= 0) {
        skipped.push({ taskId: task.id, reason: `All ${this.maxConcurrency()} agent slots are busy` });
        continue;
      }

      if (task.status === 'Backlog') {
        runStoreCommand({ type: 'task.move', taskId: task.id, status: 'Ready' });
        promotedTaskIds.push(task.id);
      }

      const repoEntry = proj.repositories.find((r) => r.name === task.repo);
      let refreshedTask = this.store.snapshot().state.tasks.find((t) => t.id === task.id)!;
      if (task.kind !== 'artifact' && repoEntry?.path && !refreshedTask.worktree) {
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

      const rawCwd = task.kind === 'artifact' ? artifactWorkspace(this.store.root, task.id) : refreshedTask.worktree?.path ?? repoEntry?.path ?? prepareProfile(this.store.root, acc.profileId).workspace;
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
        if (refreshedTask.automation) {
          const pm = latestSnap.state.agents.find(a => a.active && a.role === 'orchestrator');
          const message = queuedRes.state.tasks.find(t => t.id === task.id)?.messages.at(-1);
          if (message) { const version = this.store.attributeInstruction(task.id, message.id, pm?.id ?? null); this.onStateChange?.(version); }
        }
        const afterQueue = this.store.snapshot().state.tasks.find((t) => t.id === refreshedTask.id)!;
        queuedMsg = [...afterQueue.messages].reverse().find((m) => m.delivery === 'queued');
        if (queuedMsg) queuedTaskIds.push(refreshedTask.id);
      }
      if (!queuedMsg) {
        skipped.push({ taskId: task.id, reason: 'No queued instruction' });
        continue;
      }

      try {
        const run = this.dispatch({ taskId: refreshedTask.id, dispatchId: queuedMsg.id });
        dispatchedRuns.push(run);
        usedAccounts.add(acc.id);
        usedCwds.add(cwd);
        freeSlots -= 1;
      } catch (err) {
        skipped.push({
          taskId: task.id,
          reason: err instanceof DeckError ? err.message : 'Failed to dispatch task',
        });
      }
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
    if (this.closed) throw new DeckError('SERVICE_ERROR', 'The runtime is shutting down.');
    const snap = this.store.snapshot();
    const proj = snap.state.projects.find((p) => p.id === projectId);
    if (!proj) throw new DeckError('PROJECT_NOT_FOUND', 'Project not found.');
    if (this.resolveWorkflowMode(proj) !== 'Automatic') {
      throw new DeckError('INVALID_COMMAND', 'Set the project workflow mode to Automatic before starting the scheduler.');
    }
    this.activeSchedulerProjects.add(projectId);
    this.autonomy.resume(projectId);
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
    if (this.closed) return;
    const limit = this.maxConcurrency();
    if (limit !== this.lastMaxConcurrency) {
      this.lastMaxConcurrency = limit;
      this.room.pumpQueue();
    }
    this.autonomy.pumpReviews();
    for (const taskId of this.interruptedTasks) {
      const task = this.store.snapshot().state.tasks.find(t => t.id === taskId);
      if (!task || !task.messages.some(m => m.delivery === 'queued')) { this.interruptedTasks.delete(taskId); continue; }
      if (task.automation && ((task.kind !== 'artifact' && !task.worktree) || task.dependencies.some(id => this.store.snapshot().state.tasks.find(t => t.id === id)?.status !== 'Done'))) continue;
      try { this.dispatch({ taskId }); this.interruptedTasks.delete(taskId); } catch { /* Wait for the stopped process/account slot. */ }
    }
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
      if (this.activeRuns.size + this.room.runningCount() >= this.maxConcurrency() || this.ticking.has(projectId) || this.schedulerTimers.has(projectId)) {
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

  postRoomMessage(projectId: string, text: string, autoDelegate?: boolean, roomId?: string) {
    return this.room.postUserMessage({ projectId, text, autoDelegate, roomId });
  }

  delegateViaPmInRoom(projectId: string, goal: string, autoDelegate?: boolean, roomId?: string) {
    return this.room.delegateViaPm({ projectId, goal, autoDelegate, roomId });
  }

  createTasksFromRoomMessage(projectId: string, messageId: string, roomId?: string) {
    return this.room.createTasksFromMessage(projectId, messageId, roomId);
  }

  announcePlanDelegation(projectId: string, goal: string, tasks: Task[]): number | null {
    return this.room.announceDelegation({
      projectId,
      header: `Approved plan: ${goal}`,
      tasks,
    });
  }

  stopRoomTurns(projectId: string, roomId = generalRoomId(projectId)) {
    this.store.requireRoom(projectId, roomId);
    this.room.stopProjectTurns(projectId, roomId);
  }

  clearRoomMessages(projectId: string, roomId = generalRoomId(projectId)): number {
    this.store.requireRoom(projectId, roomId, true);
    this.room.stopProjectTurns(projectId, roomId);
    const version = this.store.clearRoomMessages(projectId, roomId);
    this.onStateChange?.(version);
    this.onRuntimeChange?.();
    return version;
  }

  async close() {
    this.closed = true;
    this.loginManager.close();
    this.checkRunner.close();
    await this.autonomy.close();
    await this.room.close();
    this.execution.close();
    for (const timer of this.schedulerTimers.values()) {
      clearTimeout(timer);
    }
    this.schedulerTimers.clear();
    this.activeSchedulerProjects.clear();
    for (const active of this.activeRuns.values()) {
      active.stopping = true;
      active.handle.stop();
    }
    const deadline = Date.now() + 5000;
    while (this.activeRuns.size && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 20));
    this.activeRuns.clear();
  }
}
