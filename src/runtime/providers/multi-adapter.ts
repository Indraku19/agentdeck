import type { ProviderCapability } from '../../../shared/types/commands.ts';
import type { AccountProvider } from '../../../shared/types/workspace.ts';
import { doctor, executable } from '../../core/doctor.ts';
import { AgyPrintAdapter } from './agy-adapter.ts';
import type { AgyCapabilities, RunningTurnHandle, RuntimeAdapter, StartTurnInput } from './agy-adapter.ts';
import { ClaudePrintAdapter } from './claude-adapter.ts';
import { CodexExecAdapter } from './codex-adapter.ts';
import { HttpApiAdapter } from './http-api-adapter.ts';

export class MultiProviderAdapter implements RuntimeAdapter {
  readonly mode = 'multi-provider' as const;
  private readonly agy: AgyPrintAdapter;
  private readonly claude: ClaudePrintAdapter;
  private readonly codex: CodexExecAdapter;
  private readonly httpApi: HttpApiAdapter;
  private readonly agyPath?: string | null;
  private readonly claudePath?: string | null;
  private readonly codexPath?: string | null;
  private readonly doctorFn: typeof doctor;
  private cachedProviders?: { value: Record<AccountProvider, ProviderCapability>; expiresAt: number };

  constructor(options: {
    dataRoot: string;
    agyPath?: string | null;
    claudePath?: string | null;
    codexPath?: string | null;
    timeoutMs?: number;
    doctorFn?: typeof doctor;
    fetchFn?: typeof fetch;
  }) {
    this.agyPath = options.agyPath;
    this.claudePath = options.claudePath;
    this.codexPath = options.codexPath;
    this.doctorFn = options.doctorFn ?? doctor;
    this.agy = new AgyPrintAdapter({
      dataRoot: options.dataRoot,
      agyPath: options.agyPath,
      timeoutMs: options.timeoutMs,
      doctorFn: options.doctorFn,
    });
    this.claude = new ClaudePrintAdapter({
      dataRoot: options.dataRoot,
      claudePath: options.claudePath,
      timeoutMs: options.timeoutMs,
      doctorFn: options.doctorFn,
    });
    this.codex = new CodexExecAdapter({
      dataRoot: options.dataRoot,
      codexPath: options.codexPath,
      timeoutMs: options.timeoutMs,
      doctorFn: options.doctorFn,
    });
    this.httpApi = new HttpApiAdapter({
      dataRoot: options.dataRoot,
      timeoutMs: options.timeoutMs,
      fetchFn: options.fetchFn,
    });
  }

  capabilities(): AgyCapabilities {
    return this.agy.capabilities();
  }

  providerCapabilities(): Record<AccountProvider, ProviderCapability> {
    if (this.cachedProviders && Date.now() < this.cachedProviders.expiresAt) {
      return this.cachedProviders.value;
    }
    const info = this.doctorFn();
    const agyResolved = this.agyPath === undefined ? info.agy.path ?? executable('agy') : this.agyPath;
    const claudeResolved = this.claudePath === undefined ? info.claude.path ?? executable('claude') : this.claudePath;
    const codexResolved = this.codexPath === undefined ? info.codex.path ?? executable('codex') : this.codexPath;
    const value: Record<AccountProvider, ProviderCapability> = {
      antigravity: {
        provider: 'antigravity',
        available: Boolean(agyResolved),
        version: agyResolved ? info.agy.version : null,
        cli: 'agy',
        loginSupported: Boolean(agyResolved),
        execSupported: Boolean(agyResolved) && (this.agyPath !== undefined || info.agy.printSupported),
      },
      claude: {
        provider: 'claude',
        available: Boolean(claudeResolved),
        version: claudeResolved ? info.claude.version : null,
        cli: 'claude',
        loginSupported: Boolean(claudeResolved),
        execSupported: Boolean(claudeResolved),
      },
      codex: {
        provider: 'codex',
        available: Boolean(codexResolved),
        version: codexResolved ? info.codex.version : null,
        cli: 'codex',
        loginSupported: Boolean(codexResolved),
        execSupported: Boolean(codexResolved),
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
    this.cachedProviders = { value, expiresAt: Date.now() + 30_000 };
    return value;
  }

  startTurn(input: StartTurnInput): RunningTurnHandle {
    if (input.provider === 'openai-compat' || input.provider === 'anthropic-compat') {
      return this.httpApi.startTurn(input);
    }
    if (input.provider === 'claude') {
      return this.claude.startTurn(input);
    }
    if (input.provider === 'codex') {
      return this.codex.startTurn(input);
    }
    return this.agy.startTurn(input);
  }
}
