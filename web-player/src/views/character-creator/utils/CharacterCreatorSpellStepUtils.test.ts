import { expect, it } from "vitest";
import { initForm, type FormState } from "./CharacterCreatorFormUtils";
import { buildSpellStepChoiceState } from "./CharacterCreatorSpellStepUtils";
it("O2: lowercase stored land is displayed as selected and can be replaced with a canonical value", () => {
  const key = "classfeature:circle-spells:prepared-spell-progression:land";
  let form: FormState = { ...initForm(null, new URLSearchParams()), chosenFeatureChoices: { [key]: ["arid"] } };
  const derive = () => buildSpellStepChoiceState({ form, setForm: (next) => { form = typeof next === "function" ? next(form) : next; }, step6SpellListChoices: [], step6ResolvedSpellChoices: [], growthChoiceDefinitions: [], preparedSpellProgressionChoiceDefinitions: [{ key, prompt: "Choose land", sourceName: "Circle Spells", options: ["arid", "polar", "temperate", "tropical"] }], growthOptionEntriesByKey: {}, featSpellChoiceOptions: {}, getGrowthChoiceSelectedAbility: () => null, t: ((text: string) => text) as never }).progressionTableChoices[0];
  expect(derive().chosen).toEqual(["Arid"]);
  derive().onToggle("Arid"); expect(form.chosenFeatureChoices[key]).toEqual([]);
  derive().onToggle("Polar"); expect(form.chosenFeatureChoices[key]).toEqual(["polar"]);
  expect(derive().chosen).toEqual(["Polar"]);
});
