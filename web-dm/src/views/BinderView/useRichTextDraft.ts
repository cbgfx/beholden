import { useUiMessages } from "@beholden/shared/i18n/useUiTranslation";
import { useEffect, useRef, useState } from "react";

/** Keep an inline draft independent of background refreshes and pending saves. */
export function useRichTextDraft(value: string | null, onSave: (value: string | null) => Promise<void>, storageKey?: string) {
  const translateMessage = useUiMessages("dmUi");
  const readDraft = () => { try { return storageKey ? sessionStorage.getItem(storageKey) : null; } catch { return null; } };
  const restored = useRef(readDraft());
  const [editing, setEditing] = useState(restored.current !== null);
  const [saved, setSaved] = useState(false);
  const [draft, updateDraft] = useState(restored.current ?? value ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const currentDraft = useRef(draft);
  const pending = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  function setDraft(next: string) {
    currentDraft.current = next;
    updateDraft(next);
    setSaved(false);
    try { if (storageKey) sessionStorage.setItem(storageKey, next); } catch { /* Keep editing if storage is unavailable. */ }
  }
  useEffect(() => {
    if (!editing) {
      currentDraft.current = value ?? "";
      updateDraft(value ?? "");
    }
  }, [value, editing]);
  function startEditing() {
    setDraft(readDraft() ?? value ?? "");
    setError(null);
    setEditing(true);
  }
  function cancel() {
    if (pending.current) return;
    setDraft(value ?? "");
    try { if (storageKey) sessionStorage.removeItem(storageKey); } catch { /* optional storage */ }
    setError(null);
    setEditing(false);
  }
  async function save() {
    if (pending.current || !active.current) return;
    pending.current = true;
    const submitted = currentDraft.current;
    setSaving(true);
    setError(null);
    try {
      await onSave(submitted.trim() || null);
      if (active.current && currentDraft.current === submitted) {
        try { if (storageKey) sessionStorage.removeItem(storageKey); } catch { /* optional storage */ }
        setSaved(true); setEditing(false);
      }
    } catch (cause) {
      if (active.current) setError(cause instanceof Error ? cause.message : translateMessage("Unable to save. Please try again."));
    } finally {
      pending.current = false;
      if (active.current) setSaving(false);
    }
  }
  return { editing, draft, saving, saved, error, setDraft, startEditing, cancel, save };
}
