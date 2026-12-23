import React from "react";
import { createRefetchTask, type RefetchTask } from "./refetchTask";

/**
 * Live-update reloads, one per key: `enqueue(key, run, delayMs)`. Repeats of a key are combined,
 * and failures are retried and then shown to the user, so `run` must let its errors through
 * (see createRefetchTask).
 */
export function useDebouncedTaskQueue() {
  // Null while unmounted, so late callers can't start anything.
  const tasksRef = React.useRef<Map<string, RefetchTask> | null>(null);

  React.useEffect(() => {
    const tasks = new Map<string, RefetchTask>();
    tasksRef.current = tasks;
    return () => {
      tasksRef.current = null;
      for (const task of tasks.values()) task.dispose();
    };
  }, []);

  return React.useCallback((key: string, run: () => Promise<void> | void, delayMs = 150) => {
    const tasks = tasksRef.current;
    if (!tasks) return;
    let task = tasks.get(key);
    if (!task) {
      task = createRefetchTask();
      tasks.set(key, task);
    }
    task.enqueue(run, delayMs);
  }, []);
}
