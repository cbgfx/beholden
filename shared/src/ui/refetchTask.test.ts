import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createRefetchTask, REFETCH_RETRY_DELAYS_MS } from "./refetchTask";
import { hasRefetchFailures, retryFailedRefetches } from "./refetchFailures";

const allRetries = REFETCH_RETRY_DELAYS_MS.reduce((sum, delay) => sum + delay, 0);
const failure = (status?: number) => Object.assign(new Error("failed"), status === undefined ? {} : { status });
let task: ReturnType<typeof createRefetchTask>;
beforeEach(() => { vi.useFakeTimers(); task = createRefetchTask(); });
afterEach(() => { task.dispose(); vi.useRealTimers(); });

it("retries a failed reload by itself, without a message, and stops once it works", async () => {
  const run = vi.fn().mockRejectedValueOnce(failure()).mockRejectedValueOnce(failure(503)).mockResolvedValue(undefined);
  task.enqueue(run, 0);
  await vi.advanceTimersByTimeAsync(allRetries);
  expect(run).toHaveBeenCalledTimes(3);
  expect(hasRefetchFailures()).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});

it("tells the user when the retries run out, and Try again reloads and clears the message", async () => {
  const run = vi.fn().mockRejectedValue(failure(500));
  task.enqueue(run, 0);
  await vi.advanceTimersByTimeAsync(allRetries - 1);
  expect(hasRefetchFailures()).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(run).toHaveBeenCalledTimes(1 + REFETCH_RETRY_DELAYS_MS.length);
  expect(hasRefetchFailures()).toBe(true);
  run.mockResolvedValue(undefined);
  retryFailedRefetches();
  await vi.advanceTimersByTimeAsync(0);
  expect(hasRefetchFailures()).toBe(false);
});

it("takes signed out, not allowed and gone as answers rather than failures", async () => {
  for (const status of [401, 403, 404]) {
    const run = vi.fn().mockRejectedValue(failure(status));
    task.enqueue(run, 0);
    await vi.advanceTimersByTimeAsync(allRetries);
    expect(run).toHaveBeenCalledTimes(1);
  }
  expect(hasRefetchFailures()).toBe(false);
});

it("reports a refusal at once, since asking again would get the same answer", async () => {
  const run = vi.fn().mockRejectedValue(failure(409));
  task.enqueue(run, 0);
  await vi.advanceTimersByTimeAsync(0);
  expect(run).toHaveBeenCalledTimes(1);
  expect(hasRefetchFailures()).toBe(true);
});

it("drops the message and the retries when whatever wanted the data is gone", async () => {
  task.enqueue(() => Promise.reject(failure(409)), 0);
  await vi.advanceTimersByTimeAsync(0);
  task.dispose();
  expect(hasRefetchFailures()).toBe(false);

  const other = createRefetchTask();
  other.enqueue(() => Promise.reject(failure()), 0);
  await vi.advanceTimersByTimeAsync(0);
  expect(vi.getTimerCount()).toBe(1);
  other.dispose();
  expect(vi.getTimerCount()).toBe(0);
});
