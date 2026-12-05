import { DEFAULT_MAX_CONCURRENCY } from "./concurrency.ts";
import type { Status, Task } from "../types/workspace.ts";

export function transitionError(
  task: Task,
  to: Status,
  all: Task[],
  maxConcurrency = DEFAULT_MAX_CONCURRENCY,
): string | null {
  if (task.status === to) return null;
  const allowed: Record<Status, Status[]> = {
    Backlog: ["Ready"],
    Ready: ["Backlog", "In progress"],
    "In progress": ["Ready", "Review"],
    Review: ["Ready", "Done"],
    Done: ["Backlog"],
  };
  if (!allowed[task.status].includes(to))
    return "Follow the task lifecycle: Backlog → Ready → In progress → Review → Done.";
  if (task.status === "In progress" && to !== "Ready" && to !== "Review")
    return "Pause or prepare this task for review before moving it.";
  if (
    to === "Done" &&
    (task.status !== "Review" || task.checks === 0 || task.blocked)
  )
    return "A task needs review and recorded checks before it can be accepted.";
  if (to === "Ready" || to === "In progress") {
    if (
      task.dependencies.some(
        (id) => all.find((t) => t.id === id)?.status !== "Done",
      )
    )
      return "Complete the dependencies before starting this task.";
  }
  if (to === "In progress") {
    if (!task.account) return "Assign an account before starting this task.";
    if (task.blocked) return "Resolve the blocker or review a handoff first.";
    if (all.filter((t) => t.status === "In progress").length >= maxConcurrency)
      return `All ${maxConcurrency} agent slots are busy. Pause a task to free a slot.`;
    if (
      all.some(
        (t) =>
          t.id !== task.id &&
          t.status === "In progress" &&
          t.account === task.account,
      )
    )
      return "This account already has an active turn.";
  }
  return null;
}

export function hasDependencyCycle(
  tasks: Task[],
  taskId: string,
  nextDeps: string[],
): boolean {
  if (nextDeps.includes(taskId)) return true;
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const visited = new Set<string>();
  const stack = [...nextDeps];
  while (stack.length > 0) {
    const currentId = stack.pop()!;
    if (currentId === taskId) return true;
    if (visited.has(currentId)) continue;
    visited.add(currentId);
    const depTask = byId.get(currentId);
    if (depTask) {
      for (const upstream of depTask.dependencies) {
        if (!visited.has(upstream)) stack.push(upstream);
      }
    }
  }
  return false;
}
