import { fetchEncounterActor } from "@/services/actorApi";
import * as React from "react";
import type { EncounterActor } from "@/domain/types/domain";
import { resolveCombatantDamage } from "@/views/CombatView/utils/polymorphDamage";
import { parseSignedHpDelta, resolveCombatantHealing } from "@/views/CombatView/utils/hpDelta";
import { concentrationSaveDc } from "@beholden/shared/domain";

export type ConcentrationCheck = { id: string; name: string; dc: number; concentrationId?: string | null };

type Args = {
  encounterId: string | undefined;
  delta: string;
  setDelta: (v: string) => void;
  target: EncounterActor | null;
  updateCombatant: (id: string, patch: Record<string, unknown>) => Promise<void>;
};

export function useCombatHpActions({ encounterId, delta, setDelta, target, updateCombatant }: Args) {
  const [concentrationChecks, setConcentrationChecks] = React.useState<ConcentrationCheck[]>([]);
  const concentrationAlert = concentrationChecks[0] ?? null;
  const queueConcentrationChecks = React.useCallback((checks: ConcentrationCheck[]) => setConcentrationChecks(previous => [...previous, ...checks]), []);

  const [concentrationBusy, setConcentrationBusy] = React.useState(false);
  const [concentrationError, setConcentrationError] = React.useState<string | null>(null);
  React.useEffect(() => { setConcentrationChecks([]); setConcentrationError(null); }, [encounterId]);
  const resolveConcentration = async (passed: boolean) => {
    if (!concentrationAlert || !encounterId || concentrationBusy) return;
    setConcentrationBusy(true); setConcentrationError(null);
    try {
      if (!passed) {
        const current = await fetchEncounterActor(encounterId, concentrationAlert.id);
        const concentration = current.conditions.find(condition => condition.key === "concentration");
        if (concentration && (concentration.concentrationId ?? null) !== (concentrationAlert.concentrationId ?? null)) throw new Error("This creature is concentrating on a new spell. The old check cannot end it.");
        if (concentration) await updateCombatant(current.id, { conditions: current.conditions.filter(condition => condition.key !== "concentration"), previousConditions: current.conditions });
      }
      setConcentrationChecks(previous => previous.slice(1));
    } catch (cause) { setConcentrationError(cause instanceof Error ? cause.message : "Unable to resolve concentration."); }
    finally { setConcentrationBusy(false); }
  };

  const applyHpDelta = React.useCallback(
    async (defaultKind: "damage" | "heal", deltaOverride?: string) => {
      if (!encounterId || !target) return;
      const { kind, amount } = parseSignedHpDelta(deltaOverride ?? delta, defaultKind);
      if (amount <= 0) return;

      if (kind === "damage") {
        // resolved is only an optimistic preview for instant UI feedback — the server resolves
        // hpDelta authoritatively against its own freshly-read state (see combat.ts), so a
        // concurrent change (e.g. someone else granting temp HP right now) can't get clobbered.
        const resolved = resolveCombatantDamage(target, amount);
        if (!resolved) return;
        await updateCombatant(target.id, {
          hpCurrent: resolved.hpCurrent,
          overrides: resolved.overrides,
          ...(resolved.conditions ? { conditions: resolved.conditions } : {}),
          hpDelta: { kind: "damage", amount },
        });
        setDelta("");

        if (amount > 0 && resolved.hpCurrent > 0 && target.conditions?.some(c => c.key === "concentration")) {
          const dc = concentrationSaveDc(amount);
          queueConcentrationChecks([{ id: target.id, name: target.label || target.name, dc, concentrationId: target.conditions.find(condition => condition.key === "concentration")?.concentrationId }]);
        }
        return;
      }

      const resolved = resolveCombatantHealing(target, amount);
      if (!resolved) return;

      await updateCombatant(target.id, {
        hpCurrent: resolved.hpCurrent,
        overrides: resolved.overrides,
        hpDelta: { kind: "heal", amount },
      });
      setDelta("");
    },
    [encounterId, target, delta, setDelta, updateCombatant, queueConcentrationChecks]
  );

  return {
    applyHpDelta,
    concentrationAlert,
    queueConcentrationChecks,
    clearConcentrationChecks: () => setConcentrationChecks([]),
    concentrationBusy, concentrationError, resolveConcentration,
    dismissConcentrationAlert: () => setConcentrationChecks(previous => previous.slice(1)),
  };
}
