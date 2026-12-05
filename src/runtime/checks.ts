import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { dirname } from 'node:path';
import type { ActiveCheckSummary, CheckRun, CheckRunStatus } from '../../shared/types/commands.ts';
import { DeckError } from '../core/errors.ts';
import { redactSecrets } from '../server/validation.ts';

const DEFAULT_CHECK_TIMEOUT_MS = 120_000;
const DEFAULT_MAX_OUTPUT_CHARS = 32_768;
const MAX_CONCURRENT_CHECKS = 2;

export function checkEnvironment(parent: NodeJS.ProcessEnv): Record<string, string> {
  const execDir = dirname(process.execPath);
  const pathParts = [
    execDir,
    '/opt/homebrew/bin',
    '/opt/homebrew/sbin',
    '/usr/local/bin',
    '/usr/bin',
    '/bin',
    '/usr/sbin',
    '/sbin',
  ];
  const dedupedPath = Array.from(new Set(pathParts.filter(Boolean))).join(':');
  const env: Record<string, string> = {
    PATH: dedupedPath,
    HOME: parent.HOME ?? '/tmp',
    TERM: parent.TERM ?? 'xterm-256color',
    LANG: 'en_US.UTF-8',
    TMPDIR: parent.TMPDIR ?? '/tmp',
    CI: 'true',
  };
  if (parent.USER) env.USER = parent.USER;
  if (parent.LOGNAME) env.LOGNAME = parent.LOGNAME;
  return env;
}

export type CheckCompletionResult = {
  checkId: string;
  taskId: string;
  status: Exclude<CheckRunStatus, 'running'>;
  exitCode: number | null;
  durationMs: number;
  outputPreview: string;
  truncated: boolean;
  finishedAt: string;
};

type ActiveCheckRecord = {
  summary: ActiveCheckSummary;
  child: ChildProcessWithoutNullStreams;
  stopping: boolean;
  timedOut: boolean;
  finished: boolean;
  killTimer?: ReturnType<typeof setTimeout>;
};

export class CheckRunner {
  private readonly timeoutMs: number;
  private readonly maxOutputChars: number;
  private readonly active = new Map<string, ActiveCheckRecord>();
  private closed = false;
  private readonly validations = new Map<string, { summary: ActiveCheckSummary; cancelled: boolean }>();

  constructor(options?: { timeoutMs?: number; maxOutputChars?: number }) {
    this.timeoutMs = options?.timeoutMs ?? DEFAULT_CHECK_TIMEOUT_MS;
    this.maxOutputChars = options?.maxOutputChars ?? DEFAULT_MAX_OUTPUT_CHARS;
  }

  private killRecord(record: ActiveCheckRecord, signal: NodeJS.Signals) {
    const pid = record.child.pid;
    if (pid) {
      try {
        process.kill(-pid, signal);
        return;
      } catch {
        // Fall back to direct child kill if process group no longer exists.
      }
    }
    try {
      record.child.kill(signal);
    } catch {
      // Ignore already-exited child.
    }
  }

  activeSummaries(): ActiveCheckSummary[] {
    return [...this.active.values(), ...this.validations.values()].map(entry => ({ ...entry.summary }));
  }

  startCheck(input: {
    taskId: string;
    projectId: string;
    repo: string;
    command: string;
    cwd: string;
    onComplete: (result: CheckCompletionResult) => void;
  }): CheckRun {
    if (this.active.size + this.validations.size >= MAX_CONCURRENT_CHECKS) {
      throw new DeckError('CHECK_CAPACITY', `Both check slots (${MAX_CONCURRENT_CHECKS}/${MAX_CONCURRENT_CHECKS}) are busy. Wait for a check to finish or stop one first.`);
    }
    for (const running of [...this.active.values(), ...this.validations.values()]) {
      if (running.summary.taskId === input.taskId) {
        throw new DeckError('CHECK_BUSY', 'A check is already running for this task.');
      }
    }

    const checkId = randomUUID();
    const startedAtMs = Date.now();
    const startedAt = new Date(startedAtMs).toISOString();

    const child = spawn('/bin/sh', ['-c', input.command], {
      cwd: input.cwd,
      env: checkEnvironment(process.env),
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    }) as unknown as ChildProcessWithoutNullStreams;

    const record: ActiveCheckRecord = {
      summary: {
        checkId,
        taskId: input.taskId,
        projectId: input.projectId,
        repo: input.repo,
        command: input.command,
        cwd: input.cwd,
        startedAt,
      },
      child,
      stopping: false,
      timedOut: false,
      finished: false,
    };
    this.active.set(checkId, record);

    let output = '';
    let truncated = false;
    const appendOutput = (chunk: string) => {
      if (!chunk || truncated) return;
      const remaining = this.maxOutputChars - output.length;
      if (remaining <= 0) {
        truncated = true;
        return;
      }
      if (chunk.length > remaining) {
        output += chunk.slice(0, remaining);
        truncated = true;
      } else {
        output += chunk;
      }
    };

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', appendOutput);
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', appendOutput);

    const terminate = () => {
      this.killRecord(record, 'SIGTERM');
      record.killTimer = setTimeout(() => {
        if (!record.finished) {
          this.killRecord(record, 'SIGKILL');
        }
      }, 2000);
      record.killTimer.unref();
    };

    const timeoutTimer = setTimeout(() => {
      if (record.finished) return;
      record.timedOut = true;
      terminate();
    }, this.timeoutMs);
    timeoutTimer.unref();

    const finalize = (exitCode: number | null, fallbackError?: string) => {
      if (record.finished) return;
      record.finished = true;
      clearTimeout(timeoutTimer);
      if (record.killTimer) clearTimeout(record.killTimer);
      this.active.delete(checkId);
      if (this.closed) return;

      const rawOutput = output.trim() || fallbackError || '';
      const outputPreview = redactSecrets(rawOutput).slice(0, this.maxOutputChars);
      const status: Exclude<CheckRunStatus, 'running'> = record.stopping
        ? 'cancelled'
        : record.timedOut
          ? 'timed-out'
          : exitCode === 0
            ? 'passed'
            : 'failed';

      input.onComplete({
        checkId,
        taskId: input.taskId,
        status,
        exitCode,
        durationMs: Math.max(0, Date.now() - startedAtMs),
        outputPreview,
        truncated,
        finishedAt: new Date().toISOString(),
      });
    };

    child.on('error', (err) => {
      finalize(1, err.message || 'Failed to launch check command.');
    });

    child.on('close', (code) => {
      finalize(code);
    });

    return {
      id: checkId,
      taskId: input.taskId,
      projectId: input.projectId,
      repo: input.repo,
      command: input.command,
      cwd: input.cwd,
      status: 'running',
      exitCode: null,
      durationMs: null,
      outputPreview: '',
      truncated: false,
      startedAt,
    };
  }

  startValidation(input: { taskId: string; projectId: string; repo: string; cwd: string; validate: () => string; onComplete: (result: CheckCompletionResult) => void }): CheckRun {
    if (this.active.size + this.validations.size >= MAX_CONCURRENT_CHECKS) throw new DeckError('CHECK_CAPACITY', 'Wait for a check slot.');
    if (this.activeSummaries().some(c => c.taskId === input.taskId)) throw new DeckError('CHECK_BUSY', 'A check is already running for this task.');
    const id = randomUUID(), startedAt = new Date().toISOString(), start = Date.now();
    const record = { summary: { checkId: id, taskId: input.taskId, projectId: input.projectId, repo: input.repo, cwd: input.cwd, command: 'Validate artifact files', startedAt }, cancelled: false };
    this.validations.set(id, record);
    queueMicrotask(() => {
      this.validations.delete(id);
      if (this.closed) return;
      let outputPreview = '', status: 'passed' | 'failed' | 'cancelled' = record.cancelled ? 'cancelled' : 'passed';
      if (!record.cancelled) try { outputPreview = input.validate(); } catch (error) { status = 'failed'; outputPreview = error instanceof Error ? error.message : 'Artifact validation failed.'; }
      input.onComplete({ checkId: id, taskId: input.taskId, status, exitCode: status === 'passed' ? 0 : 1, durationMs: Date.now() - start, outputPreview, truncated: false, finishedAt: new Date().toISOString() });
    });
    return { id, taskId: input.taskId, projectId: input.projectId, repo: input.repo, cwd: input.cwd, command: record.summary.command, status: 'running', exitCode: null, durationMs: null, outputPreview: '', truncated: false, startedAt };
  }

  stopCheck(checkId: string): { stopped: boolean; checkId: string } {
    const validation = this.validations.get(checkId);
    if (validation) { validation.cancelled = true; return { stopped: true, checkId }; }
    const record = this.active.get(checkId);
    if (!record) {
      throw new DeckError('CHECK_NOT_FOUND', 'Active check run not found.');
    }
    record.stopping = true;
    this.killRecord(record, 'SIGTERM');
    if (!record.killTimer) {
      record.killTimer = setTimeout(() => {
        if (!record.finished) {
          this.killRecord(record, 'SIGKILL');
        }
      }, 2000);
      record.killTimer.unref();
    }
    return { stopped: true, checkId };
  }

  close() {
    this.closed = true;
    for (const record of this.active.values()) {
      record.stopping = true;
      record.finished = true;
      if (record.killTimer) clearTimeout(record.killTimer);
      this.killRecord(record, 'SIGKILL');
    }
    this.active.clear();
    this.validations.clear();
  }
}
