import { SAVE_FEEDBACK_EVENT, type SaveFeedback } from "@beholden/shared/api/browserClient";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, jsonInit } from "@/services/api";
import { useWs } from "@/services/ws";
import { useDebouncedSingleflight } from "@beholden/shared/ui/useDebouncedSingleflight";
type UndoState = { canUndo: boolean; version?: string; label?: string };
export function useCombatUndo(encounterId: string | undefined, onRestore: () => Promise<void>) {
  const [entry, setEntry] = useState<UndoState>({ canUndo: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scope = useRef(encounterId); scope.current = encounterId;
  const refresh = useCallback(async () => {
    if (!encounterId) return;
    const next = await api<UndoState>(`/api/encounters/${encounterId}/undo`);
    if (scope.current === encounterId) setEntry(next);
  }, [encounterId]);
  const enqueueRefresh = useDebouncedSingleflight(refresh);
  useEffect(() => { setEntry({ canUndo: false }); setError(null); enqueueRefresh(0); }, [refresh, enqueueRefresh]);
  useEffect(() => {
    const onSave = (event: Event) => {
      const detail = (event as CustomEvent<SaveFeedback>).detail;
      if (detail.phase === "saved" && detail.path.startsWith(`/api/encounters/${encounterId}/`)) enqueueRefresh(0);
    };
    window.addEventListener(SAVE_FEEDBACK_EVENT, onSave);
    return () => window.removeEventListener(SAVE_FEEDBACK_EVENT, onSave);
  }, [encounterId, enqueueRefresh]);
  useWs((message) => {
    // Whatever happened while the connection was down was never announced here.
    if (message.type === "ws:reconnected") enqueueRefresh(0);
    if ((message.type === "encounter:combatantsDelta" || message.type === "encounter:combatStateChanged")
      && (message.payload as { encounterId?: string })?.encounterId === encounterId) enqueueRefresh(0);
  });
  const undo = useCallback(async () => {
    if (!encounterId || !entry.version || busy) return;
    setBusy(true); setError(null);
    try {
      await api(`/api/encounters/${encounterId}/undo`, jsonInit("POST", { version: entry.version }));
      await onRestore();
      await refresh();
      return true;
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to undo."); await refresh().catch(() => {}); return false; }
    finally { setBusy(false); }
  }, [encounterId, entry.version, busy, onRestore, refresh]);
  return { ...entry, busy, error, undo, refresh };
}
