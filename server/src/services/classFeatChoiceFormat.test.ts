import assert from "node:assert/strict";
import test from "node:test";
import Database from "better-sqlite3";
import { migrateClassFeatChoiceFormat, normalizeClassFeatChoiceFormat } from "./classFeatChoiceFormat.js";
import { canonicalizeClassFeatChoices, classFeatChoiceDefinitions, projectClassFeatChoices } from "@beholden/shared/domain/classFeatChoices";
import { buildInitialHpProgressionHistory } from "@beholden/shared/domain/progressionHp";
import { buildClassLevelReduction } from "@beholden/shared/domain/progressionReduction";

test("merges identical style formats, but retains conflicts until an explicit editor selection", () => {
  const db = new Database(":memory:");
  try {
    db.exec("CREATE TABLE compendium_classes (id TEXT,ruleset TEXT,data_json TEXT); CREATE TABLE user_characters (id TEXT,ruleset TEXT,character_data_json TEXT)");
    const detail = { levels: [{ level: 2, features: [{ id: "style", name: "Fighting Style", choices: [{ kind: "feat", category: "F" }] }] }] };
    db.prepare("INSERT INTO compendium_classes VALUES ('paladin','5.5e',?)").run(JSON.stringify(detail));
    const definition = classFeatChoiceDefinitions(detail, "paladin")[0]!;
    const base = { classes: [{ id: "paladin", classId: "paladin", level: 2 }], chosenClassFeatIds: { "Fighting Style": "defense" }, chosenFeatOptions: { [definition.key]: ["defense"] }, extraFeatIds: ["defense"] };
    db.prepare("INSERT INTO user_characters VALUES ('same','5.5e',?)").run(JSON.stringify(base));
    assert.equal(migrateClassFeatChoiceFormat(db), true);
    const merged = JSON.parse(db.prepare("SELECT character_data_json FROM user_characters WHERE id='same'").pluck().get() as string);
    assert.deepEqual(merged.chosenClassFeatIds, {}); assert.deepEqual(merged.extraFeatIds, ["defense"]);
    assert.equal(merged.progressionSelectionOccurrences.length, 1);
    assert.equal(merged.progressionSelectionOccurrences[0].classLevel, 2);
    const conflict = { ...base, chosenClassFeatIds: { "Fighting Style": "archery" } };
    const preserved = normalizeClassFeatChoiceFormat(db, conflict, "5.5e");
    assert.deepEqual(preserved.chosenClassFeatIds, conflict.chosenClassFeatIds);
    assert.deepEqual(preserved.chosenFeatOptions, conflict.chosenFeatOptions);
    const editor = projectClassFeatChoices(preserved, [definition]);
    assert.equal(editor.chosenClassFeatIds["Fighting Style"], "");
    assert.deepEqual(editor.classFeatConflicts["Fighting Style"], ["archery", "defense"]);
    const resolved = canonicalizeClassFeatChoices({ ...base, ...preserved, chosenClassFeatIds: { "Fighting Style": "archery" } }, [definition], true);
    assert.deepEqual(resolved.extraFeatIds, ["archery"]);
    assert.deepEqual(resolved.chosenFeatOptions[definition.key], ["archery"]);
    assert.deepEqual(resolved.chosenClassFeatIds, {});
  } finally { db.close(); }
});

test("migrates old Ranger keys and grants so a real reduction removes level-six choices and language", () => {
  const db = new Database(":memory:");
  try {
    db.exec("CREATE TABLE compendium_classes (id TEXT,ruleset TEXT,data_json TEXT)");
    const feature = { id: "enemy6", name: "Favored Enemy Improvement", choices: [{ id: "enemy_6", kind: "selection", label: "Favored Enemy", options: ["Fey"] }, { kind: "proficiency", category: "language", count: 1 }] };
    db.prepare("INSERT INTO compendium_classes VALUES ('ranger','5e',?)").run(JSON.stringify({ levels: [{ level: 6, features: [feature, { id: "terrain6", name: "Terrain", choices: [{ id: "terrain_6", kind: "selection" }] }] }] }));
    const classes = [{ id: "ranger", classId: "ranger", level: 6 }];
    const original = { classes, chosenFeatureChoices: { "classfeature:enemy6:choice:0": ["Fey"], "classfeature:enemy6:choice:1": ["Elvish"], "classfeature:terrain_6": ["Forest"], "classfeature:enemy_1": ["Undead"] },
      proficiencies: { languages: [{ name: "Elvish", source: feature.name }, { name: "Common", source: "Core Rules" }] },
      hpProgressionHistory: buildInitialHpProgressionHistory({ level: 6, hitDie: 10, constitution: 10, hpMax: 40, hpMethod: "average", classEntryId: "ranger" }) };
    const normalized = normalizeClassFeatChoiceFormat(db, original, "5e");
    const reduced = buildClassLevelReduction({ classes, characterData: normalized, classEntryId: "ranger", level: 6, hpMax: 40, hpCurrent: 30 });
    if ("error" in reduced) throw Error(reduced.error);
    assert.deepEqual(reduced.characterData.chosenFeatureChoices, { "classfeature:enemy_1": ["Undead"] });
    assert.deepEqual((reduced.characterData.proficiencies as any).languages, [{ name: "Common", source: "Core Rules" }]);
    assert.deepEqual(reduced.characterData.classFeatureChoiceSources, {});
  } finally { db.close(); }
});
test("server normalization revokes a class grant after class replacement while preserving sheet additions", () => {
  const db = new Database(":memory:");
  try {
    db.exec("CREATE TABLE compendium_classes (id TEXT,ruleset TEXT,data_json TEXT)");
    db.prepare("INSERT INTO compendium_classes VALUES ('barbarian','5.5e',?)").run(JSON.stringify({ id: "barbarian", levels: [] }));
    const definition = { key: "classfeatgrant:owner:1:style:0", featureName: "Style", featureId: "style", classEntryId: "owner", classLevel: 1 };
    const original: Record<string, any> = canonicalizeClassFeatChoices({ chosenClassFeatIds: { Style: "defense" }, chosenFeatOptions: {}, extraFeatIds: ["sheet"], progressionSelectionOccurrences: [{ occurrenceId: "sheet", kind: "extra-feat", valueId: "sheet", sourceKey: "sheet", featSource: "sheet", classEntryId: null }] }, [definition], true);
    const next = normalizeClassFeatChoiceFormat(db, { ...original, classes: [{ id: "owner", classId: "barbarian", level: 1 }] }, "5.5e");
    assert.deepEqual(next.extraFeatIds, ["sheet"]);
    assert.deepEqual(next.chosenFeatOptions, {});
    assert.deepEqual(next.progressionSelectionOccurrences.map((entry: any) => entry.valueId), ["sheet"]);
  } finally { db.close(); }
});
test("repairs a canonical style slot whose ownership was incorrectly stamped at a later swap level", () => {
  const db = new Database(":memory:");
  try {
    db.exec("CREATE TABLE compendium_classes (id TEXT,ruleset TEXT,data_json TEXT)");
    const detail = { id: "fighter", levels: [{ level: 1, features: [{ id: "style", name: "Style", choices: [{ kind: "feat" }] }] }] };
    db.prepare("INSERT INTO compendium_classes VALUES ('fighter','5.5e',?)").run(JSON.stringify(detail));
    const definition = classFeatChoiceDefinitions(detail, "owner")[0]!;
    const next = normalizeClassFeatChoiceFormat(db, { classes: [{ id: "owner", classId: "fighter", level: 5 }], extraFeatIds: ["defense"], chosenFeatOptions: { [definition.key]: ["defense"] }, progressionSelectionOccurrences: [{ occurrenceId: "wrong", kind: "extra-feat", valueId: "defense", classEntryId: "owner", classLevel: 5, sourceKey: "class:owner:class-feature-feats", featSource: "class-feature" }] }, "5.5e");
    assert.equal(next.progressionSelectionOccurrences.length, 1);
    assert.equal(next.progressionSelectionOccurrences[0].classLevel, 1);
    assert.deepEqual(next.extraFeatIds, ["defense"]);
  } finally { db.close(); }
});
