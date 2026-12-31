import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { NoteList } from "@beholden/shared/ui";
import { useChecklistTicks } from "@beholden/shared/ui/useChecklistTicks";
import { C } from "@/lib/theme";
import type { PlayerNote } from "@/views/character/CharacterSheetTypes";
import { CollapsiblePanel, PanelHeaderAddButton } from "@/views/character/CharacterViewParts";
import { PANEL_IDS } from "@/views/character/layout/panelRegistry";

export function PlayerNotesPanel(props: {
  accentColor: string;
  playerNotesList: PlayerNote[];
  expandedNoteIds: string[];
  onOpenPlayerNoteCreate: () => void;
  onToggleNoteExpanded: (id: string) => void;
  onOpenPlayerNoteEdit: (note: PlayerNote) => void;
  onDeletePlayerNote: (id: string) => void;
  onSavePlayerNotesOrder: (list: PlayerNote[]) => void;
  /** Saves a note after one of its checklist items was ticked. */
  onSaveNoteText: (id: string, text: string) => Promise<void>;
}) {
  const translateUi = useUiTranslation("playerUi");
  const ticks = useChecklistTicks(props.onSaveNoteText);
  const {
    accentColor,
    playerNotesList,
    expandedNoteIds,
    onOpenPlayerNoteCreate,
    onToggleNoteExpanded,
    onOpenPlayerNoteEdit,
    onDeletePlayerNote,
    onSavePlayerNotesOrder,
  } = props;

  return (
    <CollapsiblePanel
      title={translateUi("Player Notes ({{value1}})", { value1: playerNotesList.length })}
      color={accentColor}
      storageKey={PANEL_IDS.playerNotes}
      actions={<PanelHeaderAddButton color={accentColor} onClick={onOpenPlayerNoteCreate} title={translateUi("Add note")} />}
    >
      <NoteList
        items={playerNotesList.map((note) => ({ id: note.id, title: note.title, text: ticks.textOf(note) }))}
        onToggleChecklistItem={async (id, line, checked) => {
          const note = playerNotesList.find((entry) => entry.id === id);
          if (note) await ticks.tick(note, line, checked);
        }}
        expandedIds={expandedNoteIds}
        accentColor={accentColor}
        textColor={C.text}
        mutedColor={C.muted}
        deleteColor={C.red}
        onToggle={onToggleNoteExpanded}
        onEdit={(id) => {
          const note = playerNotesList.find((entry) => entry.id === id);
          if (note) onOpenPlayerNoteEdit(note);
        }}
        onDelete={onDeletePlayerNote}
        onReorder={(ids) => {
          const byId = Object.fromEntries(playerNotesList.map((n) => [n.id, n]));
          onSavePlayerNotesOrder(ids.map((id) => byId[id]).filter(Boolean));
        }}
        emptyText={translateUi("No notes yet.")}
      />
    </CollapsiblePanel>
  );
}
