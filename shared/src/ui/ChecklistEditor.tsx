import React from "react";
import { useTranslation } from "../i18n/react";
import { IconPencil, IconTrash } from "../icons";
import { ChecklistProgress, ChecklistToggle } from "./Checklist";
import { parseChecklistLine, type ChecklistItem } from "./checklistMarkdown";
import { DragHandleGrip } from "./DragHandleGrip";
import { InlineRichText } from "./NoteRow";
import type { MentionOption } from "./useMentionAutocomplete";
import { usePointerDragReorder } from "./usePointerDragReorder";
import { WysiwygNoteEditor } from "./WysiwygNoteEditor";

/** The checklist section under a note's text box: tick, reword, reorder, remove and add items. */
export function ChecklistEditor(props: {
  items: ChecklistItem[];
  onChange: (items: ChecklistItem[]) => void;
  mentions?: MentionOption[];
  labelStyle: React.CSSProperties;
  mutedColor: string;
  theme: { radius: string | number; panelBorder: string; inputBg: string; text: string };
}) {
  const { t } = useTranslation("shared");
  const { items } = props;
  // Items have no id of their own. Rows need one, though: known by their place, the next row slipped
  // under the pointer when an emptied one vanished, and the same click removed that one as well.
  const nextId = React.useRef(0);
  const ids = React.useRef<string[]>([]);
  ids.current = items.map((_, index) => ids.current[index] ?? String(nextId.current++));
  const change = (rows: Array<{ id?: string } & ChecklistItem>) => {
    ids.current = rows.map((row) => row.id ?? String(nextId.current++));
    props.onChange(rows.map(({ checked, text }) => ({ checked, text })));
  };
  const [hideChecked, setHideChecked] = React.useState(false);
  const [editing, setEditing] = React.useState<string | null>(null);
  const [draft, setDraft] = React.useState("");
  // The box keeps its own text while focused, so it is emptied by replacing it with a fresh one.
  const [addBox, setAddBox] = React.useState({ id: 0, focus: false });

  const rows = items.map((item, index) => ({ ...item, id: ids.current[index]! }));
  const drag = usePointerDragReorder({
    items: rows,
    onReorder: (ids) => change(ids.map((id) => rows.find((row) => row.id === id)!)),
  });
  const visible = drag.displayItems.filter((item) => !hideChecked || !item.checked);
  // Hidden items have no place on screen to drag past.
  const canReorder = items.length > 1 && !hideChecked && editing === null;

  function add(lines: string[], keepTyping: boolean) {
    const added = lines
      .map((line) => parseChecklistLine(line) ?? { checked: false, text: line.trim().replace(/^[-*•]\s+/, "") })
      .filter((item) => item.text);
    if (added.length) change([...rows, ...added]);
    setDraft("");
    setAddBox((box) => ({ id: box.id + 1, focus: keepTyping }));
  }

  function finishEditing(id: string, text: string) {
    setEditing(null);
    if (!text) change(rows.filter((row) => row.id !== id));
    else change(rows.map((row) => (row.id === id ? { ...row, text } : row)));
  }

  const smallButton: React.CSSProperties = {
    border: `1px solid ${props.theme.panelBorder}`,
    borderRadius: props.theme.radius,
    background: "rgba(255,255,255,0.06)",
    color: props.theme.text,
    cursor: "pointer",
    font: "inherit",
    fontWeight: 700,
    padding: "6px 12px",
  };

  const iconButton: React.CSSProperties = {
    flex: "0 0 auto",
    display: "inline-flex",
    border: 0,
    background: "transparent",
    color: props.mutedColor,
    cursor: "pointer",
    padding: "6px 4px",
  };

  return (
    <section aria-label={t("checklist.title")} style={{ color: props.theme.text, fontSize: "var(--fs-small)" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
        <span style={props.labelStyle}>{t("checklist.title")}</span>
        {items.length ? (
          <button type="button" onClick={() => { setEditing(null); change([]); }} style={{ ...smallButton, padding: "2px 8px" }}>
            {t("checklist.deleteAll")}
          </button>
        ) : null}
      </div>
      {items.length ? (
        <ChecklistProgress
          items={items}
          hideChecked={hideChecked}
          onHideCheckedChange={(hide) => { setEditing(null); setHideChecked(hide); }}
        />
      ) : null}
      <div style={{ display: "grid", gap: 4 }}>
        {visible.map((item) => (
          <div
            key={item.id}
            ref={(element) => { drag.rowRefs.current[item.id] = element; }}
            style={{ display: "flex", alignItems: "center", gap: 4, lineHeight: 1.6, opacity: drag.dragId === item.id ? 0.6 : 1 }}
          >
            {canReorder ? (
              <button
                type="button"
                title={t("noteList.dragToReorder")}
                aria-label={t("noteList.dragToReorder")}
                onPointerDown={(event) => drag.onHandlePointerDown(event, item.id)}
                onPointerMove={drag.onHandlePointerMove}
                onPointerUp={() => drag.endDrag(true)}
                onPointerCancel={() => drag.endDrag(false)}
                style={{ ...iconButton, cursor: "grab", touchAction: "none" }}
              >
                <DragHandleGrip color={props.mutedColor} />
              </button>
            ) : null}
            {editing === item.id ? (
              <WysiwygNoteEditor
                value={item.text}
                onChange={() => {}}
                mentions={props.mentions}
                minHeight={0}
                theme={props.theme}
                style={{ flex: 1 }}
                singleLine={{
                  label: t("checklist.editItem"),
                  autoFocus: true,
                  onEnter: (text) => finishEditing(item.id, text),
                  onLeave: (text) => finishEditing(item.id, text),
                  onEscape: () => setEditing(null),
                }}
              />
            ) : (
              <>
                <ChecklistToggle
                  label={item.text}
                  checked={item.checked}
                  onToggle={(checked) => change(rows.map((row) => (row.id === item.id ? { ...row, checked } : row)))}
                >
                  <InlineRichText text={item.text} />
                </ChecklistToggle>
                <button
                  type="button"
                  title={t("checklist.editItem")}
                  aria-label={t("checklist.editItem")}
                  onClick={() => setEditing(item.id)}
                  style={iconButton}
                >
                  <IconPencil size={13} />
                </button>
              </>
            )}
            <button
              type="button"
              title={t("checklist.removeItem")}
              aria-label={t("checklist.removeItem")}
              // Keep the box focused, so an emptied item is removed once by the click and not also by leaving it.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => { setEditing(null); change(rows.filter((row) => row.id !== item.id)); }}
              style={iconButton}
            >
              <IconTrash size={13} />
            </button>
          </div>
        ))}
      </div>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 8, marginTop: items.length ? 8 : 0 }}>
        <WysiwygNoteEditor
          key={addBox.id}
          value=""
          onChange={setDraft}
          mentions={props.mentions}
          placeholder={t("checklist.addPlaceholder")}
          minHeight={0}
          theme={props.theme}
          style={{ flex: 1 }}
          singleLine={{
            label: t("checklist.addPlaceholder"),
            autoFocus: addBox.focus,
            onEnter: (text) => { if (text) add([text], true); },
            // Going straight to Save must not lose an item that was typed but not added yet.
            onLeave: (text) => { if (text) add([text], false); },
            onEscape: draft ? () => add([], true) : undefined,
            onPasteLines: (lines) => add(lines, true),
          }}
        />
        <button
          type="button"
          disabled={!draft}
          // Keep the box focused, so the item is added once by the click and not also by leaving it.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => add([draft], true)}
          style={{ ...smallButton, padding: "10px 14px", opacity: draft ? 1 : 0.5 }}
        >
          {t("checklist.add")}
        </button>
      </div>
    </section>
  );
}
