import { describe, expect, it } from "vitest";
import { featureBonusDamageFormula } from "./CharacterCombatPanels";
import { buildGrantedSpellDataFromEffects, parseFeatureEffects } from "@/domain/character/parseFeatureEffects";

describe("Compendium bonus damage", () => {
  const feature = {
    id: "explosive-impact",
    name: "Explosive Impact",
    text: "",
    progressionLevel: 7,
    bonusDamage: {
      name: "Impact", usage: "First hit this turn", appliesTo: "Weapon", damageType: "Fire",
      rolls: [{ level: 9, formula: "3d6" }, { level: 1, formula: "1d6" }, { level: 5, formula: "2d6" }],
    },
  };

  it("uses the best authored roll at the granting class level", () => {
    expect(featureBonusDamageFormula(feature, 12)).toBe("2d6");
  });

  it("does not infer bonus damage from a feature name or show it before its first roll", () => {
    expect(featureBonusDamageFormula({ id: "sneak", name: "Sneak Attack", text: "" }, 5)).toBeUndefined();
    expect(featureBonusDamageFormula({ ...feature, progressionLevel: 0 }, 12)).toBeUndefined();
  });
});

it("scales a resource display roll by class level and retains it when recovery changes", () => {
  const source = { id: "rune", kind: "class" as const, name: "Rune Pool", progressionLevel: 5 };
  const grant = {
    type: "resource_grant", resourceKey: "runes", label: "Runes", max: { kind: "fixed", value: 3 },
  };
  const parsed = [
    parseFeatureEffects({ source, text: "", classEffects: [{
      ...grant, displayRolls: [{ level: 1, formula: "d6" }, { level: 5, formula: "d8" }, { level: 10, formula: "d10" }],
    }] }),
    parseFeatureEffects({ source, text: "", classEffects: [{ ...grant, reset: "short_or_long_rest" }] }),
  ];
  const { resources } = buildGrantedSpellDataFromEffects(parsed, {
    str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10,
  }, 12);
  expect(resources).toMatchObject([{ key: "runes", displayRoll: "d8", reset: "SL", max: 3 }]);
});
