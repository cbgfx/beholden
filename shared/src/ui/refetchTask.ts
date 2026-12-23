import { errorStatus } from "../api/errorStatus";
import { clearRefetchFailure, reportRefetchFailure } from "./refetchFailures";

type Run = () => Promise<void> | void;

/** Waits before each automatic retry. After the last one the failure is shown to the user. */
export const REFETCH_RETRY_DELAYS_MS = [1_000, 3_000, 10_000];

type FailureKind = "ignore" | "retry" | "report";

function failureKind(error: unknown): FailureKind {
  if ((error as { name?: string } | null)?.name === "AbortError") return "ignore";
  const status = errorStatus(error);
  // Signed out, no longer allowed, or deleted meanwhile. Those are answers, and each view handles
  // them; asking again would get the same one.
  if (status === 401 || status === 403 || status === 404) return "ignore";
  if (status === undefined || status >= 500 || status === 408 || status === 429) return "retry";
  return "report";
}

/**
 * One thing that is reloaded when a live update says it changed.
 *
 * - Requests close together become one reload, and only one runs at a time; one asked for during a
 *   reload runs right after it.
 * - A reload that fails (it threw, or its promise rejected) is retried a few times. If it still
 *   fails, the user is told and can try again. `run` must therefore not swallow its own errors.
 */
export function createRefetchTask() {
  let run: Run = () => {};
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inflight = false;
  let pending = false;
  let retries = 0;
  let disposed = false;

  const schedule = (delayMs: number) => {
    if (timer != null) clearTimeout(timer);
    timer = setTimeout(() => { timer = null; void execute(); }, delayMs);
  };
  const retryNow = () => schedule(0);

  async function execute(): Promise<void> {
    if (disposed) return;
    if (inflight) { pending = true; return; }
    inflight = true;
    try {
      await run();
      settled();
    } catch (error) {
      failed(error);
    } finally {
      inflight = false;
    }
    if (pending && !disposed) {
      pending = false;
      void execute();
    }
  }

  function settled() {
    retries = 0;
    clearRefetchFailure(retryNow);
  }

  function failed(error: unknown) {
    if (disposed) return;
    const kind = failureKind(error);
    if (kind === "ignore") { settled(); return; }
    // Another reload is already on its way; let that one decide.
    if (pending || timer != null) return;
    const delay = kind === "retry" ? REFETCH_RETRY_DELAYS_MS[retries] : undefined;
    if (delay === undefined) { reportRefetchFailure(retryNow); return; }
    retries += 1;
    schedule(delay);
  }

  return {
    /** Reload soon. The most recent `next` is the one that runs. */
    enqueue(next: Run, delayMs: number) {
      if (disposed) return;
      run = next;
      schedule(delayMs);
    },
    dispose() {
      disposed = true;
      pending = false;
      if (timer != null) clearTimeout(timer);
      timer = null;
      clearRefetchFailure(retryNow);
    },
  };
}

export type RefetchTask = ReturnType<typeof createRefetchTask>;
