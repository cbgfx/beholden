import { metricsKey, monsterMetricsFor } from "@/domain/utils/monsterMetrics";
import * as React from "react";
import { api } from "@/services/api";
import type { EncounterActor, INpc } from "@/domain/types/domain";
import type { MonsterDetail } from "@/domain/types/compendium";
import type { Action } from "@/store/actions";

type Props = {
  combatants: EncounterActor[];
  inpcs: INpc[];
  monsterDetails: Record<string, MonsterDetail>;
  dispatch: (action: Action) => void;
  ruleset?: "5e" | "5.5e";
};

/**
 * Ensures monster details exist in the store for any monsters referenced by roster combatants.
 * Fetches all missing details in parallel rather than serially.
 */
export function useEnsureRosterMonsterDetails(props: Props) {
  const { combatants, dispatch, inpcs, monsterDetails, ruleset } = props;
  React.useEffect(() => {
    let cancelled = false;

    const run = async () => {
      const monsterIds = new Set<string>();
      for (const c of combatants) {
        if (c.baseType === "monster" && c.baseId && !monsterMetricsFor(monsterDetails, c.baseId, c.baseRuleset, ruleset)) monsterIds.add(c.baseId);
        if (c?.baseType === "inpc" && c.baseId != null) {
          const inpc = inpcs.find((x) => String(x.id) === String(c.baseId));
          if (inpc?.monsterId && !monsterMetricsFor(monsterDetails, inpc.monsterId, undefined, ruleset)) monsterIds.add(inpc.monsterId);
        }
      }

      if (!monsterIds.size) return;
      const ids = [...monsterIds];
      const batches = Array.from({ length: Math.ceil(ids.length / 500) }, (_, index) => ids.slice(index * 500, (index + 1) * 500));
      const results = await Promise.allSettled(batches.map((batch) =>
        api<{ rows: MonsterDetail[] }>("/api/compendium/monsters-metrics?ids=" + encodeURIComponent(batch.join(","))),
      ));
      if (cancelled) return;
      const patch: Record<string, MonsterDetail> = {};
      for (const result of results) {
        if (result.status !== "fulfilled") continue;
        for (const detail of result.value.rows) {
          if (detail.id && detail.ruleset) patch[metricsKey(detail.id, detail.ruleset)] = detail;
        }
      }
      if (Object.entries(patch).some(([key]) => !monsterDetails[key])) dispatch({ type: "mergeMonsterDetails", patch });
    };

    run();
    return () => { cancelled = true; };
  }, [combatants, dispatch, inpcs, monsterDetails, ruleset]);
}
