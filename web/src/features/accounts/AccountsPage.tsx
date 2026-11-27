import {
  Box,
  Calendar,
  Check,
  ExternalLink,
  LoaderCircle,
  Plus,
  RefreshCw,
  Settings2,
  ShieldCheck,
} from "lucide-react";
import type { AccountProfile } from "../../model";
import type { CommandResult } from "../../api/useWorkspace";
import type { RuntimeStatus, WorkspaceCommand } from "../../../../shared/types/commands.ts";
import { Avatar, PageHeading } from "../../components/common/ui";
import {
  formatExactResetTime,
  formatProExpiry,
  formatResetCountdown,
  formatTime,
} from "../../lib/format";

export function AccountsPage({
  accounts,
  runtime,
  saving,
  quotaRefreshing,
  onTriggerQuotaRefresh,
  onOpenNewAccount,
  onOpenGoogleLogin,
  onOpenEditAccount,
  onExecute,
  onToast,
}: {
  accounts: AccountProfile[];
  runtime: RuntimeStatus;
  saving: boolean;
  quotaRefreshing: boolean;
  onTriggerQuotaRefresh: (accountId?: string) => Promise<void>;
  onOpenNewAccount: () => void;
  onOpenGoogleLogin: (accountId: string) => void;
  onOpenEditAccount: (account: AccountProfile) => void;
  onExecute: (cmd: WorkspaceCommand) => Promise<CommandResult>;
  onToast: (message: string) => void;
}) {
  return (
    <div className="content-page">
      <div className="accounts-header-row">
        <PageHeading
          eyebrow="ANTIGRAVITY PROFILES"
          title="Accounts"
          description="Manage isolated profiles, confirm Google login before dispatch, and monitor live Antigravity quota without auto-rotation."
        />
        <div className="accounts-header-actions">
          <button
            className="button"
            disabled={saving || quotaRefreshing}
            onClick={() => void onTriggerQuotaRefresh()}
          >
            <RefreshCw size={14} className={quotaRefreshing ? "spin" : ""} />
            {quotaRefreshing ? "Syncing…" : "Refresh quota"}
          </button>
          <button
            className="button primary"
            disabled={saving}
            onClick={onOpenNewAccount}
          >
            <Plus size={14} />
            Add account
          </button>
        </div>
      </div>
      <div className="notice">
        <ShieldCheck size={17} />
        <p>
          {runtime.agyAvailable
            ? `Official agy ${runtime.agyVersion ?? "CLI"} detected. Profiles isolate HOME/GEMINI_HOME/XDG directories (0700); macOS Keychain isolation still requires user confirmation after login.`
            : runtime.reason}
        </p>
      </div>
      <div className="account-grid">
        {accounts.map((a) => {
          const runningSlot = runtime.activeRuns.find((r) => r.accountId === a.id);
          const isSigningIn = runtime.activeLogin?.accountId === a.id;
          const statusBadge = isSigningIn
            ? { label: "Signing in…", tone: "mint" as const }
            : runningSlot
              ? { label: `Running ${runningSlot.taskId}`, tone: "mint" as const }
              : a.quotaStatus === "limited"
                ? { label: "429 Limited", tone: "danger" as const }
                : a.authState === "collision-detected"
                  ? { label: "Collision", tone: "amber" as const }
                  : a.authState === "user-confirmed"
                    ? a.quotaStatus === "warning"
                      ? { label: "Near limit", tone: "amber" as const }
                      : { label: "Ready", tone: "mint" as const }
                    : { label: "Unverified", tone: "neutral" as const };

          const pro = formatProExpiry(a.proExpiresAt);
          const live = runtime.liveQuotaByAccount?.[a.id];
          const primaryGroup =
            live?.status === "ok"
              ? live.groups.find((g) => /gemini/i.test(g.name)) ?? live.groups[0]
              : undefined;
          const bucket5h = primaryGroup?.buckets.find((b) => b.window === "5h");
          const bucketWeekly = primaryGroup?.buckets.find((b) => b.window === "weekly");
          const secondaryGroups =
            live?.status === "ok"
              ? live.groups.filter((g) => g !== primaryGroup)
              : [];
          const showNote =
            Boolean(a.quotaNote) &&
            (a.quotaStatus === "limited" || a.authState === "collision-detected");

          return (
            <section className="account-card" key={a.id}>
              <div className="account-card-head">
                <Avatar account={a.id} accountsList={accounts} />
                <div className="account-card-identity">
                  <h2>{a.name}</h2>
                  <p className="account-card-sub">
                    {a.email && a.email !== a.profileId ? `${a.email} · ` : ""}
                    <code>{a.profileId}</code>
                  </p>
                </div>
                <span className={`badge ${statusBadge.tone}`}>
                  {statusBadge.label}
                </span>
              </div>

              <div className="account-pro-row">
                <Calendar size={13} />
                {pro.isSet ? (
                  <>
                    <span>{pro.label}</span>
                    <span className={`badge ${pro.tone}`}>{pro.countdown}</span>
                  </>
                ) : (
                  <button
                    type="button"
                    className="account-pro-trigger"
                    onClick={() => onOpenEditAccount(a)}
                  >
                    <span>{pro.label}</span>
                    <span className="badge neutral">{pro.countdown}</span>
                  </button>
                )}
              </div>

              {a.authState !== "user-confirmed" ? (
                <div className="account-quota-empty">
                  <span>Sign in &amp; confirm account to sync live 5h and weekly quota.</span>
                </div>
              ) : live?.status === "ok" && primaryGroup ? (
                <div className="account-limits">
                  {bucket5h && (
                    <div className="account-limit-row">
                      <div className="account-limit-head">
                        <span className="account-limit-label">
                          5h limit
                          {formatResetCountdown(bucket5h.resetTime) && (
                            <span
                              className="account-limit-reset"
                              title={formatExactResetTime(bucket5h.resetTime)}
                            >
                              · {formatResetCountdown(bucket5h.resetTime)}
                            </span>
                          )}
                        </span>
                        <span className="account-limit-value">
                          {bucket5h.remainingPercent}% left
                        </span>
                      </div>
                      <div className="token-progress-track">
                        <div
                          className={`token-progress-fill ${
                            bucket5h.remainingPercent <= 5
                              ? "danger"
                              : bucket5h.remainingPercent <= 20
                                ? "warn"
                                : ""
                          }`}
                          style={{ width: `${bucket5h.remainingPercent}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {bucketWeekly && (
                    <div className="account-limit-row">
                      <div className="account-limit-head">
                        <span className="account-limit-label">
                          Weekly limit
                          {formatResetCountdown(bucketWeekly.resetTime) && (
                            <span
                              className="account-limit-reset"
                              title={formatExactResetTime(bucketWeekly.resetTime)}
                            >
                              · {formatResetCountdown(bucketWeekly.resetTime)}
                            </span>
                          )}
                        </span>
                        <span className="account-limit-value">
                          {bucketWeekly.remainingPercent}% left
                        </span>
                      </div>
                      <div className="token-progress-track">
                        <div
                          className={`token-progress-fill ${
                            bucketWeekly.remainingPercent <= 5
                              ? "danger"
                              : bucketWeekly.remainingPercent <= 20
                                ? "warn"
                                : ""
                          }`}
                          style={{ width: `${bucketWeekly.remainingPercent}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {secondaryGroups.length > 0 && (
                    <div className="account-secondary-quota">
                      {secondaryGroups.map((g) => {
                        const b5 = g.buckets.find((b) => b.window === "5h");
                        const bw = g.buckets.find((b) => b.window === "weekly");
                        const shortName = /claude|gpt/i.test(g.name) ? "Claude / GPT" : g.name;
                        return (
                          <span key={g.name}>
                            {shortName} · 5h {b5 ? `${b5.remainingPercent}%` : "—"} · Weekly{" "}
                            {bw ? `${bw.remainingPercent}%` : "—"}
                          </span>
                        );
                      })}
                      <span className="account-quota-synced" title={live.fetchedAt}>
                        Synced {formatTime(live.fetchedAt)}
                      </span>
                    </div>
                  )}
                </div>
              ) : !live ? (
                <div className="account-quota-empty">
                  <LoaderCircle size={13} className="spin" />
                  <span>Syncing live quota from Antigravity…</span>
                </div>
              ) : (
                <div className="account-quota-empty is-error">
                  <span>{live.error ?? "Unable to read live quota."}</span>
                  <button
                    type="button"
                    className="button sm"
                    disabled={quotaRefreshing}
                    onClick={() => void onTriggerQuotaRefresh(a.id)}
                  >
                    Retry
                  </button>
                </div>
              )}

              {showNote && (
                <p className="muted-sm mt-sm">
                  {a.quotaNote}
                  {a.quotaResetAt ? ` · Reset: ${a.quotaResetAt}` : ""}
                </p>
              )}

              <div className="account-actions">
                {a.authState !== "user-confirmed" ? (
                  <>
                    <button
                      className="button primary sm"
                      onClick={() => onOpenGoogleLogin(a.id)}
                    >
                      <ExternalLink size={13} />
                      Sign in with Google
                    </button>
                    <button
                      className="button sm"
                      disabled={saving}
                      onClick={async () => {
                        const res = await onExecute({
                          type: "account.auth.set",
                          accountId: a.id,
                          authState: "user-confirmed",
                          agyVersion: runtime.agyVersion ?? undefined,
                        });
                        if (res.ok) {
                          onToast(`${a.name} marked user-confirmed for runtime dispatch.`);
                          void onTriggerQuotaRefresh(a.id);
                        }
                      }}
                    >
                      <Check size={13} />
                      Confirm login
                    </button>
                    <button
                      className="button subtle sm account-action-right"
                      disabled={saving}
                      onClick={() => onOpenEditAccount(a)}
                    >
                      <Settings2 size={13} />
                      Edit
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      className="button sm"
                      disabled={saving}
                      onClick={() => onOpenEditAccount(a)}
                    >
                      <Settings2 size={13} />
                      Edit
                    </button>
                    {a.quotaStatus === "limited" && (
                      <button
                        className="button sm"
                        disabled={saving}
                        onClick={() =>
                          void onExecute({
                            type: "account.quota.clear",
                            accountId: a.id,
                          })
                        }
                      >
                        Clear limit
                      </button>
                    )}
                    <button
                      className="button subtle sm account-action-right"
                      disabled={saving}
                      onClick={() =>
                        void onExecute({
                          type: "account.auth.set",
                          accountId: a.id,
                          authState: "collision-detected",
                          note: "Identity collision reported by user",
                        })
                      }
                    >
                      Report collision
                    </button>
                  </>
                )}
              </div>
            </section>
          );
        })}
      </div>
      <div className="future-provider">
        <Box size={19} />
        <div>
          <strong>Additional providers</strong>
          <p>
            Codex CLI and Claude Code adapters are planned for a future
            release.
          </p>
        </div>
        <span className="badge neutral">Planned</span>
      </div>
    </div>
  );
}
