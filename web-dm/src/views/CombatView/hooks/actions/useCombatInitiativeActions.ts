import * as React from "react";
import { api } from "@/services/api";
import type { EncounterActor } from "@/domain/types/domain";
import type { MonsterDetail } from "@/domain/types/compendium";
import { dexModFromMonster } from "@/views/CombatView/utils/combat";
import { monsterPath } from "@beholden/shared/domain/compendium/monsterPath";
import { putEncounterCombatant } from "@/services/encounterApi";

type Args = {
  encounterId: string | undefined;
  orderedCombatants: EncounterActor[];
  inpcsById: Record<string, { monsterId?: string | null } | undefined>;
  monsterCache: Record<string, MonsterDetail>;
  setMonsterCache: (next: Record<string, MonsterDetail>) => void;
  campaignRuleset: "5e" | "5.5e" | undefined;
  refresh: () => Promise<void>;
};

export function useCombatInitiativeActions({
  encounterId,
  orderedCombatants,
  inpcsById,
  monsterCache,
  setMonsterCache,
  campaignRuleset,
  refresh,
}: Args) {
  const [initiativeBusy, setInitiativeBusy] = React.useState(false);
  const [initiativeError, setInitiativeError] = React.useState("");
  const rolling = React.useRef(false);
  const rollInitiativeForMonsters = React.useCallback(async () => {
    if (!encounterId || rolling.current) return;
    rolling.current = true;
    setInitiativeBusy(true);
    setInitiativeError("");
    let failed = 0;
    try {
      const missing = (c: EncounterActor) => c.initiative == null || !Number.isFinite(Number(c.initiative));
      const targets = orderedCombatants.filter((c) => ["monster", "inpc", "world"].includes(c.baseType) && missing(c));
      const hasPlayers = orderedCombatants.some((c) => c.baseType === "player" && missing(c));
      // A Steel Defender acts right after its owner, so it takes their initiative and never rolls.
      const ownerOf = (c: EncounterActor) => c.companion?.actsAfterOwner
        ? orderedCombatants.find((owner) => owner.baseType === "player" && owner.baseId === c.companion?.playerId)
        : undefined;
      if (!targets.length && !hasPlayers) return;
      const localCache = { ...monsterCache };
      for (const c of targets) {
        try {
          const owner = ownerOf(c);
          if (owner) {
            // Without one yet, the server sets it as soon as the owner's comes in.
            if (!missing(owner)) await putEncounterCombatant(encounterId, c.id, { initiative: Number(owner.initiative) });
            continue;
          }
          let mod = 0;
          if (c.baseType !== "world") {
            const monsterId = c.baseType === "inpc" ? inpcsById[c.baseId]?.monsterId : c.baseId;
            if (monsterId) {
              const path = monsterPath(monsterId, c.baseRuleset ?? campaignRuleset);
              // The roster preload caches a metrics-only summary (CR/XP, no ability scores);
              // it cannot supply a DEX modifier, so fetch the full statblock instead.
              const cached = localCache[path] as (MonsterDetail & { _summaryOnly?: boolean }) | undefined;
              const detail = cached && !cached._summaryOnly ? cached : await api<MonsterDetail>(path);
              localCache[path] = detail;
              mod = dexModFromMonster(detail);
            }
          }
          await putEncounterCombatant(encounterId, c.id, { initiative: 1 + Math.floor(Math.random() * 20) + mod });
        } catch { failed++; }
      }
      setMonsterCache(localCache);
      if (hasPlayers) {
        try {
          await api(`/api/encounters/${encounterId}/prompt-initiative`, { method: "POST" });
        } catch { failed++; }
      }
      await refresh();
      if (failed) setInitiativeError(`${failed} initiative action${failed === 1 ? "" : "s"} failed. Try again for the remaining combatants.`);
    } catch {
      setInitiativeError("Could not refresh initiative. Reload the encounter before trying again.");
    } finally {
      rolling.current = false;
      setInitiativeBusy(false);
    }
  }, [encounterId, orderedCombatants, monsterCache, setMonsterCache, campaignRuleset, inpcsById, refresh]);

  return { rollInitiativeForMonsters, initiativeBusy, initiativeError };
}
