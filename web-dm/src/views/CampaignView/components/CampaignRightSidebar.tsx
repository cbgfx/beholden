import type { WorkspacePanel } from "@/layout/workspace/DmWorkspace";
import { CampaignNotesPanel } from "@/views/CampaignView/panels/CampaignNotesPanel";
import { AdventureNotesPanel } from "@/views/CampaignView/panels/AdventureNotesPanel";
import { SharedNotesPanel } from "@/views/CampaignView/panels/SharedNotesPanel";
import type { BoardColumn, Note, CampaignCharacter } from "@/domain/types/domain";

export function buildCampaignRightPanels(props: {
  selectedAdventureId: string | null;
  campaignNotes: Note[];
  boardColumns: BoardColumn[];
  adventureNotes: Note[];
  expandedNoteIds: string[];
  onToggleNote: (noteId: string) => void;
  onToggleChecklistItem: (noteId: string, line: number, checked: boolean) => Promise<void>;
  players: CampaignCharacter[];
  campaignId: string;
  campaignSharedNotes: string;

  onAddCampaignNote: () => void;
  onEditCampaignNote: (noteId: string) => void;
  onDeleteCampaignNote: (noteId: string) => void;
  onReorderCampaignNotes: (ids: string[]) => void;

  onAddAdventureNote: () => void;
  onEditAdventureNote: (noteId: string) => void;
  onDeleteAdventureNote: (noteId: string) => void;
  onReorderAdventureNotes: (ids: string[]) => void;
}) {
  return [
    {
      id: "campaign-notes",
      title: "Campaign Notes",
      column: 2,
      content: (
        <CampaignNotesPanel
          campaignId={props.campaignId}
          notes={props.campaignNotes}
          columns={props.boardColumns}
          expandedNoteIds={props.expandedNoteIds}
          onToggle={props.onToggleNote}
          onAdd={props.onAddCampaignNote}
          onEdit={props.onEditCampaignNote}
          onDelete={props.onDeleteCampaignNote}
          onReorder={props.onReorderCampaignNotes}
          onToggleChecklistItem={props.onToggleChecklistItem}
        />
      ),
    },
    {
      id: "adventure-notes",
      title: "Adventure Notes",
      hidden: !props.selectedAdventureId,
      column: 0,
      content: (
        <AdventureNotesPanel
          selectedAdventureId={props.selectedAdventureId}
          notes={props.adventureNotes}
          expandedNoteIds={props.expandedNoteIds}
          onToggle={props.onToggleNote}
          onAdd={props.onAddAdventureNote}
          onEdit={props.onEditAdventureNote}
          onDelete={props.onDeleteAdventureNote}
          onReorder={props.onReorderAdventureNotes}
          onToggleChecklistItem={props.onToggleChecklistItem}
        />
      ),
    },
    {
      id: "shared-notes",
      title: "Shared Notes",
      column: 2,
      content: (
        <SharedNotesPanel
          campaignId={props.campaignId}
          campaignSharedNotes={props.campaignSharedNotes}
          players={props.players}
        />
      ),
    },
  ] satisfies WorkspacePanel[];
}
