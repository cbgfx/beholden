// web/src/views/CombatView/hooks/actions/useCombatFightActions.ts
import * as React from "react";
import { useNavigate } from "react-router-dom";
import { postEncounter, putEncounter } from "@/services/encounterApi";

type Args = {
  campaignId?: string;
  encounterId: string | undefined;
  setRound: (n: number | ((prev: number) => number)) => void;
  setActiveId: (id: string | null) => void;
  setTargetId: (id: string | null) => void;
  /** Reads the roster, round and active combatant from the server again. */
  reloadCombat: () => Promise<void>;
};

export function useCombatFightActions({
  campaignId,
  encounterId,
  setRound,
  setActiveId,
  setTargetId,
  reloadCombat,
}: Args) {
  const navigate = useNavigate();

  // The server puts the whole encounter back in one step (server/src/services/combat.reset.ts), so a
  // fight is never left half reset. A failure is thrown for the view to show, not hidden here.
  const resetFight = React.useCallback(async () => {
    if (!encounterId) return;
    await postEncounter(encounterId, "reset");
    setRound(1);
    setActiveId(null);
    setTargetId(null);
    await reloadCombat();
  }, [encounterId, setRound, setActiveId, setTargetId, reloadCombat]);

  const endCombat = React.useCallback(async () => {
    if (!encounterId) return;
    await putEncounter(encounterId, { status: "Complete", combat: { round: 1, activeCombatantId: null } });

    if (campaignId) navigate(`/campaign/${campaignId}`);
    else navigate("/");
  }, [campaignId, encounterId, navigate]);

  return { resetFight, endCombat };
}
