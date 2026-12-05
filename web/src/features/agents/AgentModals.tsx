import { useEffect, useRef, useState } from "react";
import { AlertCircle, Check, Plus } from "lucide-react";
import { agentRoles, providerDisplayName } from "../../model";
import type { AccountId, AccountProfile, AgentRole } from "../../model";
import type { CommandResult } from "../../api/useWorkspace";
import type {
  AccountModelsResponse,
  ProviderModelOption,
  WorkspaceCommand,
} from "../../../../shared/types/commands.ts";
import { Modal } from "../../components/common/ui";

function ModelField({
  accountId,
  account,
  value,
  onChange,
  onFetchAccountModels,
}: {
  accountId: AccountId;
  account?: AccountProfile;
  value: string;
  onChange: (next: string) => void;
  onFetchAccountModels: (accountId: string) => Promise<AccountModelsResponse | null>;
}) {
  const cacheRef = useRef<Record<string, ProviderModelOption[]>>({});
  const [models, setModels] = useState<ProviderModelOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [customMode, setCustomMode] = useState(false);

  const cacheKey = accountId
    ? `${accountId}:${account?.provider ?? ""}:${account?.baseUrl ?? ""}:${(account?.availableModels ?? []).join(",")}`
    : "";

  useEffect(() => {
    if (!accountId) {
      setModels([]);
      return;
    }
    const cached = cacheRef.current[cacheKey];
    if (cached) {
      setModels(cached);
      setCustomMode(Boolean(value && !cached.some((m) => m.id === value)));
      return;
    }
    let cancelled = false;
    setLoading(true);
    void onFetchAccountModels(accountId).then((res) => {
      if (cancelled) return;
      setLoading(false);
      const list = res?.models ?? [];
      cacheRef.current[cacheKey] = list;
      setModels(list);
      setCustomMode(Boolean(value && !list.some((m) => m.id === value)));
    });
    return () => {
      cancelled = true;
    };
  }, [accountId, cacheKey, onFetchAccountModels]);

  const inList = Boolean(value && models.some((m) => m.id === value));
  const selectValue = customMode || (Boolean(value) && !inList) ? "__custom__" : value;

  return (
    <div className="agent-model-field">
      <label>
        Model {loading ? "(loading…)" : ""}
        <select
          value={selectValue}
          onChange={(e) => {
            const next = e.target.value;
            if (next === "__custom__") {
              setCustomMode(true);
            } else {
              setCustomMode(false);
              onChange(next);
            }
          }}
        >
          <option value="">Provider default</option>
          {models.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label} ({m.id})
            </option>
          ))}
          <option value="__custom__">Custom model ID…</option>
        </select>
      </label>
      {(customMode || (Boolean(value) && !inList)) && (
        <input
          placeholder="e.g. gemini-4-neon-xhigh or claude-opus-4-6"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          maxLength={120}
        />
      )}
    </div>
  );
}

export function AgentModals({
  agentLabels,
  dialog,
  accounts,
  saving,
  error,
  newAgentHandle,
  newAgentName,
  newAgentRole,
  newAgentAccountId,
  newAgentModel,
  newAgentColor,
  newAgentSpecialty,
  newAgentPrompt,
  editAgentId,
  editAgentHandle,
  editAgentName,
  editAgentRole,
  editAgentAccountId,
  editAgentModel,
  editAgentColor,
  editAgentSpecialty,
  editAgentPrompt,
  editAgentActive,
  onCloseDialog,
  onSetNewAgentHandle,
  onSetNewAgentName,
  onSetNewAgentRole,
  onSetNewAgentAccountId,
  onSetNewAgentModel,
  onSetNewAgentColor,
  onSetNewAgentSpecialty,
  onSetNewAgentPrompt,
  onSetEditAgentId,
  onSetEditAgentHandle,
  onSetEditAgentName,
  onSetEditAgentRole,
  onSetEditAgentAccountId,
  onSetEditAgentModel,
  onSetEditAgentColor,
  onSetEditAgentSpecialty,
  onSetEditAgentPrompt,
  onSetEditAgentActive,
  onFetchAccountModels,
  onExecute,
  onToast,
}: {
  agentLabels?: { jobRole?: string; tags?: string[] };
  dialog: string | null;
  accounts: AccountProfile[];
  saving: boolean;
  error: string;
  newAgentHandle: string;
  newAgentName: string;
  newAgentRole: AgentRole;
  newAgentAccountId: AccountId;
  newAgentModel: string;
  newAgentColor: "mint" | "blue" | "purple";
  newAgentSpecialty: string;
  newAgentPrompt: string;
  editAgentId: string | null;
  editAgentHandle: string;
  editAgentName: string;
  editAgentRole: AgentRole;
  editAgentAccountId: AccountId;
  editAgentModel: string;
  editAgentColor: "mint" | "blue" | "purple";
  editAgentSpecialty: string;
  editAgentPrompt: string;
  editAgentActive: boolean;
  onCloseDialog: () => void;
  onSetNewAgentHandle: (value: string) => void;
  onSetNewAgentName: (value: string) => void;
  onSetNewAgentRole: (value: AgentRole) => void;
  onSetNewAgentAccountId: (value: AccountId) => void;
  onSetNewAgentModel: (value: string) => void;
  onSetNewAgentColor: (value: "mint" | "blue" | "purple") => void;
  onSetNewAgentSpecialty: (value: string) => void;
  onSetNewAgentPrompt: (value: string) => void;
  onSetEditAgentId: (value: string | null) => void;
  onSetEditAgentHandle: (value: string) => void;
  onSetEditAgentName: (value: string) => void;
  onSetEditAgentRole: (value: AgentRole) => void;
  onSetEditAgentAccountId: (value: AccountId) => void;
  onSetEditAgentModel: (value: string) => void;
  onSetEditAgentColor: (value: "mint" | "blue" | "purple") => void;
  onSetEditAgentSpecialty: (value: string) => void;
  onSetEditAgentPrompt: (value: string) => void;
  onSetEditAgentActive: (value: boolean) => void;
  onFetchAccountModels: (accountId: string) => Promise<AccountModelsResponse | null>;
  onExecute: (cmd: WorkspaceCommand) => Promise<CommandResult>;
  onToast: (message: string) => void;
}) {
  const [jobRole, setJobRole] = useState('');
  const [tags, setTags] = useState('');
  useEffect(() => {
    setJobRole(agentLabels?.jobRole ?? '');
    setTags((agentLabels?.tags ?? []).join(', '));
  }, [dialog, editAgentId]);
  const labelFields = <div className="form-grid">
    <label>Job role<input value={jobRole} onChange={e => setJobRole(e.target.value)} maxLength={80} placeholder="Frontend, Copywriter, Sales…" /></label>
    <label>Tags<input value={tags} onChange={e => setTags(e.target.value)} maxLength={650} placeholder="marketing, content" /></label>
  </div>;
  return (
    <>
      <Modal
        wide
        open={dialog === "new-agent"}
        onClose={onCloseDialog}
        title="Add team agent"
      >
        <form
          className="dialog-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!newAgentHandle.trim() || !newAgentName.trim() || !newAgentAccountId || saving) return;
            const res = await onExecute({
              type: "agent.create",
              handle: newAgentHandle.trim().replace(/^@/, "").toLowerCase(),
              name: newAgentName.trim(),
              role: newAgentRole,
              ...(jobRole.trim() ? { jobRole: jobRole.trim() } : {}),
              tags: tags.split(",").map(t => t.trim()).filter(Boolean),
              accountId: newAgentAccountId,
              model: newAgentModel.trim() || null,
              color: newAgentColor,
              ...(newAgentSpecialty.trim() ? { specialty: newAgentSpecialty.trim() } : {}),
              ...(newAgentPrompt.trim() ? { systemPrompt: newAgentPrompt.trim() } : {}),
            });
            if (!res.ok) return;
            onCloseDialog();
            onToast(`Added @${newAgentHandle.trim().replace(/^@/, "").toLowerCase()}.`);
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
              Tag handle
              <input
                autoFocus
                placeholder="e.g. mobile or qa"
                value={newAgentHandle}
                onChange={(e) => onSetNewAgentHandle(e.target.value)}
                required
                maxLength={24}
              />
            </label>
            <label>
              Display name
              <input
                placeholder="e.g. QA Engineer"
                value={newAgentName}
                onChange={(e) => onSetNewAgentName(e.target.value)}
                required
                maxLength={60}
              />
            </label>
          </div>
          {labelFields}
          <div className="form-grid">
            <label>
              System role
              <select
                value={newAgentRole}
                onChange={(e) => onSetNewAgentRole(e.target.value as AgentRole)}
              >
                {agentRoles.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Host account
              <select
                value={newAgentAccountId}
                onChange={(e) => {
                  onSetNewAgentAccountId(e.target.value);
                  onSetNewAgentModel("");
                }}
                required
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {providerDisplayName(a.provider)} · {a.name} ({a.apiKeyHint ? a.apiKeyHint : a.profileId})
                  </option>
                ))}
              </select>
            </label>
          </div>
          {dialog === "new-agent" && (
            <ModelField
              accountId={newAgentAccountId}
              account={accounts.find((a) => a.id === newAgentAccountId)}
              value={newAgentModel}
              onChange={onSetNewAgentModel}
              onFetchAccountModels={onFetchAccountModels}
            />
          )}
          <div className="form-grid">
            <label>
              Specialty
              <input
                placeholder="e.g. API endpoints, migrations, tests"
                value={newAgentSpecialty}
                onChange={(e) => onSetNewAgentSpecialty(e.target.value)}
                maxLength={240}
              />
            </label>
            <label>
              Accent color
              <select
                value={newAgentColor}
                onChange={(e) => onSetNewAgentColor(e.target.value as "mint" | "blue" | "purple")}
              >
                <option value="mint">Mint</option>
                <option value="blue">Blue</option>
                <option value="purple">Purple</option>
              </select>
            </label>
          </div>
          <label>
            System prompt (optional)
            <textarea
              placeholder="Role instructions…"
              value={newAgentPrompt}
              onChange={(e) => onSetNewAgentPrompt(e.target.value)}
              maxLength={2000}
            />
          </label>
          <div className="dialog-footer">
            <div className="dialog-footer-actions ml-auto">
              <button type="button" className="button" onClick={onCloseDialog}>
                Cancel
              </button>
              <button
                className="button primary"
                disabled={saving || !newAgentHandle.trim() || !newAgentName.trim() || !newAgentAccountId}
                type="submit"
              >
                <Plus size={14} />
                {saving ? "Adding…" : "Add agent"}
              </button>
            </div>
          </div>
        </form>
      </Modal>
      <Modal
        wide
        open={dialog === "edit-agent" && editAgentId !== null}
        onClose={() => {
          onCloseDialog();
          onSetEditAgentId(null);
        }}
        title={`Edit agent · @${editAgentHandle}`}
      >
        <form
          className="dialog-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!editAgentId || !editAgentHandle.trim() || !editAgentName.trim() || saving) return;
            const res = await onExecute({
              type: "agent.update",
              agentId: editAgentId,
              handle: editAgentHandle.trim().replace(/^@/, "").toLowerCase(),
              name: editAgentName.trim(),
              role: editAgentRole,
              jobRole: jobRole.trim() || editAgentRole,
              tags: tags.split(",").map(t => t.trim()).filter(Boolean),
              accountId: editAgentAccountId,
              model: editAgentModel.trim() || null,
              color: editAgentColor,
              specialty: editAgentSpecialty.trim(),
              systemPrompt: editAgentPrompt.trim(),
              active: editAgentActive,
            });
            if (!res.ok) return;
            onCloseDialog();
            onSetEditAgentId(null);
            onToast(`Updated @${editAgentHandle.trim().replace(/^@/, "").toLowerCase()}.`);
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
              Tag handle
              <input
                autoFocus
                value={editAgentHandle}
                onChange={(e) => onSetEditAgentHandle(e.target.value)}
                required
                maxLength={24}
              />
            </label>
            <label>
              Display name
              <input
                value={editAgentName}
                onChange={(e) => onSetEditAgentName(e.target.value)}
                required
                maxLength={60}
              />
            </label>
          </div>
          {labelFields}
          <div className="form-grid">
            <label>
              System role
              <select
                value={editAgentRole}
                onChange={(e) => onSetEditAgentRole(e.target.value as AgentRole)}
              >
                {agentRoles.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Host account
              <select
                value={editAgentAccountId}
                onChange={(e) => {
                  const prevAcc = accounts.find((a) => a.id === editAgentAccountId);
                  const nextAcc = accounts.find((a) => a.id === e.target.value);
                  onSetEditAgentAccountId(e.target.value);
                  if (prevAcc?.provider !== nextAcc?.provider) {
                    onSetEditAgentModel("");
                  }
                }}
                required
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {providerDisplayName(a.provider)} · {a.name} ({a.apiKeyHint ? a.apiKeyHint : a.profileId})
                  </option>
                ))}
              </select>
            </label>
          </div>
          {dialog === "edit-agent" && editAgentId !== null && (
            <ModelField
              accountId={editAgentAccountId}
              account={accounts.find((a) => a.id === editAgentAccountId)}
              value={editAgentModel}
              onChange={onSetEditAgentModel}
              onFetchAccountModels={onFetchAccountModels}
            />
          )}
          <div className="form-grid">
            <label>
              Specialty
              <input
                value={editAgentSpecialty}
                onChange={(e) => onSetEditAgentSpecialty(e.target.value)}
                maxLength={240}
              />
            </label>
            <label>
              Accent color
              <select
                value={editAgentColor}
                onChange={(e) => onSetEditAgentColor(e.target.value as "mint" | "blue" | "purple")}
              >
                <option value="mint">Mint</option>
                <option value="blue">Blue</option>
                <option value="purple">Purple</option>
              </select>
            </label>
          </div>
          <label>
            System prompt
            <textarea
              value={editAgentPrompt}
              onChange={(e) => onSetEditAgentPrompt(e.target.value)}
              maxLength={2000}
            />
          </label>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={editAgentActive}
              onChange={(e) => onSetEditAgentActive(e.target.checked)}
            />
            Active in Team room &amp; delegation
          </label>
          <div className="dialog-footer">
            <div className="dialog-footer-actions ml-auto">
              <button
                type="button"
                className="button"
                onClick={() => {
                  onCloseDialog();
                  onSetEditAgentId(null);
                }}
              >
                Cancel
              </button>
              <button
                className="button primary"
                disabled={saving || !editAgentHandle.trim() || !editAgentName.trim()}
                type="submit"
              >
                <Check size={14} />
                {saving ? "Saving…" : "Save agent"}
              </button>
            </div>
          </div>
        </form>
      </Modal>
    </>
  );
}
