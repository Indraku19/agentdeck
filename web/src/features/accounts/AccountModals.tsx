import {
  AlertCircle,
  Check,
  CircleCheck,
  ExternalLink,
  LoaderCircle,
  Plus,
  Terminal,
} from "lucide-react";
import type { AccountProfile } from "../../model";
import type { CommandResult } from "../../api/useWorkspace";
import type {
  LoginLaunchResult,
  LoginSessionState,
  RuntimeStatus,
  WorkspaceCommand,
} from "../../../../shared/types/commands.ts";
import { Modal } from "../../components/common/ui";

export function AccountModals({
  dialog,
  accounts,
  runtime,
  saving,
  error,
  loginAccountId,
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
  newAccountProExpires,
  onCloseDialog,
  onSetLoginAccountId,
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
  onSetNewAccountProExpires,
  onOpenGoogleLogin,
  onStartAccountLogin,
  onCompleteAccountLogin,
  onCancelAccountLogin,
  onLaunchAccountLogin,
  onExecute,
  onToast,
}: {
  dialog: string | null;
  accounts: AccountProfile[];
  runtime: RuntimeStatus;
  saving: boolean;
  error: string;
  loginAccountId: string | null;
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
  newAccountProExpires: string;
  onCloseDialog: () => void;
  onSetLoginAccountId: (id: string | null) => void;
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
  onSetNewAccountProExpires: (date: string) => void;
  onOpenGoogleLogin: (accountId: string) => void;
  onStartAccountLogin: (accountId: string) => Promise<{ ok: true; flow: LoginSessionState } | { ok: false; message: string }>;
  onCompleteAccountLogin: (
    accountId: string,
    flowId: string,
    codeOrCallbackUrl: string,
  ) => Promise<{ ok: true; flow: LoginSessionState } | { ok: false; message: string }>;
  onCancelAccountLogin: (accountId: string, flowId: string) => Promise<boolean>;
  onLaunchAccountLogin: (accountId: string) => Promise<LoginLaunchResult | null>;
  onExecute: (cmd: WorkspaceCommand) => Promise<CommandResult>;
  onToast: (message: string) => void;
}) {
  return (
    <>
      <Modal
        open={dialog === "google-login" && loginAccountId !== null}
        onClose={() => {
          const closingAccountId = loginAccountId;
          const closingFlow = loginFlow;
          if (
            closingAccountId &&
            closingFlow &&
            (closingFlow.phase === "starting" ||
              closingFlow.phase === "waiting-code" ||
              closingFlow.phase === "verifying")
          ) {
            void onCancelAccountLogin(closingAccountId, closingFlow.flowId);
          }
          onCloseDialog();
          onSetLoginAccountId(null);
          onSetLoginFlow(null);
          onSetLoginCode("");
          onSetLoginModalError("");
          onSetLoginBusy(false);
        }}
        title={`Sign in to Antigravity · ${accounts.find((item) => item.id === loginAccountId)?.name ?? loginAccountId ?? ""}`}
        description="Sign in directly with Google using the official Antigravity CLI profile, without touching raw tokens."
      >
        {(() => {
          const targetAccount = accounts.find((item) => item.id === loginAccountId);
          const activePhase = loginFlow?.phase;
          const isCancellable =
            activePhase === "starting" ||
            activePhase === "waiting-code" ||
            activePhase === "verifying";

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

              {(!loginFlow && loginBusy) || activePhase === "starting" ? (
                <div className="login-status-box">
                  <LoaderCircle size={17} className="spin" />
                  <div>
                    <strong>Preparing official Google sign-in…</strong>
                    <p>Starting isolated Antigravity sign-in session.</p>
                  </div>
                </div>
              ) : null}

              {activePhase === "waiting-code" && loginFlow && (
                <div className="login-steps">
                  <div className="login-step">
                    <div className="login-step-head">
                      <span className="login-step-badge">1</span>
                      <strong>Open Google sign-in in your browser</strong>
                    </div>
                    <p className="muted">
                      Sign in with your Google account, then copy the verification code or the full callback page URL.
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
                          Continue with Google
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
                        aria-label="Google verification code or callback URL"
                        placeholder="Paste code or https://antigravity.google/oauth-callback?code=…"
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

              {activePhase === "verifying" && (
                <div className="login-status-box">
                  <LoaderCircle size={17} className="spin" />
                  <div>
                    <strong>Verifying sign-in with Antigravity…</strong>
                    <p>Completing token exchange inside the official CLI.</p>
                  </div>
                </div>
              )}

              {activePhase === "signed-in" && targetAccount && (
                <div className="login-success-box">
                  <CircleCheck size={18} />
                  <div>
                    <strong>Google sign-in completed for {targetAccount.name}.</strong>
                    <p>{loginFlow?.warning}</p>
                  </div>
                </div>
              )}

              <div className="dialog-footer">
                <span>Profile: {targetAccount?.profileId ?? loginAccountId}</span>
                <div className="dialog-footer-actions">
                  {isCancellable && loginAccountId && loginFlow && (
                    <button
                      type="button"
                      className="button"
                      disabled={loginBusy}
                      onClick={async () => {
                        onSetLoginBusy(true);
                        await onCancelAccountLogin(loginAccountId, loginFlow.flowId);
                        onSetLoginBusy(false);
                        onCloseDialog();
                        onSetLoginAccountId(null);
                        onSetLoginFlow(null);
                        onSetLoginCode("");
                        onSetLoginModalError("");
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
                      <button
                        type="button"
                        className="button primary"
                        disabled={loginBusy}
                        onClick={async () => {
                          onSetLoginBusy(true);
                          onSetLoginModalError("");
                          onSetLoginFlow(null);
                          onSetLoginCode("");
                          const res = await onStartAccountLogin(loginAccountId);
                          onSetLoginBusy(false);
                          if (res.ok) onSetLoginFlow(res.flow);
                          else onSetLoginModalError(res.message);
                        }}
                      >
                        Try again
                      </button>
                    )}

                  {activePhase === "signed-in" && targetAccount && (
                    <button
                      type="button"
                      className="button primary"
                      disabled={saving}
                      onClick={async () => {
                        const res = await onExecute({
                          type: "account.auth.set",
                          accountId: targetAccount.id,
                          authState: "user-confirmed",
                          agyVersion: runtime.agyVersion ?? undefined,
                        });
                        if (!res.ok) return;
                        onCloseDialog();
                        onSetLoginAccountId(null);
                        onSetLoginFlow(null);
                        onSetLoginCode("");
                        onSetLoginModalError("");
                        onToast(`${targetAccount.name} signed in and activated for runtime dispatch.`);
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
                          const launch = await onLaunchAccountLogin(loginAccountId);
                          if (!launch) return;
                          onSetLoginLaunch(launch);
                          if (launch.launched) {
                            onToast(`Opened isolated login terminal in cmux for ${targetAccount?.name ?? loginAccountId}.`);
                          }
                        }}
                      >
                        <Terminal size={13} />
                        Open in cmux / show terminal command
                      </button>
                    </div>
                  ) : (
                    <>
                      <p className="muted-sm">
                        {loginLaunch.reason}
                      </p>
                      <label>
                        Isolated profile command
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
        description="Update account display details, Pro subscription expiry date, or authentication session."
      >
        {(() => {
          const editingAccount = accounts.find((item) => item.id === editAccountId);
          if (!editingAccount) return null;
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
                  <span>Profile: {editingAccount.profileId}</span>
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
                  <strong>Authentication session</strong>
                  <p>
                    {editingAccount.authState === "user-confirmed"
                      ? `Confirmed${editingAccount.agyVersion ? ` (${editingAccount.agyVersion})` : ""}`
                      : editingAccount.authState === "collision-detected"
                        ? "Collision reported — re-sign in or verify identity."
                        : "Unverified — sign in with Google before dispatching."}
                  </p>
                </div>
                <div className="account-session-actions">
                  <button
                    type="button"
                    className="button subtle"
                    disabled={saving}
                    onClick={() => {
                      onSetEditAccountId(null);
                      onOpenGoogleLogin(editingAccount.id);
                    }}
                  >
                    <ExternalLink size={13} />
                    Re-sign in with Google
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
        title="Add Antigravity account profile"
        description="Registers an isolated profile directory (0700). Login still happens via official agy CLI."
      >
        <form
          className="dialog-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!newAccountName.trim() || saving) return;
            const res = await onExecute({
              type: "account.create",
              name: newAccountName.trim(),
              ...(newAccountLabel.trim() ? { label: newAccountLabel.trim() } : {}),
              ...(newAccountProExpires.trim() ? { proExpiresAt: newAccountProExpires.trim() } : {}),
            });
            if (!res.ok) return;
            onCloseDialog();
            onSetNewAccountName("");
            onSetNewAccountLabel("");
            onSetNewAccountProExpires("");
            onToast("Account profile created. Launch official login to authenticate.");
          }}
        >
          {error && (
            <div className="dialog-alert" role="alert">
              <AlertCircle size={15} />
              <span>{error}</span>
            </div>
          )}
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
            <span>Auth starts unverified</span>
            <button
              className="button primary"
              disabled={saving || !newAccountName.trim()}
              type="submit"
            >
              <Plus size={14} />
              {saving ? "Creating…" : "Add account"}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}
