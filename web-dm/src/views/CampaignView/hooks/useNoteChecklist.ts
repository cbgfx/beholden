import React from "react";
import { setChecklistLineChecked } from "@beholden/shared/ui/checklistMarkdown";
import type { Note } from "@/domain/types/domain";
import { api, jsonInit } from "@/services/api";
import { fetchNoteById } from "@/services/collectionApi";
import type { Action } from "@/store/actions";

/**
 * Ticks checklist items straight from the note list, without opening the editor.
 *
 * A tick saves the whole note text, so quick ticks must build on each other. Each one starts from
 * the text the previous one produced, not from what the server last sent, and a note's saves go out
 * one at a time so an older one can never land last. Each save also says which text it was made to,
 * so the server refuses it when somebody else has changed the note in the meantime.
 */
export function useNoteChecklist(notes: Note[], dispatch: React.Dispatch<Action>) {
  const pending = React.useRef(new Map<string, { text: string; stored: { text: string }; saved: Promise<unknown> }>());

  return async (noteId: string, line: number, checked: boolean): Promise<void> => {
    const note = notes.find((entry) => entry.id === noteId);
    if (!note) return;
    const show = (next: Note) =>
      dispatch({ type: next.scope === "adventure" ? "upsertAdventureNote" : "upsertCampaignNote", note: next });

    const previous = pending.current.get(noteId);
    const before = previous?.text ?? note.text ?? "";
    const text = setChecklistLineChecked(before, line, checked);
    if (text === before) return;
    show({ ...note, text });

    // What the server has, shared by the ticks still waiting: each save that works moves it on.
    const stored = previous?.stored ?? { text: before };
    const save = async () => {
      await api(`/api/notes/${noteId}`, jsonInit("PUT", { text, previousText: stored.text }));
      stored.text = text;
    };
    const entry = { text, stored, saved: previous ? previous.saved.then(save, save) : save() };
    pending.current.set(noteId, entry);
    const isLatest = () => pending.current.get(noteId) === entry;
    try {
      await entry.saved;
      if (isLatest()) pending.current.delete(noteId);
    } catch (cause) {
      // A later tick still waiting carries this change too, so only the last failure undoes anything.
      if (!isLatest()) return;
      pending.current.delete(noteId);
      // Show what is really stored; if that cannot be read either, go back to the last known text.
      show(await fetchNoteById(noteId).catch(() => note));
      throw cause;
    }
  };
}
