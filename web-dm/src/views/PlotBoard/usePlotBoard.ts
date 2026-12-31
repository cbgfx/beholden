import React from "react";
import { api, jsonInit } from "@/services/api";
import type { BoardColumn } from "@/domain/types/domain";
import { fetchPlotBoard, moveNote, type PlotBoard } from "@/services/collectionApi";
import { useWs } from "@/services/ws";
import type { Action } from "@/store/actions";
import { useNoteChecklist } from "@/views/CampaignView/hooks/useNoteChecklist";
import { CAMPAIGN_COLUMN, moveCard, moveId } from "./boardModel";

/** A card or column to add. Its id is made here, so that sending it again cannot add it twice. */
export type NewEntry = { id: string; name: string };

/**
 * One campaign's board: its columns, and its notes as cards.
 *
 * Changes show at once and are saved behind the scenes. After each one, and whenever another DM
 * changes something, the board is read again - but never while a save is still on its way, because
 * that answer would briefly put the card back where it was.
 */
export function usePlotBoard(campaignId: string) {
  const [board, setBoard] = React.useState<PlotBoard | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const saving = React.useRef(0);
  const changes = React.useRef(0);
  const timer = React.useRef<number | undefined>(undefined);
  const active = React.useRef(true);

  const reload = React.useCallback(function reload(delay = 120) {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(async () => {
      if (saving.current) return; // the last save to finish asks again
      const startedAt = ++changes.current;
      try {
        const latest = await fetchPlotBoard(campaignId);
        if (!active.current || startedAt !== changes.current) return;
        setBoard(latest);
      } catch (cause) {
        if (active.current && startedAt === changes.current) setError(cause instanceof Error ? cause.message : String(cause));
      }
    }, delay);
  }, [campaignId]);

  React.useEffect(() => {
    active.current = true;
    reload(0);
    return () => { active.current = false; window.clearTimeout(timer.current); };
  }, [reload]);

  useWs(React.useCallback((message) => {
    const from = (message.payload as { campaignId?: string } | undefined)?.campaignId;
    if (message.type === "ws:reconnected" || (message.type === "notes:delta" && from === campaignId)) reload();
  }, [campaignId, reload]));

  /** Runs one save. Rejects like the save does; the reload that follows undoes what was shown. */
  const save = React.useCallback(async <T,>(send: () => Promise<T>): Promise<T> => {
    saving.current += 1;
    changes.current += 1;
    try {
      const result = await send();
      if (active.current) setError(null);
      return result;
    } catch (cause) {
      if (active.current) setError(cause instanceof Error ? cause.message : String(cause));
      throw cause;
    } finally {
      saving.current -= 1;
      if (active.current) reload();
    }
  }, [reload]);

  const setNotes = (change: (notes: PlotBoard["notes"]) => PlotBoard["notes"]) =>
    setBoard((current) => current && { ...current, notes: change(current.notes) });
  // Always from the columns as they are by then: another change may have been made in the meantime.
  const setColumns = (change: (columns: BoardColumn[]) => BoardColumn[]) =>
    setBoard((current) => current && { ...current, columns: change(current.columns) });
  const columns = board?.columns ?? [];
  const columnsUrl = `/api/campaigns/${campaignId}/board/columns`;

  /** A save whose failure is told where it was started, instead of at the top of the board. */
  async function saveQuietly<T>(send: () => Promise<T>): Promise<T> {
    try {
      return await save(send);
    } catch (cause) {
      setError(null);
      throw cause;
    }
  }

  const showNote = (action: Action) => {
    if (action.type !== "upsertAdventureNote" && action.type !== "upsertCampaignNote") return;
    setNotes((all) => all.map((note) => (note.id === action.note.id ? { ...note, text: action.note.text } : note)));
  };
  const tick = useNoteChecklist(board?.notes ?? [], showNote);

  return {
    board,
    error,
    retry: () => { setError(null); reload(0); },
    toggleChecklistItem: (noteId: string, line: number, checked: boolean) => save(() => tick(noteId, line, checked)),
    setDone(noteId: string, done: boolean) {
      setNotes((all) => all.map((note) => (note.id === noteId ? { ...note, done } : note)));
      void save(() => api(`/api/notes/${noteId}`, jsonInit("PUT", { done }))).catch(() => {});
    },
    move(noteId: string, columnId: string, beforeId: string | null) {
      if (!board) return;
      const next = moveCard(board.notes, noteId, columnId, beforeId);
      if (next === board.notes) return;
      setNotes(() => next);
      void save(() => moveNote(noteId, columnId === CAMPAIGN_COLUMN ? null : columnId, beforeId)).catch(() => {});
    },
    /** Adds cards in the order given: all of them, or none when it fails. */
    addCards: (columnId: string, entries: NewEntry[]) => saveQuietly(() =>
      api(`/api/campaigns/${campaignId}/board/cards`, jsonInit("POST", { columnId: columnId === CAMPAIGN_COLUMN ? null : columnId, entries }))),
    /** Adds and updates columns and cards from a board file. Resolves to how many of each. */
    importFile: (file: unknown) => saveQuietly(() =>
      api<{ columns: number; cards: number; updated: number; unchanged: number }>(`/api/campaigns/${campaignId}/board/import`, jsonInit("POST", file))),
    addColumns: (entries: NewEntry[]) => saveQuietly(() => api(columnsUrl, jsonInit("POST", { entries }))),
    async renameColumn(id: string, name: string) {
      await save(() => api(`${columnsUrl}/${id}`, jsonInit("PUT", { name })));
      setColumns((all) => all.map((column) => (column.id === id ? { ...column, name } : column)));
    },
    setColumnHidden(id: string, hidden: boolean) {
      setColumns((all) => all.map((column) => (column.id === id ? { ...column, hidden } : column)));
      void save(() => api(`${columnsUrl}/${id}`, jsonInit("PUT", { hidden }))).catch(() => {});
    },
    /** The notes in it are deleted too. */
    deleteColumn(id: string) {
      void save(() => api(`${columnsUrl}/${id}`, { method: "DELETE" })).catch(() => {});
    },
    moveColumn(id: string, beforeId: string | null) {
      const ids = columns.map((column) => column.id);
      const next = moveId(ids, id, beforeId);
      if (next === ids) return;
      setColumns((all) => moveId(all.map((column) => column.id), id, beforeId).map((columnId) => all.find((column) => column.id === columnId)!));
      void save(() => api(`${columnsUrl}/reorder`, jsonInit("POST", { ids: next }))).catch(() => {});
    },
  };
}
