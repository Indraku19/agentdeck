import type { AgentSkill } from "../../../../shared/types/skills.ts";
import { useState } from "react";
import { Plus, Settings2, Trash2 } from "lucide-react";
import { providerDisplayName } from "../../model";
import type { AccountProfile, WorkspaceAgent } from "../../model";
import type { CommandResult } from "../../api/useWorkspace";
import type { WorkspaceCommand } from "../../../../shared/types/commands.ts";
import { PageHeading } from "../../components/common/ui";

export function AgentsPage({
  accounts,
  agents,
  skills,
  saving,
  onOpenAddAgent,
  onOpenEditAgent,
  onExecute,
  onToast,
}: {
  accounts: AccountProfile[];
  agents: WorkspaceAgent[];
  skills: AgentSkill[];
  saving: boolean;
  onOpenAddAgent: () => void;
  onOpenEditAgent: (agent: WorkspaceAgent) => void;
  onExecute: (cmd: WorkspaceCommand) => Promise<CommandResult>;
  onToast: (message: string) => void;
}) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  return (
    <div className="content-page">
      <PageHeading
        title="Agents"
        description="Build a team that plans, completes, and reviews work using your AI accounts."
        actions={
          <button
            type="button"
            className="button primary"
            disabled={saving}
            onClick={onOpenAddAgent}
          >
            <Plus size={14} />
            Add agent
          </button>
        }
      />
      <p className="directory-note">Give each agent a name, a role, and reusable skills. Several agents can share an account; their work runs one at a time on that account.</p>
      <div className="account-grid">
        {agents.map((ag) => {
          const hostAcc = accounts.find((a) => a.id === ag.accountId);
          return (
            <section className="account-card" key={ag.id}>
              <div className="account-card-top">
                <span className={`avatar ${ag.color}`}>
                  {ag.name.trim()[0]?.toUpperCase() || "A"}
                </span>
                <div className="account-badges">
                  <span className={`badge ${ag.role === "orchestrator" ? "mint" : "neutral"}`}>
                    {ag.role === "orchestrator"
                      ? "Coordinator"
                      : ag.role === "developer"
                        ? "Contributor"
                        : ag.role === "reviewer"
                          ? "Reviewer"
                          : "Custom contributor"}
                  </span>
                  <span className={`badge ${ag.active ? "mint" : "amber"}`}>
                    {ag.active ? "Enabled" : "Paused"}
                  </span>
                </div>
              </div>
              <h2>{ag.name}</h2>
              <div className="account-badges">{ag.skillIds?.map(id => <span className="badge neutral" key={id}>{skills.find(skill => skill.id === id)?.name ?? "Unavailable skill"}</span>)}</div>
              <p className="agent-card-host">
                <code className="agent-handle-tag">@{ag.handle}</code> ·{" "}
                {hostAcc ? `${providerDisplayName(hostAcc.provider)} · ${hostAcc.name}` : "Account missing"}
              </p>
              <p className="mt-sm">
                <span className="agent-model-tag">{ag.model ? ag.model : "Provider default model"}</span>
              </p>
              <p className="muted mt-sm">
                {ag.specialty}
              </p>
              <div className="account-actions">
                <button
                  type="button"
                  className="button"
                  disabled={saving}
                  onClick={() => onOpenEditAgent(ag)}
                >
                  <Settings2 size={14} />
                  Edit agent
                </button>
                {agents.length > 1 && (
                  confirmDeleteId === ag.id ? (
                    <div className="account-action-right" style={{ display: "inline-flex", gap: 6 }}>
                      <button
                        type="button"
                        className="button danger sm"
                        disabled={saving}
                        onClick={async () => {
                          const res = await onExecute({
                            type: "agent.delete",
                            agentId: ag.id,
                          });
                          setConfirmDeleteId(null);
                          if (res.ok) onToast(`Removed @${ag.handle}.`);
                        }}
                      >
                        Confirm remove
                      </button>
                      <button
                        type="button"
                        className="button subtle sm"
                        disabled={saving}
                        onClick={() => setConfirmDeleteId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="button subtle account-action-right"
                      disabled={saving}
                      onClick={() => setConfirmDeleteId(ag.id)}
                    >
                      <Trash2 size={14} />
                      Remove
                    </button>
                  )
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
