import React from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { downloadBlob } from "@beholden/shared/ui/downloadBlob";
import { DragGhostCard } from "@beholden/shared/ui/DragGhostCard";
import { Modal } from "@/components/overlay/Modal";
import { useConfirm } from "@/confirm/ConfirmContext";
import type { Note } from "@/domain/types/domain";
import type { PlotBoard } from "@/services/collectionApi";
import { showActionError } from "@/app/showActionError";
import { IconDownload, IconImport } from "@/icons";
import { api } from "@/services/api";
import { IconButton } from "@/ui/IconButton";
import { useStore } from "@/store";
import { Button } from "@/ui/Button";
import { Input } from "@/ui/Input";
import { BoardColumn, NameBox } from "./BoardColumn";
import { CAMPAIGN_COLUMN, columnOf, matchesSearch } from "./boardModel";
import { useBoardDrag } from "./useBoardDrag";
import { usePlotBoard } from "./usePlotBoard";
import "./plotBoard.css";

type BoardPreferences = { collapsed: Record<string, boolean>; hideDone: boolean };

function readPreferences(key: string): BoardPreferences {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null") as Partial<BoardPreferences> | null;
    return { collapsed: saved?.collapsed ?? {}, hideDone: saved?.hideDone === true };
  } catch {
    return { collapsed: {}, hideDone: false };
  }
}

/** The whole plot at once: the campaign's notes as cards, in columns the DM names. These are the same
 * notes the campaign page lists, so there is nothing to keep in step. Adventures are not on it. */
export function PlotBoardView() {
  const translateUi = useUiTranslation("dmUi");
  const { campaignId = "" } = useParams();
  const navigate = useNavigate();
  const { state, dispatch } = useStore();
  return (
    <Modal
      isOpen
      title={translateUi("Plot Board")}
      width="100%"
      height="100%"
      zIndex={40} // below the drawer, which holds the note editor
      // Escape reaches the board first even while a note is open on top of it, so that closes first.
      onClose={() => (state.drawer ? dispatch({ type: "closeDrawer" }) : navigate(`/campaign/${campaignId}`, { replace: true }))}
    >
      <Loader key={campaignId} campaignId={campaignId} />
    </Modal>
  );
}

function Loader({ campaignId }: { campaignId: string }) {
  const translateUi = useUiTranslation("dmUi");
  const { state } = useStore();
  const board = usePlotBoard(campaignId);
  if (!board.board || state.selectedCampaignId !== campaignId) {
    return (
      <div className="plot-loading">
        {board.error
          ? <><span role="alert">{board.error}</span> <Button onClick={board.retry}>{translateUi("Retry")}</Button></>
          : translateUi("Loading…")}
      </div>
    );
  }
  return <Board campaignId={campaignId} board={board} {...board.board} />;
}

function Board({ campaignId, board, columns, notes }: { campaignId: string; board: ReturnType<typeof usePlotBoard> } & PlotBoard) {
  const translateUi = useUiTranslation("dmUi");
  const { state, dispatch } = useStore();
  const importRef = React.useRef<HTMLInputElement>(null);
  const [imported, setImported] = React.useState<{ text: string; failed: boolean } | null>(null);
  const confirm = useConfirm();
  const storageKey = `beholden:plot-board:${campaignId}`;
  const [preferences, setPreferences] = React.useState(() => readPreferences(storageKey));
  const [search, setSearch] = React.useState("");
  const [addingColumn, setAddingColumn] = React.useState(false);
  const boardRef = React.useRef<HTMLDivElement>(null);
  const byColumn = React.useMemo(() => {
    const groups = new Map<string, PlotBoard["notes"]>();
    for (const note of notes) {
      const id = columnOf(note);
      const group = groups.get(id);
      if (group) group.push(note);
      else groups.set(id, [note]);
    }
    return groups;
  }, [notes]);

  // Finished columns start folded away. Only at the start: ticking the last card must not make the
  // column vanish under the DM's cursor.
  const [finished] = React.useState(() => {
    const ids = new Set<string>();
    for (const [id, cards] of byColumn) {
      if (cards.every((card) => card.done)) ids.add(id);
    }
    return ids;
  });

  function changePreferences(next: BoardPreferences) {
    setPreferences(next);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* only remembered for this visit */ }
  }

  const { drag, drop, start } = useBoardDrag(boardRef, (dropped, target) => {
    if (dropped.kind === "card") {
      if (target.columnId) board.move(dropped.id, target.columnId, target.beforeId);
      return;
    }
    board.moveColumn(dropped.id, target.beforeId);
  });

  async function exportBoard() {
    try {
      const file = await api<unknown>(`/api/campaigns/${campaignId}/board/export`);
      const campaign = state.campaigns.find((entry) => entry.id === campaignId)?.name ?? "";
      const slug = campaign.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "") || "campaign";
      downloadBlob(`${slug}.board.json`, new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }));
    } catch (cause) {
      showActionError(cause);
    }
  }

  async function importBoard(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ""; // so the same file can be picked again
    if (!file) return;
    setImported(null);
    let data: unknown;
    try {
      data = JSON.parse(await file.text());
    } catch {
      setImported({ text: translateUi("This file is not valid JSON."), failed: true });
      return;
    }
    try {
      const { columns: newColumns, cards, updated, unchanged } = await board.importFile(data);
      const text = [
        cards || newColumns ? translateUi("Added {{value1}} cards and {{value2}} columns.", { value1: cards, value2: newColumns }) : "",
        updated ? translateUi("Updated {{value1}}.", { value1: updated }) : "",
        unchanged ? translateUi("{{value1}} unchanged.", { value1: unchanged }) : "",
      ].filter(Boolean).join(" ");
      setImported({ text: text || translateUi("Nothing to import."), failed: false });
    } catch (cause) {
      setImported({ text: cause instanceof Error ? cause.message : String(cause), failed: true });
    }
  }

  async function removeColumn(id: string, name: string) {
    const count = byColumn.get(id)?.length ?? 0;
    if (await confirm({
      title: translateUi("Delete {{value1}}", { value1: name }),
      message: count
        ? translateUi("Delete this column and every note in it ({{value1}})? This cannot be undone.", { value1: count })
        : translateUi("Delete this column? It has no notes in it."),
      intent: "danger",
    })) board.deleteColumn(id);
  }

  const column = (id: string, name: string) => {
    const own = byColumn.get(id) ?? [];
    const visible = own.filter((note) => matchesSearch(note, search) && !(preferences.hideDone && note.done));
    return {
      id,
      name,
      notes: own,
      visible,
      // A search looks inside folded columns too, and opens the ones with something to show.
      collapsed: search.trim() ? visible.length === 0 : preferences.collapsed[id] ?? finished.has(id),
      dragging: drag?.kind === "column" && drag.id === id,
      draggedCardId: drag?.kind === "card" ? drag.id : null,
      drop: drag?.kind === "card" ? drop : null,
      onDragCard: (event: React.PointerEvent, note: Note) => start(event, "card", note.id, note.title),
      onCollapse: (collapsed: boolean) => changePreferences({ ...preferences, collapsed: { ...preferences.collapsed, [id]: collapsed } }),
      onAdd: (titles: string[]) => board.addCards(id, titles),
      onOpen: (note: Note) => dispatch({
        type: "openDrawer",
        drawer: { type: "editNote", noteId: note.id },
      }),
      onDone: board.setDone,
      onToggleChecklistItem: board.toggleChecklistItem,
    };
  };
  const columnLine = (beforeId: string | null) =>
    drag?.kind === "column" && drop?.beforeId === beforeId ? <div className="plot-column-line" aria-hidden /> : null;
  const done = notes.filter((note) => note.done).length;

  return (
    <div className={`plot-board${drag ? " is-moving" : ""}`} onDragStart={(event) => event.preventDefault()}>
      <div className="plot-toolbar">
        <Input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          onKeyDown={(event) => {
            // The first Escape clears the search; only the next one closes the board.
            if (event.key !== "Escape" || !search) return;
            event.stopPropagation();
            setSearch("");
          }}
          placeholder={translateUi("Search cards…")}
          aria-label={translateUi("Search cards…")}
          style={{ width: 260 }}
        />
        <Button type="button" variant={preferences.hideDone ? "primary" : "ghost"} aria-pressed={preferences.hideDone} onClick={() => changePreferences({ ...preferences, hideDone: !preferences.hideDone })}>
          {translateUi("Hide done")}
        </Button>
        <span className="plot-muted">{translateUi("{{value1}} of {{value2}} done", { value1: done, value2: notes.length })}</span>
        {board.error ? <span role="alert" className="plot-error">{board.error} <Button variant="ghost" onClick={board.retry}>{translateUi("Reload")}</Button></span> : null}
        {imported ? <span role={imported.failed ? "alert" : "status"} className={imported.failed ? "plot-error" : "plot-muted"}>{imported.text}</span> : null}
        <div className="plot-files">
          <IconButton onClick={() => importRef.current?.click()} title={translateUi("Import board")} variant="accent"><IconImport /></IconButton>
          <IconButton onClick={() => void exportBoard()} title={translateUi("Export board")} variant="accent"><IconDownload /></IconButton>
          <input ref={importRef} type="file" accept=".json,application/json" hidden onChange={(event) => void importBoard(event)} />
        </div>
      </div>
      <div className="plot-columns" ref={boardRef}>
        <BoardColumn {...column(CAMPAIGN_COLUMN, translateUi("Campaign Notes"))} />
        {columns.map(({ id, name, hidden }) => (
          <React.Fragment key={id}>
            {columnLine(id)}
            <BoardColumn
              {...column(id, name)}
              onRename={(next) => board.renameColumn(id, next)}
              hidden={hidden}
              onHide={(next) => board.setColumnHidden(id, next)}
              onDelete={() => void removeColumn(id, name)}
              onDragColumn={(event) => start(event, "column", id, name)}
            />
          </React.Fragment>
        ))}
        {columnLine(null)}
        <div className="plot-new-column">
          {addingColumn ? (
            <NameBox
              label={translateUi("Column name")}
              onSave={board.addColumns}
              onClose={() => setAddingColumn(false)}
            />
          ) : (
            <button type="button" className="plot-add-button" onClick={() => setAddingColumn(true)}>{translateUi("+ Add a column")}</button>
          )}
        </div>
      </div>
      {drag ? <DragGhostCard x={drag.x} y={drag.y} borderColor="var(--campaign-accent, var(--accent))">{drag.label}</DragGhostCard> : null}
    </div>
  );
}
