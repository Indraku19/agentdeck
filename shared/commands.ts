import type { AccountId, Status, Task } from './workspace.ts';
export type DraftTask = { title: string; repo: string; account: AccountId; depends: boolean };
export type TaskPatch = Partial<Pick<Task, 'description' | 'acceptance' | 'priority' | 'account'>>;
export type WorkspaceCommand =
  | { type: 'task.create'; project: string; title: string; repo: string; account: AccountId | null }
  | { type: 'task.update'; taskId: string; patch: TaskPatch }
  | { type: 'task.move'; taskId: string; status: Status }
  | { type: 'task.blocker'; taskId: string; blocked: boolean }
  | { type: 'instruction.cancel'; instructionId: string }
  | { type: 'instruction.queue'; taskId: string; text: string }
  | { type: 'handoff.approve'; taskId: string; account: AccountId; text: string }
  | { type: 'context.publish'; project: string }
  | { type: 'plan.approve'; project: string; goal: string; mode: 'Plan & approve' | 'Manual workflow' | 'Automatic'; drafts: DraftTask[] }
  | { type: 'preferences.update'; compact?: boolean; notifications?: boolean }
  | { type: 'workspace.reset' };
export type ContextPacket = {
  id: string; project: string; taskId: string; revision: number;
  sourceStatus: 'sample-fixture';
  brief: string; rules: string[]; repositories: string[];
  task: { title: string; description: string; acceptance: string[]; repo: string };
  dependencies: { id: string; title: string; status: Status }[];
  exclusions: string[]; createdAt: string;
};
export type Dispatch = { id: string; taskId: string; account: AccountId; contextId: string; state: 'queued' | 'cancelled'; reason: 'runtime-unavailable'; createdAt: string };
export type WorkspaceEnvelope = {
  schemaVersion: 1; version: number; state: import('./workspace.ts').State;
  runtime: { connected: false; reason: 'Antigravity runtime is not connected. Instructions are queued, never simulated.' };
};
