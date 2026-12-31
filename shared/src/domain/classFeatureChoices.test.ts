import { expect, it } from "vitest";
import { canonicalizeClassFeatChoices, classFeatChoiceDefinitions } from "./classFeatChoices";
import { classFeatureSelectionConflicts } from "./classFeatureChoices";

const pick = (id: string, more: object = {}) => ({ id, name: id, choices: [{ kind: "selection", id, label: "Terrain" }], ...more });
const detail = {
  id: "c_test", subclasses: { options: { sc_one: "One", sc_two: "Two" } },
  choices: [{ id: "order", options: [{ id: "a", features: ["chosen"] }, { id: "b", features: ["other"] }] }],
  levels: [
    { level: 1, features: [pick("first"), pick("chosen"), pick("other")] },
    { level: 6, features: [pick("later"), pick("ofOne", { subclass: "sc_one" }), pick("ofTwo", { subclass: "sc_two" })] },
  ],
};
/** The features in conflict when every one of them holds the same terrain. */
const conflicts = (level: number, subclass: string, order: string[] = []) => classFeatureSelectionConflicts({
  chosenFeatureChoices: { ...Object.fromEntries(["first", "chosen", "other", "later", "ofOne", "ofTwo"].map((id) => [`classfeature:${id}`, ["Arctic"]])), "classchoice:c_test:order": order },
}, detail, level, subclass).map((entry) => entry.key.replace("classfeature:", ""));

it("reports the same pick made twice, counting only features the character has", () => {
  expect(conflicts(1, "sc_one")).toEqual([]);
  expect(conflicts(6, "sc_one")).toEqual(["later", "ofOne"]);
  // A subclass may be stored by its name as well as by its ID.
  expect(conflicts(6, "Two")).toEqual(["later", "ofTwo"]);
  expect(conflicts(1, "sc_one", ["a"])).toEqual(["chosen"]);
});

it("moves a class's feat pick into its own slot once, with the level that granted it", () => {
  const levels = [{ level: 1, features: [{ id: "style", name: "Fighting Style", choices: [{ kind: "feat", category: "F" }] }] }, { level: 7, features: [{ id: "more", name: "Additional Style", choices: [{ kind: "feat", category: "F" }] }] }];
  const definitions = classFeatChoiceDefinitions({ levels }, "one", null);
  const once = canonicalizeClassFeatChoices({ chosenClassFeatIds: { "Fighting Style": "f_archery", "Additional Style": "f_defense", Unknown: "f_x" } } as Record<string, any>, definitions);
  expect(once.chosenFeatOptions).toEqual({ "classfeatgrant:one:1:style:0": ["f_archery"], "classfeatgrant:one:7:more:0": ["f_defense"] });
  expect(once.extraFeatIds).toEqual(["f_archery", "f_defense"]);
  expect(once.progressionSelectionOccurrences.map((entry: any) => [entry.valueId, entry.classLevel])).toEqual([["f_archery", 1], ["f_defense", 7]]);
  // Nothing in the class explains this one, so it is left as it was.
  expect(once.chosenClassFeatIds).toEqual({ Unknown: "f_x" });
  const twice = canonicalizeClassFeatChoices(once, definitions);
  expect(twice.progressionSelectionOccurrences).toEqual(once.progressionSelectionOccurrences);
  expect(twice.extraFeatIds).toEqual(once.extraFeatIds);
});

it("leaves damaged stored choices alone instead of guessing", () => {
  const definitions = classFeatChoiceDefinitions({ levels: [{ level: 1, features: [{ id: "style", name: "Style", choices: [{ kind: "feat" }] }] }] }, "one", null);
  for (const broken of [{ chosenClassFeatIds: ["f_a"] }, { extraFeatIds: "f_a" }, { progressionSelectionOccurrences: {} }, { progressionSelectionOccurrences: [null] }]) {
    const data = { chosenClassFeatIds: { Style: "f_a" }, ...broken } as Record<string, any>;
    expect(canonicalizeClassFeatChoices(data, definitions)).toBe(data);
  }
});
