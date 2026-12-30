import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { IconButton } from "@/ui/IconButton";
import { Panel } from "@/ui/Panel";
import { theme } from "@/theme/theme";
import { IconPlus } from "@/icons";
import type { Note } from "@/domain/types/domain";
import { NoteList } from "@beholden/shared/ui";

export function AdventureNotesPanel(props: {
  selectedAdventureId: string | null;
  notes: Note[];
  expandedNoteIds: string[];
  onToggle: (noteId: string) => void;
  onAdd: () => void;
  onEdit: (noteId: string) => void;
  onDelete: (noteId: string) => void;
  onReorder: (ids: string[]) => void;
  onToggleChecklistItem: (noteId: string, line: number, checked: boolean) => Promise<void>;
}) {
  const translateUi = useUiTranslation("dmUi");
  const notes = props.notes;

  return (
    <Panel
      storageKey="campaign-adventure-notes"
      title={translateUi("Adventure Notes ({{value1}})", { value1: notes.length })}
      actions={
        <IconButton onClick={props.onAdd} disabled={!props.selectedAdventureId} title={translateUi("Add note")} variant="accent">
          <IconPlus />
        </IconButton>
      }
    >
      {props.selectedAdventureId ? (
        <NoteList
          items={notes.map((note) => ({ id: note.id, title: note.title, text: note.text }))}
          expandedIds={props.expandedNoteIds}
          accentColor={`var(--campaign-accent, ${theme.colors.accentPrimary})`}
          textColor={theme.colors.text}
          mutedColor={theme.colors.muted}
          deleteColor={theme.colors.red}
          onToggle={props.onToggle}
          onEdit={props.onEdit}
          onDelete={props.onDelete}
          onReorder={props.onReorder}
          onToggleChecklistItem={props.onToggleChecklistItem}
          emptyText={translateUi("No adventure notes yet.")}
        />
      ) : (
        <div style={{ color: theme.colors.muted }}>{translateUi("Select an adventure.")}</div>
      )}
    </Panel>
  );
}
