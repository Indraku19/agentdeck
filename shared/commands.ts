import type { AccountId, Status, Task } from './workspace.ts';
export type DraftTask = { title: string; repo: string; account: AccountId; depends: boolean };
export type TaskPatch = Partial<Pick<Task, 'description' | 'acceptance' | 'priority' | 'account'>>;
export type ProjectRepoInput = { name: string; path: string | null };

export type WorkspaceCommand =
  | { type: 'project.create'; id?: string; name: string; description: string; color?: 'mint' | 'blue' | 'purple'; repositories: ProjectRepoInput[] }
  | { type: 'project.update'; projectId: string; name?: string; description?: string; repositories?: ProjectRepoInput[] }
  | { type: 'project.delete'; projectId: string }
  | { type: 'task.create'; project: string; title: string; repo: string; account: AccountId | null }
  | { type: 'task.update'; taskId: string; patch: TaskPatch }
  | { type: 'task.move'; taskId: string; status: Status }
  | { type: 'task.blocker'; taskId: string; blocked: boolean }
  | { type: 'task.worktree.create'; taskId: string }
  | { type: 'task.worktree.remove'; taskId: string; force?: boolean }
  | { type: 'instruction.cancel'; instructionId: string }
  | { type: 'instruction.queue'; taskId: string; text: string }
  | { type: 'handoff.approve'; taskId: string; account: AccountId; text: string }
  | { type: 'context.publish'; project: string }
  | { type: 'plan.approve'; project: string; goal: string; mode: 'Plan & approve' | 'Manual workflow' | 'Automatic'; drafts: DraftTask[] }
  | { type: 'preferences.update'; compact?: boolean; notifications?: boolean }
  | { type: 'workspace.reset' };

export type IndexedRepoSummary = {
  repo: string;
  repoPath: string;
  branch: string;
  headSha: string | null;
  files: string[];
  excerpts: { path: string; content: string }[];
  skippedSensitiveCount: number;
  truncated: boolean;
};

export type ProjectIndexReport = {
  projectId: string;
  sourceStatus: 'indexed-repository' | 'sample-fixture';
  repositories: IndexedRepoSummary[];
  indexedAt: string;
};

export type FileChange = {
  path: string;
  status: 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked';
  staged: boolean;
  additions: number;
  deletions: number;
  excluded?: boolean;
};

export type TaskChanges = {
  taskId: string;
  mode: 'git-worktree' | 'sample-fixture';
  merged: false;
  branch: string;
  worktreePath: string | null;
  repoPath: string | null;
  commitsAhead: number;
  dirty: boolean;
  files: FileChange[];
  diffPreview: string;
  truncated: boolean;
  inspectedAt: string;
};

export type ContextPacket = {
  id: string; project: string; taskId: string; revision: number;
  sourceStatus: 'indexed-repository' | 'sample-fixture';
  brief: string; rules: string[]; repositories: string[];
  indexedSources?: IndexedRepoSummary[];
  task: { title: string; description: string; acceptance: string[]; repo: string };
  dependencies: { id: string; title: string; status: Status }[];
  exclusions: string[]; createdAt: string;
};

export type Dispatch = { id: string; taskId: string; account: AccountId; contextId: string; state: 'queued' | 'cancelled'; reason: 'runtime-unavailable'; createdAt: string };
export type WorkspaceEnvelope = {
  schemaVersion: 1; version: number; state: import('./workspace.ts').State;
  runtime: { connected: false; reason: 'Antigravity runtime is not connected. Instructions are queued, never simulated.' };
};
