import { describe, expect, it } from "vitest";
import { featEligibilityProblem, featMeetsLevelPrerequisite, type FeatEligibilityFacts, type FeatPrerequisite } from "./featEligibility";

const facts = (changes: Partial<FeatEligibilityFacts> = {}): FeatEligibilityFacts => ({
  level: 4, classNames: ["Fighter"], scores: { str: 13, dex: 12, con: 10, int: 10, wis: 10, cha: 10 },
  featIds: [], features: [], armor: ["Light Armor", "Shields"], weapons: ["Simple Weapons"], spellcaster: false, ...changes,
});
const allowed = (rule: FeatPrerequisite, changes?: Partial<FeatEligibilityFacts>) => featEligibilityProblem(rule, facts(changes)) === null;

it("allows a feat from exactly its level, written either way", () => {
  for (const rule of [4, { level: 4 }]) {
    expect([3, 4, 5].map((level) => featMeetsLevelPrerequisite(rule, level))).toEqual([false, true, true]);
    expect([3, 4, 5].map((level) => allowed(rule, { level }))).toEqual([false, true, true]);
  }
  expect(featMeetsLevelPrerequisite({ ability: { any: ["str"] } }, 1)).toBe(true);
  expect(featMeetsLevelPrerequisite("Ask your DM", 1)).toBe(true);
});

describe("other prerequisites", () => {
  it("needs one score of each group, 13 unless the feat says otherwise", () => {
    expect(allowed({ ability: { any: ["str", "dex"] } })).toBe(true);
    expect(allowed({ ability: { any: ["dex", "con"] } })).toBe(false);
    expect(allowed({ ability: { any: ["dex"], min: 12 } })).toBe(true);
    expect(allowed({ ability: [{ any: ["str"] }, { any: ["int", "wis"] }] })).toBe(false);
  });

  it("needs the class, spellcasting or fighting style it names", () => {
    expect(allowed({ class: "fighter" })).toBe(true);
    expect(allowed({ class: "Wizard" })).toBe(false);
    expect([false, true].map((spellcaster) => allowed({ feature: "spellcasting" }, { spellcaster }))).toEqual([false, true]);
    expect([[], ["f_fighter_fighting_style"]].map((features) => allowed({ feature: "fighting_style" }, { features }))).toEqual([false, true]);
  });

  it("needs the training it names, and Martial Weapons include the heavy ones", () => {
    expect((["light_armor", "medium_armor", "heavy_armor", "shield", "martial_weapon", "heavy_weapon"] as const).map((training) => allowed({ training })))
      .toEqual([true, false, false, true, false, false]);
    expect((["martial_weapon", "heavy_weapon"] as const).map((training) => allowed({ training }, { weapons: ["Martial Weapons"] }))).toEqual([true, true]);
  });

  it("follows links between feats", () => {
    const having = (...featIds: string[]) => ({ featIds });
    expect([allowed({ feat: "a" }), allowed({ feat: "a" }, having("a"))]).toEqual([false, true]);
    expect([allowed({ anyOfFeats: ["a", "b"] }), allowed({ anyOfFeats: ["a", "b"] }, having("b"))]).toEqual([false, true]);
    expect([allowed({ noneOfFeats: ["a"] }), allowed({ noneOfFeats: ["a"] }, having("a"))]).toEqual([true, false]);
    const either: FeatPrerequisite = { any: [{ feat: "a" }, { feature: "spellcasting" }] };
    expect([allowed(either), allowed(either, having("a")), allowed(either, { spellcaster: true })]).toEqual([false, true, true]);
  });
});
