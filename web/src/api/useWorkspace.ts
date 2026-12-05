import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_MAX_CONCURRENCY, initialState } from '../model';
import type {
  AccountModelsResponse,
  ActiveRoomTurnSummary,
  ActiveRunSummary,
  CheckRun,
  ContextPacket,
  FolderPickResult,
  LoginLaunchResult,
  LoginMethod,
  LoginSessionState,
  ProjectIndexReport,
  ProjectWorkflowOverview,
  ProviderModelOption,
  RoomMessage,
  TaskChanges,
  WorkflowStepResult,
  WorkspaceCommand,
  WorkspaceEnvelope,
} from '../../../shared/types/commands.ts';
import type { AccountProvider, Task, WorkspaceAgent } from '../../../shared/types/workspace.ts';

export type ConnectionState = 'connecting' | 'connected' | 'offline';
export type StatusKind = 'idle' | 'conflict' | 'unknown' | 'error';
export type CommandResult =
  | { ok: true; envelope: WorkspaceEnvelope }
  | { ok: false; kind: 'conflict' | 'unknown' | 'error' | 'offline'; code: string; message: string };

const INITIAL_ENVELOPE: WorkspaceEnvelope = {
  schemaVersion: 1,
  version: 0,
  state: initialState,
  runtime: {
    connected: false,
    mode: 'standby',
    reason: 'Runtime is not connected. Instructions are queued, never simulated.',
    agyAvailable: false,
    agyVersion: null,
    acpSupported: false,
    printSupported: false,
    cmuxAvailable: false,
    cmuxSocketReachable: false,
    providers: {
      antigravity: { provider: 'antigravity', available: false, version: null, cli: 'agy', loginSupported: false, execSupported: false },
      claude: { provider: 'claude', available: false, version: null, cli: 'claude', loginSupported: false, execSupported: false },
      codex: { provider: 'codex', available: false, version: null, cli: 'codex', loginSupported: false, execSupported: false },
      'openai-compat': { provider: 'openai-compat', available: true, version: null, cli: 'http', loginSupported: false, execSupported: true },
      'anthropic-compat': { provider: 'anthropic-compat', available: true, version: null, cli: 'http', loginSupported: false, execSupported: true },
    },
    maxConcurrency: DEFAULT_MAX_CONCURRENCY,
    activeRuns: [],
    activeChecks: [],
    activeRoomTurns: [],
    scheduler: { activeProjectIds: [], lastTickAt: null, lastSummary: null },
    activeLogin: null,
    usageByAccount: {},
    liveQuotaByAccount: {},
  },
};

export function useWorkspace() {
  const [snapshot, setSnapshot] = useState<WorkspaceEnvelope>(INITIAL_ENVELOPE);
  const [connection, setConnection] = useState<ConnectionState>('connecting');
  const [statusKind, setStatusKind] = useState<StatusKind>('idle');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const version = useRef(0);
  const pending = useRef(false);
  const statusKindRef = useRef<StatusKind>('idle');
  const reconnect = useRef<(showConnecting?: boolean) => void>(() => {});

  const updateStatusKind = useCallback((next: StatusKind) => {
    statusKindRef.current = next;
    setStatusKind(next);
  }, []);

  const clearError = useCallback(() => {
    setError('');
    updateStatusKind('idle');
  }, [updateStatusKind]);

  const apply = useCallback((next: WorkspaceEnvelope, force = false) => {
    if (force || next.version >= version.current) {
      version.current = next.version;
      setSnapshot(next);
    }
  }, []);

  useEffect(() => {
    let stopped = false;
    let events: EventSource | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller = new AbortController();

    async function refresh(force = false) {
      const response = await fetch('/api/workspace', {
        credentials: 'same-origin',
        signal: controller.signal,
      });
      if (!response.ok) throw new Error('Failed to load workspace.');
      const next = (await response.json()) as WorkspaceEnvelope;
      if (!stopped) apply(next, force);
    }

    async function connect(showConnecting = false) {
      if (stopped) return;
      events?.close();
      controller.abort();
      controller = new AbortController();
      if (timer) clearTimeout(timer);
      if (showConnecting) setConnection('connecting');
      try {
        const response = await fetch('/api/session', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
          signal: controller.signal,
        });
        if (!response.ok) throw new Error('Session rejected.');
        await refresh(true);
        if (stopped) return;
        setConnection('connected');
        if (statusKindRef.current !== 'unknown' && statusKindRef.current !== 'conflict') {
          setError('');
          updateStatusKind('idle');
        }
        events = new EventSource('/api/events');
        events.onmessage = (event) => {
          let forceRefresh = false;
          try {
            const payload = JSON.parse(event.data) as { version?: unknown; runtimeEvent?: unknown };
            forceRefresh = payload.runtimeEvent === true;
            if (!forceRefresh && typeof payload.version === 'number' && payload.version <= version.current) {
              return;
            }
          } catch {
            // Fall through to refresh on malformed event payload.
          }
          void refresh(forceRefresh).catch(() => {
            if (!stopped) setConnection('offline');
          });
        };
        events.onerror = () => {
          events?.close();
          if (!stopped) {
            setConnection('offline');
            timer = setTimeout(() => void connect(false), 3000);
          }
        };
      } catch {
        if (!stopped) {
          setConnection('offline');
          timer = setTimeout(() => void connect(false), 3000);
        }
      }
    }

    reconnect.current = (showConnecting = true) => void connect(showConnecting);
    void connect(true);

    return () => {
      stopped = true;
      events?.close();
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [apply, updateStatusKind]);

  const execute = useCallback(
    async (action: WorkspaceCommand): Promise<CommandResult> => {
      if (pending.current) {
        const message = 'A change is still being saved. Wait for it to finish before submitting another.';
        setError(message);
        updateStatusKind('error');
        return { ok: false, kind: 'error', code: 'BUSY', message };
      }
      if (connection !== 'connected') {
        const message = 'Local service is disconnected. Your draft has not been submitted.';
        setError(message);
        updateStatusKind('error');
        return { ok: false, kind: 'offline', code: 'OFFLINE', message };
      }
      pending.current = true;
      setSaving(true);
      setError('');
      updateStatusKind('idle');
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      try {
        const response = await fetch('/api/commands', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: crypto.randomUUID(),
            baseVersion: version.current,
            action,
          }),
          signal: controller.signal,
        });
        let result: (WorkspaceEnvelope & { code?: string; message?: string }) | null = null;
        try {
          result = await response.json();
        } catch {
          const message =
            'Save outcome is unknown. The board will refresh; do not resend automatically until you have reviewed it.';
          setError(message);
          updateStatusKind('unknown');
          reconnect.current(false);
          return { ok: false, kind: 'unknown', code: 'UNKNOWN_OUTCOME', message };
        }
        if (!response.ok || !result) {
          const code = typeof result?.code === 'string' ? result.code : 'ERROR';
          const message =
            typeof result?.message === 'string' ? result.message : 'This change could not be saved.';
          if (response.status === 409 && (code === 'VERSION_CONFLICT' || code === 'IDEMPOTENCY_CONFLICT')) {
            setError(message);
            updateStatusKind('conflict');
            if (code === 'VERSION_CONFLICT') {
              try {
                const latest = await fetch('/api/workspace', { credentials: 'same-origin' });
                if (latest.ok) apply(await latest.json(), true);
              } catch {
                reconnect.current(false);
              }
            }
            return { ok: false, kind: 'conflict', code, message };
          }
          if (response.status === 401) {
            setConnection('offline');
            setError(message);
            updateStatusKind('error');
            reconnect.current(false);
            return { ok: false, kind: 'offline', code, message };
          }
          setError(message);
          updateStatusKind('error');
          return { ok: false, kind: 'error', code, message };
        }
        apply(result, true);
        return { ok: true, envelope: result };
      } catch {
        const message =
          'Save outcome is unknown. The board will refresh; do not resend automatically until you have reviewed it.';
        setError(message);
        updateStatusKind('unknown');
        reconnect.current(false);
        return { ok: false, kind: 'unknown', code: 'UNKNOWN_OUTCOME', message };
      } finally {
        clearTimeout(timer);
        pending.current = false;
        setSaving(false);
      }
    },
    [apply, connection, updateStatusKind],
  );

  const fetchContextPacket = useCallback(
    async (contextId: string): Promise<ContextPacket | null> => {
      try {
        const response = await fetch(`/api/context/${encodeURIComponent(contextId)}`, {
          credentials: 'same-origin',
        });
        if (!response.ok) {
          const payload = (await response.json().catch(() => null)) as { message?: string } | null;
          setError(payload?.message ?? 'Could not load context packet.');
          updateStatusKind('error');
          return null;
        }
        return (await response.json()) as ContextPacket;
      } catch {
        setError('Could not load context packet from local service.');
        updateStatusKind('error');
        return null;
      }
    },
    [updateStatusKind],
  );

  const fetchTaskChanges = useCallback(
    async (taskId: string): Promise<TaskChanges | null> => {
      try {
        const response = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/changes`, {
          credentials: 'same-origin',
        });
        if (!response.ok) return null;
        return (await response.json()) as TaskChanges;
      } catch {
        return null;
      }
    },
    [],
  );

  const fetchTaskChecks = useCallback(
    async (taskId: string): Promise<CheckRun[]> => {
      try {
        const response = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/checks`, {
          credentials: 'same-origin',
        });
        if (!response.ok) return [];
        const payload = (await response.json().catch(() => null)) as { checks?: CheckRun[] } | null;
        return payload?.checks ?? [];
      } catch {
        return [];
      }
    },
    [],
  );

  const runTaskCheck = useCallback(
    async (taskId: string, command?: string): Promise<CheckRun | null> => {
      setError('');
      updateStatusKind('idle');
      try {
        const response = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/checks/run`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(command ? { command } : {}),
        });
        const payload = (await response.json().catch(() => null)) as {
          check?: CheckRun;
          runtime?: WorkspaceEnvelope['runtime'];
          code?: string;
          message?: string;
        } | null;
        if (!response.ok || !payload?.check) {
          setError(payload?.message ?? 'Could not start check command.');
          updateStatusKind(payload?.code === 'VERSION_CONFLICT' ? 'conflict' : 'error');
          return null;
        }
        if (payload.runtime) {
          setSnapshot((prev) => ({ ...prev, runtime: payload.runtime! }));
        }
        return payload.check;
      } catch {
        setError('Could not reach local service to run check.');
        updateStatusKind('error');
        return null;
      }
    },
    [updateStatusKind],
  );

  const stopTaskCheck = useCallback(
    async (checkId: string): Promise<boolean> => {
      try {
        const response = await fetch(`/api/runtime/checks/${encodeURIComponent(checkId)}/stop`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        });
        const payload = (await response.json().catch(() => null)) as {
          runtime?: WorkspaceEnvelope['runtime'];
          message?: string;
        } | null;
        if (!response.ok) {
          setError(payload?.message ?? 'Could not stop check.');
          updateStatusKind('error');
          return false;
        }
        if (payload?.runtime) {
          setSnapshot((prev) => ({ ...prev, runtime: payload.runtime! }));
        }
        return true;
      } catch {
        setError('Could not reach local service to stop check.');
        updateStatusKind('error');
        return false;
      }
    },
    [updateStatusKind],
  );

  const runWorkflowStep = useCallback(
    async (projectId: string): Promise<WorkflowStepResult | null> => {
      setError('');
      updateStatusKind('idle');
      try {
        const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/workflow/step`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        });
        const payload = (await response.json().catch(() => null)) as {
          result?: WorkflowStepResult;
          runtime?: WorkspaceEnvelope['runtime'];
          code?: string;
          message?: string;
        } | null;
        if (!response.ok || !payload?.result) {
          setError(payload?.message ?? 'Could not run workflow step.');
          updateStatusKind(payload?.code === 'VERSION_CONFLICT' ? 'conflict' : 'error');
          return null;
        }
        if (payload.runtime) {
          setSnapshot((prev) => ({ ...prev, runtime: payload.runtime! }));
        }
        return payload.result;
      } catch {
        setError('Could not reach local service to run workflow step.');
        updateStatusKind('error');
        return null;
      }
    },
    [updateStatusKind],
  );

  const startWorkflowScheduler = useCallback(
    async (projectId: string): Promise<WorkflowStepResult | null> => {
      setError('');
      updateStatusKind('idle');
      try {
        const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/workflow/start`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        });
        const payload = (await response.json().catch(() => null)) as {
          result?: WorkflowStepResult;
          runtime?: WorkspaceEnvelope['runtime'];
          code?: string;
          message?: string;
        } | null;
        if (!response.ok || !payload?.result) {
          setError(payload?.message ?? 'Could not start automatic scheduler.');
          updateStatusKind(payload?.code === 'VERSION_CONFLICT' ? 'conflict' : 'error');
          return null;
        }
        if (payload.runtime) {
          setSnapshot((prev) => ({ ...prev, runtime: payload.runtime! }));
        }
        return payload.result;
      } catch {
        setError('Could not reach local service to start scheduler.');
        updateStatusKind('error');
        return null;
      }
    },
    [updateStatusKind],
  );

  const pauseWorkflowScheduler = useCallback(
    async (projectId: string): Promise<boolean> => {
      try {
        const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/workflow/pause`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        });
        const payload = (await response.json().catch(() => null)) as {
          runtime?: WorkspaceEnvelope['runtime'];
          message?: string;
        } | null;
        if (!response.ok) {
          setError(payload?.message ?? 'Could not pause scheduler.');
          updateStatusKind('error');
          return false;
        }
        if (payload?.runtime) {
          setSnapshot((prev) => ({ ...prev, runtime: payload.runtime! }));
        }
        return true;
      } catch {
        setError('Could not reach local service to pause scheduler.');
        updateStatusKind('error');
        return false;
      }
    },
    [updateStatusKind],
  );

  const fetchProjectIndex = useCallback(
    async (projectId: string): Promise<ProjectIndexReport | null> => {
      try {
        const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/index`, {
          credentials: 'same-origin',
        });
        if (!response.ok) return null;
        return (await response.json()) as ProjectIndexReport;
      } catch {
        return null;
      }
    },
    [],
  );

  const fetchProjectWorkflow = useCallback(
    async (projectId: string): Promise<ProjectWorkflowOverview | null> => {
      try {
        const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/workflow`, {
          credentials: 'same-origin',
        });
        if (!response.ok) return null;
        return (await response.json()) as ProjectWorkflowOverview;
      } catch {
        return null;
      }
    },
    [],
  );

  const launchAccountLogin = useCallback(
    async (
      accountId: string,
      options?: { provider?: AccountProvider; method?: LoginMethod },
    ): Promise<LoginLaunchResult | null> => {
      try {
        const response = await fetch(`/api/accounts/${encodeURIComponent(accountId)}/login/launch`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(options ?? {}),
        });
        const payload = (await response.json().catch(() => null)) as (LoginLaunchResult & { message?: string }) | null;
        if (!response.ok || !payload) {
          setError(payload?.message ?? 'Could not prepare official login.');
          updateStatusKind('error');
          return null;
        }
        return payload;
      } catch {
        setError('Could not reach local service to launch login.');
        updateStatusKind('error');
        return null;
      }
    },
    [updateStatusKind],
  );

  const startAccountLogin = useCallback(
    async (
      accountId: string,
      options?: { provider?: AccountProvider; method?: LoginMethod },
    ): Promise<{ ok: true; flow: LoginSessionState } | { ok: false; message: string }> => {
      try {
        const response = await fetch(`/api/accounts/${encodeURIComponent(accountId)}/login/start`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(options ?? {}),
        });
        const payload = (await response.json().catch(() => null)) as (LoginSessionState & { message?: string }) | null;
        if (!response.ok || !payload || !payload.flowId) {
          return { ok: false, message: payload?.message ?? 'Could not start official sign-in.' };
        }
        return { ok: true, flow: payload };
      } catch {
        return { ok: false, message: 'Could not reach local service to start sign-in.' };
      }
    },
    [],
  );

  const getAccountLoginStatus = useCallback(async (accountId: string): Promise<LoginSessionState | null> => {
    try {
      const response = await fetch(`/api/accounts/${encodeURIComponent(accountId)}/login/status`, {
        credentials: 'same-origin',
      });
      if (!response.ok) return null;
      const payload = (await response.json().catch(() => null)) as { flow?: LoginSessionState | null } | null;
      return payload?.flow ?? null;
    } catch {
      return null;
    }
  }, []);

  const completeAccountLogin = useCallback(
    async (
      accountId: string,
      flowId: string,
      answer: string,
    ): Promise<{ ok: true; flow: LoginSessionState } | { ok: false; message: string }> => {
      try {
        const response = await fetch(`/api/accounts/${encodeURIComponent(accountId)}/login/complete`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ flowId, answer }),
        });
        const payload = (await response.json().catch(() => null)) as (LoginSessionState & { message?: string }) | null;
        if (!response.ok || !payload || !payload.flowId) {
          return { ok: false, message: payload?.message ?? 'Verification failed. Check the code and try again.' };
        }
        return { ok: true, flow: payload };
      } catch {
        return { ok: false, message: 'Could not reach local service to verify sign-in.' };
      }
    },
    [],
  );

  const cancelAccountLogin = useCallback(async (accountId: string, flowId?: string): Promise<boolean> => {
    try {
      const response = await fetch(`/api/accounts/${encodeURIComponent(accountId)}/login/cancel`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(flowId ? { flowId } : {}),
      });
      return response.ok;
    } catch {
      return false;
    }
  }, []);

  const interruptTask = useCallback(async (taskId: string, text: string): Promise<boolean> => {
    setError('');
    updateStatusKind('idle');
    try {
      const response = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/interrupt`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });
      const payload = (await response.json().catch(() => null)) as {
        message?: string;
        code?: string;
        workspace?: WorkspaceEnvelope;
      } | null;
      if (!response.ok) {
        setError(payload?.message ?? 'Could not send instruction.');
        updateStatusKind(payload?.code === 'VERSION_CONFLICT' ? 'conflict' : 'error');
        return false;
      }
      if (payload?.workspace) apply(payload.workspace, true);
      return true;
    } catch {
      setError('Could not reach the local service.');
      updateStatusKind('error');
      return false;
    }
  }, [apply, updateStatusKind]);

  const dispatchInstruction = useCallback(
    async (params: { taskId?: string; dispatchId?: string; workflowMode?: 'plan' | 'accept-edits' | 'auto' }): Promise<ActiveRunSummary | null> => {
      setError('');
      updateStatusKind('idle');
      try {
        const response = await fetch('/api/runtime/dispatch', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(params),
        });
        const payload = (await response.json().catch(() => null)) as { run?: ActiveRunSummary; runtime?: WorkspaceEnvelope['runtime']; code?: string; message?: string } | null;
        if (!response.ok || !payload?.run) {
          setError(payload?.message ?? 'Could not dispatch instruction.');
          updateStatusKind(payload?.code === 'VERSION_CONFLICT' ? 'conflict' : 'error');
          return null;
        }
        if (payload.runtime) {
          setSnapshot((prev) => ({ ...prev, runtime: payload.runtime! }));
        }
        return payload.run;
      } catch {
        setError('Could not reach local service to dispatch instruction.');
        updateStatusKind('error');
        return null;
      }
    },
    [updateStatusKind],
  );

  const dispatchParallel = useCallback(
    async (items: Array<{ taskId?: string; dispatchId?: string; workflowMode?: 'plan' | 'accept-edits' | 'auto' }>): Promise<ActiveRunSummary[] | null> => {
      setError('');
      updateStatusKind('idle');
      try {
        const response = await fetch('/api/runtime/dispatch-parallel', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items }),
        });
        const payload = (await response.json().catch(() => null)) as { runs?: ActiveRunSummary[]; runtime?: WorkspaceEnvelope['runtime']; code?: string; message?: string } | null;
        if (!response.ok || !payload?.runs) {
          setError(payload?.message ?? 'Could not start parallel runs.');
          updateStatusKind(payload?.code === 'VERSION_CONFLICT' ? 'conflict' : 'error');
          return null;
        }
        if (payload.runtime) {
          setSnapshot((prev) => ({ ...prev, runtime: payload.runtime! }));
        }
        return payload.runs;
      } catch {
        setError('Could not reach local service for parallel dispatch.');
        updateStatusKind('error');
        return null;
      }
    },
    [updateStatusKind],
  );

  const stopRun = useCallback(
    async (runId: string): Promise<boolean> => {
      try {
        const response = await fetch(`/api/runtime/runs/${encodeURIComponent(runId)}/stop`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        });
        if (!response.ok) {
          const payload = (await response.json().catch(() => null)) as { message?: string } | null;
          setError(payload?.message ?? 'Could not stop active run.');
          updateStatusKind('error');
          return false;
        }
        return true;
      } catch {
        setError('Could not reach local service to stop active run.');
        updateStatusKind('error');
        return false;
      }
    },
    [updateStatusKind],
  );

  const fetchRoomMessages = useCallback(
    async (
      projectId: string,
      roomId?: string,
    ): Promise<{ messages: RoomMessage[]; activeRoomTurns: ActiveRoomTurnSummary[] } | null> => {
      try {
        const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/${roomId ? `rooms/${encodeURIComponent(roomId)}` : "room"}`, {
          credentials: 'same-origin',
        });
        if (!response.ok) return null;
        return (await response.json()) as {
          messages: RoomMessage[];
          activeRoomTurns: ActiveRoomTurnSummary[];
        };
      } catch {
        return null;
      }
    },
    [],
  );

  const postRoomMessage = useCallback(
    async (
      projectId: string,
      text: string,
      autoDelegate = true,
      roomId?: string,
    ): Promise<{
      message: RoomMessage;
      queuedAgents: Array<{ agentId: string; handle: string; accountId: string }>;
      runtime: WorkspaceEnvelope['runtime'];
    } | null> => {
      try {
        const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/${roomId ? `rooms/${encodeURIComponent(roomId)}` : "room"}/messages`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, autoDelegate }),
        });
        const payload = (await response.json().catch(() => null)) as {
          message?: RoomMessage;
          queuedAgents?: Array<{ agentId: string; handle: string; accountId: string }>;
          runtime?: WorkspaceEnvelope['runtime'];
          messageText?: string;
        } & { message?: unknown } | null;
        if (!response.ok) {
          const errMsg =
            payload && typeof payload.message === 'string'
              ? payload.message
              : 'Could not send message to team room.';
          setError(errMsg);
          updateStatusKind('error');
          return null;
        }
        if (payload?.runtime) {
          setSnapshot((prev) => ({ ...prev, runtime: payload.runtime! }));
        }
        if (!payload?.message || typeof payload.message === 'string') return null;
        return {
          message: payload.message as RoomMessage,
          queuedAgents: payload.queuedAgents ?? [],
          runtime: payload.runtime ?? snapshot.runtime,
        };
      } catch {
        setError('Could not reach local service to post message.');
        updateStatusKind('error');
        return null;
      }
    },
    [snapshot.runtime, updateStatusKind],
  );

  const delegateToPmInRoom = useCallback(
    async (
      projectId: string,
      goal: string,
      autoDelegate = true,
      roomId?: string,
    ): Promise<{
      message: RoomMessage;
      queuedAgents: Array<{ agentId: string; handle: string; accountId: string }>;
      pmAgent: WorkspaceAgent;
      runtime: WorkspaceEnvelope['runtime'];
    } | null> => {
      try {
        const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/${roomId ? `rooms/${encodeURIComponent(roomId)}` : "room"}/delegate`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ goal, autoDelegate }),
        });
        const payload = (await response.json().catch(() => null)) as {
          message?: RoomMessage | string;
          queuedAgents?: Array<{ agentId: string; handle: string; accountId: string }>;
          pmAgent?: WorkspaceAgent;
          runtime?: WorkspaceEnvelope['runtime'];
        } | null;
        if (!response.ok) {
          const errMsg =
            payload && typeof payload.message === 'string'
              ? payload.message
              : 'Could not delegate goal to PM.';
          setError(errMsg);
          updateStatusKind('error');
          return null;
        }
        if (payload?.runtime) {
          setSnapshot((prev) => ({ ...prev, runtime: payload.runtime! }));
        }
        if (!payload?.message || typeof payload.message === 'string' || !payload.pmAgent) return null;
        return {
          message: payload.message,
          queuedAgents: payload.queuedAgents ?? [],
          pmAgent: payload.pmAgent,
          runtime: payload.runtime ?? snapshot.runtime,
        };
      } catch {
        setError('Could not reach local service to delegate goal.');
        updateStatusKind('error');
        return null;
      }
    },
    [snapshot.runtime, updateStatusKind],
  );

  const createTasksFromRoomMessage = useCallback(
    async (
      projectId: string,
      messageId: string,
      roomId?: string,
    ): Promise<{
      createdTasks: Task[];
      message: RoomMessage;
      workspace: WorkspaceEnvelope;
    } | null> => {
      try {
        const response = await fetch(
          `/api/projects/${encodeURIComponent(projectId)}/${roomId ? `rooms/${encodeURIComponent(roomId)}` : "room"}/messages/${encodeURIComponent(messageId)}/create-tasks`,
          {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: '{}',
          },
        );
        const payload = (await response.json().catch(() => null)) as {
          createdTasks?: Task[];
          message?: RoomMessage | string;
          workspace?: WorkspaceEnvelope;
        } | null;
        if (!response.ok) {
          const errMsg =
            payload && typeof payload.message === 'string'
              ? payload.message
              : 'Could not create Kanban tasks from PM message.';
          setError(errMsg);
          updateStatusKind('error');
          return null;
        }
        if (payload?.workspace) {
          apply(payload.workspace, true);
        }
        if (!payload?.message || typeof payload.message === 'string' || !payload.workspace) return null;
        return {
          createdTasks: payload.createdTasks ?? [],
          message: payload.message,
          workspace: payload.workspace,
        };
      } catch {
        setError('Could not reach local service to create tasks.');
        updateStatusKind('error');
        return null;
      }
    },
    [apply, updateStatusKind],
  );

  const stopRoomTurns = useCallback(
    async (projectId: string, roomId?: string): Promise<boolean> => {
      try {
        const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/${roomId ? `rooms/${encodeURIComponent(roomId)}` : "room"}/stop`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        });
        const payload = (await response.json().catch(() => null)) as {
          runtime?: WorkspaceEnvelope['runtime'];
          message?: string;
        } | null;
        if (!response.ok) {
          setError(payload?.message ?? 'Could not stop room turns.');
          updateStatusKind('error');
          return false;
        }
        if (payload?.runtime) {
          setSnapshot((prev) => ({ ...prev, runtime: payload.runtime! }));
        }
        return true;
      } catch {
        setError('Could not reach local service to stop room turns.');
        updateStatusKind('error');
        return false;
      }
    },
    [updateStatusKind],
  );

  const clearRoomMessages = useCallback(
    async (projectId: string, roomId?: string): Promise<boolean> => {
      try {
        const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/${roomId ? `rooms/${encodeURIComponent(roomId)}` : "room"}/clear`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        });
        const payload = (await response.json().catch(() => null)) as {
          runtime?: WorkspaceEnvelope['runtime'];
          message?: string;
        } | null;
        if (!response.ok) {
          setError(payload?.message ?? 'Could not clear room messages.');
          updateStatusKind('error');
          return false;
        }
        if (payload?.runtime) {
          setSnapshot((prev) => ({ ...prev, runtime: payload.runtime! }));
        }
        return true;
      } catch {
        setError('Could not reach local service to clear room messages.');
        updateStatusKind('error');
        return false;
      }
    },
    [updateStatusKind],
  );

  const refreshAccountQuota = useCallback(
    async (accountId?: string): Promise<boolean> => {
      try {
        const endpoint = accountId
          ? `/api/accounts/${encodeURIComponent(accountId)}/quota/refresh`
          : '/api/accounts/quota/refresh';
        const response = await fetch(endpoint, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        });
        const payload = (await response.json().catch(() => null)) as {
          runtime?: WorkspaceEnvelope['runtime'];
          message?: string;
        } | null;
        if (!response.ok) {
          setError(payload?.message ?? 'Could not refresh account quota.');
          updateStatusKind('error');
          return false;
        }
        if (payload?.runtime) {
          setSnapshot((prev) => ({ ...prev, runtime: payload.runtime! }));
        }
        return true;
      } catch {
        setError('Could not reach local service to refresh account quota.');
        updateStatusKind('error');
        return false;
      }
    },
    [updateStatusKind],
  );

  const fetchAccountModels = useCallback(
    async (accountId: string): Promise<AccountModelsResponse | null> => {
      try {
        const response = await fetch(`/api/accounts/${encodeURIComponent(accountId)}/models`, {
          credentials: 'same-origin',
        });
        if (!response.ok) return null;
        return (await response.json()) as AccountModelsResponse;
      } catch {
        return null;
      }
    },
    [],
  );

  const saveAccountApiKey = useCallback(
    async (
      accountId: string,
      body: { apiKey?: string; baseUrl?: string | null; availableModels?: string[]; verify?: boolean },
    ): Promise<{ ok: true; workspace: WorkspaceEnvelope } | { ok: false; message: string }> => {
      try {
        const response = await fetch(`/api/accounts/${encodeURIComponent(accountId)}/api-key`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        const payload = (await response.json().catch(() => null)) as {
          workspace?: WorkspaceEnvelope;
          message?: string;
        } | null;
        if (!response.ok || !payload?.workspace) {
          const msg = payload?.message ?? 'Could not save API key configuration.';
          setError(msg);
          updateStatusKind('error');
          return { ok: false, message: msg };
        }
        apply(payload.workspace, true);
        clearError();
        return { ok: true, workspace: payload.workspace };
      } catch {
        const msg = 'Could not reach local service to save API key.';
        setError(msg);
        updateStatusKind('error');
        return { ok: false, message: msg };
      }
    },
    [apply, clearError, updateStatusKind],
  );

  const probeProviderModels = useCallback(
    async (body: {
      provider: AccountProvider;
      baseUrl: string;
      apiKey?: string;
      accountId?: string;
    }): Promise<{ ok: true; models: ProviderModelOption[] } | { ok: false; message: string }> => {
      try {
        const response = await fetch('/api/providers/probe-models', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        const payload = (await response.json().catch(() => null)) as {
          models?: ProviderModelOption[];
          message?: string;
        } | null;
        if (!response.ok || !payload?.models) {
          return { ok: false, message: payload?.message ?? 'Could not fetch models from provider.' };
        }
        return { ok: true, models: payload.models };
      } catch {
        return { ok: false, message: 'Could not reach local service to fetch models.' };
      }
    },
    [],
  );

  const pickLocalFolder = useCallback(
    async (defaultPath?: string): Promise<FolderPickResult | null> => {
      try {
        const response = await fetch('/api/fs/pick-folder', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(defaultPath ? { defaultPath } : {}),
        });
        const payload = (await response.json().catch(() => null)) as
          | (FolderPickResult & { message?: string })
          | { message?: string }
          | null;
        if (!response.ok || !payload || !('cancelled' in payload)) {
          const errMsg =
            payload && 'message' in payload && typeof payload.message === 'string'
              ? payload.message
              : 'Could not open Finder folder picker.';
          setError(errMsg);
          updateStatusKind('error');
          return null;
        }
        return payload;
      } catch {
        setError('Could not reach local service to open Finder folder picker.');
        updateStatusKind('error');
        return null;
      }
    },
    [updateStatusKind],
  );

  return {
    state: snapshot.state,
    version: snapshot.version,
    runtime: snapshot.runtime,
    connection,
    saving,
    statusKind,
    error,
    clearError,
    execute,
    reconnect: () => reconnect.current(true),
    fetchContextPacket,
    fetchTaskChanges,
    fetchTaskChecks,
    runTaskCheck,
    stopTaskCheck,
    runWorkflowStep,
    startWorkflowScheduler,
    pauseWorkflowScheduler,
    fetchProjectIndex,
    fetchProjectWorkflow,
    launchAccountLogin,
    startAccountLogin,
    getAccountLoginStatus,
    completeAccountLogin,
    cancelAccountLogin,
    dispatchInstruction,
    interruptTask,
    dispatchParallel,
    stopRun,
    fetchRoomMessages,
    postRoomMessage,
    delegateToPmInRoom,
    createTasksFromRoomMessage,
    stopRoomTurns,
    clearRoomMessages,
    refreshAccountQuota,
    fetchAccountModels,
    saveAccountApiKey,
    probeProviderModels,
    pickLocalFolder,
  };
}
