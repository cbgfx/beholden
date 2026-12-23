/**
 * The live-update reloads that gave up, so the app can say that what's on screen may be out of date.
 * Each entry is the function that tries that reload again.
 */
type Retry = () => void;

const failures = new Set<Retry>();
const listeners = new Set<() => void>();
const changed = () => { for (const listener of [...listeners]) listener(); };

export function reportRefetchFailure(retry: Retry): void {
  if (failures.has(retry)) return;
  failures.add(retry);
  changed();
}

/** The reload worked after all, or whatever wanted it is gone. */
export function clearRefetchFailure(retry: Retry): void {
  if (failures.delete(retry)) changed();
}

/** Tries every failed reload again. Each one clears itself when it works. */
export function retryFailedRefetches(): void {
  for (const retry of [...failures]) retry();
}

export const hasRefetchFailures = () => failures.size > 0;

export function subscribeRefetchFailures(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
