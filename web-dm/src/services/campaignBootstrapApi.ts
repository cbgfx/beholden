import { flattenCampaignCharacterDto, flattenNoteDto, type CampaignCharacterDto, type NoteDto } from "@beholden/shared/api";
import type { Adventure, BoardColumn, CampaignCharacter, INpc, Note, TreasureEntry } from "@/domain/types/domain";
import { api } from "@/services/api";
import {
  treasureListRowToFlat,
  type TreasureListRow,
} from "@/services/collectionApi";

type CampaignBootstrapResponse = {
  adventures: Adventure[];
  players: CampaignCharacterDto[];
  inpcs: INpc[];
  notes: NoteDto[];
  boardColumns: BoardColumn[];
  treasure: TreasureListRow[];
};

export async function fetchCampaignBootstrap(campaignId: string, signal?: AbortSignal): Promise<{
  adventures: Adventure[];
  players: CampaignCharacter[];
  inpcs: INpc[];
  notes: Note[];
  boardColumns: BoardColumn[];
  treasure: TreasureEntry[];
}> {
  const response = await api<CampaignBootstrapResponse>(`/api/campaigns/${campaignId}/bootstrap`, { signal });
  return {
    adventures: response.adventures,
    players: response.players.map(flattenCampaignCharacterDto) as CampaignCharacter[],
    inpcs: response.inpcs,
    notes: response.notes.map((row) => ({ ...flattenNoteDto(row), bodyLoaded: false })) as Note[],
    boardColumns: response.boardColumns,
    treasure: response.treasure.map(treasureListRowToFlat) as TreasureEntry[],
  };
}
