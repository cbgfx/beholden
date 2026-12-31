import React from "react";
import { useNavigate } from "react-router-dom";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { IconButton } from "@/ui/IconButton";
import { Panel } from "@/ui/Panel";
import { theme } from "@/theme/theme";
import { IconBoard, IconPlus } from "@/icons";
import type { BoardColumn, Note } from "@/domain/types/domain";
import { NoteList } from "@beholden/shared/ui";
import { CAMPAIGN_COLUMN, groupByColumn } from "@/views/PlotBoard/boardModel";

/** Puts the notes that are off the page back into an order made without them: each keeps its place,
 * and the ones on the page take the other places in their new order. */
export function orderWithHidden(all: string[], shown: string[]): string[] {
  const onPage = new Set(shown);
  const next = shown.values();
  return all.map((id) => (onPage.has(id) ? next.next().value! : id));
}

/** Which headings are folded, remembered on this device. */
function useFolded(campaignId: string) {
  const key = `beholden:campaign-notes-folded:${campaignId}`;
  const [folded, setFolded] = React.useState<string[]>([]);
  React.useEffect(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
      setFolded(Array.isArray(saved) ? saved.filter((id): id is string => typeof id === "string") : []);
    } catch {
      setFolded([]);
    }
  }, [key]);
  const toggle = (id: string) => {
    const next = folded.includes(id) ? folded.filter((entry) => entry !== id) : [...folded, id];
    setFolded(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* only remembered for this visit */ }
  };
  return { folded, toggle };
}

/** The campaign's notes, under the names of their plot board columns. Notes that are done or in a
 * hidden column stay off the page. */
export function CampaignNotesPanel(props: {
  campaignId: string;
  notes: Note[];
  columns: BoardColumn[];
  expandedNoteIds: string[];
  onToggle: (noteId: string) => void;
  onAdd: () => void;
  onEdit: (noteId: string) => void;
  onDelete: (noteId: string) => void;
  onReorder: (ids: string[]) => void;
  onToggleChecklistItem: (noteId: string, line: number, checked: boolean) => Promise<void>;
}) {
  const translateUi = useUiTranslation("dmUi");
  const navigate = useNavigate();
  const { folded, toggle } = useFolded(props.campaignId);
  const byColumn = groupByColumn(props.notes.filter((note) => !note.done), props.columns);
  // Notes in no column need no heading: they come first, right under the panel's own title.
  const general = byColumn.get(CAMPAIGN_COLUMN)!;
  const groups = props.columns
    .map((column) => ({ column, notes: byColumn.get(column.id)! }))
    .filter((group) => !group.column.hidden && group.notes.length > 0);
  const count = groups.reduce((sum, group) => sum + group.notes.length, general.length);

  const list = (shown: Note[]) => (
    <NoteList
      items={shown.map((note) => ({ id: note.id, title: note.title, text: note.text }))}
      expandedIds={props.expandedNoteIds}
      accentColor={`var(--campaign-accent, ${theme.colors.accentPrimary})`}
      textColor={theme.colors.text}
      mutedColor={theme.colors.muted}
      deleteColor={theme.colors.red}
      onToggle={props.onToggle}
      onEdit={props.onEdit}
      onDelete={props.onDelete}
      onReorder={(ids) => props.onReorder(orderWithHidden(props.notes.map((note) => note.id), ids))}
      onToggleChecklistItem={props.onToggleChecklistItem}
      emptyText={props.notes.length ? translateUi("All notes are done or hidden on the board.") : translateUi("No campaign notes yet.")}
    />
  );

  return (
    <Panel
      storageKey="campaign-notes"
      title={translateUi("Campaign Notes ({{value1}})", { value1: count })}
      actions={
        <>
          <IconButton onClick={() => navigate(`/campaign/${props.campaignId}/board`)} title={translateUi("Open board")} variant="accent">
            <IconBoard />
          </IconButton>
          <IconButton onClick={props.onAdd} title={translateUi("Add note")} variant="accent">
            <IconPlus />
          </IconButton>
        </>
      }
    >
      <div style={{ display: "grid", gap: 10 }}>
        {general.length || !groups.length ? list(general) : null}
        {groups.map(({ column, notes: own }) => {
          const open = !folded.includes(column.id);
          return (
            <section key={column.id} aria-label={column.name} style={{ display: "grid", gap: 4 }}>
              <button
                type="button"
                aria-expanded={open}
                onClick={() => toggle(column.id)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  width: "100%",
                  padding: "4px 0",
                  border: 0,
                  borderBottom: `1px solid ${theme.colors.panelBorder}`,
                  background: "transparent",
                  color: `var(--campaign-accent, ${theme.colors.accentPrimary})`,
                  font: "inherit",
                  fontSize: "var(--fs-small)",
                  fontWeight: 700,
                  textAlign: "left",
                  cursor: "pointer",
                }}
              >
                <span aria-hidden style={{ width: 10 }}>{open ? "▾" : "▸"}</span>
                <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{column.name}</span>
                <span style={{ color: theme.colors.muted }}>{own.length}</span>
              </button>
              {open ? list(own) : null}
            </section>
          );
        })}
      </div>
    </Panel>
  );
}
