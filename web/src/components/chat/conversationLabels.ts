import { providerDisplayName } from "../../../../shared/index.ts";
import type {
  AccountProfile,
  Message,
  Task,
  WorkspaceAgent,
} from "../../../../shared/index.ts";

export function formatAgentHandle(
  agentId: string | null | undefined,
  agentsList: WorkspaceAgent[],
): string | null {
  if (!agentId) return null;
  const agent = agentsList.find((a) => a.id === agentId);
  return agent ? `@${agent.handle}` : `@${agentId}`;
}

export function formatAccountLabel(
  accountId: string | null | undefined,
  accountsList: AccountProfile[],
): string | null {
  if (!accountId) return null;
  const account = accountsList.find((a) => a.id === accountId);
  return account
    ? `${providerDisplayName(account.provider)} · ${account.name}`
    : `Removed account (${accountId})`;
}

export function resolveMessageTargetLabel(
  message: Message,
  task: Task,
  accountsList: AccountProfile[],
  agentsList: WorkspaceAgent[],
): string | null {
  if (message.targetAgentId) {
    return formatAgentHandle(message.targetAgentId, agentsList);
  }

  // Fallback for legacy SQLite messages persisted before targetAgentId existed.
  if (message.text.startsWith("Execute task ") && task.automation?.developerAgentId) {
    const devAgent = agentsList.find((a) => a.id === task.automation?.developerAgentId);
    if (devAgent && (!message.account || devAgent.accountId === message.account)) {
      return `@${devAgent.handle}`;
    }
  }

  if (message.role === "system" && message.delivery === "context-approved") {
    const match = message.text.match(/Handoff context approved for @([a-z0-9][a-z0-9_-]*)/i);
    if (match) {
      return `@${match[1]}`;
    }
  }

  if (message.role !== "system" || message.authorAgentId || message.delivery === "context-approved") {
    if (task.agentId) {
      const taskAgent = agentsList.find((a) => a.id === task.agentId);
      if (taskAgent && (!message.account || taskAgent.accountId === message.account)) {
        return `@${taskAgent.handle}`;
      }
    }
  }

  return formatAccountLabel(message.account, accountsList);
}

export function resolveMessageHeading(
  message: Message,
  task: Task,
  accountsList: AccountProfile[],
  agentsList: WorkspaceAgent[],
): string {
  const accountLabel = formatAccountLabel(message.account, accountsList);

  if (message.role === "agent") {
    return (
      formatAgentHandle(message.authorAgentId, agentsList) ??
      accountLabel ??
      "Unassigned agent"
    );
  }

  const targetLabel = resolveMessageTargetLabel(message, task, accountsList, agentsList);

  if (message.role === "user") {
    return targetLabel ? `You → ${targetLabel}` : "You";
  }

  const senderLabel =
    formatAgentHandle(message.authorAgentId, agentsList) ??
    (message.delivery === "context-approved" ? "Handoff checkpoint" : "Runtime event");

  return targetLabel ? `${senderLabel} → ${targetLabel}` : senderLabel;
}
