import React from "react";
import { useDebouncedTaskQueue } from "./useDebouncedTaskQueue";

/** `useDebouncedTaskQueue` for a single reload. It always runs the latest `run`. */
export function useDebouncedSingleflight(run: () => Promise<void> | void) {
  const enqueue = useDebouncedTaskQueue();
  const runRef = React.useRef(run);
  React.useEffect(() => { runRef.current = run; }, [run]);
  return React.useCallback((delayMs = 150) => enqueue("run", () => runRef.current(), delayMs), [enqueue]);
}
