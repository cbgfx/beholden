import { useEffect, useRef, useState } from "react";
import { SAVE_FEEDBACK_EVENT, type SaveFeedback } from "@beholden/shared/api/browserClient";
export function useSaveFeedback() {
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const [message, setMessage] = useState("");
  const pending = useRef(new Set<number>());
  const failures = useRef(new Map<string, string>());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const receive = (event: Event) => {
      const detail = (event as CustomEvent<SaveFeedback>).detail;
      if (timer) clearTimeout(timer);
      if (detail.phase === "saving") { pending.current.add(detail.id); failures.current.delete(detail.path); }
      else {
        pending.current.delete(detail.id);
        if (detail.phase === "failed") failures.current.set(detail.path, detail.message ?? "Unable to save.");
        else failures.current.delete(detail.path);
      }
      setMessage([...failures.current.values()].join(" "));
      const next = pending.current.size ? "saving" : failures.current.size ? "failed" : "saved";
      setStatus(next);
      if (next === "saved") timer = setTimeout(() => setStatus("idle"), 2500);
    };
    window.addEventListener(SAVE_FEEDBACK_EVENT, receive);
    return () => { window.removeEventListener(SAVE_FEEDBACK_EVENT, receive); if (timer) clearTimeout(timer); };
  }, []);
  return { status, message };
}
