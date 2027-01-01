import { describe, expect, it } from "vitest";
import { campaignSelectionHasBinder, deriveRaceAbilityBonuses, getClassFeatChoices, getOptionalGroups, getPrimaryAbilityKeys, initForm, pointBuySpent, resolvedScores, scoresBeforeEachLevelUpChoice, type CreatorAbilityStep, type FormState } from "./CharacterCreatorFormUtils";
import { validAsiAllocation } from "@beholden/shared/domain/progressionRequirements";
import type { ClassDetail } from "./CharacterCreatorTypes";

function classDetail(overrides: Partial<ClassDetail>): ClassDetail {
  return {
    id: "c_fighter", name: "Fighter", hd: 10, numSkills: 2, proficiency: "", slotsReset: "L",
    armor: "", weapons: "", tools: "", description: "", autolevels: [], ...overrides,
  };
}

describe("point buy defaults", () => {
  it("starts every ability at 8 with the full budget unspent", () => {
    const form = initForm(null, new URLSearchParams());

    expect(form.pbScores).toEqual({ str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 8 });
    expect(pointBuySpent(form.pbScores)).toBe(0);
  });
});

describe("getPrimaryAbilityKeys", () => {
  it("resolves a single short-key primary ability (compendium storage format for both rulesets)", () => {
    expect(getPrimaryAbilityKeys(classDetail({ primaryAbility: "str" }))).toEqual(["str"]);
  });

  it("resolves an 'any' pair of short-key abilities", () => {
    expect(getPrimaryAbilityKeys(classDetail({ primaryAbility: { any: ["str", "dex"] } }))).toEqual(["str", "dex"]);
  });

  it("resolves an 'all' pair of short-key abilities", () => {
    expect(getPrimaryAbilityKeys(classDetail({ primaryAbility: { all: ["dex", "wis"] } }))).toEqual(["dex", "wis"]);
  });

  it("returns an empty list when there's no class detail or no primary ability", () => {
    expect(getPrimaryAbilityKeys(null)).toEqual([]);
    expect(getPrimaryAbilityKeys(classDetail({}))).toEqual([]);
  });
});

describe("getClassFeatChoices", () => {
  it("matches a class's Fighting Style feat choice against the feat catalog's human-readable category label", () => {
    // `/api/compendium/feats` reports each feat's category as a label ("Fighting Style"),
    // while class autolevel data stores the raw compendium code ("F") -- this must compare
    // the two correctly instead of leaving the options list empty.
    const ranger = classDetail({
      autolevels: [{
        level: 2, scoreImprovement: false, slots: null,
        features: [{
          name: "Level 2: Fighting Style", text: "", optional: false,
          choices: [{ kind: "feat", category: "F" }],
        }],
        counters: [],
      }],
    });
    const featSummaries = [
      { id: "f_fighting_style_archery", name: "Fighting Style: Archery", category: "Fighting Style" },
      { id: "f_fighting_style_defense", name: "Fighting Style: Defense", category: "Fighting Style" },
      { id: "f_alert", name: "Alert", category: "Origin" },
    ];
    const result = getClassFeatChoices(ranger, 2, featSummaries, null);
    expect(result).toHaveLength(1);
    expect(result[0].featGroup).toBe("Fighting Style");
    expect(result[0].options.map((option) => option.id)).toEqual(["f_fighting_style_archery", "f_fighting_style_defense"]);
  });
});

describe("campaignSelectionHasBinder", () => {
  const campaigns = [
    { id: "c_no_binder", binderId: null },
    { id: "c_with_binder", binderId: "binder_1" },
  ];

  it("is false when nothing is selected", () => {
    expect(campaignSelectionHasBinder([], campaigns)).toBe(false);
  });

  it("is false when every selected campaign has no Binder", () => {
    expect(campaignSelectionHasBinder(["c_no_binder"], campaigns)).toBe(false);
  });

  it("is true as soon as any selected campaign has a Binder", () => {
    expect(campaignSelectionHasBinder(["c_no_binder", "c_with_binder"], campaigns)).toBe(true);
  });
});

describe("getOptionalGroups", () => {
  it("uses explicit Grand class choices instead of guessing from option count", () => {
    const features = Array.from({ length: 6 }, (_, index) => ({
      id: `cf_style_${index + 1}`,
      name: `Fighting Style: ${index + 1}`,
      text: `Style ${index + 1}`,
      optional: true,
    }));
    const result = getOptionalGroups(classDetail({
      choices: [{
        id: "cc_fighting_style",
        name: "Fighting Style",
        options: features.map((feature, index) => ({ id: `cco_style_${index + 1}`, name: `Style ${index + 1}`, features: [feature.id] })),
      }],
      autolevels: [{ level: 1, scoreImprovement: false, slots: null, features, counters: [] }],
    }), 1);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ level: 1, name: "Fighting Style", exclusive: true });
    expect(result[0]?.features).toHaveLength(6);
  });

  it("selects every feature in a bundled option as one exclusive choice", () => {
    const features = [
      { id: "cf_a", name: "Feature A", text: "A", optional: true },
      { id: "cf_b", name: "Feature B", text: "B", optional: true },
      { id: "cf_c", name: "Feature C", text: "C", optional: true },
    ];
    const [group] = getOptionalGroups(classDetail({
      choices: [{ id: "cc_path", name: "Path", options: [
        { id: "cco_ab", name: "A and B", features: ["cf_a", "cf_b"] },
        { id: "cco_c", name: "C", features: ["cf_c"] },
      ] }],
      autolevels: [{ level: 2, scoreImprovement: false, slots: null, features, counters: [] }],
    }), 2);

    expect(group?.features[0]).toMatchObject({ name: "A and B", selectionNames: ["Feature A", "Feature B"] });
  });
});

describe("deriveRaceAbilityBonuses", () => {
  const baseForm = () => initForm(null, new URLSearchParams());

  it("applies a fully fixed race increase with no player choice (Dwarf, Hill)", () => {
    const bonuses = deriveRaceAbilityBonuses({ abilityScoreIncrease: { con: 2, wis: 1 } }, null, baseForm());
    expect(bonuses).toEqual({ con: 2, wis: 1 });
  });

  it("combines a fixed amount with a simple player choice (Half-Elf: Cha+2 fixed, two free +1s)", () => {
    const form = { ...baseForm(), chosenRaceAbilityChoices: ["str", "int"] };
    const bonuses = deriveRaceAbilityBonuses({ abilityScoreIncrease: { cha: 2 } }, { amount: 1, flexible: false }, form);
    expect(bonuses).toEqual({ cha: 2, str: 1, int: 1 });
  });

  it("applies only the flexible split/even picks for a fully flexible race (Aasimar), ignoring chosenRaceAbilityChoices", () => {
    const form = { ...baseForm(), chosenRaceAbilityChoices: ["str"], raceAbilityBonuses: { dex: 2, cha: 1 } };
    const bonuses = deriveRaceAbilityBonuses(null, { amount: 1, flexible: true }, form);
    expect(bonuses).toEqual({ dex: 2, cha: 1 });
  });

  it("contributes nothing for a 2024 species with no abilityScoreIncrease", () => {
    const bonuses = deriveRaceAbilityBonuses({ abilityScoreIncrease: null }, null, baseForm());
    expect(bonuses).toEqual({});
  });
});

describe("resolvedScores with race bonuses", () => {
  it("uses physically rolled scores without rolling inside the app", () => {
    const form = {
      ...initForm(null, new URLSearchParams()),
      abilityMethod: "rolled" as const,
      rolledScores: { str: 16, dex: 14, con: 13, int: 12, wis: 10, cha: 9 },
    };
    expect(resolvedScores(form, undefined, { con: 2 })).toEqual({
      str: 16, dex: 14, con: 15, int: 12, wis: 10, cha: 9,
    });
  });

  it("adds race bonuses on top of standard-array base scores", () => {
    // STANDARD_ARRAY[0] === 15, so every ability starts at 15 before race bonuses.
    const form = {
      ...initForm(null, new URLSearchParams()),
      abilityMethod: "standard" as const,
      standardAssign: { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 },
    };
    const scores = resolvedScores(form, undefined, { con: 2, wis: 1 });
    expect(scores.con).toBe(17);
    expect(scores.wis).toBe(16);
    expect(scores.str).toBe(15);
  });

  it("caps race bonuses at 20", () => {
    const form = {
      ...initForm(null, new URLSearchParams()),
      abilityMethod: "pointbuy" as const,
      pbScores: { str: 10, dex: 10, con: 19, int: 10, wis: 10, cha: 10 },
    };
    const scores = resolvedScores(form, undefined, { con: 5 });
    expect(scores.con).toBe(20);
  });
});

it("judges an ability score increase by the scores at that level, not by feats taken later", () => {
  // Wisdom 15 +1 (background), +2 at 8 and +2 at 16 makes 20. The feat at 19 adds nothing any more.
  const form = { ...initForm(null, new URLSearchParams()), ruleset: "5.5e" as const, level: 19, abilityMethod: "pointbuy" as const,
    pbScores: { str: 8, dex: 14, con: 13, int: 8, wis: 15, cha: 8 }, bgAbilityBonuses: { wis: 1 },
    chosenLevelUpFeats: [
      { level: 4, type: "feat" as const, featId: "early" }, { level: 8, type: "asi" as const, abilityBonuses: { wis: 2 } },
      { level: 16, type: "asi" as const, abilityBonuses: { wis: 2 } }, { level: 19, type: "feat" as const, featId: "late" },
    ] } as FormState;
  const progression: CreatorAbilityStep[] = [
    { level: 4, bonuses: { dex: 1 }, maximums: {} }, { level: 8, bonuses: { wis: 2 }, maximums: {} },
    { level: 16, bonuses: { wis: 2 }, maximums: {} }, { level: 19, bonuses: { wis: 1 }, maximums: {} },
  ];
  const before = scoresBeforeEachLevelUpChoice(form, [4, 8, 16, 19], { dex: 1, wis: 1, con: 1 }, {}, {}, progression);
  expect(before[4]).toMatchObject({ dex: 14, wis: 16, con: 14 }); // the +1 Constitution belongs to no level
  expect(before[8]).toMatchObject({ dex: 15, wis: 16 });
  expect(before[16]).toMatchObject({ dex: 15, wis: 18 });
  expect(before[19]).toMatchObject({ wis: 20 });
  expect(validAsiAllocation({ wis: 2 }, before[16])).toBe(true);
  expect(validAsiAllocation({ wis: 1, dex: 1 }, before[19])).toBe(false);
});
