import * as React from "react";
import type { EncounterActor } from "@/domain/types/domain";
import { allHaveInitiative, orderByInitiative } from "@/views/CombatView/engine/CombatEngine";
import { useRosterMaps } from "@/views/CombatView/hooks/useRosterMaps";
import type { State } from "@/store/state";

type Args = {
  encounterId: string | undefined;
  state: State;
  targetId: string | null;
};

export function useCombatViewModel({ encounterId, state, targetId }: Args) {
  // The store still holds the fight that was open before until this one has loaded.
  const combatants = React.useMemo(
    () => state.combatants.filter((combatant) => combatant.encounterId === encounterId),
    [state.combatants, encounterId],
  );
  const orderedCombatants = React.useMemo(() => orderByInitiative(combatants) as EncounterActor[], [combatants]);
  const canNavigate = React.useMemo(() => allHaveInitiative(combatants), [combatants]);

  const target = React.useMemo(
    () => combatants.find((c) => c.id === targetId) ?? null,
    [combatants, targetId]
  );

  const { playersById, inpcsById } = useRosterMaps(state.players, state.inpcs);

  return {
    combatants,
    orderedCombatants,
    canNavigate,
    target,
    playersById,
    inpcsById
  };
}
