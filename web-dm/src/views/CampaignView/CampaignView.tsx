import { DmWorkspace } from "@/layout/workspace/DmWorkspace";
import React from "react";
import { useNavigate } from "react-router-dom";
import { useStore } from "@/store";
import type { AddMonsterOptions } from "@/domain/types/domain";
import { fetchNoteById } from "@/services/collectionApi";
import { useNoteChecklist } from "@/views/CampaignView/hooks/useNoteChecklist";
import { useOpenEncounterMetrics } from "@/views/CampaignView/hooks/useOpenEncounterMetrics";
import { buildCampaignLeftPanels } from "@/views/CampaignView/components/CampaignLeftSidebar";
import { buildCampaignMainPanels } from "@/views/CampaignView/components/CampaignMainColumn";
import { buildCampaignRightPanels } from "@/views/CampaignView/components/CampaignRightSidebar";

export function CampaignView(props: {
  onCreateAdventure: () => void;
  onCreateEncounter: () => void;

  onEditAdventure: (adventureId: string) => void;
  onDeleteAdventure: (adventureId: string) => void;

  onEditEncounter: (encounterId: string) => void;
  onDuplicateEncounter: (encounterId: string) => void;
  onDeleteEncounter: (encounterId: string) => void;

  onAddCampaignNote: () => void;
  onAddAdventureNote: () => void;
  onEditCampaignNote: (noteId: string) => void;
  onDeleteCampaignNote: (noteId: string) => void;
  onEditAdventureNote: (noteId: string) => void;
  onDeleteAdventureNote: (noteId: string) => void;
  onFullRest: () => void;
  onCreatePlayer: () => void;
  onEditPlayer: (playerId: string) => void;
  onDeletePlayer: (playerId: string) => void;
  onAddPlayerToEncounter: (playerId: string) => void;

  onAddINpcFromMonster: (
    monsterId: string,
    qty: number,
    opts?: AddMonsterOptions,
  ) => void;
  onEditINpc: (inpcId: string) => void;
  onDeleteINpc: (inpcId: string) => void;
  onAddINpcToEncounter: (inpcId: string) => void;
  onReorderAdventures: (ids: string[]) => void;
  onReorderEncounters: (ids: string[]) => void;
  onExportAdventure: (adventureId: string) => void;
  onImportAdventure: () => void;
  onReorderCampaignNotes: (ids: string[]) => void;
  onReorderAdventureNotes: (ids: string[]) => void;
}) {
  const { state, dispatch } = useStore();
  const nav = useNavigate();

  const {
    adventures,
    selectedAdventureId,
    encounters,
    selectedEncounterId,
    players,
    inpcs,
    combatants,
    campaignNotes,
    adventureNotes,
    expandedNoteIds,
  } = state;

  const selectedCampaign = state.campaigns.find(
    (c) => c.id === state.selectedCampaignId,
  );
  const campaignSharedNotes = selectedCampaign?.sharedNotes ?? "";

  const { encountersForPanel } = useOpenEncounterMetrics({
    selectedAdventureId,
    encounters,
    players,
    inpcs,
    monsterDetails: state.monsterDetails,
    dispatch,
    ruleset: selectedCampaign?.ruleset,
  });
  const selectedEncounterCounts = React.useMemo(() => {
    if (!selectedEncounterId) return null;
    const roster = combatants.filter(
      (combatant) => combatant.encounterId === selectedEncounterId,
    );
    return {
      players: roster.filter((combatant) => combatant.baseType === "player")
        .length,
      friendlies: roster.filter(
        (combatant) =>
          combatant.baseType !== "player" &&
          combatant.baseType !== "world" &&
          combatant.friendly,
      ).length,
      hostiles: roster.filter(
        (combatant) =>
          combatant.baseType !== "player" &&
          combatant.baseType !== "world" &&
          !combatant.friendly,
      ).length,
    };
  }, [combatants, selectedEncounterId]);

  // A reconnect can replace note bodies with summaries while they remain expanded.
  React.useEffect(() => {
    let active = true;
    for (const note of [...campaignNotes, ...adventureNotes]) {
      if (note.bodyLoaded !== false || !expandedNoteIds.includes(note.id)) continue;
      void fetchNoteById(note.id).then((full) => {
        if (!active) return;
        dispatch({ type: full.scope === "adventure" ? "upsertAdventureNote" : "upsertCampaignNote", note: full });
      }).catch(() => {});
    }
    return () => { active = false; };
  }, [campaignNotes, adventureNotes, expandedNoteIds, dispatch]);

  const allNotes = React.useMemo(() => [...campaignNotes, ...adventureNotes], [campaignNotes, adventureNotes]);
  const toggleChecklistItem = useNoteChecklist(allNotes, dispatch);

  const handleToggleNote = React.useCallback(
    (noteId: string) => {
      dispatch({ type: "toggleNote", noteId });
      const isExpanded = state.expandedNoteIds.includes(noteId);
      if (isExpanded) return;
      const note = [...state.campaignNotes, ...state.adventureNotes].find(
        (entry) => entry.id === noteId,
      );
      if (!note || note.text || note.bodyLoaded === false) return;
      void fetchNoteById(noteId)
        .then((full) => {
          if (full.scope === "adventure") {
            dispatch({ type: "upsertAdventureNote", note: full });
          } else {
            dispatch({ type: "upsertCampaignNote", note: full });
          }
        })
        .catch(() => {});
    },
    [
      dispatch,
      state.adventureNotes,
      state.campaignNotes,
      state.expandedNoteIds,
    ],
  );

  return (
    <DmWorkspace
      workspace="campaign"
      panels={[
        ...buildCampaignLeftPanels({
          adventures: adventures,
          selectedAdventureId: selectedAdventureId,
          encounters: encountersForPanel,
          selectedEncounterId: selectedEncounterId,
          selectedEncounterCounts: selectedEncounterCounts,
          onSelectAdventure: (id) =>
            dispatch({
              type: "selectAdventure",
              adventureId: id === selectedAdventureId ? null : id,
            }),
          onCreateAdventure: props.onCreateAdventure,
          onEditAdventure: props.onEditAdventure,
          onDeleteAdventure: props.onDeleteAdventure,
          onReorderAdventures: props.onReorderAdventures,
          onExportAdventure: props.onExportAdventure,
          onImportAdventure: props.onImportAdventure,
          onSelectEncounter: (id) =>
            dispatch({
              type: "selectEncounter",
              encounterId: id === selectedEncounterId ? null : id,
            }),
          onBuildEncounter: (id) =>
            state.selectedCampaignId
              ? nav(`/campaign/${state.selectedCampaignId}/roster/${id}`)
              : nav(`/roster/${id}`),
          onPlayEncounter: (id) =>
            state.selectedCampaignId
              ? nav(`/campaign/${state.selectedCampaignId}/combat/${id}`)
              : nav(`/combat/${id}`),
          onCreateEncounter: props.onCreateEncounter,
          onEditEncounter: props.onEditEncounter,
          onDuplicateEncounter: props.onDuplicateEncounter,
          onDeleteEncounter: props.onDeleteEncounter,
          onReorderEncounters: props.onReorderEncounters,
        }),
        ...buildCampaignMainPanels({
          players: players,
          combatants: combatants,
          selectedEncounterId: selectedEncounterId,
          onFullRest: props.onFullRest,
          onCreatePlayer: props.onCreatePlayer,
          onEditPlayer: props.onEditPlayer,
          onDeletePlayer: props.onDeletePlayer,
          onAddPlayerToEncounter: props.onAddPlayerToEncounter,
          inpcs: inpcs,
          selectedCampaignId: state.selectedCampaignId,
          binderId: selectedCampaign?.binderId,
          campaignCurrentDate: selectedCampaign?.currentDate?.sort,
          onAddINpcFromMonster: props.onAddINpcFromMonster,
          onEditINpc: props.onEditINpc,
          onDeleteINpc: props.onDeleteINpc,
          onAddINpcToEncounter: props.onAddINpcToEncounter,
        }),
        ...buildCampaignRightPanels({
          selectedAdventureId: selectedAdventureId,
          campaignNotes: campaignNotes,
          boardColumns: state.boardColumns,
          adventureNotes: adventureNotes,
          expandedNoteIds: expandedNoteIds,
          onToggleNote: handleToggleNote,
          onToggleChecklistItem: toggleChecklistItem,
          players: players,
          campaignId: state.selectedCampaignId,
          campaignSharedNotes: campaignSharedNotes,
          onAddCampaignNote: props.onAddCampaignNote,
          onEditCampaignNote: props.onEditCampaignNote,
          onDeleteCampaignNote: props.onDeleteCampaignNote,
          onReorderCampaignNotes: props.onReorderCampaignNotes,
          onAddAdventureNote: props.onAddAdventureNote,
          onEditAdventureNote: props.onEditAdventureNote,
          onDeleteAdventureNote: props.onDeleteAdventureNote,
          onReorderAdventureNotes: props.onReorderAdventureNotes,
        }),
      ]}
    />
  );
}
