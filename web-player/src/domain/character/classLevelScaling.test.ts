import { describe, expect, it } from "vitest";
import { resolveScalingValueInContext } from "./parseFeatureEffectsDerivedHelpers";
import { deriveHitPointMaxBonusFromEffects } from "./parseFeatureEffectsDerived";
import type { ParsedFeatureEffects } from "./featureEffects";

// A Sorcerer 5 / Fighter 3: eight character levels, five of them in the owning class.
const context = { level: 8, classLevel: 5 };

describe("class-level scaling", () => {
  it("counts only the owning class's levels", () => {
    expect(resolveScalingValueInContext({ kind: "class_level" }, context)).toBe(5);
    expect(resolveScalingValueInContext({ kind: "class_level", multiplier: 3 }, context)).toBe(15);
    expect(resolveScalingValueInContext({ kind: "class_level", multiplier: 3, max: 10 }, context)).toBe(10);
  });

  it("rounds half the class level as the data asks", () => {
    expect(resolveScalingValueInContext({ kind: "half_class_level", round: "down" }, context)).toBe(2);
    expect(resolveScalingValueInContext({ kind: "half_class_level", round: "up" }, context)).toBe(3);
  });

  it("resolves to nothing without an owning class instead of using the character level", () => {
    expect(resolveScalingValueInContext({ kind: "class_level" }, { level: 8 })).toBeNull();
    expect(resolveScalingValueInContext({ kind: "half_class_level", round: "up" }, { level: 8 })).toBeNull();
  });

  it("adds Draconic Resilience hit points per Sorcerer level", () => {
    const source = { id: "draconic", kind: "class", name: "Draconic Resilience", text: "", progressionLevel: 5 };
    const parsed = [{
      source,
      effects: [{ id: "hp", source, type: "hit_points", mode: "max_bonus", amount: { kind: "class_level", className: "Sorcerer" } }],
    }] as unknown as ParsedFeatureEffects[];
    expect(deriveHitPointMaxBonusFromEffects(parsed, { level: 8 })).toBe(5);
  });
});
