import { SkillPicker } from "./SkillPicker";
import type { AgentSkill } from "../../../../shared/types/skills.ts";
import { useEffect, useRef, useState } from "react";
import { AlertCircle, Check, Plus } from "lucide-react";
import { agentRoles, providerDisplayName } from "../../model";
import type { AccountId, AccountProfile, AgentRole, WorkspaceAgent } from "../../model";
import type { CommandResult } from "../../api/useWorkspace";
import type {
  AccountModelsResponse,
  ProviderModelOption,
  WorkspaceCommand,
} from "../../../../shared/types/commands.ts";
import { Modal } from "../../components/common/ui";
import { agentHandleError, normalizeAgentHandle, suggestAgentHandle } from "./identity.ts";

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
        <label>
          Custom model ID
          <input
            placeholder="Enter a model ID"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            maxLength={120}
          />
        </label>
      )}
    </div>
  );
}

export function AgentModals({
  agents,
  skills,
  onManageAccounts,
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
  editAgentId,
  editAgentHandle,
  editAgentName,
  editAgentRole,
  editAgentAccountId,
  editAgentModel,
  editAgentColor,
  editAgentActive,
  onCloseDialog,
  onSetNewAgentHandle,
  onSetNewAgentName,
  onSetNewAgentRole,
  onSetNewAgentAccountId,
  onSetNewAgentModel,
  onSetEditAgentId,
  onSetEditAgentHandle,
  onSetEditAgentName,
  onSetEditAgentRole,
  onSetEditAgentAccountId,
  onSetEditAgentModel,
  onSetEditAgentActive,
  onFetchAccountModels,
  onExecute,
  onToast,
}: {
  agents: WorkspaceAgent[];
  skills: AgentSkill[];
  onManageAccounts: () => void;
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
  editAgentId: string | null;
  editAgentHandle: string;
  editAgentName: string;
  editAgentRole: AgentRole;
  editAgentAccountId: AccountId;
  editAgentModel: string;
  editAgentColor: "mint" | "blue" | "purple";
  editAgentActive: boolean;
  onCloseDialog: () => void;
  onSetNewAgentHandle: (value: string) => void;
  onSetNewAgentName: (value: string) => void;
  onSetNewAgentRole: (value: AgentRole) => void;
  onSetNewAgentAccountId: (value: AccountId) => void;
  onSetNewAgentModel: (value: string) => void;
  onSetEditAgentId: (value: string | null) => void;
  onSetEditAgentHandle: (value: string) => void;
  onSetEditAgentName: (value: string) => void;
  onSetEditAgentRole: (value: AgentRole) => void;
  onSetEditAgentAccountId: (value: AccountId) => void;
  onSetEditAgentModel: (value: string) => void;
  onSetEditAgentActive: (value: boolean) => void;
  onFetchAccountModels: (accountId: string) => Promise<AccountModelsResponse | null>;
  onExecute: (cmd: WorkspaceCommand) => Promise<CommandResult>;
  onToast: (message: string) => void;
}) {
  const [skillIds, setSkillIds] = useState<string[]>([]);
  const [instructions, setInstructions] = useState("");
  const [originalInstructions, setOriginalInstructions] = useState("");
  const [editingHandle, setEditingHandle] = useState(false);
  const [customHandle, setCustomHandle] = useState(false);
  const [moreSettings, setMoreSettings] = useState(false);
  const editing = dialog === "edit-agent";
  const original = agents.find(agent => agent.id === editAgentId);

  useEffect(() => {
    const agent = dialog === "edit-agent" ? agents.find(agent => agent.id === editAgentId) : undefined;
    const combined = agent ? [agent.specialty ? `Focus: ${agent.specialty}` : '', agent.systemPrompt].filter(Boolean).join('\n\n') : '';
    setInstructions(combined);
    setOriginalInstructions(combined);
    setSkillIds(agent?.skillIds ?? []);
    setEditingHandle(false);
    setCustomHandle(false);
    setMoreSettings(false);
  }, [dialog, editAgentId]);

  const name = editing ? editAgentName : newAgentName;
  const handle = editing ? editAgentHandle : customHandle ? newAgentHandle : suggestAgentHandle(name, agents.map(agent => agent.handle));
  const role = editing ? editAgentRole : newAgentRole;
  const accountId = editing ? editAgentAccountId : newAgentAccountId;
  const account = accounts.find(account => account.id === accountId);
  const model = editing ? editAgentModel : newAgentModel;
  const color = editing ? editAgentColor : newAgentColor;
  const handleError = handle ? agentHandleError(handle, agents.filter(agent => !editing || agent.id !== editAgentId).map(agent => agent.handle)) : "Enter a name to generate a handle.";
  const accountAllowed = account?.authState === "user-confirmed" || (editing && account && account.id === original?.accountId);
  const canSave = Boolean(name.trim() && handle && !handleError && accountAllowed && !saving);
  const roleDescriptions: Record<AgentRole, string> = {
    orchestrator: "Plans work and coordinates the team.",
    developer: "Carries out assigned tasks and prepares work for review.",
    reviewer: "Reviews another agent’s work before it is accepted.",
    custom: "Carries out assigned work using custom instructions; cannot coordinate or review work.",
  };
  const roleNames: Record<AgentRole, string> = {
    orchestrator: "Coordinator", developer: "Contributor", reviewer: "Reviewer", custom: "Custom contributor",
  };
  const close = () => {
    onCloseDialog();
    if (editing) onSetEditAgentId(null);
  };

  return (
    <Modal
      open={dialog === "new-agent" || (editing && editAgentId !== null)}
      onClose={close}
      title={editing ? `Edit agent · @${original?.handle ?? editAgentHandle}` : "Add agent"}
    >
      <form className="dialog-form agent-identity-form" onSubmit={async event => {
        event.preventDefault();
        if (!canSave || (editing && !editAgentId)) return;
        const focusSummary = skills.filter(skill => skillIds.includes(skill.id)).map(skill => skill.name).join(', ').slice(0, 240) || instructions.trim().split('\n')[0]?.slice(0, 240) || name.trim();
        const instructionChanges = !editing || instructions !== originalInstructions
          ? { specialty: focusSummary, ...(instructions.trim() || editing ? { systemPrompt: instructions.trim() } : {}) }
          : {};
        const result = await onExecute(editing ? {
          type: "agent.update", agentId: editAgentId!,
          handle: normalizeAgentHandle(handle), name: name.trim(), role, accountId,
          model: model.trim() || null, color, skillIds, ...instructionChanges, active: editAgentActive,
        } : {
          type: "agent.create", handle: normalizeAgentHandle(handle), name: name.trim(), role, accountId,
          model: model.trim() || null, color, skillIds, jobRole: name.trim().slice(0, 80), ...instructionChanges,
        });
        if (!result.ok) return;
        close();
        onToast(`${editing ? "Updated" : "Added"} @${normalizeAgentHandle(handle)}.`);
      }}>
        {error && <div className="dialog-alert" role="alert"><AlertCircle size={15} /><span>{error}</span></div>}
        <div className="agent-identity-name">
          <label>
            Name
            <input autoFocus required maxLength={60} placeholder="e.g. QA Engineer" value={name}
              onChange={event => (editing ? onSetEditAgentName : onSetNewAgentName)(event.target.value)} />
          </label>
          <div className="agent-identity-mention">
            <span>Mention as <code>{handle ? `@${normalizeAgentHandle(handle)}` : "@agent-name"}</code></span>
            <button type="button" className="button subtle sm" aria-expanded={editingHandle} aria-controls="agent-handle-editor"
              onClick={() => {
                if (!editing && !customHandle) onSetNewAgentHandle(handle);
                setEditingHandle(!editingHandle);
              }}>{editingHandle ? "Done" : "Edit handle"}</button>
          </div>
          {editingHandle && <label id="agent-handle-editor">
            Mention handle
            <input autoFocus required maxLength={25} value={editing ? editAgentHandle : newAgentHandle}
              aria-invalid={Boolean(handleError)} aria-describedby="agent-handle-hint"
              onChange={event => {
                if (editing) onSetEditAgentHandle(event.target.value);
                else { setCustomHandle(true); onSetNewAgentHandle(event.target.value); }
              }} />
          </label>}
          {(editingHandle || (name.trim() && handleError)) && <p id="agent-handle-hint" className="agent-identity-hint" role={handleError ? "alert" : undefined}>
            {handleError || "Use 1–24 letters, digits, hyphens or underscores. Handles are used for mentions."}
          </p>}
        </div>
        <label>
          Role
          <select value={role} aria-describedby="agent-role-hint" onChange={event => (editing ? onSetEditAgentRole : onSetNewAgentRole)(event.target.value as AgentRole)}>
            {agentRoles.filter(value => value !== "custom" || original?.role === "custom").map(value => <option key={value} value={value}>{roleNames[value]}</option>)}
          </select>
        </label>
        <p id="agent-role-hint" className="agent-identity-hint">{roleDescriptions[role]}</p>
        <label>
          Using account
          <select required value={accountId} aria-describedby="agent-account-hint" onChange={event => {
            (editing ? onSetEditAgentAccountId : onSetNewAgentAccountId)(event.target.value);
            (editing ? onSetEditAgentModel : onSetNewAgentModel)("");
          }}>
            <option value="" disabled>Choose a confirmed account</option>
            {accounts.map(value => <option key={value.id} value={value.id}
              disabled={value.authState !== "user-confirmed" && !(editing && value.id === original?.accountId)}>
              {providerDisplayName(value.provider)} · {value.name}{value.authState !== "user-confirmed" ? " · Needs confirmation" : ""}
            </option>)}
          </select>
        </label>
        <div id="agent-account-hint" className="agent-identity-hint">
          {account?.authState === "user-confirmed"
            ? <span>Model: {model || "Provider default"}</span>
            : <span>{account ? "Confirm this account before running the agent." : "Set up and confirm an account to use this agent."}</span>}
          {(!accounts.some(value => value.authState === "user-confirmed") || (account && account.authState !== "user-confirmed")) &&
            <button type="button" className="button subtle sm" onClick={() => { close(); onManageAccounts(); }}>Manage accounts</button>}
        </div>
        <SkillPicker key={`${dialog}:${editAgentId ?? 'new'}`} library={skills} selected={skillIds} onChange={setSkillIds} onExecute={onExecute} saving={saving} />
        <label>Additional instructions (optional)
          <textarea value={instructions} onChange={event => setInstructions(event.target.value)} maxLength={4000} placeholder="Preferences for this agent, such as tone, language, or working style." />
        </label>
        <details className="agent-more-settings" open={moreSettings} onToggle={event => setMoreSettings(event.currentTarget.open)}>
          <summary>Advanced settings</summary>
          {moreSettings && <div className="agent-more-settings-fields">
            <ModelField accountId={accountId} account={account} value={model}
              onChange={editing ? onSetEditAgentModel : onSetNewAgentModel} onFetchAccountModels={onFetchAccountModels} />
            {editing && <label className="checkbox-label"><input type="checkbox" checked={editAgentActive} onChange={event => onSetEditAgentActive(event.target.checked)} />Active in rooms &amp; delegation</label>}
          </div>}
        </details>
        <div className="dialog-footer">
          <div className="dialog-footer-actions ml-auto">
            <button type="button" className="button" onClick={close}>Cancel</button>
            <button className="button primary" disabled={!canSave} type="submit">
              {editing ? <Check size={14} /> : <Plus size={14} />}
              {editing ? (saving ? "Saving…" : "Save agent") : (saving ? "Adding…" : "Add agent")}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
