import type { AccountProfile, Project, Task, WorkspaceAgent } from '../../../shared/types/workspace.ts';
import type { RuntimeStatus } from '../../../shared/types/commands.ts';

export type GuidanceRuntime = Pick<RuntimeStatus, 'providers' | 'activeRuns' | 'activeChecks' | 'activeRoomTurns' | 'maxConcurrency'>;

export type SetupAction = 'project' | 'accounts' | 'agents' | 'goal';
export type SetupStep = { id: string; title: string; detail: string; complete: boolean; action: SetupAction };
export type TaskSignal = { title: string; detail: string; tone: 'neutral' | 'warning' | 'danger' | 'success' };

// Advisory presentation only. Dispatch and acceptance remain server-authorized.
export function projectSetup(project: Project, accounts: AccountProfile[], agents: WorkspaceAgent[], runtime: GuidanceRuntime, tasks: Task[]): SetupStep[] {
  const usableAccounts = accounts.filter(account => account.authState === 'user-confirmed' && account.quotaStatus !== 'limited' && runtime.providers[account.provider]?.available && runtime.providers[account.provider]?.execSupported);
  const active = agents.filter(agent => agent.active && usableAccounts.some(account => account.id === agent.accountId));
  const repositories = project.repositories;
  const steps: SetupStep[] = [
    { id: 'repositories', title: repositories.length ? 'Link project folders' : 'Documents and deliverables', detail: repositories.length ? 'Connect each project repository to a local folder.' : 'Create documents and other deliverables in a local task workspace.', complete: repositories.every(repo => Boolean(repo.path?.trim())), action: 'project' },
    { id: 'accounts', title: 'Connect a provider', detail: 'Confirm account identity and make its provider available. Rate limits remain visible in Accounts.', complete: usableAccounts.length > 0, action: 'accounts' },
    { id: 'agents', title: 'Prepare your agents', detail: 'Activate an agent hosted by an available, confirmed account.', complete: active.length > 0, action: 'agents' },
  ];
  if (project.workflowMode === 'Automatic') {
    const developers = active.filter(agent => agent.role === 'developer' || agent.role === 'custom');
    steps.push(
      { id: 'roles', title: 'Prepare your automatic team', detail: 'Choose a coordinator, a contributor, and a separate reviewer. Agents sharing an account take turns.', complete: active.some(agent => agent.role === 'orchestrator') && developers.some(developer => active.some(agent => agent.role === 'reviewer' && agent.id !== developer.id)), action: 'agents' },
      { id: 'checks', title: 'Choose completion checks', detail: repositories.length ? 'Set a check command for each repository. Git cleanliness is checked again during execution.' : 'Deliverable files are checked before and after independent review.', complete: repositories.every(repo => Boolean(repo.checkCommand?.trim())), action: 'project' },
    );
  }
  steps.push({ id: 'goal', title: 'Plan your first task', detail: 'Describe the outcome and what a finished result should include. Review the proposed work.', complete: tasks.some(task => task.project === project.id), action: 'goal' });
  return steps;
}

export function taskSignal(task: Task, tasks: Task[], runtime: GuidanceRuntime, accounts: AccountProfile[]): TaskSignal {
  if (task.blocked) return { title: 'Blocked', detail: task.blocked, tone: 'warning' };
  if (task.automation?.phase === 'blocked' || task.automation?.phase === 'interrupted') return { title: task.automation.phase === 'blocked' ? 'Blocked' : 'Interrupted', detail: task.automation.summary || 'Review the task conversation before continuing.', tone: 'warning' };
  if (runtime.activeChecks.some(check => check.taskId === task.id)) return { title: 'Verifying', detail: 'A recorded check is running. Its result is still pending.', tone: 'neutral' };
  const run = runtime.activeRuns.find(run => run.taskId === task.id);
  if (run?.state === 'unknown') return { title: 'Outcome unknown', detail: 'The result could not be confirmed. Check the conversation before trying again.', tone: 'warning' };
  if (run?.state === 'dispatching') return { title: 'Starting agent', detail: 'Provider dispatch is in progress. Execution has not been confirmed yet.', tone: 'neutral' };
  if (run) return { title: task.automation?.phase === 'reviewing' ? 'Reviewing' : 'Agent running', detail: 'Open the conversation to follow progress or send an instruction.', tone: 'neutral' };
  if (task.status === 'Done' && task.kind === 'artifact') return { title: 'Deliverable accepted', detail: 'The reviewed files are available for export in Deliverables.', tone: 'success' };
  if (task.status === 'Done') return { title: task.automation?.integratedCommit ? 'Integrated locally' : 'Done', detail: task.automation?.integratedCommit ? 'Reviewed changes were integrated locally. This does not indicate a remote push.' : 'Accepted in the Board workflow. Inspect Changes for recorded verification.', tone: 'success' };
  const dependencies = task.dependencies.filter(id => tasks.find(other => other.id === id)?.status !== 'Done');
  if (dependencies.length) return { title: 'Waiting for dependencies', detail: `Complete ${dependencies.join(', ')} before implementation can continue.`, tone: 'warning' };
  const lastInstruction = [...task.messages].reverse().find(message => message.delivery);
  if (lastInstruction && ['failed', 'rate-limited', 'unknown', 'cancelled'].includes(lastInstruction.delivery!)) return { title: lastInstruction.delivery === 'rate-limited' ? 'Rate limited' : lastInstruction.delivery === 'unknown' ? 'Outcome unknown' : lastInstruction.delivery === 'cancelled' ? 'Cancelled' : 'Instruction failed', detail: 'Inspect the latest conversation message and resolve the reported issue before retrying.', tone: lastInstruction.delivery === 'failed' ? 'danger' : 'warning' };
  const account = accounts.find(item => item.id === task.account);
  if (!account) return { title: 'Assign an account', detail: 'Choose an agent and its AI account in Overview before starting work.', tone: 'warning' };
  if (account.authState !== 'user-confirmed') return { title: 'Confirm account identity', detail: 'Complete provider login and identity confirmation in Accounts.', tone: 'warning' };
  if (account.quotaStatus === 'limited') return { title: 'Account rate limited', detail: account.quotaNote || 'Wait for the provider limit to reset or explicitly hand off this task.', tone: 'warning' };
  if (!runtime.providers[account.provider]?.available || !runtime.providers[account.provider]?.execSupported) return { title: 'Provider unavailable', detail: 'Inspect provider setup in Accounts before execution.', tone: 'warning' };
  if (task.status === 'Review') return { title: task.automation?.phase === 'approved' ? 'Review approved; completion pending' : 'Awaiting review', detail: task.automation ? task.kind === 'artifact' ? 'Independent review and fresh file verification must finish before Done.' : 'Independent review, fresh checks, and local integration must finish before Done.' : 'Inspect the work and recorded checks before accepting it.', tone: 'neutral' };
  if (lastInstruction?.delivery === 'queued' || lastInstruction?.delivery === 'dispatching') {
    const busy = runtime.activeRuns.some(run => run.accountId === account.id) || runtime.activeRoomTurns.some(turn => turn.accountId === account.id && turn.state === 'running');
    const count = runtime.activeRuns.length + runtime.activeRoomTurns.filter(turn => turn.state === 'running').length;
    return { title: busy ? 'Waiting for this account' : count >= runtime.maxConcurrency ? 'Waiting for capacity' : 'Instruction queued', detail: 'This task starts when its account is free, earlier tasks are complete, and a work slot is available.', tone: 'neutral' };
  }
  if (task.status === 'In progress') return { title: 'No active run', detail: 'The task is In progress, but no provider run is currently reported. Inspect its conversation before continuing.', tone: 'warning' };
  return { title: task.status === 'Backlog' ? 'Planned' : 'Awaiting dispatch', detail: 'Review the brief and acceptance criteria. Execution is controlled by the selected workflow.', tone: 'neutral' };
}
