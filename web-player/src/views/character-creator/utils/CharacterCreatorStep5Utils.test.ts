import { expect, it } from "vitest";
import { initForm } from "./CharacterCreatorFormUtils";
import { getStep5ChoiceState, type Step5ChoiceStateArgs } from "./CharacterCreatorStep5Utils";
import type { ParsedFeatDetailLike } from "./FeatChoiceTypes";

const skilled: ParsedFeatDetailLike = {
  id: "f_skilled", name: "Skilled",
  parsed: {
    grants: { skills: [], tools: [], languages: [], armor: [], weapons: [], savingThrows: [], spells: [], cantrips: [], abilityIncreases: {} },
    choices: [{ id: "proficiencies", type: "proficiency", count: 3, anyOf: ["skill", "tool"], options: null }],
  },
};
const selected = ["Dice Set", "Dulcimer", "Forgery Kit"];
function args(overrides: Partial<Step5ChoiceStateArgs> = {}): Step5ChoiceStateArgs {
  return {
    form: { ...initForm(null, new URLSearchParams()), chosenFeatOptions: { "bg:Skilled:proficiencies": [...selected] } },
    bgDetail: { name: "Archaeologist", proficiencies: { feats: [skilled] } },
    bgOriginFeatDetail: structuredClone(skilled), bgSkillFixed: [], bgToolFixed: [],
    classToolProficiency: null, classFeatChoices: [], classFeatDetails: {}, raceFeatDetail: null,
    levelUpFeatDetails: [], classLanguages: null, coreLanguageChoice: null,
    classExpertiseChoices: [], weaponMasteryChoice: null, weaponOptions: [], ...overrides,
  };
}

it("offers the background's Skilled choice once when it is also the selected Origin Feat", () => {
  const input = args();
  const state = getStep5ChoiceState(input);
  expect(state.bgFeatChoices.map(({ key, sourceLabel }) => ({ key, sourceLabel }))).toEqual([
    { key: "bg:Skilled:proficiencies", sourceLabel: "Archaeologist" },
  ]);
  expect(state.allFeatChoices).toHaveLength(1);
  expect(input.form.chosenFeatOptions["bg:Skilled:proficiencies"]).toEqual(selected);
  expect(state.takenToolKeys).toEqual(new Set(["dice set", "dulcimer", "forgery kit"]));
  expect(state.missingFeatOptionSelections).toBe(false);
});

it("keeps distinct choices within the same feat and does not merge separate acquisition sources", () => {
  const extra: ParsedFeatDetailLike = { ...skilled, parsed: { ...skilled.parsed, choices: [
    ...skilled.parsed.choices, { id: "language", type: "proficiency", count: 1, anyOf: ["language"], options: ["Draconic"] },
  ] } };
  const state = getStep5ChoiceState(args({
    bgDetail: { name: "Archaeologist", proficiencies: { feats: [extra] } },
    bgOriginFeatDetail: structuredClone(extra), raceFeatDetail: skilled,
    levelUpFeatDetails: [{ level: 4, featId: "f_skilled", feat: skilled }],
  }));
  expect(state.bgFeatChoices.map(({ key }) => key)).toEqual(["bg:Skilled:proficiencies", "bg:Skilled:language"]);
  expect(state.raceFeatChoices.map(({ key }) => key)).toEqual(["race:Skilled:proficiencies"]);
  expect(state.allFeatChoices.map(({ key }) => key)).toEqual([
    "bg:Skilled:proficiencies", "bg:Skilled:language", "race:Skilled:proficiencies", "levelupfeat:4:f_skilled:proficiencies",
  ]);
  expect(state.missingFeatOptionSelections).toBe(true);
});

it("still offers fixed background choices when there is no selected Origin Feat", () => {
  const state = getStep5ChoiceState(args({ bgOriginFeatDetail: null }));
  expect(state.bgFeatChoices.map(({ key }) => key)).toEqual(["bg:Skilled:proficiencies"]);
});

it("still offers a chosen Origin Feat when it is not one of the fixed background feats", () => {
  const state = getStep5ChoiceState(args({ bgDetail: { name: "Archaeologist" } }));
  expect(state.bgFeatChoices.map(({ key }) => key)).toEqual(["bg:Skilled:proficiencies"]);
});

it("leaves a feat's spellcasting ability to the spells step, so it is asked only once", () => {
  const mark: ParsedFeatDetailLike = { ...skilled, name: "Mark of Storm", parsed: { ...skilled.parsed, spellcastingAbilityFromChoiceId: "ability",
    choices: [{ id: "ability", type: "spellcasting_ability", count: 1, options: ["Intelligence", "Wisdom", "Charisma"] }] } };
  const state = getStep5ChoiceState(args({ bgDetail: { name: "Heir" }, bgOriginFeatDetail: mark }));
  expect(state.allFeatChoices).toEqual([]);
  expect(state.missingFeatOptionSelections).toBe(false);
});
