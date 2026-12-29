import { showActionError } from "./showActionError";
import React from "react";
import type { AddMonsterOptions } from "@/domain/types/domain";
import { deleteEncounterCombatant, postEncounterCombatants } from "@/services/encounterApi";

export function useEncounterActions(
  encounterId: string | undefined,
  refreshEncounter?: () => Promise<void>
) {
  const addAllPlayers = React.useCallback(async () => {
    if (!encounterId) return;
    try {
      await postEncounterCombatants(encounterId, "addPlayers");
      await refreshEncounter?.();
    } catch (e) { showActionError(e); }
  }, [encounterId, refreshEncounter]);

  const addPlayerToEncounter = React.useCallback(async (playerId: string) => {
    if (!encounterId) return;
    try {
      await postEncounterCombatants(encounterId, "addPlayer", { playerId });
      await refreshEncounter?.();
    } catch (e) { showActionError(e); }
  }, [encounterId, refreshEncounter]);

  const addCreatureToEncounter = React.useCallback(async (playerId: string, creatureId: string) => {
    if (!encounterId) return;
    try {
      await postEncounterCombatants(encounterId, "addCreature", { playerId, creatureId });
      await refreshEncounter?.();
    } catch (e) { showActionError(e); }
  }, [encounterId, refreshEncounter]);

  const addMonster = React.useCallback(async (monsterId: string, qty: number, opts?: AddMonsterOptions) => {
    if (!encounterId) return;
    try {
      await postEncounterCombatants(encounterId, "addMonster", {
        monsterId,
        ruleset: opts?.ruleset,
        qty,
        friendly: Boolean(opts?.friendly ?? false),
        labelBase: opts?.labelBase?.trim() || undefined,
        ac: opts?.ac,
        acDetails: opts?.acDetails ?? undefined,
        hpMax: opts?.hpMax,
        hpDetails: opts?.hpDetails ?? undefined,
        attackOverrides: opts?.attackOverrides ?? null,
      });
      await refreshEncounter?.();
    } catch (e) { showActionError(e); }
  }, [encounterId, refreshEncounter]);

  const addWorldAction = React.useCallback(async (name: string, description?: string) => {
    if (!encounterId) return;
    try {
      await postEncounterCombatants(encounterId, "addWorldAction", { name, description });
      await refreshEncounter?.();
    } catch (e) { showActionError(e); }
  }, [encounterId, refreshEncounter]);

  const removeCombatant = React.useCallback(async (combatantId: string) => {
    if (!encounterId) return;
    try {
      await deleteEncounterCombatant(encounterId, combatantId);
      await refreshEncounter?.();
    } catch (e) { showActionError(e); }
  }, [encounterId, refreshEncounter]);

  const addINpcToEncounter = React.useCallback(async (inpcId: string) => {
    if (!encounterId) return;
    try {
      await postEncounterCombatants(encounterId, "addInpc", { inpcId });
      await refreshEncounter?.();
    } catch (e) { showActionError(e); }
  }, [encounterId, refreshEncounter]);

  return { addAllPlayers, addPlayerToEncounter, addCreatureToEncounter, addMonster, addWorldAction, removeCombatant, addINpcToEncounter };
}
