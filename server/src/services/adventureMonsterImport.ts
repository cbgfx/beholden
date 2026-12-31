import type Database from "better-sqlite3";
import { nativeEntryKey } from "@beholden/shared/domain/compendium/nativeCompendiumKey";
import { existingNativeContent } from "./compendium/nativeCompendiumManifest.js";
import { idOrGenerated, type NativeCompendiumBatch } from "./compendium/nativeCompendiumShared.js";
import { normalizeKey } from "../lib/text.js";

export type MonsterRuleset = "5e" | "5.5e";
type ExistingMonster = { id: string; ruleset: MonsterRuleset; name_key: string };
type BatchLike = { category?: unknown; entries?: unknown; [key: string]: unknown };

export function adventureMonsterKey(id: string, ruleset: MonsterRuleset): string {
  return nativeEntryKey("monsters", { id, ruleset });
}

/** What an adventure may bring along for a DM who is not an admin. */
const DM_CATEGORIES = new Set(["monsters", "items", "spells"]);
const ID_PREFIX: Record<string, string> = { monsters: "m_", items: "i_", spells: "s_" };

/**
 * The Compendium belongs to every campaign on the server and only an admin may change it. A DM's
 * adventure may still bring monsters, items and spells the server does not have, or it could not be
 * played; what the server has stays as it is. Throws when the file holds anything else, such as
 * classes or feats, which no adventure needs.
 */
export function onlyMissingAdventureEntries(db: Database.Database, batches: NativeCompendiumBatch[]): NativeCompendiumBatch[] {
  return batches.flatMap((batch) => {
    if (batch.entries.length === 0) return [];
    if (!DM_CATEGORIES.has(batch.category)) {
      throw new Error(`This adventure also contains ${batch.category}. Only an admin can add those, in the Compendium.`);
    }
    const existing = existingNativeContent(db, batch.category);
    const entries = batch.entries.filter((entry) => {
      const id = idOrGenerated(entry, ID_PREFIX[batch.category] ?? "", String(entry.name ?? ""));
      return !existing.has(nativeEntryKey(batch.category, { id, ruleset: entry.ruleset ? String(entry.ruleset) : undefined }));
    });
    return entries.length ? [{ ...batch, entries }] : [];
  });
}
export function planAdventureMonsterImports(
  compendium: unknown[],
  existingMonsters: ExistingMonster[],
): { compendium: unknown[]; monsterIdMap: Map<string, string> } {
  const monsterIdMap = new Map<string, string>();
  const byId = new Map(existingMonsters.map((monster) => [adventureMonsterKey(monster.id, monster.ruleset), monster.id]));
  const byName = new Map(existingMonsters.map((monster) => [`${monster.ruleset}:${monster.name_key}`, monster.id]));

  const planned = compendium.map((rawBatch) => {
    if (!rawBatch || typeof rawBatch !== "object" || Array.isArray(rawBatch)) return rawBatch;
    const batch = rawBatch as BatchLike;
    if (batch.category !== "monsters" || !Array.isArray(batch.entries)) return rawBatch;

    const entries = batch.entries.filter((rawEntry) => {
      if (!rawEntry || typeof rawEntry !== "object" || Array.isArray(rawEntry)) return true;
      const entry = rawEntry as Record<string, unknown>;
      const importedId = typeof entry.id === "string" ? entry.id.trim() : "";
      const ruleset: MonsterRuleset = entry.ruleset === "5e" ? "5e" : "5.5e";
      const name = typeof entry.name === "string" ? entry.name.trim() : "";
      const nameKey = normalizeKey(name);
      const importedKey = adventureMonsterKey(importedId, ruleset);
      const existingId = (importedId ? byId.get(importedKey) : undefined)
        ?? (nameKey ? byName.get(`${ruleset}:${nameKey}`) : undefined);

      if (existingId) {
        if (importedId) monsterIdMap.set(importedKey, existingId);
        return false;
      }

      if (importedId) byId.set(importedKey, importedId);
      if (importedId && nameKey) byName.set(`${ruleset}:${nameKey}`, importedId);
      return true;
    });

    return { ...batch, entries };
  });

  return { compendium: planned, monsterIdMap };
}
