import { describe, expect, it } from "vitest";
import type { BgDetail } from "./CharacterCreatorTypes";
import { initForm, type FormState } from "./CharacterCreatorFormUtils";
import {
  dropUnavailableFoundations, moveLegacyClassLanguages, recoverBackgroundChoices,
  selectBackground, selectClass, selectRuleset, selectSpecies,
} from "./creatorFoundationChanges";

/** A form with something chosen from every source. */
function filled(): FormState {
  return {
    ...initForm(null, new URLSearchParams()),
    ruleset: "5.5e", classId: "wizard", raceId: "human", bgId: "acolyte", level: 4, subclass: "evoker",
    chosenSkills: ["Arcana", "Investigation"], chosenSpells: ["magic-missile"], chosenCantrips: ["fire-bolt"],
    chosenInvocations: ["sight"], chosenWeaponMasteries: ["Dagger"], chosenClassTools: ["Lute"],
    chosenClassFeatIds: { style: "archery" }, chosenClassEquipmentOption: "A", chosenOptionals: ["Pact"],
    chosenLevelUpFeats: [{ level: 4, type: "feat", featId: "tough" }],
    chosenRaceSkills: ["Perception"], chosenRaceSize: "Small", chosenRaceFeatId: "skilled", chosenRaceLanguages: ["Dwarvish", "Elvish"],
    chosenBgSkills: ["Insight"], chosenBgTools: ["Drum"], chosenBgLanguages: ["Giant"], chosenBgOriginFeatId: "magic-initiate",
    chosenBgEquipmentOption: "A", bgAbilityBonuses: { wis: 2, int: 1 },
    chosenFeatOptions: {
      "race:Skilled:p": ["Lute"], "racetrait:x": ["light"], "bg:Magic Initiate:s": ["guidance"], "levelupfeat:4:tough:x": ["y"],
      "classexpertise:1": ["Arcana"], "classfeat:style:x": ["y"], "invocation:lesson": ["lucky"],
    },
    chosenFeatureChoices: { "species:lineage": ["wood"], "background.equipment.A.2": ["amulet"], "classfeature:x": ["Infernal"] },
    characterName: "Hero", biography: "A story",
  };
}

describe("changing class", () => {
  it("clears everything the old class gave, so nothing invisible fills a slot", () => {
    const next = selectClass(filled(), "fighter");
    expect(next).toMatchObject({
      classId: "fighter", subclass: "", chosenSkills: [], chosenSpells: [], chosenCantrips: [], chosenInvocations: [],
      chosenWeaponMasteries: [], chosenClassTools: [], chosenClassFeatIds: {}, chosenClassEquipmentOption: null, chosenOptionals: [],
    });
    expect(Object.keys(next.chosenFeatureChoices)).toEqual(["species:lineage", "background.equipment.A.2"]);
    expect(Object.keys(next.chosenFeatOptions)).toEqual(["race:Skilled:p", "racetrait:x", "bg:Magic Initiate:s", "levelupfeat:4:tough:x"]);
  });

  it("keeps the species and background, and everything chosen for them", () => {
    const before = filled();
    const next = selectClass(before, "fighter");
    for (const key of [
      "raceId", "bgId", "chosenRaceSkills", "chosenRaceSize", "chosenRaceFeatId", "chosenRaceLanguages", "chosenBgSkills", "chosenBgTools",
      "chosenBgLanguages", "chosenBgOriginFeatId", "chosenBgEquipmentOption", "bgAbilityBonuses", "chosenLevelUpFeats", "characterName", "biography",
    ] as const) expect(next[key], key).toEqual(before[key]);
  });
});

it("changing species or background clears only that source", () => {
  const before = filled();
  const species = selectSpecies(before, "orc");
  expect(species).toMatchObject({ raceId: "orc", chosenRaceSkills: [], chosenRaceSize: null, chosenRaceFeatId: null });
  expect(species).toMatchObject({ chosenSkills: before.chosenSkills, chosenBgSkills: before.chosenBgSkills, chosenSpells: before.chosenSpells });
  expect(Object.keys(species.chosenFeatOptions)).not.toContain("race:Skilled:p");
  expect(Object.keys(species.chosenFeatOptions)).toContain("bg:Magic Initiate:s");

  const background = selectBackground(before, "sage");
  expect(background).toMatchObject({ bgId: "sage", chosenBgSkills: [], chosenBgTools: [], chosenBgLanguages: [], chosenBgOriginFeatId: null, bgAbilityBonuses: {} });
  expect(background).toMatchObject({ chosenSkills: before.chosenSkills, chosenRaceSkills: before.chosenRaceSkills });
  expect(Object.keys(background.chosenFeatureChoices)).toEqual(["species:lineage", "classfeature:x"]);
  expect(Object.keys(background.chosenFeatOptions)).toContain("race:Skilled:p");
});

it("changing ruleset clears every choice, even where both rulesets share an id", () => {
  const next = selectRuleset(filled(), "5e");
  expect(next).toMatchObject({
    ruleset: "5e", classId: "wizard", raceId: "human", bgId: "acolyte", chosenBgOriginFeatId: null, chosenRaceFeatId: null,
    chosenSkills: [], chosenSpells: [], chosenRaceLanguages: [], chosenLevelUpFeats: [], chosenFeatOptions: {}, chosenFeatureChoices: {},
    characterName: "Hero", biography: "A story",
  });
});

it("choosing the current option again changes nothing", () => {
  const form = filled();
  expect(selectClass(form, "wizard")).toBe(form);
  expect(selectSpecies(form, "human")).toBe(form);
  expect(selectBackground(form, "acolyte")).toBe(form);
  expect(selectRuleset(form, "5.5e")).toBe(form);
});

it("drops only what the ruleset doesn't have, and waits for lists that are still loading", () => {
  const form = filled();
  expect(dropUnavailableFoundations(form, { classes: null, species: null, backgrounds: null })).toBe(form);
  const next = dropUnavailableFoundations(form, { classes: [{ id: "wizard" }], species: [{ id: "human" }], backgrounds: [{ id: "sage" }] });
  expect(next).toMatchObject({ classId: "wizard", raceId: "human", bgId: "", chosenBgSkills: [], chosenSkills: form.chosenSkills });
});

it("moves older class language picks under their feature without exceeding what it grants", () => {
  const choices = [{ key: "classfeature:cant", count: 1 }];
  const empty = { ...filled(), chosenFeatureChoices: {}, chosenClassLanguages: ["Infernal", "Abyssal"] };
  expect(moveLegacyClassLanguages(empty, choices)).toMatchObject({ chosenClassLanguages: [], chosenFeatureChoices: { "classfeature:cant": ["Infernal"] } });
  const full = { ...empty, chosenFeatureChoices: { "classfeature:cant": ["Giant"] } };
  expect(moveLegacyClassLanguages(full, choices).chosenFeatureChoices).toEqual({ "classfeature:cant": ["Giant"] });
  const done = { ...empty, chosenClassLanguages: [] };
  expect(moveLegacyClassLanguages(done, choices)).toBe(done);
});

it("recovers background picks from saved proficiencies without taking fixed or unrelated ones", () => {
  const background = {
    id: "custom", name: "Custom", proficiency: "", traits: [],
    proficiencies: {
      skills: { fixed: ["History"], choose: 1, from: ["Arcana", "Insight"] }, tools: { fixed: [], choose: 2, from: null },
      languages: { fixed: [], choose: 0, from: null }, feats: [], featChoice: 0, abilityScores: [], abilityScoreChoose: 0,
    },
  } as BgDetail;
  expect(recoverBackgroundChoices(background, {
    skills: [{ name: "History", source: "Custom" }, { name: "insight", source: "Custom" }, { name: "Arcana", source: "Wizard" }],
    tools: [{ name: "Drum", source: "Custom" }, { name: "Lute", source: "Skilled" }],
    languages: [{ name: "Elvish", source: "Custom" }],
  })).toEqual({ chosenBgSkills: ["Insight"], chosenBgTools: ["Drum"], chosenBgLanguages: [] });
});
