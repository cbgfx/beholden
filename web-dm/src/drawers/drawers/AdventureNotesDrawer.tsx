import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import React from "react";
import type { DrawerContent } from "@/drawers/types";
import { useStore } from "@/store";
import { theme, withAlpha } from "@/theme/theme";
import { Button } from "@/ui/Button";
import { IconButton } from "@/ui/IconButton";
import { IconPencil } from "@/icons";
import { fetchNoteById } from "@/services/collectionApi";
import { NoteContent } from "@beholden/shared/ui";
import { useNoteChecklist } from "@/views/CampaignView/hooks/useNoteChecklist";

export function AdventureNotesDrawer(props: { close: () => void }): DrawerContent {
  const translateUi = useUiTranslation("dmUi");
  const { state, dispatch } = useStore();
  const notes = state.adventureNotes;
  const [expandedIds, setExpandedIds] = React.useState<Set<string>>(() => new Set());
  const [noteBodies, setNoteBodies] = React.useState<Record<string, string>>({});
  const [loadingIds, setLoadingIds] = React.useState<Set<string>>(() => new Set());
  const [failedIds, setFailedIds] = React.useState<Set<string>>(() => new Set());

  // This drawer loads note text itself, so a tick has to update that copy as well as the store's.
  const toggleChecklistItem = useNoteChecklist(
    notes.map((note) => ({ ...note, text: noteBodies[note.id] ?? note.text, bodyLoaded: true })),
    (action) => {
      dispatch(action);
      if (action.type !== "upsertAdventureNote") return;
      const { id, text } = action.note;
      setNoteBodies((previous) => ({ ...previous, [id]: text ?? "" }));
    },
  );

  function toggle(id: string) {
    const opening = !expandedIds.has(id);
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    // Read again on every opening: the text may have been changed elsewhere since the last time.
    if (opening && !loadingIds.has(id)) {
      setLoadingIds((previous) => new Set(previous).add(id));
      setFailedIds((previous) => {
        const next = new Set(previous);
        next.delete(id);
        return next;
      });
      void fetchNoteById(id)
        .then((note) => {
          setNoteBodies((previous) => ({ ...previous, [id]: note.text ?? "" }));
        })
        .catch(() => {
          setFailedIds((previous) => new Set(previous).add(id));
        })
        .finally(() => {
          setLoadingIds((previous) => {
            const next = new Set(previous);
            next.delete(id);
            return next;
          });
        });
    }
  }

  const highlight = theme.colors.accentHighlight;

  return {
    body: (
      <div style={{ display: "grid", alignContent: "start", gap: 8, height: "calc(100vh - 160px)", overflowY: "auto", minHeight: 420 }}>
        {notes.length === 0 ? (
          <div style={{ color: theme.colors.muted }}>{translateUi("No adventure notes yet.")}</div>
        ) : (
          notes.map((note) => {
            const expanded = expandedIds.has(note.id);
            const loading = loadingIds.has(note.id);
            const failed = failedIds.has(note.id);
            const body = noteBodies[note.id];
            return (
              <div
                key={note.id}
                style={{
                  padding: 8,
                  borderRadius: 10,
                  background: expanded ? withAlpha(highlight, 0.07) : "transparent",
                  border: `1px solid ${expanded ? withAlpha(highlight, 0.22) : theme.colors.panelBorder}`,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                  <button
                    onClick={() => toggle(note.id)}
                    style={{ all: "unset", cursor: "pointer", fontWeight: 900, color: theme.colors.text, flex: 1 }}
                  >
                    {expanded ? "▾" : "▸"} {note.title}
                  </button>
                  <IconButton
                    size="sm"
                    title={translateUi("Edit note")}
                    onClick={() => dispatch({ type: "openDrawer", drawer: { type: "editNote", noteId: note.id } })}
                  >
                    <IconPencil />
                  </IconButton>
                </div>

                {expanded && (
                  <div
                    style={{ marginTop: 8, color: theme.colors.muted, lineHeight: 1.5 }}
                  >
                    {loading && body === undefined
                      ? <span style={{ fontStyle: "italic" }}>{translateUi("Loading note...")}</span>
                      : failed && body === undefined
                        ? <span style={{ fontStyle: "italic", color: theme.colors.colorPinkRed }}>{translateUi("Could not load note.")}</span>
                        : body?.trim()
                          ? <NoteContent text={body} errorColor={theme.colors.red} onToggleChecklistItem={(line, checked) => toggleChecklistItem(note.id, line, checked)} />
                          : <span style={{ fontStyle: "italic" }}>{translateUi("No text.")}</span>}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    ),
    footer: (
      <div style={{ display: "flex", gap: 8 }}>
        {state.selectedAdventureId ? (
          <Button
            variant="ghost"
            onClick={() =>
              dispatch({
                type: "openDrawer",
                drawer: {
                  type: "note",
                  scope: "adventure",
                  campaignId: state.selectedCampaignId,
                  adventureId: state.selectedAdventureId
                }
              })
            }
          >
            {translateUi("+ Add note")}
          </Button>
        ) : null}
        <Button onClick={props.close}>{translateUi("Done")}</Button>
      </div>
    )
  };
}
