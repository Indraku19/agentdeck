import type { State } from '../types/workspace.ts';

export const DEFAULT_MAX_CONCURRENCY = 2;
export const MAX_CONFIGURABLE_CONCURRENCY = 16;

export function isMaxConcurrency(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_CONFIGURABLE_CONCURRENCY;
}

export function getMaxConcurrency(state: Pick<State, 'maxConcurrency'>): number {
  return state.maxConcurrency ?? DEFAULT_MAX_CONCURRENCY;
}
