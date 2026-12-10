import type { EncounterActor } from "@/domain/types/domain";
import type { MonsterDetail } from "@/domain/types/compendium";

import { useCombatHpActions } from "@/views/CombatView/hooks/actions/useCombatHpActions";
import { useCombatantPatchActions } from "@/views/CombatView/hooks/actions/useCombatantPatchActions";
import { useCombatInitiativeActions } from "@/views/CombatView/hooks/actions/useCombatInitiativeActions";
import { useCombatFightActions } from "@/views/CombatView/hooks/actions/useCombatFightActions";
import { useCombatDrawerActions } from "@/views/CombatView/hooks/actions/useCombatDrawerActions";
import type { StoreDispatch } from "@/views/CombatView/hooks/actions/types";

type Args = {
  campaignId?: string;
  encounterId: string | undefined;
  round: number;
  orderedCombatants: EncounterActor[];
  setActiveId: (id: string | null) => void;
  setTargetId: (id: string | null) => void;
  setRound: (n: number | ((prev: number) => number)) => void;
  persistCombatState: (next: { round: number; activeId: string | null }) => Promise<void>;
  inpcsById: Record<string, { monsterId?: string | null } | undefined>;
  delta: string;
  setDelta: (v: string) => void;
  target: EncounterActor | null;
  refresh: () => Promise<void>;
  monsterCache: Record<string, MonsterDetail>;
  setMonsterCache: (next: Record<string, MonsterDetail>) => void;
  dispatch: StoreDispatch;
};

// Convenience aggregator for combat actions.
// NOTE: This is intentionally kept as a thin wrapper over smaller hooks.
export function useCombatActions({
  campaignId,
  encounterId,
  round,
  orderedCombatants,
  setActiveId,
  setTargetId,
  setRound,
  persistCombatState,
  inpcsById,
  delta,
  setDelta,
  target,
  monsterCache,
  setMonsterCache,
  refresh,
  dispatch
}: Args) {
  const { updateCombatant } = useCombatantPatchActions({ encounterId, combatants: orderedCombatants, dispatch, refresh });
  const { applyHpDelta, concentrationAlert, dismissConcentrationAlert, concentrationBusy, concentrationError, resolveConcentration, queueConcentrationChecks, clearConcentrationChecks } = useCombatHpActions({ encounterId, delta, setDelta, target, updateCombatant });
  const { rollInitiativeForMonsters, initiativeBusy, initiativeFeedback, initiativeError } = useCombatInitiativeActions({
    encounterId,
    orderedCombatants,
    inpcsById,
    monsterCache,
    setMonsterCache,
    refresh,
  });
  const { resetFight, endCombat } = useCombatFightActions({
    campaignId,
    encounterId,
    orderedCombatants,
    setRound,
    setActiveId,
    setTargetId,
    persistCombatState
  });
  const { onOpenOverrides, onOpenConditions, onOpenPolymorph } = useCombatDrawerActions({ encounterId, round, dispatch });

  return {
    applyHpDelta,
    concentrationAlert,
    queueConcentrationChecks, clearConcentrationChecks,
    concentrationBusy, concentrationError, resolveConcentration,
    dismissConcentrationAlert,
    updateCombatant,
    rollInitiativeForMonsters,
    initiativeBusy, initiativeFeedback, initiativeError,
    resetFight,
    endCombat,
    onOpenOverrides,
    onOpenConditions,
    onOpenPolymorph,
  };
}
