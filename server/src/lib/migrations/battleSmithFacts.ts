import type { Db } from "../db.js";
import { computeContentHashSync } from "@beholden/shared/domain/compendium/computeContentHashSync";

type JsonRecord = Record<string, any>;

export function repairBattleSmithClass(entry: JsonRecord): JsonRecord {
  if (entry.id !== "c_artificer" || entry.ruleset !== "5.5e") return entry;
  return {
    ...entry,
    levels: (entry.levels ?? []).map((level: JsonRecord) => ({
      ...level,
      resources: level.resources?.filter((resource: JsonRecord) =>
        !(resource.subclass === "sc_artificer_battle_smith" && resource.name === "Arcane Jolt")),
      features: level.features?.map((feature: JsonRecord) => {
        if (feature.subclass !== "sc_artificer_battle_smith" || feature.id !== "level_9_feature_4") return feature;
        const effects = feature.effects ?? [];
        return {
          ...feature,
          effects: effects.some((effect: JsonRecord) => effect.type === "resource_grant" && effect.resourceKey === "arcane_jolt")
            ? effects
            : [...effects, {
              type: "resource_grant", resourceKey: "arcane_jolt", label: "Arcane Jolt",
              max: { kind: "ability_mod", ability: "int", min: 1 },
              reset: "long_rest", restoreAmount: "all",
            }],
          scalingRolls: feature.scalingRolls?.map((roll: JsonRecord) =>
            roll.description === "Heal" && roll.formula === "4d6" && roll.level === 9
              ? { ...roll, level: 15 } : roll),
        };
      }),
    })),
  };
}


export function migrateBattleSmithFacts(db: Db): boolean {
  const rows = db.prepare("SELECT rowid, data_json FROM compendium_classes WHERE id = ? AND ruleset = ?")
    .all("c_artificer", "5.5e") as { rowid: number; data_json: string }[];
  const update = db.prepare("UPDATE compendium_classes SET data_json = ?, content_hash = ? WHERE rowid = ?");
  for (const row of rows) {
    let entry: JsonRecord;
    try { entry = JSON.parse(row.data_json); } catch { return false; }
    const next = repairBattleSmithClass(entry);
    if (JSON.stringify(next) !== JSON.stringify(entry)) {
      update.run(JSON.stringify(next), computeContentHashSync(next), row.rowid);
    }
  }
  return true;
}
