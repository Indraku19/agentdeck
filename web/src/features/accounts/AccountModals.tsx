import { useEffect, useState } from "react";
import {
  AlertCircle,
  Check,
  CircleCheck,
  Copy,
  ExternalLink,
  LoaderCircle,
  Plus,
  RefreshCw,
  Terminal,
} from "lucide-react";
import { accountProviders, isApiKeyProvider, providerDisplayName } from "../../model";
import type { AccountProfile, AccountProvider } from "../../model";
import type { CommandResult } from "../../api/useWorkspace";
import type {
  LoginLaunchResult,
  LoginMethod,
  LoginSessionState,
  ProviderModelOption,
  RuntimeStatus,
  WorkspaceCommand,
  WorkspaceEnvelope,
} from "../../../../shared/types/commands.ts";
import { Modal } from "../../components/common/ui";

const API_PRESETS: Array<{
  label: string;
  provider: AccountProvider;
  baseUrl: string;
  models: string[];
}> = [
  {
    label: "OpenRouter",
    provider: "openai-compat",
    baseUrl: "https://openrouter.ai/api/v1",
    models: ["anthropic/claude-sonnet-4", "google/gemini-2.5-pro", "openai/gpt-4o"],
  },
  {
    label: "DeepSeek",
    provider: "openai-compat",
    baseUrl: "https://api.deepseek.com/v1",
    models: ["deepseek-chat", "deepseek-reasoner"],
  },
  {
    label: "Groq",
    provider: "openai-compat",
    baseUrl: "https://api.groq.com/openai/v1",
    models: ["llama-3.3-70b-versatile", "qwen-qwq-32b"],
  },
  {
    label: "OpenAI API",
    provider: "openai-compat",
    baseUrl: "https://api.openai.com/v1",
    models: ["gpt-4o", "gpt-4o-mini", "o3-mini"],
  },
  {
    label: "Anthropic API",
    provider: "anthropic-compat",
    baseUrl: "https://api.anthropic.com",
    models: ["claude-sonnet-4-5", "claude-opus-4-1", "claude-haiku-3-5"],
  },
  {
    label: "Gemini API",
    provider: "openai-compat",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    models: ["gemini-2.5-pro", "gemini-2.5-flash"],
  },
  {
    label: "Ollama (Local)",
    provider: "openai-compat",
    baseUrl: "http://127.0.0.1:11434/v1",
    models: ["qwen2.5-coder:32b", "llama3.3"],
  },
];

function parseModelsInput(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[\r\n,]+/)) {
    const trimmed = part.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out;
}

const PROVIDER_META: Record<
  AccountProvider,
  { label: string; subtitle: string; cta: string; browserHint: string }
> = {
  antigravity: {
    label: "Gemini",
    subtitle: "Antigravity · agy CLI",
    cta: "Continue with Gemini",
    browserHint: "Continue with Google",
  },
  claude: {
    label: "Claude",
    subtitle: "Claude Code · claude CLI",
    cta: "Continue with Claude",
    browserHint: "Continue with Claude",
  },
  codex: {
    label: "Codex",
    subtitle: "OpenAI Codex · codex CLI",
    cta: "Continue with Codex",
    browserHint: "Continue with OpenAI",
  },
  "openai-compat": {
    label: "OpenAI-compat API",
    subtitle: "HTTP API Key",
    cta: "Save API Key",
    browserHint: "API Key",
  },
  "anthropic-compat": {
    label: "Anthropic-compat API",
    subtitle: "HTTP API Key",
    cta: "Save API Key",
    browserHint: "API Key",
  },
};

export function AccountModals({
  dialog,
  accounts,
  runtime,
  saving,
  error,
  loginAccountId,
  loginProvider,
  loginMethod,
  loginFlow,
  loginCode,
  loginBusy,
  loginModalError,
  loginLaunch,
  editAccountId,
  editAccountName,
  editAccountLabel,
  editAccountColor,
  editAccountProExpires,
  newAccountName,
  newAccountLabel,
  newAccountProvider,
  newAccountProExpires,
  onCloseDialog,
  onSetLoginAccountId,
  onSetLoginProvider,
  onSetLoginMethod,
  onSetLoginFlow,
  onSetLoginCode,
  onSetLoginBusy,
  onSetLoginModalError,
  onSetLoginLaunch,
  onSetEditAccountId,
  onSetEditAccountName,
  onSetEditAccountLabel,
  onSetEditAccountColor,
  onSetEditAccountProExpires,
  onSetNewAccountName,
  onSetNewAccountLabel,
  onSetNewAccountProvider,
  onSetNewAccountProExpires,
  onOpenAccountLogin,
  onStartAccountLogin,
  onCompleteAccountLogin,
  onCancelAccountLogin,
  onLaunchAccountLogin,
  onTriggerQuotaRefresh,
  onSaveAccountApiKey,
  onProbeProviderModels,
  onExecute,
  onToast,
}: {
  dialog: string | null;
  accounts: AccountProfile[];
  runtime: RuntimeStatus;
  saving: boolean;
  error: string;
  loginAccountId: string | null;
  loginProvider: AccountProvider;
  loginMethod: LoginMethod;
  loginFlow: LoginSessionState | null;
  loginCode: string;
  loginBusy: boolean;
  loginModalError: string;
  loginLaunch: LoginLaunchResult | null;
  editAccountId: string | null;
  editAccountName: string;
  editAccountLabel: string;
  editAccountColor: "mint" | "blue" | "purple";
  editAccountProExpires: string;
  newAccountName: string;
  newAccountLabel: string;
  newAccountProvider: AccountProvider;
  newAccountProExpires: string;
  onCloseDialog: () => void;
  onSetLoginAccountId: (id: string | null) => void;
  onSetLoginProvider: (provider: AccountProvider) => void;
  onSetLoginMethod: (method: LoginMethod) => void;
  onSetLoginFlow: (flow: LoginSessionState | null) => void;
  onSetLoginCode: (code: string) => void;
  onSetLoginBusy: (busy: boolean) => void;
  onSetLoginModalError: (message: string) => void;
  onSetLoginLaunch: (launch: LoginLaunchResult | null) => void;
  onSetEditAccountId: (id: string | null) => void;
  onSetEditAccountName: (name: string) => void;
  onSetEditAccountLabel: (label: string) => void;
  onSetEditAccountColor: (color: "mint" | "blue" | "purple") => void;
  onSetEditAccountProExpires: (date: string) => void;
  onSetNewAccountName: (name: string) => void;
  onSetNewAccountLabel: (label: string) => void;
  onSetNewAccountProvider: (provider: AccountProvider) => void;
  onSetNewAccountProExpires: (date: string) => void;
  onOpenAccountLogin: (accountId: string) => void;
  onStartAccountLogin: (
    accountId: string,
    options?: { provider?: AccountProvider; method?: LoginMethod },
  ) => Promise<{ ok: true; flow: LoginSessionState } | { ok: false; message: string }>;
  onCompleteAccountLogin: (
    accountId: string,
    flowId: string,
    codeOrCallbackUrl: string,
  ) => Promise<{ ok: true; flow: LoginSessionState } | { ok: false; message: string }>;
  onCancelAccountLogin: (accountId: string, flowId: string) => Promise<boolean>;
  onLaunchAccountLogin: (
    accountId: string,
    options?: { provider?: AccountProvider; method?: LoginMethod },
  ) => Promise<LoginLaunchResult | null>;
  onTriggerQuotaRefresh: (accountId?: string) => Promise<void>;
  onSaveAccountApiKey: (
    accountId: string,
    body: { apiKey?: string; baseUrl?: string | null; availableModels?: string[]; verify?: boolean },
  ) => Promise<{ ok: true; workspace: WorkspaceEnvelope } | { ok: false; message: string }>;
  onProbeProviderModels: (body: {
    provider: AccountProvider;
    baseUrl: string;
    apiKey?: string;
    accountId?: string;
  }) => Promise<{ ok: true; models: ProviderModelOption[] } | { ok: false; message: string }>;
  onExecute: (cmd: WorkspaceCommand) => Promise<CommandResult>;
  onToast: (message: string) => void;
}) {
  const [copiedDeviceCode, setCopiedDeviceCode] = useState(false);
  const [newApiBaseUrl, setNewApiBaseUrl] = useState("https://openrouter.ai/api/v1");
  const [newApiKey, setNewApiKey] = useState("");
  const [newModelsText, setNewModelsText] = useState("anthropic/claude-sonnet-4\ngoogle/gemini-2.5-pro");
  const [editApiBaseUrl, setEditApiBaseUrl] = useState("");
  const [editApiKey, setEditApiKey] = useState("");
  const [editModelsText, setEditModelsText] = useState("");
  const [probingModels, setProbingModels] = useState(false);
  const [probeMessage, setProbeMessage] = useState("");

  useEffect(() => {
    if (dialog !== "edit-account" || !editAccountId) return;
    const acc = accounts.find((item) => item.id === editAccountId);
    if (!acc) return;
    setEditApiBaseUrl(
      acc.baseUrl ??
        (acc.provider === "anthropic-compat" ? "https://api.anthropic.com" : "https://api.openai.com/v1"),
    );
    setEditApiKey("");
    setEditModelsText((acc.availableModels ?? []).join("\n"));
    setProbeMessage("");
  }, [dialog, editAccountId, accounts]);

  useEffect(() => {
    if (dialog !== "new-account") return;
    setProbeMessage("");
  }, [dialog]);

  const handleProbeModels = async (mode: "new" | "edit", targetAccount?: AccountProfile) => {
    const provider = mode === "new" ? newAccountProvider : (targetAccount?.provider ?? "openai-compat");
    const baseUrl = (mode === "new" ? newApiBaseUrl : editApiBaseUrl).trim();
    const apiKey = (mode === "new" ? newApiKey : editApiKey).trim();
    if (!baseUrl) {
      setProbeMessage("Enter a Base URL first.");
      return;
    }
    setProbingModels(true);
    setProbeMessage("");
    const res = await onProbeProviderModels({
      provider,
      baseUrl,
      ...(apiKey ? { apiKey } : {}),
      ...(mode === "edit" && targetAccount ? { accountId: targetAccount.id } : {}),
    });
    setProbingModels(false);
    if (!res.ok) {
      setProbeMessage(res.message);
      return;
    }
    const ids = res.models.map((m) => m.id);
    if (ids.length === 0) {
      setProbeMessage("Connected, but endpoint returned 0 models. Add model IDs manually.");
      return;
    }
    if (mode === "new") {
      setNewModelsText(ids.join("\n"));
    } else {
      setEditModelsText(ids.join("\n"));
    }
    setProbeMessage(`Fetched ${ids.length} model${ids.length === 1 ? "" : "s"}.`);
  };

  const resetLoginModalState = () => {
    onCloseDialog();
    onSetLoginAccountId(null);
    onSetLoginFlow(null);
    onSetLoginCode("");
    onSetLoginModalError("");
    onSetLoginBusy(false);
    onSetLoginLaunch(null);
    setCopiedDeviceCode(false);
  };

  const startSelectedLogin = async (
    accountId: string,
    provider: AccountProvider,
    method: LoginMethod,
  ) => {
    onSetLoginBusy(true);
    onSetLoginModalError("");
    onSetLoginFlow(null);
    onSetLoginCode("");
    onSetLoginLaunch(null);
    setCopiedDeviceCode(false);
    const res = await onStartAccountLogin(accountId, { provider, method });
    onSetLoginBusy(false);
    if (res.ok) {
      onSetLoginFlow(res.flow);
    } else {
      onSetLoginModalError(res.message);
    }
  };

  return (
    <>
      <Modal
        open={dialog === "account-login" && loginAccountId !== null}
        onClose={() => {
          const closingAccountId = loginAccountId;
          const closingFlow = loginFlow;
          if (
            closingAccountId &&
            closingFlow &&
            (closingFlow.phase === "starting" ||
              closingFlow.phase === "waiting-code" ||
              closingFlow.phase === "waiting-browser" ||
              closingFlow.phase === "verifying")
          ) {
            void onCancelAccountLogin(closingAccountId, closingFlow.flowId);
          }
          resetLoginModalState();
        }}
        title={`Sign in · ${accounts.find((item) => item.id === loginAccountId)?.name ?? loginAccountId ?? ""}`}
        description="Choose Gemini, Claude, or Codex and sign in using your isolated CLI profile."
      >
        {(() => {
          const targetAccount = accounts.find((item) => item.id === loginAccountId);
          const activeProvider = loginFlow?.provider ?? loginProvider;
          const providerMeta = PROVIDER_META[activeProvider];
          const activePhase = loginFlow?.phase;
          const isCancellable =
            activePhase === "starting" ||
            activePhase === "waiting-code" ||
            activePhase === "waiting-browser" ||
            activePhase === "verifying";
          const showProviderPicker = !loginFlow && !loginBusy;
          const selectedCap = runtime.providers[loginProvider];

          return (
            <div className="dialog-form">
              {(loginModalError ||
                activePhase === "failed" ||
                activePhase === "expired" ||
                activePhase === "cancelled") && (
                <div className="dialog-alert" role="alert">
                  <AlertCircle size={15} />
                  <span>{loginModalError || loginFlow?.message}</span>
                </div>
              )}

              {showProviderPicker && loginAccountId && (
                <>
                  <div className="provider-picker-grid" role="radiogroup" aria-label="Sign-in provider">
                    {accountProviders.filter((p) => !isApiKeyProvider(p)).map((prov) => {
                      const meta = PROVIDER_META[prov];
                      const cap = runtime.providers[prov];
                      const selected = loginProvider === prov;
                      return (
                        <button
                          key={prov}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          className={`provider-option ${selected ? "selected" : ""}`}
                          onClick={() => {
                            onSetLoginProvider(prov);
                            onSetLoginModalError("");
                            onSetLoginLaunch(null);
                            if (prov !== "codex") {
                              onSetLoginMethod("browser");
                            }
                          }}
                        >
                          <div className="provider-option-head">
                            <strong>{meta.label}</strong>
                            <span className={`badge ${cap?.available ? "mint" : "neutral"}`}>
                              {cap?.available ? (cap.version ?? cap.cli) : `${cap?.cli ?? prov} missing`}
                            </span>
                          </div>
                          <span>{meta.subtitle}</span>
                        </button>
                      );
                    })}
                  </div>

                  {loginProvider === "codex" && (
                    <div className="provider-method-row">
                      <span>Codex auth mode</span>
                      <div className="provider-method-buttons">
                        <button
                          type="button"
                          className={`button sm ${loginMethod === "browser" ? "primary" : ""}`}
                          onClick={() => onSetLoginMethod("browser")}
                        >
                          Browser OAuth
                        </button>
                        <button
                          type="button"
                          className={`button sm ${loginMethod === "device-code" ? "primary" : ""}`}
                          onClick={() => onSetLoginMethod("device-code")}
                        >
                          Device code
                        </button>
                      </div>
                    </div>
                  )}

                  {!selectedCap?.available && (
                    <p className="muted-sm">
                      <code>{selectedCap?.cli ?? loginProvider}</code> was not detected by this server. You can still inspect the isolated command below or install the CLI first.
                    </p>
                  )}

                  <div>
                    <button
                      type="button"
                      className="button primary"
                      disabled={loginBusy || !selectedCap?.available}
                      onClick={() => void startSelectedLogin(loginAccountId, loginProvider, loginMethod)}
                    >
                      <ExternalLink size={14} />
                      {PROVIDER_META[loginProvider].cta}
                    </button>
                  </div>
                </>
              )}

              {(loginBusy && !loginFlow) || activePhase === "starting" ? (
                <div className="login-status-box">
                  <LoaderCircle size={17} className="spin" />
                  <div>
                    <strong>Preparing official {providerMeta.label} sign-in…</strong>
                    <p>Starting isolated {providerMeta.subtitle} session.</p>
                  </div>
                </div>
              ) : null}

              {activePhase === "waiting-code" && loginFlow && (
                <div className="login-steps">
                  <div className="login-step">
                    <div className="login-step-head">
                      <span className="login-step-badge">1</span>
                      <strong>Open {providerMeta.label} sign-in in your browser</strong>
                    </div>
                    <p className="muted">
                      Sign in with your account, then copy the verification code or full callback URL shown at the end.
                    </p>
                    {loginFlow.authUrl && (
                      <div>
                        <a
                          className="button primary"
                          href={loginFlow.authUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <ExternalLink size={14} />
                          {providerMeta.browserHint}
                        </a>
                      </div>
                    )}
                  </div>

                  <form
                    className="login-step"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!loginAccountId || !loginFlow || !loginCode.trim() || loginBusy) return;
                      onSetLoginBusy(true);
                      onSetLoginModalError("");
                      const res = await onCompleteAccountLogin(
                        loginAccountId,
                        loginFlow.flowId,
                        loginCode.trim(),
                      );
                      onSetLoginBusy(false);
                      if (res.ok) {
                        onSetLoginCode("");
                        onSetLoginFlow(res.flow);
                      } else {
                        onSetLoginModalError(res.message);
                      }
                    }}
                  >
                    <div className="login-step-head">
                      <span className="login-step-badge">2</span>
                      <strong>Paste verification code or callback URL</strong>
                    </div>
                    <div className="login-code-row">
                      <input
                        autoFocus
                        type="text"
                        autoComplete="off"
                        spellCheck={false}
                        aria-label="Verification code or callback URL"
                        placeholder={
                          activeProvider === "claude"
                            ? "Paste code or https://platform.claude.com/oauth/code/callback?code=…"
                            : "Paste code or https://antigravity.google/oauth-callback?code=…"
                        }
                        value={loginCode}
                        onChange={(e) => onSetLoginCode(e.target.value)}
                      />
                      <button
                        className="button primary"
                        type="submit"
                        disabled={loginBusy || !loginCode.trim()}
                      >
                        <Check size={14} />
                        {loginBusy ? "Verifying…" : "Verify & sign in"}
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {activePhase === "waiting-browser" && loginFlow && (
                <div className="login-steps">
                  <div className="login-step">
                    <div className="login-step-head">
                      <span className="login-step-badge">1</span>
                      <strong>
                        {loginFlow.deviceCode
                          ? "Open OpenAI device login and enter this code"
                          : `Open ${providerMeta.label} sign-in in your browser`}
                      </strong>
                    </div>
                    <p className="muted">{loginFlow.message}</p>
                    {loginFlow.deviceCode && (
                      <div className="login-device-code-row">
                        <code className="login-device-code">{loginFlow.deviceCode}</code>
                        <button
                          type="button"
                          className="button sm"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(loginFlow.deviceCode!);
                              setCopiedDeviceCode(true);
                            } catch {
                              onToast(`Code: ${loginFlow.deviceCode}`);
                            }
                          }}
                        >
                          <Copy size={13} />
                          {copiedDeviceCode ? "Copied" : "Copy code"}
                        </button>
                      </div>
                    )}
                    <div className="dialog-footer-actions">
                      {loginFlow.authUrl && (
                        <a
                          className="button primary"
                          href={loginFlow.authUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <ExternalLink size={14} />
                          {loginFlow.deviceCode ? "Open OpenAI device login" : providerMeta.browserHint}
                        </a>
                      )}
                      {activeProvider === "codex" &&
                        loginFlow.method !== "device-code" &&
                        loginAccountId && (
                          <button
                            type="button"
                            className="button"
                            disabled={loginBusy}
                            onClick={async () => {
                              onSetLoginBusy(true);
                              await onCancelAccountLogin(loginAccountId, loginFlow.flowId);
                              onSetLoginMethod("device-code");
                              await startSelectedLogin(loginAccountId, "codex", "device-code");
                            }}
                          >
                            Use device code instead
                          </button>
                        )}
                    </div>
                  </div>

                  <div className="login-status-box">
                    <LoaderCircle size={17} className="spin" />
                    <div>
                      <strong>Waiting for {providerMeta.label} sign-in to complete…</strong>
                      <p>This dialog updates automatically once the CLI receives the callback.</p>
                    </div>
                  </div>
                </div>
              )}

              {activePhase === "verifying" && (
                <div className="login-status-box">
                  <LoaderCircle size={17} className="spin" />
                  <div>
                    <strong>Verifying sign-in with {providerMeta.label}…</strong>
                    <p>Completing token exchange inside the official CLI.</p>
                  </div>
                </div>
              )}

              {activePhase === "signed-in" && targetAccount && (
                <div className="login-success-box">
                  <CircleCheck size={18} />
                  <div>
                    <strong>
                      {providerMeta.label} sign-in completed for {targetAccount.name}.
                    </strong>
                    <p>{loginFlow?.warning}</p>
                  </div>
                </div>
              )}

              <div className="dialog-footer">
                <span>
                  Profile: {targetAccount?.profileId ?? loginAccountId} · {providerMeta.label}
                </span>
                <div className="dialog-footer-actions">
                  {isCancellable && loginAccountId && loginFlow && (
                    <button
                      type="button"
                      className="button"
                      disabled={loginBusy}
                      onClick={async () => {
                        onSetLoginBusy(true);
                        await onCancelAccountLogin(loginAccountId, loginFlow.flowId);
                        resetLoginModalState();
                      }}
                    >
                      Cancel sign-in
                    </button>
                  )}

                  {(activePhase === "failed" ||
                    activePhase === "expired" ||
                    activePhase === "cancelled" ||
                    (!loginFlow && !loginBusy && Boolean(loginModalError))) &&
                    loginAccountId && (
                      <>
                        <button
                          type="button"
                          className="button"
                          disabled={loginBusy}
                          onClick={() => {
                            onSetLoginFlow(null);
                            onSetLoginModalError("");
                            onSetLoginCode("");
                          }}
                        >
                          Change provider
                        </button>
                        <button
                          type="button"
                          className="button primary"
                          disabled={loginBusy}
                          onClick={() =>
                            void startSelectedLogin(loginAccountId, activeProvider, loginMethod)
                          }
                        >
                          Try again
                        </button>
                      </>
                    )}

                  {activePhase === "signed-in" && targetAccount && (
                    <button
                      type="button"
                      className="button primary"
                      disabled={saving}
                      onClick={async () => {
                        const signedProvider = loginFlow?.provider ?? loginProvider;
                        const capVersion = runtime.providers[signedProvider]?.version ?? undefined;
                        const res = await onExecute({
                          type: "account.auth.set",
                          accountId: targetAccount.id,
                          authState: "user-confirmed",
                          provider: signedProvider,
                          cliVersion: capVersion,
                          ...(signedProvider === "antigravity" && runtime.agyVersion
                            ? { agyVersion: runtime.agyVersion }
                            : {}),
                        });
                        if (!res.ok) return;
                        resetLoginModalState();
                        onToast(
                          `${targetAccount.name} (${providerDisplayName(signedProvider)}) signed in and activated.`,
                        );
                        void onTriggerQuotaRefresh(targetAccount.id);
                      }}
                    >
                      <Check size={14} />
                      Confirm & activate account
                    </button>
                  )}
                </div>
              </div>

              <details className="login-advanced">
                <summary>Advanced: cmux or manual terminal fallback</summary>
                <div className="login-advanced-body">
                  <p className="muted-sm">
                    {loginFlow?.warning ??
                      "Separate HOME isolates files only, not macOS Keychain. Never weaken cmux socket security or copy raw OAuth tokens."}
                  </p>
                  {!loginLaunch ? (
                    <div>
                      <button
                        type="button"
                        className="button subtle"
                        onClick={async () => {
                          if (!loginAccountId) return;
                          const launch = await onLaunchAccountLogin(loginAccountId, {
                            provider: activeProvider,
                            method: loginMethod,
                          });
                          if (!launch) return;
                          onSetLoginLaunch(launch);
                          if (launch.launched) {
                            onToast(
                              `Opened isolated ${providerDisplayName(launch.provider)} login terminal in cmux for ${targetAccount?.name ?? loginAccountId}.`,
                            );
                          }
                        }}
                      >
                        <Terminal size={13} />
                        Open in cmux / show terminal command
                      </button>
                    </div>
                  ) : (
                    <>
                      <p className="muted-sm">{loginLaunch.reason}</p>
                      <label>
                        Isolated profile command ({providerDisplayName(loginLaunch.provider)})
                        <textarea readOnly className="handoff-text" value={loginLaunch.command} />
                      </label>
                      <label>
                        cmux workspace command
                        <textarea readOnly value={loginLaunch.cmuxCommand} />
                      </label>
                    </>
                  )}
                </div>
              </details>
            </div>
          );
        })()}
      </Modal>
      <Modal
        open={dialog === "edit-account" && editAccountId !== null}
        onClose={() => {
          onCloseDialog();
          onSetEditAccountId(null);
        }}
        title={`Edit account · ${accounts.find((item) => item.id === editAccountId)?.profileId ?? editAccountId ?? ""}`}
      >
        {(() => {
          const editingAccount = accounts.find((item) => item.id === editAccountId);
          if (!editingAccount) return null;
          const versionText = editingAccount.cliVersion ?? editingAccount.agyVersion;
          const apiKeyMode = isApiKeyProvider(editingAccount.provider);
          return (
            <div className="dialog-form">
              <form
                className="dialog-form"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!editAccountName.trim() || saving) return;
                  const parsedModels = parseModelsInput(editModelsText);
                  const res = await onExecute({
                    type: "account.update",
                    accountId: editingAccount.id,
                    name: editAccountName.trim(),
                    ...(editAccountLabel.trim() ? { label: editAccountLabel.trim() } : {}),
                    color: editAccountColor,
                    ...(apiKeyMode
                      ? {
                          baseUrl: editApiBaseUrl.trim() || null,
                          availableModels: parsedModels,
                        }
                      : {
                          proExpiresAt: editAccountProExpires.trim() || null,
                        }),
                  });
                  if (!res.ok) return;
                  if (apiKeyMode && (editApiKey.trim() || editApiBaseUrl.trim() || parsedModels.length > 0)) {
                    const keyRes = await onSaveAccountApiKey(editingAccount.id, {
                      ...(editApiKey.trim() ? { apiKey: editApiKey.trim() } : {}),
                      baseUrl: editApiBaseUrl.trim() || null,
                      availableModels: parsedModels,
                    });
                    if (!keyRes.ok) return;
                  }
                  onCloseDialog();
                  onSetEditAccountId(null);
                  setEditApiKey("");
                  onToast(`Updated ${editAccountName.trim()}.`);
                }}
              >
                {error && (
                  <div className="dialog-alert" role="alert">
                    <AlertCircle size={15} />
                    <span>{error}</span>
                  </div>
                )}
                <div className="form-grid">
                  <label>
                    Display name
                    <input
                      autoFocus
                      placeholder="e.g. Personal"
                      value={editAccountName}
                      onChange={(e) => onSetEditAccountName(e.target.value)}
                      required
                      maxLength={60}
                    />
                  </label>
                  <label>
                    Accent color
                    <select
                      value={editAccountColor}
                      onChange={(e) =>
                        onSetEditAccountColor(e.target.value as "mint" | "blue" | "purple")
                      }
                    >
                      <option value="mint">Mint</option>
                      <option value="blue">Blue</option>
                      <option value="purple">Purple</option>
                    </select>
                  </label>
                </div>
                {apiKeyMode ? (
                  <>
                    <div className="form-grid">
                      <label>
                        Base URL
                        <input
                          placeholder="https://openrouter.ai/api/v1"
                          value={editApiBaseUrl}
                          onChange={(e) => setEditApiBaseUrl(e.target.value)}
                          required
                          maxLength={240}
                        />
                      </label>
                      <label>
                        API Key
                        <input
                          type="password"
                          autoComplete="off"
                          placeholder={
                            editingAccount.apiKeyHint
                              ? `Saved (${editingAccount.apiKeyHint}) — replace…`
                              : "sk-..."
                          }
                          value={editApiKey}
                          onChange={(e) => setEditApiKey(e.target.value)}
                          maxLength={512}
                        />
                      </label>
                    </div>
                    <div className="agent-model-field">
                      <div className="api-models-label-row">
                        <label htmlFor="edit-api-models">Available models (one per line)</label>
                        <button
                          type="button"
                          className="button sm"
                          disabled={probingModels || saving}
                          onClick={() => void handleProbeModels("edit", editingAccount)}
                        >
                          <RefreshCw size={12} className={probingModels ? "spin" : ""} />
                          {probingModels ? "Fetching…" : "Fetch models"}
                        </button>
                      </div>
                      <textarea
                        id="edit-api-models"
                        rows={4}
                        placeholder={"deepseek-chat\nanthropic/claude-sonnet-4"}
                        value={editModelsText}
                        onChange={(e) => setEditModelsText(e.target.value)}
                      />
                    </div>
                    {probeMessage && <p className="muted-sm">{probeMessage}</p>}
                  </>
                ) : (
                  <div className="form-grid">
                    <label>
                      Account note / email
                      <input
                        placeholder="e.g. personal@gmail.com"
                        value={editAccountLabel}
                        onChange={(e) => onSetEditAccountLabel(e.target.value)}
                        maxLength={120}
                      />
                    </label>
                    <label>
                      Pro subscription until
                      <input
                        type="date"
                        value={editAccountProExpires}
                        onChange={(e) => onSetEditAccountProExpires(e.target.value)}
                      />
                    </label>
                  </div>
                )}
                <div className="dialog-footer">
                  <span>
                    Profile: {editingAccount.profileId} · {providerDisplayName(editingAccount.provider)}
                  </span>
                  <div className="dialog-footer-actions">
                    <button
                      type="button"
                      className="button"
                      onClick={() => {
                        onCloseDialog();
                        onSetEditAccountId(null);
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      className="button primary"
                      disabled={saving || !editAccountName.trim()}
                      type="submit"
                    >
                      <Check size={14} />
                      {saving ? "Saving…" : "Save changes"}
                    </button>
                  </div>
                </div>
              </form>
              {!apiKeyMode && (
                <div className="account-session-box">
                  <div>
                    <strong>Authentication session ({providerDisplayName(editingAccount.provider)})</strong>
                    <p>
                      {editingAccount.authState === "user-confirmed"
                        ? `Confirmed${versionText ? ` (${versionText})` : ""}`
                        : editingAccount.authState === "collision-detected"
                          ? "Collision reported — re-sign in or verify identity."
                          : "Unverified — sign in with Gemini, Claude, or Codex before dispatching."}
                    </p>
                  </div>
                  <div className="account-session-actions">
                    <button
                      type="button"
                      className="button subtle"
                      disabled={saving}
                      onClick={() => {
                        onSetEditAccountId(null);
                        onOpenAccountLogin(editingAccount.id);
                      }}
                    >
                      <ExternalLink size={13} />
                      Sign in / switch provider
                    </button>
                    {editingAccount.authState === "user-confirmed" && (
                      <button
                        type="button"
                        className="button subtle"
                        disabled={saving}
                        onClick={async () => {
                          const res = await onExecute({
                            type: "account.auth.set",
                            accountId: editingAccount.id,
                            authState: "unverified",
                          });
                          if (res.ok) {
                            onToast(`${editingAccount.name} marked unverified.`);
                          }
                        }}
                      >
                        Mark unverified
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })()}
      </Modal>
      <Modal
        open={dialog === "new-account"}
        onClose={onCloseDialog}
        title="Add account"
      >
        <form
          className="dialog-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!newAccountName.trim() || saving) return;
            const apiKeyMode = isApiKeyProvider(newAccountProvider);
            const parsedModels = apiKeyMode ? parseModelsInput(newModelsText) : undefined;
            const beforeIds = new Set(accounts.map((a) => a.id));
            const res = await onExecute({
              type: "account.create",
              name: newAccountName.trim(),
              provider: newAccountProvider,
              ...(apiKeyMode
                ? {
                    authMode: "api-key" as const,
                    baseUrl: newApiBaseUrl.trim() || null,
                    availableModels: parsedModels,
                  }
                : {}),
              ...(newAccountLabel.trim() ? { label: newAccountLabel.trim() } : {}),
              ...(!apiKeyMode && newAccountProExpires.trim()
                ? { proExpiresAt: newAccountProExpires.trim() }
                : {}),
            });
            if (!res.ok) return;
            const created = res.envelope.state.accounts.find((a) => !beforeIds.has(a.id));
            if (apiKeyMode && created && (newApiKey.trim() || newApiBaseUrl.trim())) {
              const keyRes = await onSaveAccountApiKey(created.id, {
                ...(newApiKey.trim() ? { apiKey: newApiKey.trim() } : {}),
                baseUrl: newApiBaseUrl.trim() || null,
                availableModels: parsedModels,
              });
              if (!keyRes.ok) return;
            }
            onCloseDialog();
            onSetNewAccountName("");
            onSetNewAccountLabel("");
            onSetNewAccountProvider("antigravity");
            onSetNewAccountProExpires("");
            setNewApiKey("");
            onToast(
              apiKeyMode
                ? "API key account added and ready for agents."
                : "Account profile created. Sign in with Gemini, Claude, or Codex to authenticate.",
            );
          }}
        >
          {error && (
            <div className="dialog-alert" role="alert">
              <AlertCircle size={15} />
              <span>{error}</span>
            </div>
          )}
          <div className="form-grid">
            <label>
              Display name
              <input
                autoFocus
                placeholder={isApiKeyProvider(newAccountProvider) ? "e.g. OpenRouter Key" : "e.g. Client B"}
                value={newAccountName}
                onChange={(e) => onSetNewAccountName(e.target.value)}
                required
                maxLength={60}
              />
            </label>
            <label>
              Provider
              <select
                value={newAccountProvider}
                onChange={(e) => {
                  const next = e.target.value as AccountProvider;
                  onSetNewAccountProvider(next);
                  setProbeMessage("");
                  if (next === "anthropic-compat") {
                    setNewApiBaseUrl("https://api.anthropic.com");
                    setNewModelsText("claude-sonnet-4-5\nclaude-opus-4-1\nclaude-haiku-3-5");
                  } else if (next === "openai-compat") {
                    setNewApiBaseUrl("https://openrouter.ai/api/v1");
                    setNewModelsText("anthropic/claude-sonnet-4\ngoogle/gemini-2.5-pro");
                  }
                }}
              >
                <option value="antigravity">Gemini (Antigravity CLI)</option>
                <option value="claude">Claude (Claude Code CLI)</option>
                <option value="codex">Codex (OpenAI CLI)</option>
                <option value="openai-compat">OpenAI-compatible API Key (3rd-party)</option>
                <option value="anthropic-compat">Anthropic-compatible API Key (3rd-party)</option>
              </select>
            </label>
          </div>
          {isApiKeyProvider(newAccountProvider) ? (
            <>
              <div className="api-preset-row">
                {API_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    className={`button sm ${newApiBaseUrl.trim() === preset.baseUrl ? "chosen" : "subtle"}`}
                    onClick={() => {
                      onSetNewAccountProvider(preset.provider);
                      setNewApiBaseUrl(preset.baseUrl);
                      setNewModelsText(preset.models.join("\n"));
                      setProbeMessage("");
                    }}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <div className="form-grid">
                <label>
                  Base URL
                  <input
                    placeholder="https://openrouter.ai/api/v1"
                    value={newApiBaseUrl}
                    onChange={(e) => setNewApiBaseUrl(e.target.value)}
                    required
                    maxLength={240}
                  />
                </label>
                <label>
                  API Key
                  <input
                    type="password"
                    autoComplete="off"
                    placeholder={
                      /^https?:\/\/(127\.0\.0\.1|localhost)/i.test(newApiBaseUrl)
                        ? "Optional for localhost"
                        : "sk-..."
                    }
                    value={newApiKey}
                    onChange={(e) => setNewApiKey(e.target.value)}
                    required={!/^https?:\/\/(127\.0\.0\.1|localhost)/i.test(newApiBaseUrl)}
                    maxLength={512}
                  />
                </label>
              </div>
              <div className="agent-model-field">
                <div className="api-models-label-row">
                  <label htmlFor="new-api-models">Available models (one per line)</label>
                  <button
                    type="button"
                    className="button sm"
                    disabled={probingModels || saving}
                    onClick={() => void handleProbeModels("new")}
                  >
                    <RefreshCw size={12} className={probingModels ? "spin" : ""} />
                    {probingModels ? "Fetching…" : "Fetch models"}
                  </button>
                </div>
                <textarea
                  id="new-api-models"
                  rows={4}
                  placeholder={"anthropic/claude-sonnet-4\ndeepseek-chat"}
                  value={newModelsText}
                  onChange={(e) => setNewModelsText(e.target.value)}
                />
              </div>
              {probeMessage && <p className="muted-sm">{probeMessage}</p>}
            </>
          ) : (
            <div className="form-grid">
              <label>
                Email / profile note (optional)
                <input
                  placeholder="e.g. account@gmail.com"
                  value={newAccountLabel}
                  onChange={(e) => onSetNewAccountLabel(e.target.value)}
                  maxLength={120}
                />
              </label>
              <label>
                Pro subscription until (optional)
                <input
                  type="date"
                  value={newAccountProExpires}
                  onChange={(e) => onSetNewAccountProExpires(e.target.value)}
                />
              </label>
            </div>
          )}
          <div className="dialog-footer">
            <div className="dialog-footer-actions ml-auto">
              <button type="button" className="button" onClick={onCloseDialog}>
                Cancel
              </button>
              <button
                className="button primary"
                disabled={saving || !newAccountName.trim()}
                type="submit"
              >
                <Plus size={14} />
                {saving ? "Creating…" : "Add account"}
              </button>
            </div>
          </div>
        </form>
      </Modal>
    </>
  );
}
