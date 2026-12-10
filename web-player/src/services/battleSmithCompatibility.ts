type JsonRecord = Record<string, any>;

/** Repair the original 2024 pack's fixed Jolt count and mislabeled healing tier on read.
 * Existing imports receive the correction without requiring a compendium re-import.
 */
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
