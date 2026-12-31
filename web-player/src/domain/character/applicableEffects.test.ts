import { describe, expect, it } from "vitest";
import type { FeatureEffect, ParsedFeatureEffects } from "./featureEffects";
import { collectSensesFromEffects, deriveAttackDamageDiceOverrideFromEffects, keepApplicableEffects } from "./parseFeatureEffectsDerived";

/** One feature with the given effects; `progressionLevel` is the level in the class that owns it. */
function feature(id: string, effects: Array<Record<string, unknown>>, progressionLevel?: number): ParsedFeatureEffects {
  const source = { id, kind: progressionLevel == null ? "species" : "class", name: id, progressionLevel };
  return { source, effects: effects.map((effect, index) => ({ id: `${id}:${index}`, source, ...effect }) as unknown as FeatureEffect) } as ParsedFeatureEffects;
}

const speed = (extra: Record<string, unknown>) => ({ type: "speed", mode: "bonus", amount: 10, ...extra });
const unarmored = { level: 10, armorState: "no_armor" as const };
/** How many of the effects still count for a character in this state. */
const kept = (parsed: ParsedFeatureEffects, state: Partial<Parameters<typeof keepApplicableEffects>[1]> = {}) =>
  keepApplicableEffects([parsed], { ...unarmored, ...state })[0]!.effects.length;

describe("keepApplicableEffects", () => {
  it("waits for the class level for class features and the character level for anything else", () => {
    expect(kept(feature("monk", [speed({ requiredLevel: 6 })], 5))).toBe(0);
    expect(kept(feature("monk", [speed({ requiredLevel: 6 })], 6))).toBe(1);
    expect(kept(feature("species", [speed({ requiredLevel: 5 })]), { level: 4 })).toBe(0);
    expect(kept(feature("species", [speed({ requiredLevel: 5 })]), { level: 5 })).toBe(1);
  });

  it("switches effects off for worn armor and a held shield", () => {
    const monk = feature("monk", [speed({ gate: { armorState: "no_armor", shieldAllowed: false } })], 2);
    expect(kept(monk)).toBe(1);
    expect(kept(monk, { armorState: "not_heavy" })).toBe(0);
    expect(kept(monk, { shieldEquipped: true })).toBe(0);
    const barbarian = feature("barbarian", [speed({ gate: { armorState: "not_heavy" } })], 5);
    expect(kept(barbarian, { armorState: "not_heavy" })).toBe(1);
    expect(kept(barbarian, { armorState: "any" })).toBe(0);
  });

  it("only counts Wild Shape effects while transformed, and never counts activated ones", () => {
    const druid = feature("druid", [speed({ gate: { duration: "while_wild_shaped" } })], 10);
    expect(kept(druid)).toBe(0);
    expect(kept(druid, { wildShaped: true })).toBe(1);
    expect(kept(feature("flight", [speed({ gate: { duration: "special" } })]))).toBe(0);
    // War Caster helps Concentration saves only, so it must not raise every Constitution save.
    expect(kept(feature("war-caster", [speed({ gate: { notes: "concentration_only" } })]))).toBe(0);
    // Rage stays: the sheet shows raging numbers next to the normal ones.
    expect(kept(feature("rage", [speed({ gate: { duration: "while_raging" } })], 1))).toBe(1);
  });
});

describe("collectSensesFromEffects", () => {
  const darkvision = (mode: string, range: number) => ({ type: "senses", mode, senses: [{ kind: "darkvision", range }] });
  const shadow = feature("shadow", [darkvision("grant", 60), darkvision("bonus", 60)], 3);

  it("adds a feature's Darkvision bonus only on top of Darkvision from elsewhere", () => {
    expect(collectSensesFromEffects([shadow])).toEqual([{ kind: "darkvision", range: 60 }]);
    const dwarf = feature("dwarf", [darkvision("grant", 120)]);
    expect(collectSensesFromEffects([dwarf, shadow])).toEqual([{ kind: "darkvision", range: 180 }]);
    expect(collectSensesFromEffects([shadow, dwarf])).toEqual([{ kind: "darkvision", range: 180 }]);
  });
});

describe("deriveAttackDamageDiceOverrideFromEffects", () => {
  it("uses the best die, whatever order the features come in", () => {
    const die = (id: string, dice: string) => feature(id, [{ type: "attack", mode: "damage_die_override", amount: { kind: "fixed", dice }, gate: { notes: "unarmed_only" } }]);
    const small = die("feat", "1d4"), large = die("martial-arts", "1d8");
    expect(deriveAttackDamageDiceOverrideFromEffects([small, large], { isUnarmed: true })).toBe("1d8");
    expect(deriveAttackDamageDiceOverrideFromEffects([large, small], { isUnarmed: true })).toBe("1d8");
  });
});

it("uses Martial Arts dice for Unarmed Strikes and Monk weapons, but for nothing else", () => {
  const martialArts = feature("martial-arts", [{ type: "attack", mode: "damage_die_override", amount: { kind: "fixed", dice: "1d8" }, gate: { notes: "unarmed_or_monk_weapon" } }]);
  const dice = (attack: { isUnarmed?: boolean; isMonkWeapon?: boolean; isWeapon?: boolean }) => deriveAttackDamageDiceOverrideFromEffects([martialArts], attack);
  expect([dice({ isUnarmed: true }), dice({ isWeapon: true, isMonkWeapon: true }), dice({ isWeapon: true })]).toEqual(["1d8", "1d8", null]);
});
