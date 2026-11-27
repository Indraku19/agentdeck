import { LockKeyhole, Plus, Settings2, Trash2 } from "lucide-react";
import type { AccountProfile, WorkspaceAgent } from "../../model";
import type { CommandResult } from "../../api/useWorkspace";
import type { WorkspaceCommand } from "../../../../shared/types/commands.ts";
import { Avatar, PageHeading } from "../../components/common/ui";

export function AgentsPage({
  accounts,
  agents,
  saving,
  onOpenAddAgent,
  onOpenEditAgent,
  onExecute,
  onToast,
}: {
  accounts: AccountProfile[];
  agents: WorkspaceAgent[];
  saving: boolean;
  onOpenAddAgent: () => void;
  onOpenEditAgent: (agent: WorkspaceAgent) => void;
  onExecute: (cmd: WorkspaceCommand) => Promise<CommandResult>;
  onToast: (message: string) => void;
}) {
  return (
    <div className="content-page">
      <div className="accounts-header-row">
        <PageHeading
          eyebrow="MULTI-AGENT ROSTER"
          title="Agents"
          description="Bind specialized agents (@pm, @backend, @frontend, @reviewer) to any Gemini Pro account."
        />
        <button
          className="button primary"
          disabled={saving}
          onClick={onOpenAddAgent}
        >
          <Plus size={14} />
          Add agent
        </button>
      </div>
      <div className="agent-roster-summary">
        {accounts.map((acc) => {
          const hosted = agents.filter((ag) => ag.accountId === acc.id);
          return (
            <div className="agent-account-pill" key={acc.id}>
              <Avatar account={acc.id} accountsList={accounts} small />
              <strong>{acc.name}</strong>
              <span className="muted">({acc.profileId})</span>
              <span className="badge neutral">
                {hosted.length} {hosted.length === 1 ? "agent" : "agents"}
              </span>
            </div>
          );
        })}
      </div>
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
                      ? "PM / Orchestrator"
                      : ag.role === "developer"
                        ? "Developer"
                        : ag.role === "reviewer"
                          ? "Reviewer"
                          : "Custom"}
                  </span>
                  <span className={`badge ${ag.active ? "mint" : "amber"}`}>
                    {ag.active ? "Active" : "Paused"}
                  </span>
                </div>
              </div>
              <h2>{ag.name}</h2>
              <p>
                <code className="agent-handle-tag">@{ag.handle}</code> ·{" "}
                {hostAcc ? `Gemini · ${hostAcc.name} (${hostAcc.profileId})` : ag.accountId}
              </p>
              <p className="muted mt-sm">
                {ag.specialty}
              </p>
              <div className="account-actions">
                <button
                  className="button"
                  disabled={saving}
                  onClick={() => onOpenEditAgent(ag)}
                >
                  <Settings2 size={14} />
                  Edit agent
                </button>
                {agents.length > 1 && (
                  <button
                    className="button subtle"
                    disabled={saving}
                    onClick={async () => {
                      const res = await onExecute({
                        type: "agent.delete",
                        agentId: ag.id,
                      });
                      if (res.ok) onToast(`Removed @${ag.handle}.`);
                    }}
                  >
                    <Trash2 size={14} />
                    Remove
                  </button>
                )}
              </div>
            </section>
          );
        })}
      </div>
      <div className="notice">
        <LockKeyhole size={17} />
        <p>
          Agents on the same Gemini Pro account share its concurrency queue sequentially, while agents on distinct accounts run in parallel (up to 2 global slots).
        </p>
      </div>
    </div>
  );
}
