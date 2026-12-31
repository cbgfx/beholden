import React from "react";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import type { Note } from "@/domain/types/domain";
import { IconEye, IconEyeOff, IconTrash } from "@/icons";
import { Input } from "@/ui/Input";
import { AddBox } from "./AddBox";
import { BoardCard } from "./BoardCard";
import type { BoardDrop } from "./useBoardDrag";
import type { NewEntry } from "./usePlotBoard";

/** The box for renaming a column. Enter or clicking elsewhere saves, Escape leaves it as it was. */
function NameBox(props: { label: string; initial: string; onSave: (name: string) => Promise<unknown>; onClose: () => void }) {
  const [value, setValue] = React.useState(props.initial);
  const busy = React.useRef(false);
  async function save() {
    const name = value.trim();
    if (busy.current) return;
    if (!name || name === props.initial) return props.onClose();
    busy.current = true;
    try {
      await props.onSave(name);
      props.onClose();
    } catch {
      // The board shows what went wrong; the name stays here to try again.
    } finally {
      busy.current = false;
    }
  }
  return (
    <Input
      autoFocus
      aria-label={props.label}
      placeholder={props.label}
      maxLength={200}
      value={value}
      onChange={(event) => setValue(event.target.value)}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Enter") { event.preventDefault(); void save(); }
        if (event.key === "Escape") { event.stopPropagation(); props.onClose(); }
      }}
      onBlur={() => void save()}
      style={{ width: "100%", boxSizing: "border-box" }}
    />
  );
}

export function BoardColumn(props: {
  id: string;
  name: string;
  /** Every card in the column. `visible` is what the search and "hide done" leave of them. */
  notes: Note[];
  visible: Note[];
  collapsed: boolean;
  dragging: boolean;
  draggedCardId: string | null;
  drop: BoardDrop | null;
  /** The first column is always there, so it has none of these. */
  hidden?: boolean;
  onHide?: (hidden: boolean) => void;
  onRename?: (name: string) => Promise<unknown>;
  onDelete?: () => void;
  onDragColumn?: (event: React.PointerEvent) => void;
  onDragCard: (event: React.PointerEvent, note: Note) => void;
  onCollapse: (collapsed: boolean) => void;
  onAdd: (entries: NewEntry[]) => Promise<unknown>;
  onOpen: (note: Note) => void;
  onDone: (noteId: string, done: boolean) => void;
  onToggleChecklistItem: (noteId: string, line: number, checked: boolean) => Promise<void>;
}) {
  const translateUi = useUiTranslation("dmUi");
  const [renaming, setRenaming] = React.useState(false);
  const [adding, setAdding] = React.useState(false);
  const done = props.notes.filter((note) => note.done).length;
  const count = `${done}/${props.notes.length}`;
  const isTarget = props.drop?.columnId === props.id;
  const shared = {
    "data-board-column": props.id,
    "data-fixed": props.onDragColumn ? undefined : "true",
  };
  const line = <div className="plot-drop-line" aria-hidden />;

  if (props.collapsed) {
    return (
      <section {...shared} aria-label={props.name} className={`plot-column is-collapsed${isTarget ? " is-target" : ""}`}>
        <button type="button" title={translateUi("Expand {{value1}}", { value1: props.name })} aria-expanded={false} onClick={() => props.onCollapse(false)}>
          <span className="plot-count">{count}</span>
          <span className="plot-column-side-name">{props.name}</span>
        </button>
      </section>
    );
  }

  return (
    <section {...shared} aria-label={props.name} className={`plot-column${isTarget ? " is-target" : ""}${props.dragging ? " is-dragging" : ""}`}>
      <header className={props.onDragColumn ? "is-draggable" : undefined} onPointerDown={renaming ? undefined : props.onDragColumn}>
        {renaming && props.onRename ? (
          <NameBox label={translateUi("Column name")} initial={props.name} onSave={props.onRename} onClose={() => setRenaming(false)} />
        ) : props.onRename ? (
          <button type="button" data-board-handle className="plot-column-name" title={translateUi("Click to rename, drag to reorder")} onClick={() => setRenaming(true)}>{props.name}</button>
        ) : (
          <span className="plot-column-name">{props.name}</span>
        )}
        <button type="button" className="plot-icon-button" aria-expanded title={translateUi("Collapse {{value1}}", { value1: props.name })} onClick={() => props.onCollapse(true)}>‹</button>
        <div className="plot-column-tools">
          <span className="plot-count" title={translateUi("{{value1}} of {{value2}} done", { value1: done, value2: props.notes.length })}>{count}</span>
          {props.onHide ? (
            <button
              type="button"
              className={`plot-icon-button${props.hidden ? " is-off" : ""}`}
              aria-pressed={!props.hidden}
              aria-label={translateUi("Show {{value1}} on the campaign page", { value1: props.name })}
              title={props.hidden ? translateUi("Hidden from the campaign page. Click to show.") : translateUi("Shown on the campaign page. Click to hide.")}
              onClick={() => props.onHide!(!props.hidden)}
            >
              {props.hidden ? <IconEyeOff size={16} /> : <IconEye size={16} />}
            </button>
          ) : null}
          {props.onDelete ? (
            <button type="button" className="plot-icon-button plot-column-delete" title={translateUi("Delete {{value1}}", { value1: props.name })} onClick={props.onDelete}><IconTrash size={13} /></button>
          ) : null}
        </div>
      </header>
      <div className="plot-progress" aria-hidden><div style={{ width: `${props.notes.length ? (done / props.notes.length) * 100 : 0}%` }} /></div>
      <div className="plot-cards" data-board-list>
        {props.visible.map((note) => (
          <React.Fragment key={note.id}>
            {isTarget && props.drop?.beforeId === note.id ? line : null}
            <BoardCard
              note={note}
              dragging={props.draggedCardId === note.id}
              onDragStart={(event) => props.onDragCard(event, note)}
              onOpen={() => props.onOpen(note)}
              onDone={(value) => props.onDone(note.id, value)}
              onToggleChecklistItem={(item, checked) => props.onToggleChecklistItem(note.id, item, checked)}
            />
          </React.Fragment>
        ))}
        {isTarget && props.drop?.beforeId === null ? line : null}
        {props.notes.length > props.visible.length ? (
          <div className="plot-muted plot-hidden-count">{translateUi("{{count}} hidden", { count: props.notes.length - props.visible.length })}</div>
        ) : null}
      </div>
      {adding
        ? <div className="plot-add"><AddBox label={translateUi("Card title")} onSave={props.onAdd} onClose={() => setAdding(false)} /></div>
        : <button type="button" className="plot-add-button" onClick={() => setAdding(true)}>{translateUi("+ Add a card")}</button>}
    </section>
  );
}
