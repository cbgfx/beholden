import type { ConcentrationCheck } from "./actions/useCombatHpActions";
import * as React from "react";
import type { EncounterActor } from "@/domain/types/domain";
import { parseSignedHpDelta } from "@/views/CombatView/utils/hpDelta";
import { postEncounterCombatants } from "@/services/encounterApi";

type Props = {
  encounterId: string | undefined;
  onConcentrationChecks?: (checks: ConcentrationCheck[]) => void;
  refresh?: () => Promise<void>;
  delta: string;
  setDelta: (v: string) => void;
  orderedCombatants: EncounterActor[];
};

export function useBulkDamageMode({ encounterId, delta, setDelta, orderedCombatants, onConcentrationChecks, refresh }: Props) {
  const [bulkMode, setBulkMode] = React.useState(false);
  const [bulkSelectedIds, setBulkSelectedIds] = React.useState<Set<string>>(new Set());

  const toggleBulkMode = React.useCallback(() => {
    setBulkMode((prev) => {
      if (prev) setBulkSelectedIds(new Set());
      return !prev;
    });
  }, []);

  const toggleBulkSelect = React.useCallback((id: string) => {
    if (orderedCombatants.some((combatant) => combatant.id === id && combatant.baseType === "world")) return;
    setBulkSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, [orderedCombatants]);

  const applyBulkHpDelta = React.useCallback(async (defaultKind: "damage" | "heal", deltaOverride?: string) => {
    const resolvedDelta = deltaOverride ?? delta;
    if (!encounterId || bulkSelectedIds.size === 0 || !resolvedDelta.trim()) return;
    const { kind, amount } = parseSignedHpDelta(resolvedDelta, defaultKind);
    if (amount <= 0) return;
    const ids = orderedCombatants.filter((c) => bulkSelectedIds.has(c.id) && c.baseType !== "world").map(c => c.id);
    const result = await postEncounterCombatants<{ checks: ConcentrationCheck[] }>(encounterId, "bulkHp", { ids, kind, amount });
    onConcentrationChecks?.(result.checks ?? []);
    await refresh?.();
    setDelta("");
    setBulkSelectedIds(new Set());
    setBulkMode(false);
  }, [encounterId, bulkSelectedIds, delta, orderedCombatants, setDelta, onConcentrationChecks, refresh]);

  return {
    bulkMode,
    bulkSelectedIds,
    toggleBulkMode,
    toggleBulkSelect,
    applyBulkHpDelta,
  };
}
