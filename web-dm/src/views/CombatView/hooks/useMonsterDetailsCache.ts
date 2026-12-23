import * as React from "react";
import { api } from "@/services/api";
import { useStore } from "@/store";
import { monsterPath } from "@beholden/shared/domain/compendium/monsterPath";
import { getPolymorphCondition } from "@beholden/shared/domain";
import type { EncounterActor, INpc } from "@/domain/types/domain";
import type { MonsterDetail } from "@/domain/types/compendium";

/**
 * Full statblocks for the monsters in a fight. They are cached by request path, which names both the
 * monster and its edition (see monsterPath).
 */
export function useMonsterDetailsCache(
  combatants: EncounterActor[],
  active: EncounterActor | null,
  target: EncounterActor | null,
  inpcsById: Record<string, INpc | undefined> | undefined,
  campaignRuleset: "5e" | "5.5e" | undefined,
) {
  const { state, dispatch } = useStore();
  const monsterCache = state.monsterDetails;

  const setMonsterCache = React.useCallback(
    (next: Record<string, MonsterDetail>) => {
      dispatch({ type: "mergeMonsterDetails", patch: next });
    },
    [dispatch]
  );

  const resolveMonsterPath = React.useCallback(
    (c: EncounterActor | null): string | null => {
      if (!c) return null;
      // If polymorphed into a compendium creature, show that creature's stats
      const polymorph = getPolymorphCondition(c.conditions);
      // Polymorphed: use the form's monster if set, or null to hide original stats.
      if (polymorph) {
        return polymorph.polymorphMonsterId
          ? monsterPath(polymorph.polymorphMonsterId, polymorph.polymorphMonsterRuleset ?? campaignRuleset)
          : null;
      }
      if (c.baseType === "monster" && c.baseId) return monsterPath(c.baseId, c.baseRuleset ?? campaignRuleset);
      if (c.baseType === "inpc") {
        const mid = inpcsById?.[String(c.baseId)]?.monsterId ?? null;
        return mid?.trim() ? monsterPath(mid, campaignRuleset) : null;
      }
      return null;
    },
    [campaignRuleset, inpcsById]
  );

  const activePath = resolveMonsterPath(active);
  const targetPath = resolveMonsterPath(target);

  const activeMonster = activePath ? monsterCache[activePath] ?? null : null;
  const targetMonster = targetPath ? monsterCache[targetPath] ?? null : null;

  const ensureMonster = React.useCallback(
    async (path: string) => {
      const cached = monsterCache[path] as (MonsterDetail & { _summaryOnly?: boolean }) | undefined;
      if (cached && !cached._summaryOnly) return;
      try {
        const d = await api<MonsterDetail>(path);
        dispatch({ type: "mergeMonsterDetails", patch: { [path]: d } });
      } catch {
        // ignore — panel will show without compendium data
      }
    },
    [monsterCache, dispatch]
  );

  // Ensure active combatant's monster data.
  React.useEffect(() => {
    if (activePath) void ensureMonster(activePath);
  }, [activePath, ensureMonster]);

  // Ensure target combatant's monster data.
  React.useEffect(() => {
    if (targetPath) void ensureMonster(targetPath);
  }, [targetPath, ensureMonster]);

  // Preload CR data for all roster monsters in parallel so initiative order
  // rows don't flash with missing XP/CR. Was a serial await-in-loop before.
  React.useEffect(() => {
    let alive = true;

    const missing = Array.from(
      new Set(
        combatants
          .map((c) => resolveMonsterPath(c))
          .filter((path): path is string => Boolean(path))
      )
    ).filter((path) => !monsterCache[path]);

    if (!missing.length) return;

    Promise.allSettled(
      missing.map((path) =>
        api<MonsterDetail>(`${path}&view=metrics`).then((d) => ({ path, d }))
      )
    ).then((results) => {
      if (!alive) return;
      const patch: Record<string, MonsterDetail> = {};
      for (const r of results) {
        if (r.status === "fulfilled") patch[r.value.path] = r.value.d;
      }
      if (Object.keys(patch).length) {
        dispatch({ type: "mergeMonsterDetails", patch });
      }
    });

    return () => { alive = false; };
  }, [combatants, monsterCache, dispatch, resolveMonsterPath]);

  return {
    monsterCache,
    setMonsterCache,
    activeMonster,
    targetMonster,
    ensureMonster,
    resolveMonsterPath,
  };
}
