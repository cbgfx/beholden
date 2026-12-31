import React from "react";

/**
 * Runs one save at a time. Pressing Enter twice in a drawer used to create two campaigns.
 *
 * The lock is a ref because the second press can come before `saving` has reached the button.
 */
export function useSaveOnce() {
  const running = React.useRef(false);
  const [saving, setSaving] = React.useState(false);
  const once = React.useCallback(async (save: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setSaving(true);
    try { await save(); }
    finally { running.current = false; setSaving(false); }
  }, []);
  return { saving, once };
}
