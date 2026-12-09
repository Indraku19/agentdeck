import type { AccountProfile, WorkspaceAgent } from "../../model";
import type { ActiveRoomTurnSummary } from "../../../../shared/types/commands.ts";

const roleLabels = { orchestrator: "Coordinator", developer: "Contributor", reviewer: "Reviewer", custom: "Custom contributor" };
const roleOrder = { orchestrator: 0, developer: 1, custom: 2, reviewer: 3 };

export function TeamRoster({ accounts, agents, turns, onInsertMention, onManageAgents }: {
  accounts: AccountProfile[];
  agents: WorkspaceAgent[];
  turns: ActiveRoomTurnSummary[];
  onInsertMention: (handle: string) => void;
  onManageAgents: () => void;
}) {
  const ordered = [...agents].sort((a, b) => Number(b.active) - Number(a.active) || roleOrder[a.role] - roleOrder[b.role]);
  return (
    <aside className="room-roster" aria-label="Agent roster">
      <div className="room-roster-head">
        <strong>Roster <span className="muted">{agents.length}</span></strong>
        <button type="button" className="link-button" onClick={onManageAgents}>Manage</button>
      </div>
      <div className="room-agent-list">
        {ordered.map(agent => {
          const account = accounts.find(a => a.id === agent.accountId);
          const turn = turns.find(t => t.agentId === agent.id);
          const status = !agent.active ? "Paused" : !account ? "Account missing" : account.quotaStatus === "limited" ? "429 Limited" : account.authState !== "user-confirmed" ? "Unverified" : turn?.state ?? "Verified";
          const tone = status === "429 Limited" || status === "Account missing" ? "danger" : status === "Unverified" || status === "Paused" ? "neutral" : "mint";
          return (
            <button key={agent.id} type="button" className={`room-agent-item ${agent.active ? "" : "is-paused"}`}
              onClick={() => onInsertMention(agent.handle)} title={`Mention @${agent.handle} · ${agent.specialty}`}>
              <div className="room-agent-identity">
                <span className={`avatar small ${agent.color}`} aria-hidden="true">{agent.name.trim()[0]?.toUpperCase() || "A"}</span>
                <strong className="room-agent-name">{agent.name}</strong>
                <span className="room-agent-account" title={account?.name ?? agent.accountId}>{account?.name ?? "Account missing"}</span>
              </div>
              <div className="room-agent-top">
                <span className="agent-handle-tag">@{agent.handle}</span>
                <span className={`badge ${agent.role === "orchestrator" ? "mint" : "neutral"}`}>{roleLabels[agent.role]}</span>
                <span className={`room-agent-status ${tone}`}>{status}</span>
              </div>
              {agent.specialty && <span className="room-agent-specialty">{agent.specialty}</span>}
              <span className="room-agent-model">{agent.model || "Provider default model"}</span>
            </button>
          );
        })}
        {agents.length === 0 && <p className="muted room-roster-empty">No agents yet. Add a PM, developers and a reviewer in Manage.</p>}
      </div>
    </aside>
  );
}
