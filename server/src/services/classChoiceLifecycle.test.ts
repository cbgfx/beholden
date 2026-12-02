import assert from "node:assert/strict";
import test from "node:test";
import { canonicalizeClassFeatChoices, projectClassFeatChoices } from "@beholden/shared/domain/classFeatChoices";
import { tagClassFeatureChoices } from "@beholden/shared/domain/classFeatureChoices";

test("editing an existing Ranger choice source restores rebuilt language provenance", () => {
  const definition = { key: "classfeature:language6", classEntryId: "ranger", classLevel: 6, sourceLabel: "Favored Enemy Improvement", category: "language" };
  const data = { chosenFeatureChoices: { [definition.key]: ["Elvish"] }, classFeatureChoiceSources: { [definition.key]: definition }, proficiencies: { languages: [{ name: "Elvish", source: definition.sourceLabel, classEntryId: "ranger" }] } };
  const next = tagClassFeatureChoices(data, [definition]);
  assert.equal((next.proficiencies.languages[0] as any).level, 6);
  assert.equal((next.proficiencies.languages[0] as any).sourceKey, definition.key);
});

test("moving a style between Champion grants retains each grant's exact ownership", () => {
  const definitions = [1, 7].map((level) => ({ key: `classfeatgrant:fighter:${level}:style${level}:0`, featureName: `Style ${level}`, featureId: `style${level}`, classEntryId: "fighter", classLevel: level }));
  const original: Record<string, any> = canonicalizeClassFeatChoices({ chosenClassFeatIds: { "Style 1": "unarmed", "Style 7": "archery" }, extraFeatIds: [], chosenFeatOptions: {} }, definitions, true);
  const next: Record<string, any> = canonicalizeClassFeatChoices({ ...original, chosenClassFeatIds: { "Style 1": "archery", "Style 7": "defense" } }, definitions, true);
  assert.deepEqual([...next.extraFeatIds].sort(), ["archery", "defense"]);
  assert.deepEqual(next.progressionSelectionOccurrences.map((entry: any) => [entry.valueId, entry.classLevel]).sort(), [["archery", 1], ["defense", 7]]);
  const again: Record<string, any> = canonicalizeClassFeatChoices({ ...next, chosenClassFeatIds: { "Style 1": "archery", "Style 7": "defense" } }, definitions, true);
  assert.deepEqual(again.progressionSelectionOccurrences, next.progressionSelectionOccurrences);
});
import { normalizeClassOptionChoices, projectClassOptionChoices } from "@beholden/shared/domain/classFeatureChoices";
test("conflicting old class options require an explicit decision instead of granting both", () => {
  const detail = { id: "paladin", levels: [{ level: 2, features: [{ id: "defense", name: "Defense" }, { id: "dueling", name: "Dueling" }] }], choices: [{ id: "style", name: "Fighting Style", options: [{ id: "defense", features: ["defense"] }, { id: "dueling", features: ["dueling"] }] }] };
  const data = { chosenFeatureChoices: { "classchoice:paladin:style": ["defense"] }, chosenOptionals: ["Dueling"] };
  const migrated: Record<string, any> = normalizeClassOptionChoices(data, detail, "owner", 2);
  assert.deepEqual(migrated.chosenFeatureChoices, data.chosenFeatureChoices);
  assert.deepEqual(migrated.chosenOptionals, ["Dueling"]);
  assert.deepEqual(migrated.classOptionChoiceConflicts, { "classchoice:paladin:style": ["defense", "dueling"] });
  const projected = projectClassOptionChoices(migrated, detail, "owner", 2);
  assert.deepEqual(projected.chosenOptionals, []);
  const resolved: Record<string, any> = normalizeClassOptionChoices({ ...projected, chosenOptionals: ["Dueling"] }, detail, "owner", 2, true);
  assert.deepEqual(resolved.classOptionChoiceConflicts, {});
  assert.deepEqual(resolved.chosenFeatureChoices, { "classchoice:paladin:style": ["dueling"] });
  assert.deepEqual(resolved.chosenOptionals, ["Dueling"]);
  assert.equal(resolved.classFeatureChoiceSources["classchoice:paladin:style"].classLevel, 2);
});

test("duplicate historical style slots are retained and the editor requires a different second style", () => {
  const definitions = [1, 7].map((level) => ({ key: `classfeatgrant:fighter:${level}:style${level}:0`, featureName: `Style ${level}`, featureId: `style${level}`, classEntryId: "fighter", classLevel: level }));
  const data: Record<string, any> = canonicalizeClassFeatChoices({ chosenClassFeatIds: { "Style 1": "defense", "Style 7": "defense" }, chosenFeatOptions: {}, extraFeatIds: [] }, definitions);
  assert.deepEqual(data.classFeatChoiceConflicts, { "Style 7": ["defense"] });
  assert.equal(data.progressionSelectionOccurrences.length, 2);
  const projected = projectClassFeatChoices(data, definitions);
  assert.equal(projected.chosenClassFeatIds["Style 1"], "defense");
  assert.equal(projected.chosenClassFeatIds["Style 7"], "");
});
