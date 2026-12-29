import { DmWorkspace } from "@/layout/workspace/DmWorkspace";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import * as React from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useStore } from "@/store";
import { api } from "@/services/api";
import { fetchCampaignCharacters } from "@/services/actorApi";
import type { CampaignCharacter, Encounter, INpc } from "@/domain/types/domain";
import { useConfirm } from "@/confirm/ConfirmContext";
import { CombatRosterHeader } from "@/views/CombatRosterView/components/CombatRosterHeader";
import { useEncounterCombatants } from "@/views/CombatView/hooks/useEncounterCombatants";
import { buildRosterLeftPanels } from "@/views/CombatRosterView/components/CombatRosterLeftColumn";
import { buildRosterCenterPanels } from "@/views/CombatRosterView/components/CombatRosterCenterColumn";
import { buildRosterRightPanels } from "@/views/CombatRosterView/components/CombatRosterRightColumn";
import { useEnsureRosterMonsterDetails } from "@/views/CombatRosterView/hooks/useEnsureRosterMonsterDetails";
import { useRosterMetrics } from "@/views/CombatRosterView/hooks/useRosterMetrics";
import { useEncounterActions } from "@/app/useEncounterActions";
import { useCampaignActions } from "@/app/useCampaignActions";
import { fetchEncounter } from "@/services/encounterApi";

export function CombatRosterView() {
  const translateUi = useUiTranslation("dmUi");
  const { campaignId, encounterId } = useParams();
  const nav = useNavigate();
  const { state, dispatch } = useStore();
  const confirm = useConfirm();
  const { refresh } = useEncounterCombatants(encounterId, dispatch);
  const [loadedEncounter, setLoadedEncounter] =
    React.useState<Encounter | null>(null);

  React.useEffect(() => {
    if (!encounterId) return;
    const controller = new AbortController();
    void fetchEncounter(encounterId, controller.signal)
      .then((loaded) => {
        setLoadedEncounter(loaded);
        dispatch({ type: "upsertEncounter", encounter: loaded });
      })
      .catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === "AbortError")) {
          console.error("Failed to load encounter", error);
        }
      });
    return () => controller.abort();
  }, [dispatch, encounterId]);

  const combatants = React.useMemo(() => {
    if (!encounterId) return [];
    return state.combatants.filter((c) => c.encounterId === encounterId);
  }, [state.combatants, encounterId]);

  const encounter = React.useMemo(() => {
    if (!encounterId) return null;
    return (
      state.encounters.find((e) => e.id === encounterId) ?? loadedEncounter
    );
  }, [encounterId, loadedEncounter, state.encounters]);

  useEnsureRosterMonsterDetails({
    combatants,
    inpcs: state.inpcs,
    monsterDetails: state.monsterDetails,
    dispatch,
    ruleset: state.campaigns.find((campaign) => campaign.id === campaignId)?.ruleset,
  });

  const playersById = React.useMemo(() => {
    const m: Record<string, { imageUrl?: string | null }> = {};
    for (const p of state.players) m[p.id] = { imageUrl: p.imageUrl };
    return m;
  }, [state.players]);

  const { xpByCombatantId, totalXp, difficulty } = useRosterMetrics({
    combatants,
    inpcs: state.inpcs,
    monsterDetails: state.monsterDetails,
    players: state.players,
    ruleset: state.campaigns.find((campaign) => campaign.id === campaignId)
      ?.ruleset,
  });

  // Encounter-scoped actions — keyed to the explicit route encounterId.
  const encounterActions = useEncounterActions(encounterId, refresh);

  // Campaign-scoped refresh: players + inpcs only (sufficient for roster view).
  const refreshCampaignForRoster = React.useCallback(
    async (cid: string) => {
      const [players, inpcs] = await Promise.all([
        fetchCampaignCharacters(cid, { includeSharedNotes: false }),
        api<INpc[]>(`/api/campaigns/${cid}/inpcs`),
      ]);
      dispatch({ type: "setPlayers", players: players as CampaignCharacter[] });
      dispatch({ type: "setINpcs", inpcs });
    },
    [dispatch],
  );

  const refreshEncounterForRoster = React.useCallback(
    async (_eid: string | null) => {
      await refresh();
    },
    [refresh],
  );

  const noop = React.useCallback(async () => {}, []);

  // Campaign-scoped actions (deletePlayer, deleteINpc, addINpcFromMonster, fullRestPlayers).
  const campaignActions = useCampaignActions(state, dispatch, confirm, {
    refreshAll: noop,
    refreshCampaign: refreshCampaignForRoster,
    refreshAdventure: noop,
    refreshEncounter: refreshEncounterForRoster,
  });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, minWidth: 0, width: "100%" }}>
      <CombatRosterHeader
        backTo={campaignId ? `/campaign/${campaignId}` : "/"}
        title={
          encounter
            ? translateUi("Combat Roster: {{value1}}", {
                value1: encounter.name,
              })
            : translateUi("Combat Roster")
        }
        totalXp={totalXp}
        difficulty={difficulty}
      />

      <DmWorkspace
        workspace="roster"
        panels={[
          ...buildRosterLeftPanels({
            players: state.players,
            combatants: combatants,
            inpcs: state.inpcs,
            selectedCampaignId: state.selectedCampaignId ?? "",
            selectedEncounterId: encounterId ?? null,
            onFullRest: campaignActions.fullRestPlayers,
            onCreatePlayer: () =>
              dispatch({
                type: "openDrawer",
                drawer: {
                  type: "createPlayer",
                  campaignId: state.selectedCampaignId,
                },
              }),
            onEditPlayer: (playerId) =>
              dispatch({
                type: "openDrawer",
                drawer: { type: "editPlayer", playerId },
              }),
            onDeletePlayer: campaignActions.deletePlayer,
            onAddPlayerToEncounter: encounterActions.addPlayerToEncounter,
            onAddCreatureToEncounter: encounterActions.addCreatureToEncounter,
            onAddINpcFromMonster: campaignActions.addINpcFromMonster,
            onEditINpc: (inpcId) =>
              dispatch({
                type: "openDrawer",
                drawer: { type: "editINpc", inpcId },
              }),
            onDeleteINpc: campaignActions.deleteINpc,
            onAddINpcToEncounter: encounterActions.addINpcToEncounter,
          }),
          ...buildRosterCenterPanels({
            selectedEncounter: encounter
              ? { id: encounter.id, name: encounter.name }
              : null,
            combatants: combatants,
            xpByCombatantId: xpByCombatantId,
            playersById: playersById,
            onAddMonster: encounterActions.addMonster,
            onAddWorldAction: encounterActions.addWorldAction,
            onAddAllPlayers: encounterActions.addAllPlayers,
            onOpenCombat: () =>
              encounterId &&
              nav(
                campaignId
                  ? `/campaign/${campaignId}/combat/${encounterId}`
                  : `/combat/${encounterId}`,
              ),
            onEditCombatant: (combatantId) =>
              encounterId
                ? dispatch({
                    type: "openDrawer",
                    drawer: { type: "editCombatant", encounterId, combatantId },
                  })
                : undefined,
            onRemoveCombatant: encounterActions.removeCombatant,
          }),
          ...buildRosterRightPanels({ encounterId: encounterId ?? null }),
        ]}
      />
    </div>
  );
}
