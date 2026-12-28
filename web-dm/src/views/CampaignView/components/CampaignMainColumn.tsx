import type { WorkspacePanel } from "@/layout/workspace/DmWorkspace";
import type { AddMonsterOptions } from "@/domain/types/domain";
import { PlayersPanel } from "@/views/CampaignView/panels/PlayersPanel";
import { INpcsPanel } from "@/views/CampaignView/panels/INpcsPanel";
import type {
  EncounterActor,
  CampaignCharacter,
  INpc,
} from "@/domain/types/domain";

export function buildCampaignMainPanels(props: {
  players: CampaignCharacter[];
  combatants: EncounterActor[];
  inpcs: INpc[];
  selectedEncounterId: string | null;
  onFullRest: () => void;
  onCreatePlayer: () => void;
  onEditPlayer: (playerId: string) => void;
  onDeletePlayer: (playerId: string) => void;
  onAddPlayerToEncounter: (playerId: string) => void;
  selectedCampaignId: string | null;
  binderId?: string | null;
  campaignCurrentDate?: number | null;
  onAddINpcFromMonster: (
    monsterId: string,
    qty: number,
    opts?: AddMonsterOptions,
  ) => void;
  onEditINpc: (inpcId: string) => void;
  onDeleteINpc: (inpcId: string) => void;
  onAddINpcToEncounter: (inpcId: string) => void;
}) {
  return [
    {
      id: "players",
      title: "Characters",
      column: 1,
      content: (
        <PlayersPanel
          players={props.players}
          combatants={props.combatants}
          selectedEncounterId={props.selectedEncounterId}
          onFullRest={props.onFullRest}
          onCreatePlayer={props.onCreatePlayer}
          onEditPlayer={props.onEditPlayer}
          onDeletePlayer={props.onDeletePlayer}
          onAddPlayerToEncounter={props.onAddPlayerToEncounter}
        />
      ),
    },
    {
      id: "party-npcs",
      title: "Party NPCs",
      column: 1,
      content: (
        <INpcsPanel
          inpcs={props.inpcs}
          selectedCampaignId={props.selectedCampaignId}
          binderId={props.binderId}
          currentDate={props.campaignCurrentDate}
          selectedEncounterId={props.selectedEncounterId}
          onAddINpcFromMonster={props.onAddINpcFromMonster}
          onEditINpc={props.onEditINpc}
          onDeleteINpc={props.onDeleteINpc}
          onAddINpcToEncounter={props.onAddINpcToEncounter}
        />
      ),
    },
  ] satisfies WorkspacePanel[];
}
