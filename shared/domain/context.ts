import type { Project, ProjectContext } from "../types/workspace.ts";

export const defaultWorkingRules: string[] = [
  "Work only in the assigned repository and worktree.",
  "Other agents’ changes are references until actually integrated.",
  "Model statements do not prove tests passed.",
  "Request approval for external actions; do not rotate accounts.",
];

export const defaultExclusions: string[] = [
  "Credential files",
  ".env files",
  "Raw conversations from other tasks",
  "Private notes",
  "Unmerged file contents from other worktrees",
];

export function resolveProjectContext(project: Project): ProjectContext {
  const commerceDefaultArch =
    project.id === "commerce" && project.isSample
      ? "The API owns checkout validation. Shared types live in shared-ui. Provider identities remain independent from project context."
      : "";
  return {
    brief: project.context?.brief ?? project.description,
    workingRules: project.context?.workingRules
      ? [...project.context.workingRules]
      : [...defaultWorkingRules],
    architectureDecisions:
      project.context?.architectureDecisions ?? commerceDefaultArch,
    exclusions: project.context?.exclusions
      ? [...project.context.exclusions]
      : [...defaultExclusions],
  };
}
