import { AlertCircle, Check, FolderOpen, LoaderCircle, Plus } from "lucide-react";
import { agentRoles } from "../../model";
import type { AccountId, AccountProfile, AgentRole } from "../../model";
import type { CommandResult } from "../../api/useWorkspace";
import type { WorkspaceCommand } from "../../../../shared/types/commands.ts";
import { Modal } from "../../components/common/ui";

export function AgentModals({
  dialog,
  accounts,
  saving,
  error,
  pickingFolder,
  newAgentHandle,
  newAgentName,
  newAgentRole,
  newAgentAccountId,
  newAgentColor,
  newAgentSpecialty,
  newAgentPrompt,
  editAgentId,
  editAgentHandle,
  editAgentName,
  editAgentRole,
  editAgentAccountId,
  editAgentColor,
  editAgentSpecialty,
  editAgentPrompt,
  editAgentActive,
  onCloseDialog,
  onBrowseRepoFolder,
  onSetNewAgentHandle,
  onSetNewAgentName,
  onSetNewAgentRole,
  onSetNewAgentAccountId,
  onSetNewAgentColor,
  onSetNewAgentSpecialty,
  onSetNewAgentPrompt,
  onSetEditAgentId,
  onSetEditAgentHandle,
  onSetEditAgentName,
  onSetEditAgentRole,
  onSetEditAgentAccountId,
  onSetEditAgentColor,
  onSetEditAgentSpecialty,
  onSetEditAgentPrompt,
  onSetEditAgentActive,
  onExecute,
  onToast,
}: {
  dialog: string | null;
  accounts: AccountProfile[];
  saving: boolean;
  error: string;
  pickingFolder: string | null;
  newAgentHandle: string;
  newAgentName: string;
  newAgentRole: AgentRole;
  newAgentAccountId: AccountId;
  newAgentColor: "mint" | "blue" | "purple";
  newAgentSpecialty: string;
  newAgentPrompt: string;
  editAgentId: string | null;
  editAgentHandle: string;
  editAgentName: string;
  editAgentRole: AgentRole;
  editAgentAccountId: AccountId;
  editAgentColor: "mint" | "blue" | "purple";
  editAgentSpecialty: string;
  editAgentPrompt: string;
  editAgentActive: boolean;
  onCloseDialog: () => void;
  onBrowseRepoFolder: (mode: "new" | "edit", index: number, quickPick?: boolean) => Promise<void>;
  onSetNewAgentHandle: (value: string) => void;
  onSetNewAgentName: (value: string) => void;
  onSetNewAgentRole: (value: AgentRole) => void;
  onSetNewAgentAccountId: (value: AccountId) => void;
  onSetNewAgentColor: (value: "mint" | "blue" | "purple") => void;
  onSetNewAgentSpecialty: (value: string) => void;
  onSetNewAgentPrompt: (value: string) => void;
  onSetEditAgentId: (value: string | null) => void;
  onSetEditAgentHandle: (value: string) => void;
  onSetEditAgentName: (value: string) => void;
  onSetEditAgentRole: (value: AgentRole) => void;
  onSetEditAgentAccountId: (value: AccountId) => void;
  onSetEditAgentColor: (value: "mint" | "blue" | "purple") => void;
  onSetEditAgentSpecialty: (value: string) => void;
  onSetEditAgentPrompt: (value: string) => void;
  onSetEditAgentActive: (value: boolean) => void;
  onExecute: (cmd: WorkspaceCommand) => Promise<CommandResult>;
  onToast: (message: string) => void;
}) {
  return (
    <>
      <Modal
        wide
        open={dialog === "new-agent"}
        onClose={onCloseDialog}
        title="Add team agent"
        description="Bind a specialized agent (@handle) to any Gemini Pro account. One account can host multiple agents."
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
              accountId: newAgentAccountId,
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
          <div className="finder-pick-bar">
            <div className="finder-pick-copy">
              <strong>Open folder from Finder</strong>
              <span>Pick a local Git folder to auto-fill project name, repository path, and tests.</span>
            </div>
            <button
              type="button"
              className="button"
              disabled={saving || pickingFolder !== null}
              onClick={() => void onBrowseRepoFolder("new", 0, true)}
            >
              {pickingFolder === "new-0" ? (
                <LoaderCircle size={14} className="spin" />
              ) : (
                <FolderOpen size={14} />
              )}
              {pickingFolder === "new-0" ? "Opening Finder…" : "Choose from Finder…"}
            </button>
          </div>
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
          <div className="form-grid">
            <label>
              Role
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
              Gemini Pro account
              <select
                value={newAgentAccountId}
                onChange={(e) => onSetNewAgentAccountId(e.target.value)}
                required
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    Gemini · {a.name} ({a.profileId})
                  </option>
                ))}
              </select>
            </label>
          </div>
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
              placeholder="Role instructions for group chat & task execution…"
              value={newAgentPrompt}
              onChange={(e) => onSetNewAgentPrompt(e.target.value)}
              maxLength={2000}
            />
          </label>
          <div className="dialog-footer">
            <span>Mention with @{newAgentHandle.trim().replace(/^@/, "").toLowerCase() || "handle"} in Team room</span>
            <button
              className="button primary"
              disabled={saving || !newAgentHandle.trim() || !newAgentName.trim() || !newAgentAccountId}
              type="submit"
            >
              <Plus size={14} />
              {saving ? "Adding…" : "Add agent"}
            </button>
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
        description="Update agent role, @handle, Gemini account binding, or instructions."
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
              accountId: editAgentAccountId,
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
          <div className="finder-pick-bar">
            <div className="finder-pick-copy">
              <strong>Open folder from Finder</strong>
              <span>Pick a local Git folder to auto-fill project name, repository path, and tests.</span>
            </div>
            <button
              type="button"
              className="button"
              disabled={saving || pickingFolder !== null}
              onClick={() => void onBrowseRepoFolder("new", 0, true)}
            >
              {pickingFolder === "new-0" ? (
                <LoaderCircle size={14} className="spin" />
              ) : (
                <FolderOpen size={14} />
              )}
              {pickingFolder === "new-0" ? "Opening Finder…" : "Choose from Finder…"}
            </button>
          </div>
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
          <div className="form-grid">
            <label>
              Role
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
              Gemini Pro account
              <select
                value={editAgentAccountId}
                onChange={(e) => onSetEditAgentAccountId(e.target.value)}
                required
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    Gemini · {a.name} ({a.profileId})
                  </option>
                ))}
              </select>
            </label>
          </div>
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
            Active in Team room & delegation
          </label>
          <div className="dialog-footer">
            <span>Agent ID: {editAgentId}</span>
            <button
              className="button primary"
              disabled={saving || !editAgentHandle.trim() || !editAgentName.trim()}
              type="submit"
            >
              <Check size={14} />
              {saving ? "Saving…" : "Save agent"}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}
