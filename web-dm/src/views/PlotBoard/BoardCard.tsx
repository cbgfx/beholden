import React from "react";
import { Link } from "react-router-dom";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { DoneCircle } from "@beholden/shared/ui";
import { Checklist } from "@beholden/shared/ui/Checklist";
import { MentionSettingsContext, mentionHref } from "@beholden/shared/ui/mentionSettings";
import { InlineRichText } from "@beholden/shared/ui/NoteRow";
import type { Note } from "@/domain/types/domain";
import { cardSummary } from "./boardModel";

export function BoardCard(props: {
  note: Note;
  dragging: boolean;
  onDragStart: (event: React.PointerEvent) => void;
  onOpen: () => void;
  onDone: (done: boolean) => void;
  onToggleChecklistItem: (line: number, checked: boolean) => Promise<void>;
}) {
  const translateUi = useUiTranslation("dmUi");
  const { note } = props;
  const { binderId } = React.useContext(MentionSettingsContext);
  const [showChecklist, setShowChecklist] = React.useState(false);
  const { preview, mentions, items } = React.useMemo(() => cardSummary(note), [note]);
  const ticked = items.filter((item) => item.checked).length;

  return (
    <article
      data-board-card={note.id}
      className={`plot-card${note.done ? " is-done" : ""}${props.dragging ? " is-dragging" : ""}`}
      onPointerDown={props.onDragStart}
      onClick={(event) => {
        if (!(event.target as Element).closest("a,button,[data-board-checklist]")) props.onOpen();
      }}
    >
      <div className="plot-card-head">
        <DoneCircle label={translateUi("Mark {{value1}} as done", { value1: note.title })} checked={note.done} onToggle={props.onDone} />
        <button type="button" data-board-handle className="plot-card-title" onClick={props.onOpen}>{note.title}</button>
      </div>
      {preview ? <p className="plot-card-preview">{preview}</p> : null}
      {mentions.length || items.length ? (
        <div className="plot-card-meta">
          {items.length ? (
            <button
              type="button"
              className={`plot-chip${ticked === items.length ? " is-complete" : ""}`}
              aria-expanded={showChecklist}
              aria-label={translateUi("Checklist: {{value1}} of {{value2}} done", { value1: ticked, value2: items.length })}
              onClick={() => setShowChecklist((value) => !value)}
            >
              ✓ {ticked}/{items.length}
            </button>
          ) : null}
          {mentions.slice(0, 4).map((mention) => <Link key={mention.href} to={mentionHref(mention.href, binderId)} className="plot-mention">{mention.label}</Link>)}
          {mentions.length > 4 ? <span className="plot-muted">+{mentions.length - 4}</span> : null}
        </div>
      ) : null}
      {showChecklist && items.length ? (
        <div data-board-checklist>
          <Checklist
            items={items.map((item) => ({ ...item, content: <InlineRichText text={item.text} /> }))}
            onToggle={(line, checked) => { props.onToggleChecklistItem(line, checked).catch(() => {}); }}
          />
        </div>
      ) : null}
    </article>
  );
}
