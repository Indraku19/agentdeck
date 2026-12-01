export type {
  AccountId,
  AccountProfile,
  Project,
  Status,
  Task,
  WorkflowMode,
  WorkspaceAgent,
} from "../../model";
export type {
  ActiveCheckSummary,
  ActiveRunSummary,
  CheckRun,
  ProjectIndexReport,
  RuntimeStatus,
  TaskChanges,
  WorkflowStepResult,
} from "../../../../shared/types/commands.ts";

export type Draft = {
  title: string;
  repo: string;
  account: string;
  depends: boolean;
};
