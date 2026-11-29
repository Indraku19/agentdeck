import { useState } from "react";
import {
  AlertCircle,
  Check,
  CircleCheck,
  Copy,
  ExternalLink,
  LoaderCircle,
  Plus,
  Terminal,
} from "lucide-react";
import { accountProviders, providerDisplayName } from "../../model";
import type { AccountProfile, AccountProvider } from "../../model";
import type { CommandResult } from "../../api/useWorkspace";
import type {
  LoginLaunchResult,
  LoginMethod,
  LoginSessionState,
  RuntimeStatus,
  WorkspaceCommand,
} from "../../../../shared/types/commands.ts";
import { Modal } from "../../components/common/ui";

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
  onExecute: (cmd: WorkspaceCommand) => Promise<CommandResult>;
  onToast: (message: string) => void;
}) {
  const [copiedDeviceCode, setCopiedDeviceCode] = useState(false);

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
                    {accountProviders.map((prov) => {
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
          return (
            <div className="dialog-form">
              <form
                className="dialog-form"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!editAccountName.trim() || saving) return;
                  const res = await onExecute({
                    type: "account.update",
                    accountId: editingAccount.id,
                    name: editAccountName.trim(),
                    ...(editAccountLabel.trim() ? { label: editAccountLabel.trim() } : {}),
                    color: editAccountColor,
                    proExpiresAt: editAccountProExpires.trim() || null,
                  });
                  if (!res.ok) return;
                  onCloseDialog();
                  onSetEditAccountId(null);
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
            const res = await onExecute({
              type: "account.create",
              name: newAccountName.trim(),
              provider: newAccountProvider,
              ...(newAccountLabel.trim() ? { label: newAccountLabel.trim() } : {}),
              ...(newAccountProExpires.trim() ? { proExpiresAt: newAccountProExpires.trim() } : {}),
            });
            if (!res.ok) return;
            onCloseDialog();
            onSetNewAccountName("");
            onSetNewAccountLabel("");
            onSetNewAccountProvider("antigravity");
            onSetNewAccountProExpires("");
            onToast("Account profile created. Sign in with Gemini, Claude, or Codex to authenticate.");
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
                placeholder="e.g. Client B"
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
                onChange={(e) => onSetNewAccountProvider(e.target.value as AccountProvider)}
              >
                <option value="antigravity">Gemini (Antigravity)</option>
                <option value="claude">Claude (Claude Code)</option>
                <option value="codex">Codex (OpenAI)</option>
              </select>
            </label>
          </div>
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
