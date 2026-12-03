import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  GripVertical,
  Calendar,
  Check,
  ExternalLink,
  LoaderCircle,
  Plus,
  RefreshCw,
  Settings2,
  Trash2,
} from "lucide-react";
import { isApiKeyProvider, providerDisplayName } from "../../model";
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
  onOpenAccountLogin,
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
  onOpenAccountLogin: (accountId: string) => void;
  onOpenEditAccount: (account: AccountProfile) => void;
  onExecute: (cmd: WorkspaceCommand) => Promise<CommandResult>;
  onToast: (message: string) => void;
}) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [reordering, setReordering] = useState(false);
  const [orderSaving, setOrderSaving] = useState(false);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [orderMessage, setOrderMessage] = useState("");
  const orderPending = useRef(false);
  const directoryRef = useRef<HTMLDivElement>(null);

  // Span each card's natural height so shorter cards do not leave empty grid rows.
  // Observe size changes from disclosures, quota refreshes, and responsive widths.
  useLayoutEffect(() => {
    const grid = directoryRef.current;
    if (!grid) return;
    const gap = parseFloat(getComputedStyle(grid).columnGap) || 12;
    const sizeCard = (card: HTMLElement) => {
      const span = `span ${Math.ceil(card.getBoundingClientRect().height + gap)}`;
      if (card.style.gridRowEnd !== span) card.style.gridRowEnd = span;
    };
    const observer = new ResizeObserver(entries => {
      for (const entry of entries) sizeCard(entry.target as HTMLElement);
    });
    for (const card of grid.querySelectorAll<HTMLElement>(".account-compact")) {
      sizeCard(card);
      observer.observe(card);
    }
    return () => observer.disconnect();
  }, [accounts]);
  const busy = saving || orderSaving;
  const focusAfterMove = useRef<string | null>(null);
  const dragSession = useRef<{ id: string; x: number; y: number; target: string; moved: boolean } | null>(null);

  useEffect(() => {
    if (busy || !focusAfterMove.current) return;
    const id = focusAfterMove.current;
    const earlier = document.getElementById(`account-${id}-earlier`);
    const later = document.getElementById(`account-${id}-later`);
    const target = earlier instanceof HTMLButtonElement && !earlier.disabled ? earlier : later;
    target?.focus();
    focusAfterMove.current = null;
  }, [accounts, busy]);

  async function moveAccount(accountId: string, targetIndex: number, restoreFocus = false) {
    if (busy || orderPending.current) return;
    const fromIndex = accounts.findIndex(account => account.id === accountId);
    if (fromIndex < 0 || targetIndex < 0 || targetIndex >= accounts.length || fromIndex === targetIndex) return;
    const accountIds = accounts.map(account => account.id);
    accountIds.splice(fromIndex, 1);
    accountIds.splice(targetIndex, 0, accountId);
    orderPending.current = true;
    setOrderSaving(true);
    try {
      const result = await onExecute({ type: "account.reorder", accountIds });
      if (result.ok && restoreFocus) focusAfterMove.current = accountId;
      setOrderMessage(result.ok ? `${accounts[fromIndex].name} moved to position ${targetIndex + 1} of ${accounts.length}.` : `Order not saved. ${result.message}`);
    } finally {
      orderPending.current = false;
      setOrderSaving(false);
    }
  }

  const anyCliAvailable = Object.values(runtime.providers).some((p) => p.available && p.cli !== "http");

  return (
    <div className="content-page accounts-page">
      <PageHeading
        title="Accounts"
        actions={
          <>
            {accounts.length > 1 && (
              <button type="button" className={`button ${reordering ? "active" : ""}`} aria-pressed={reordering} disabled={busy} onClick={() => { setReordering(!reordering); setDraggedId(null); setDropTarget(null); }}>
                {reordering ? <Check size={14} aria-hidden="true" /> : <ArrowUpDown size={14} aria-hidden="true" />}
                {reordering ? "Done" : "Reorder"}
              </button>
            )}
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
          </>
        }
      />

      {!anyCliAvailable && (
        <div className="notice amber-notice">
          <AlertCircle size={17} />
          <p>{runtime.reason}</p>
        </div>
      )}

      <p className="sr-only" role="status">{orderMessage}</p>
      {reordering && <p className="account-order-hint">Drag the handle or use the arrows to reorder. Changes save automatically.</p>}
      <div ref={directoryRef} className="account-grid account-directory" aria-label="Accounts" aria-busy={orderSaving}
        onKeyDown={event => {
          if (event.key === "Escape") { dragSession.current = null; setDraggedId(null); setDropTarget(null); }
        }}
      >
        {accounts.map((a, index) => {
          const runningSlot = runtime.activeRuns.find((r) => r.accountId === a.id);
          const isSigningIn = runtime.activeLogin?.accountId === a.id;
          const providerLabel = providerDisplayName(a.provider);
          const providerCap = runtime.providers[a.provider];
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
          const apiKeyMode = isApiKeyProvider(a.provider);
          const live = runtime.liveQuotaByAccount?.[a.id];
          const usage = runtime.usageByAccount?.[a.id];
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
            <section className={`account-card account-compact ${draggedId === a.id ? "is-dragging" : ""} ${dropTarget === a.id ? "is-drop-target" : ""}`} key={a.id} aria-label={a.name}
              data-account-id={a.id}
            >
              {reordering && (
                <div className="account-order-controls">
                  <span className="account-drag-handle" aria-hidden="true" title="Drag to reorder"
                    onPointerDown={event => {
                      if (busy || event.button !== 0) return;
                      event.preventDefault();
                      event.currentTarget.setPointerCapture(event.pointerId);
                      dragSession.current = { id: a.id, x: event.clientX, y: event.clientY, target: a.id, moved: false };
                    }}
                    onPointerMove={event => {
                      const drag = dragSession.current;
                      if (!drag) return;
                      if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
                      drag.moved = true;
                      setDraggedId(drag.id);
                      const card = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-account-id]");
                      drag.target = card?.dataset.accountId ?? "";
                      setDropTarget(drag.target || null);
                    }}
                    onPointerUp={() => {
                      const drag = dragSession.current;
                      dragSession.current = null;
                      setDraggedId(null);
                      setDropTarget(null);
                      if (drag?.moved) void moveAccount(drag.id, accounts.findIndex(account => account.id === drag.target));
                    }}
                    onPointerCancel={() => { dragSession.current = null; setDraggedId(null); setDropTarget(null); }}
                    onLostPointerCapture={() => { dragSession.current = null; setDraggedId(null); setDropTarget(null); }}
                  ><GripVertical size={16} /></span>
                  <span className="account-position">{index + 1} of {accounts.length}</span>
                  <button type="button" className="icon-button" id={`account-${a.id}-earlier`} aria-label={`Move ${a.name} earlier`} disabled={busy || index === 0} onClick={() => void moveAccount(a.id, index - 1, true)}><ArrowUp size={14} aria-hidden="true" /></button>
                  <button type="button" className="icon-button" id={`account-${a.id}-later`} aria-label={`Move ${a.name} later`} disabled={busy || index === accounts.length - 1} onClick={() => void moveAccount(a.id, index + 1, true)}><ArrowDown size={14} aria-hidden="true" /></button>
                </div>
              )}
              <div className="account-card-head">
                <Avatar account={a.id} accountsList={accounts} />
                <div className="account-card-identity">
                  <div className="account-card-title-row">
                    <h2>{a.name}</h2>
                    <span className="account-provider-pill">{providerLabel}</span>
                  </div>
                  <p className="account-card-sub">
                    {apiKeyMode
                      ? a.baseUrl ?? "Default endpoint"
                      : a.email || a.profileId}
                  </p>
                </div>
                <span className={`badge ${statusBadge.tone}`}>
                  {statusBadge.label}
                </span>
                <button type="button" className="icon-button account-edit" aria-label={`Edit ${a.name}`} title="Edit account" disabled={saving} onClick={() => onOpenEditAccount(a)}><Settings2 size={15} aria-hidden="true" /></button>
              </div>

              {!apiKeyMode && (
                <div className="account-pro-row">
                  <Calendar size={12} aria-hidden="true" />
                  {pro.isSet ? (
                    <>
                      <span title={pro.label}>{pro.label}</span>
                      <span className={`account-expiry ${pro.tone}`}>{pro.countdown}</span>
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
              )}

              {apiKeyMode ? (
                <div className="account-quota-empty">
                  <span>
                    {a.authState === "user-confirmed"
                      ? `${a.availableModels?.length ? `${a.availableModels.length} model${a.availableModels.length === 1 ? "" : "s"}` : "Default models"} · ${(usage?.totalTokens ?? 0).toLocaleString()} tokens · ${usage?.turnsCompleted ?? 0} turns`
                      : "Configure API key to activate this provider."}
                  </span>
                </div>
              ) : a.authState !== "user-confirmed" ? (
                <div className="account-quota-empty">
                  <span>Confirm login to sync live quota.</span>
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

                </div>
              ) : !live ? (
                <div className="account-quota-empty">
                  <LoaderCircle size={13} className="spin" />
                  <span>Syncing status…</span>
                </div>
              ) : live.status === "unsupported" ? (
                <div className="account-quota-empty">
                  <span>
                    {providerLabel} CLI verified · {(usage?.totalTokens ?? 0).toLocaleString()} tokens ·{" "}
                    {usage?.turnsCompleted ?? 0} turns tracked locally
                  </span>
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

              <details className="account-details" open={a.authState !== "user-confirmed" || a.quotaStatus === "limited"}>
                <summary aria-label={`Details and actions for ${a.name}`}><span>Details & actions</span><ChevronDown size={13} aria-hidden="true" /></summary>
                <div className="account-detail-content">
                  <p className="account-profile-detail">{apiKeyMode ? a.apiKeyHint ?? "API key not configured" : a.profileId}</p>
                  {(secondaryGroups.length > 0 || (usage?.totalTokens ?? 0) > 0) && (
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
                      {secondaryGroups.length === 0 && (usage?.totalTokens ?? 0) > 0 && (
                        <span>
                          {(usage?.totalTokens ?? 0).toLocaleString()} tokens ·{" "}
                          {usage?.turnsCompleted ?? 0} turns tracked
                        </span>
                      )}
                      <span className="account-quota-synced" title={live?.fetchedAt}>
                        {live?.fetchedAt ? `Synced ${formatTime(live.fetchedAt)}` : "Tracked locally"}
                      </span>
                    </div>
                  )}
                  <div className="account-actions">
                    {apiKeyMode ? (
                      <>
                        <button
                          className={`button ${a.authState !== "user-confirmed" ? "primary" : ""} sm`}
                          disabled={saving}
                          onClick={() => onOpenEditAccount(a)}
                        >
                          <Settings2 size={13} />
                          {a.authState !== "user-confirmed" ? "Configure API key" : "Edit / API key"}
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
                      </>
                    ) : a.authState !== "user-confirmed" ? (
                      <>
                        <button
                          className="button primary sm"
                          onClick={() => onOpenAccountLogin(a.id)}
                        >
                          <ExternalLink size={13} />
                          Sign in
                        </button>
                        <button
                          className="button sm"
                          disabled={saving}
                          onClick={async () => {
                            const res = await onExecute({
                              type: "account.auth.set",
                              accountId: a.id,
                              authState: "user-confirmed",
                              provider: a.provider,
                              cliVersion: providerCap?.version ?? undefined,
                              ...(a.provider === "antigravity" && runtime.agyVersion
                                ? { agyVersion: runtime.agyVersion }
                                : {}),
                            });
                            if (res.ok) {
                              onToast(`${a.name} confirmed.`);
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
                    {accounts.length > 1 &&
                      (confirmDeleteId === a.id ? (
                        <>
                          <button
                            type="button"
                            className="button danger sm"
                            disabled={saving || Boolean(runningSlot) || isSigningIn}
                            onClick={async () => {
                              const res = await onExecute({
                                type: "account.delete",
                                accountId: a.id,
                              });
                              if (res.ok) {
                                setConfirmDeleteId(null);
                                onToast(`Removed ${a.name}.`);
                              }
                            }}
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            className="button subtle sm"
                            disabled={saving}
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="button subtle sm"
                          disabled={saving || Boolean(runningSlot) || isSigningIn}
                          title="Remove account"
                          onClick={() => setConfirmDeleteId(a.id)}
                        >
                          <Trash2 size={13} />
                          Remove
                        </button>
                      ))}
                  </div>
                </div>
              </details>
            </section>
          );
        })}
      </div>
    </div>
  );
}
