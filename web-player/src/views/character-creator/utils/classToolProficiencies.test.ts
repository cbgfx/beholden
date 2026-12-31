/**
 * Tests for class tool proficiency handling in the Character Creator.
 *
 * Covers:
 *  - Bard:     3 Musical Instruments choice
 *  - Monk:     1 from Artisan's Tools OR Musical Instruments (merged pool)
 *  - Artificer: fixed Thieves' Tools + Tinker's Tools, then 1 Artisan's Tool choice
 *  - Duplicate prevention: already-taken tool is blocked
 */

import { describe, expect, it } from "vitest";
import { buildProficiencyMap } from "./CharacterCreatorProficiencyUtils";
import { getGrowthChoiceDefinitions } from "./GrowthChoiceUtils";
import { getStep5ChoiceState } from "./CharacterCreatorStep5Utils";
import type { ClassToolProficiencyLike } from "./CharacterCreatorStep5Utils";

// ── Shared fixtures ──────────────────────────────────────────────────────────

const MUSICAL_INSTRUMENTS = [
  "Bagpipes", "Drum", "Dulcimer", "Flute", "Lute", "Lyre",
  "Horn", "Pan Flute", "Shawm", "Viol",
];

const ARTISAN_TOOLS = [
  "Alchemist's Supplies", "Brewer's Supplies", "Calligrapher's Supplies",
  "Carpenter's Tools", "Cobbler's Tools", "Cook's Utensils",
  "Glassblower's Tools", "Jeweler's Tools", "Leatherworker's Tools",
  "Mason's Tools", "Painter's Supplies", "Potter's Tools",
  "Smith's Tools", "Tinker's Tools", "Weaver's Tools", "Woodcarver's Tools",
];

const BARD_TOOLS: ClassToolProficiencyLike = {
  fixed: [],
  choices: [{ count: 3, from: MUSICAL_INSTRUMENTS }],
  notes: [],
};

const MONK_TOOLS: ClassToolProficiencyLike = {
  fixed: [],
  choices: [{ count: 1, from: [...ARTISAN_TOOLS, ...MUSICAL_INSTRUMENTS] }],
  notes: [],
};

const ARTIFICER_TOOLS: ClassToolProficiencyLike = {
  fixed: ["Thieves' Tools", "Tinker's Tools"],
  choices: [{ count: 1, from: ARTISAN_TOOLS }],
  notes: [],
};

function makeBaseForm(overrides: Partial<{
  chosenClassTools: string[];
  chosenBgTools: string[];
  chosenRaceTools: string[];
}> = {}) {
  return {
    level: 1,
    subclass: null,
    chosenSkills: [],
    chosenClassLanguages: [],
    chosenClassTools: overrides.chosenClassTools ?? [],
    chosenWeaponMasteries: [],
    chosenOptionals: [],
    chosenFeatOptions: {},
    chosenFeatureChoices: {},
    chosenBgSkills: [],
    chosenBgTools: overrides.chosenBgTools ?? [],
    chosenBgLanguages: [],
    chosenRaceSkills: [],
    chosenRaceLanguages: [],
    chosenRaceTools: overrides.chosenRaceTools ?? [],
    chosenCantrips: [],
    chosenSpells: [],
    chosenInvocations: [],
    chosenBgEquipmentOption: null,
    chosenClassEquipmentOption: null,
  };
}

function makeClassDetail(tools: ClassToolProficiencyLike | undefined) {
  return {
    name: "Test Class",
    armor: "",
    weapons: "",
    tools: "",
    proficiency: "",
    proficiencies: tools ? { tools } : undefined,
    autolevels: [],
  };
}

function makeStep5FormArgs(classToolProficiency: ClassToolProficiencyLike | null, overrides: Partial<{
  chosenClassTools: string[];
  chosenBgTools: string[];
  chosenRaceTools: string[];
}> = {}) {
  const form = {
    chosenSkills: [],
    chosenRaceSkills: [],
    chosenRaceTools: overrides.chosenRaceTools ?? [],
    chosenRaceLanguages: [],
    chosenBgTools: overrides.chosenBgTools ?? [],
    chosenBgLanguages: [],
    chosenClassLanguages: [],
    chosenClassTools: overrides.chosenClassTools ?? [],
    chosenClassFeatIds: {},
    chosenFeatOptions: {},
    chosenWeaponMasteries: [],
  };
  return {
    form,
    bgDetail: null,
    bgOriginFeatDetail: null,
    bgSkillFixed: [],
    bgToolFixed: [],
    classToolProficiency,
    classFeatChoices: [],
    classFeatDetails: {},
    raceFeatDetail: null,
    levelUpFeatDetails: [],
    classLanguages: null,
    coreLanguageChoice: null,
    classExpertiseChoices: [],
    weaponMasteryChoice: null,
    weaponOptions: [],
  };
}

// ── buildProficiencyMap tests ────────────────────────────────────────────────

describe("buildProficiencyMap – class tool proficiency", () => {
  const BASE_MAP_ARGS = {
    classCantrips: [],
    classSpells: [],
    classInvocations: [],
    bgOriginFeatDetail: null,
    raceFeatDetail: null,
    classFeatDetails: {},
    levelUpFeatDetails: [],
  };

  it("Artificer: fixed tools appear without any form selection", () => {
    const form = makeBaseForm();
    const classDetail = makeClassDetail(ARTIFICER_TOOLS);
    const map = buildProficiencyMap({ ...BASE_MAP_ARGS, form, classDetail, raceDetail: null, bgDetail: null });
    const toolNames = map.tools.map((t) => t.name);
    expect(toolNames).toContain("Thieves' Tools");
    expect(toolNames).toContain("Tinker's Tools");
  });

  it("Artificer: selected artisan tool choice appears in proficiency map", () => {
    const form = makeBaseForm({ chosenClassTools: ["Smith's Tools"] });
    const classDetail = makeClassDetail(ARTIFICER_TOOLS);
    const map = buildProficiencyMap({ ...BASE_MAP_ARGS, form, classDetail, raceDetail: null, bgDetail: null });
    const toolNames = map.tools.map((t) => t.name);
    expect(toolNames).toContain("Smith's Tools");
  });

  it("Artificer: unselected choice tools do NOT appear in proficiency map", () => {
    const form = makeBaseForm({ chosenClassTools: [] });
    const classDetail = makeClassDetail(ARTIFICER_TOOLS);
    const map = buildProficiencyMap({ ...BASE_MAP_ARGS, form, classDetail, raceDetail: null, bgDetail: null });
    const toolNames = map.tools.map((t) => t.name);
    expect(toolNames).not.toContain("Smith's Tools");
  });

  it("Bard: 3 selected musical instruments appear in proficiency map", () => {
    const form = makeBaseForm({ chosenClassTools: ["Lute", "Flute", "Lyre"] });
    const classDetail = makeClassDetail(BARD_TOOLS);
    const map = buildProficiencyMap({ ...BASE_MAP_ARGS, form, classDetail, raceDetail: null, bgDetail: null });
    const toolNames = map.tools.map((t) => t.name);
    expect(toolNames).toContain("Lute");
    expect(toolNames).toContain("Flute");
    expect(toolNames).toContain("Lyre");
  });

  it("Bard: class is the source for selected instruments", () => {
    const form = makeBaseForm({ chosenClassTools: ["Lute"] });
    const classDetail = makeClassDetail(BARD_TOOLS);
    const map = buildProficiencyMap({ ...BASE_MAP_ARGS, form, classDetail, raceDetail: null, bgDetail: null });
    const luteEntry = map.tools.find((t) => t.name === "Lute");
    expect(luteEntry?.source).toBe("Test Class");
  });

  it("Monk: selected tool from merged pool appears in proficiency map", () => {
    const form = makeBaseForm({ chosenClassTools: ["Drum"] });
    const classDetail = makeClassDetail(MONK_TOOLS);
    const map = buildProficiencyMap({ ...BASE_MAP_ARGS, form, classDetail, raceDetail: null, bgDetail: null });
    expect(map.tools.map((t) => t.name)).toContain("Drum");
  });

  it("includes fixed language grants from structured species traits", () => {
    const form = makeBaseForm();
    const raceDetail = {
      id: "r_dragonborn",
      name: "Dragonborn",
      traits: [{
        name: "Languages",
        text: "You know Common and Draconic.",
        modifier: [],
        effects: [{ type: "proficiency_grant", category: "language", grants: ["Common", "Draconic"] }],
      }],
    };
    const map = buildProficiencyMap({ ...BASE_MAP_ARGS, form, classDetail: null, raceDetail, bgDetail: null });

    expect(map.languages.map((entry) => entry.name)).toEqual(["Common", "Draconic"]);
  });

});

// ── buildProficiencyMap – multiclass proficiency preservation ───────────────

describe("buildProficiencyMap – multiclass proficiency preservation", () => {
  const BASE_MAP_ARGS = {
    classCantrips: [],
    classSpells: [],
    classInvocations: [],
    bgOriginFeatDetail: null,
    raceFeatDetail: null,
    classFeatDetails: {},
    levelUpFeatDetails: [],
  };

  const existingProficiencies = {
    skills: [{ name: "Athletics", source: "Fighter" }, { name: "Arcana", source: "Test Class" }],
    tools: [{ name: "Smith's Tools", source: "Fighter" }],
    spells: [{ id: "s_shield", name: "Shield", source: "Fighter", level: 3 }],
  };

  it("carries a second class's proficiencies through when editing a multiclass character", () => {
    const form = makeBaseForm();
    const classDetail = makeClassDetail(undefined);
    const map = buildProficiencyMap({
      ...BASE_MAP_ARGS,
      form,
      classDetail,
      raceDetail: null,
      bgDetail: null,
      existingClasses: [{ className: "Test Class" }, { className: "Fighter" }],
      existingProficiencies,
    });
    expect(map.skills.map((s) => s.name)).toContain("Athletics");
    expect(map.tools.map((t) => t.name)).toContain("Smith's Tools");
    const shieldEntry = map.spells.find((s) => s.name === "Shield");
    expect(shieldEntry?.level).toBe(3);
  });

  it("does not duplicate an entry the primary class already recomputed", () => {
    const form = makeBaseForm({ chosenClassTools: [] });
    const classDetail = makeClassDetail(undefined);
    const map = buildProficiencyMap({
      ...BASE_MAP_ARGS,
      form,
      classDetail,
      raceDetail: null,
      bgDetail: null,
      existingClasses: [{ className: "Test Class" }, { className: "Fighter" }],
      existingProficiencies,
    });
    // "Arcana" is tagged with the primary class's own name -- it isn't in otherClassNames, so it
    // must come from the primary class's own (re)computation, not the preserved-entry merge.
    expect(map.skills.filter((s) => s.name === "Arcana")).toHaveLength(0);
  });

  it("does nothing for a single-class character (no second class entry)", () => {
    const form = makeBaseForm();
    const classDetail = makeClassDetail(undefined);
    const map = buildProficiencyMap({
      ...BASE_MAP_ARGS,
      form,
      classDetail,
      raceDetail: null,
      bgDetail: null,
      existingClasses: [{ className: "Test Class" }],
      existingProficiencies,
    });
    expect(map.skills.map((s) => s.name)).not.toContain("Athletics");
    expect(map.tools.map((t) => t.name)).not.toContain("Smith's Tools");
  });

  it("preserves a secondary-class feature grant by stable ownership even when its source is not the class name", () => {
    const map = buildProficiencyMap({
      ...BASE_MAP_ARGS,
      form: makeBaseForm(),
      classDetail: makeClassDetail(undefined),
      raceDetail: null,
      bgDetail: null,
      existingClasses: [{ id: "class_primary", className: "Test Class" }, { id: "class_warlock", className: "Warlock" }],
      existingProficiencies: { spells: [{ id: "s_hex", name: "Hex", source: "Pact Magic", classEntryId: "class_warlock" }] },
      primaryClassEntryId: "class_primary",
    });
    expect(map.spells).toContainEqual(expect.objectContaining({ name: "Hex", classEntryId: "class_warlock" }));
  });

  it("tags freshly rebuilt primary-class grants with stable ownership", () => {
    const map = buildProficiencyMap({
      ...BASE_MAP_ARGS,
      form: makeBaseForm({ chosenClassTools: ["Lute"] }),
      classDetail: makeClassDetail(BARD_TOOLS),
      raceDetail: null,
      bgDetail: null,
      primaryClassEntryId: "class_bard",
    });
    expect(map.tools.find((entry) => entry.name === "Lute")).toEqual(expect.objectContaining({
      classEntryId: "class_bard", sourceKey: "class:class_bard",
    }));
  });
});

// ── getStep5ChoiceState – takenToolKeys and missingClassToolChoices ──────────

describe("getStep5ChoiceState – class tool proficiency", () => {
  it("Artificer fixed tools appear in takenToolKeys", () => {
    const args = makeStep5FormArgs(ARTIFICER_TOOLS);
    const state = getStep5ChoiceState(args);
    // Fixed tools should be counted as taken even without a user selection.
    // normalizeChoiceKey strips apostrophes and merges adjacent separators:
    //   "Thieves' Tools" → "thieves tools" (apostrophe+space merged)
    //   "Tinker's Tools" → "tinker s tools" (apostrophe replaced by space, "s" stays)
    expect(state.takenToolKeys.has("thieves tools")).toBe(true);
    expect(state.takenToolKeys.has("tinker s tools")).toBe(true);
  });

  it("Bard: missingClassToolChoices is true when 0/3 instruments chosen", () => {
    const args = makeStep5FormArgs(BARD_TOOLS, { chosenClassTools: [] });
    const state = getStep5ChoiceState(args);
    expect(state.missingClassToolChoices).toBe(true);
  });

  it("Bard: missingClassToolChoices is true when only 2/3 instruments chosen", () => {
    const args = makeStep5FormArgs(BARD_TOOLS, { chosenClassTools: ["Lute", "Flute"] });
    const state = getStep5ChoiceState(args);
    expect(state.missingClassToolChoices).toBe(true);
  });

  it("Bard: missingClassToolChoices is false when all 3 instruments chosen", () => {
    const args = makeStep5FormArgs(BARD_TOOLS, { chosenClassTools: ["Lute", "Flute", "Lyre"] });
    const state = getStep5ChoiceState(args);
    expect(state.missingClassToolChoices).toBe(false);
  });

  it("Artificer: missingClassToolChoices is true before the artisan tool is chosen", () => {
    const args = makeStep5FormArgs(ARTIFICER_TOOLS, { chosenClassTools: [] });
    const state = getStep5ChoiceState(args);
    expect(state.missingClassToolChoices).toBe(true);
  });

  it("Artificer: missingClassToolChoices is false after artisan tool is chosen", () => {
    const args = makeStep5FormArgs(ARTIFICER_TOOLS, { chosenClassTools: ["Smith's Tools"] });
    const state = getStep5ChoiceState(args);
    expect(state.missingClassToolChoices).toBe(false);
  });

  it("duplicate prevention: selected class tool appears in takenToolKeys", () => {
    const args = makeStep5FormArgs(MONK_TOOLS, { chosenClassTools: ["Drum"] });
    const state = getStep5ChoiceState(args);
    expect(state.takenToolKeys.has("drum")).toBe(true);
  });

  it("duplicate prevention: bg tool and class tool pool overlap is tracked correctly", () => {
    // If the background grants "Drum" and Monk tries to pick "Drum" again,
    // takenToolKeys prevents the duplicate.
    const args = makeStep5FormArgs(MONK_TOOLS, {
      chosenClassTools: [],
      chosenBgTools: ["Drum"],
    });
    const state = getStep5ChoiceState(args);
    expect(state.takenToolKeys.has("drum")).toBe(true);
  });

  it("no class tool proficiency: missingClassToolChoices is always false", () => {
    const args = makeStep5FormArgs(null);
    const state = getStep5ChoiceState(args);
    expect(state.missingClassToolChoices).toBe(false);
  });

  it("classToolProficiency is passed through to the returned state", () => {
    const args = makeStep5FormArgs(BARD_TOOLS, { chosenClassTools: ["Lute", "Flute", "Lyre"] });
    const state = getStep5ChoiceState(args);
    expect(state.classToolProficiency).toBe(BARD_TOOLS);
  });
});

it("puts the Metamagic, maneuvers and infusions picked in the creator among the proficiencies", () => {
  for (const [kind, list] of [["metamagic", "metamagic"], ["maneuver", "maneuvers"], ["infusion", "infusions"]] as const) {
    const classDetail = { ...makeClassDetail(undefined), id: "c_test", name: "Test", armor: "", weapons: "", savingThrows: "", proficiency: "", autolevels: [{ level: 1, features: [{ id: "f", name: "Pick", text: "", optional: false, talent: { kind, known: { "1": 1 } } }] }] } as never;
    const [definition] = getGrowthChoiceDefinitions({ classId: "c_test", className: "Test", classDetail, level: 1, selectedSubclass: null });
    const form = { ...makeBaseForm(), chosenFeatureChoices: { [definition!.key]: ["ct_one"] } };
    // The creator hands these options over together with the item choices.
    const map = buildProficiencyMap({ form, classDetail, raceDetail: null, bgDetail: null, classCantrips: [], classSpells: [], classInvocations: [],
      bgOriginFeatDetail: null, raceFeatDetail: null, classFeatDetails: {}, levelUpFeatDetails: [],
      itemChoiceOptionsByKey: { [definition!.key]: [{ id: "ct_one", name: "One" }, { id: "ct_two", name: "Two" }] } });
    expect(map[list].map((entry) => entry.name)).toEqual(["One"]);
  }
});

// Opening and saving a Wizard in the editor dropped these: they were asked for, then never added.
it("adds the Savant spells of every level that opened a new spell-slot level", () => {
  const classDetail = { ...makeClassDetail(undefined), name: "Wizard", autolevels: [
    { level: 3, slots: [2, 4, 2], features: [{ name: "Level 3: Evocation Savant (Evoker)", subclass: "Evoker", text: "", optional: false,
      choices: [{ id: "savant", kind: "spell", lists: ["sl_wizard"], count: 2, school: "Evocation", mode: "spellbook", perNewSlotLevel: true }] }] },
    { level: 4, slots: [2, 4, 3], features: [] },
    { level: 5, slots: [2, 4, 3, 2], features: [] },
  ] };
  const key = "slotgrowth:3:5:3:level-3-evocation-savant-evoker";
  const at = (level: number) => buildProficiencyMap({
    form: { ...makeBaseForm(), level, subclass: "Evoker", chosenFeatOptions: { [key]: ["s_fireball"] } } as never,
    classDetail: classDetail as never, raceDetail: null, bgDetail: null, resolvedBgOriginFeatDetail: null, resolvedRaceFeatDetail: null,
    classFeatDetails: {}, levelUpFeatDetails: [], classCantrips: [], classSpells: [{ id: "s_fireball", name: "Fireball", level: 3 }] as never, classInvocations: [],
    spellChoiceOptionsByKey: {},
  } as never).spells;
  expect(at(5)).toEqual([expect.objectContaining({ name: "Fireball", sourceKey: key })]);
  expect(at(4)).toEqual([]);
});
