import { lstatSync, readFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { DeckError } from '../core/errors.ts';

export const ACTION_FILE = '.agentdeck-action.json';
export type AgentTaskSpec = { kind?: 'coding' | 'artifact'; initiativeId?: string; key: string; title: string; agent: string; repo: string; description: string; acceptance: string[]; dependsOn: string[] };
export type AgentDecision = { action: 'review' | 'approve' | 'revise'; generation: number; summary: string };
const fail = (message: string): never => { throw new DeckError('INVALID_COMMAND', message); };
const obj = (v: unknown): Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : fail('Agent directive must be an object.');
const str = (v: unknown, max: number): string => typeof v === 'string' && v.trim().length > 0 && v.length <= max ? v.trim() : fail('Invalid agent directive text.');
export function readAgentEnvelope(text: string): Record<string, unknown> | null {
  const matches = [...text.matchAll(/```agentdeck\s*\n([\s\S]*?)```/g)];
  if (matches.length === 0) return null;
  if (matches.length !== 1) return fail('Return exactly one AgentDeck directive.');
  try { return obj(JSON.parse(matches[0][1])); } catch { return fail('Invalid AgentDeck JSON directive.'); }
}
export function parseAgentPlan(text: string): AgentTaskSpec[] | null {
  const envelope = readAgentEnvelope(text);
  if (!envelope) return null;
  if (envelope.businessChanges !== undefined && envelope.tasks === undefined) return null;
  if (!Array.isArray(envelope.tasks) || envelope.tasks.length < 1 || envelope.tasks.length > 12) return fail('PM plans require 1–12 tasks.');
  const tasks = envelope.tasks.map(value => {
    const t = obj(value);
    if (t.kind !== undefined && t.kind !== 'coding' && t.kind !== 'artifact') return fail('Unknown task kind.');
    const key = str(t.key, 40);
    if (!/^[a-zA-Z0-9_-]+$/.test(key)) return fail('Invalid plan task key.');
    if (!Array.isArray(t.acceptance) || !t.acceptance.length || t.acceptance.length > 12) return fail('Each PM task needs acceptance criteria.');
    const dependsOn = t.dependsOn ?? [];
    if (!Array.isArray(dependsOn)) return fail('Invalid plan dependencies.');
    return { ...(t.kind ? { kind: t.kind as 'coding' | 'artifact' } : {}), ...(t.initiativeId!==undefined?{initiativeId:str(t.initiativeId,120)}:{}), key, title: str(t.title, 160), agent: str(t.agent, 25).replace(/^@/, '').toLowerCase(), repo: t.kind === 'artifact' && t.repo === undefined ? 'artifacts' : str(t.repo, 80), description: str(t.description, 8000), acceptance: t.acceptance.map(x => str(x, 1000)), dependsOn: dependsOn.map(x => str(x, 40)) };
  });
  const byKey = new Map(tasks.map(t => [t.key, t]));
  if (byKey.size !== tasks.length) return fail('PM task keys must be unique.');
  const done = new Set<string>(), active = new Set<string>();
  function visit(key: string) {
    if (active.has(key)) return fail('PM task dependencies contain a cycle.');
    if (done.has(key)) return;
    const task = byKey.get(key);
    if (!task) return fail('PM task dependency does not exist.');
    active.add(key); for (const dep of task.dependsOn) visit(dep); active.delete(key); done.add(key);
  }
  for (const key of byKey.keys()) visit(key);
  return tasks;
}
export function clearAgentAction(cwd: string) {
  try { unlinkSync(join(cwd, ACTION_FILE)); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
}
export function readAgentDecision(cwd: string, text: string): AgentDecision | null {
  let value: Record<string, unknown> | null = null;
  try {
    const path = join(cwd, ACTION_FILE), stat = lstatSync(path);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 16384) return fail('Unsafe agent action file.');
    value = obj(JSON.parse(readFileSync(path, 'utf8')));
    unlinkSync(path);
  } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
  value ??= readAgentEnvelope(text);
  if (!value) return null;
  if (!['review', 'approve', 'revise'].includes(String(value.action)) || !Number.isSafeInteger(value.generation)) return fail('Invalid agent review decision.');
  return { action: value.action as AgentDecision['action'], generation: value.generation as number, summary: str(value.summary, 4000) };
}

export type AgentTaskUpdate = { taskId: string; instruction: string; agent?: string; priority?: 'High' | 'Medium' | 'Low' };
export function parseAgentUpdates(text: string): AgentTaskUpdate[] | null {
  const envelope = readAgentEnvelope(text);
  if (!envelope || envelope.updates === undefined) return null;
  if (!Array.isArray(envelope.updates) || envelope.updates.length < 1 || envelope.updates.length > 12 || envelope.tasks !== undefined) return fail('PM updates require 1–12 existing task instructions, without a new plan.');
  return envelope.updates.map(value => {
    const t = obj(value);
    if (t.priority !== undefined && !['High', 'Medium', 'Low'].includes(String(t.priority))) return fail('Invalid task priority.');
    return { taskId: str(t.taskId, 80), instruction: str(t.instruction, 8000), ...(t.agent !== undefined ? { agent: str(t.agent, 25).replace(/^@/, '').toLowerCase() } : {}), ...(t.priority ? { priority: t.priority as AgentTaskUpdate['priority'] } : {}) };
  });
}
