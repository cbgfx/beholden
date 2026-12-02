import assert from "node:assert/strict";
import test from "node:test";
import Database from "better-sqlite3";
import { repairClassFeatGrantOwnership, migrateClassFeatGrantOwnership } from "./classFeatGrantRepair.js";

test("repairs a misplaced Fighter grant before or after its ownership record was lost", () => {
  const db = new Database(":memory:");
  try {
    db.exec("CREATE TABLE compendium_classes (id TEXT, ruleset TEXT, data_json TEXT); CREATE TABLE user_characters (id TEXT, ruleset TEXT, character_data_json TEXT)");
    const insert = db.prepare("INSERT INTO compendium_classes VALUES (?,'5.5e',?)");
    insert.run("c_barbarian", JSON.stringify({ levels: [{ level: 1, features: [] }] }));
    insert.run("c_fighter", JSON.stringify({ levels: [{ level: 1, features: [{ id: "style", choices: [{ kind: "feat", category: "F" }] }] }] }));
    for (const tracked of [false, true]) {
      const data = { classes: [{ id: "barbarian", classId: "c_barbarian", level: 5 }, { id: "fighter", classId: "c_fighter", level: 2 }],
        extraFeatIds: ["sheet-alert", "defense"], chosenFeatOptions: { "classfeatgrant:barbarian:1:style:0": ["defense"] },
        progressionSelectionOccurrences: tracked ? [{ occurrenceId: "old", kind: "extra-feat", valueId: "defense", classEntryId: "fighter", classLevel: 1, sourceKey: "class:fighter:class-feature-feats", characterLevel: 6 }] : [],
      };
      db.prepare("INSERT INTO user_characters VALUES (?,'5.5e',?)").run(String(tracked), JSON.stringify(data));
      assert.equal(migrateClassFeatGrantOwnership(db), true);
      const repaired = JSON.parse(db.prepare("SELECT character_data_json FROM user_characters WHERE id=?").pluck().get(String(tracked)) as string);
      assert.deepEqual(repaired.chosenFeatOptions, { "classfeatgrant:fighter:1:style:0": ["defense"] });
      assert.deepEqual(repaired.extraFeatIds, data.extraFeatIds);
      assert.equal(repaired.progressionSelectionOccurrences.length, 1);
      assert.equal(repaired.progressionSelectionOccurrences[0].classEntryId, "fighter");
      assert.equal(repaired.progressionSelectionOccurrences[0].classLevel, 1);
      assert.equal(repaired.progressionSelectionOccurrences[0].characterLevel, tracked ? 6 : null);
      if (tracked) assert.equal(repaired.progressionSelectionOccurrences[0].occurrenceId, "old");
      assert.equal(repairClassFeatGrantOwnership(db, repaired, "5.5e"), repaired);
    }
    const sheetOnly = { classes: [{ id: "fighter", classId: "c_fighter", level: 2 }], extraFeatIds: ["defense"] };
    assert.equal(repairClassFeatGrantOwnership(db, sheetOnly, "5.5e"), sheetOnly);
    const ambiguous = { classes: [{ id: "first", classId: "c_fighter", level: 2 }, { id: "second", classId: "c_fighter", level: 2 }],
      chosenFeatOptions: { "classfeatgrant:unknown:1:style:0": ["defense"] }, extraFeatIds: ["defense"] };
    assert.equal(repairClassFeatGrantOwnership(db, ambiguous, "5.5e"), ambiguous);
    const oldKeys = { classes: [{ id: "ranger", classId: "ranger", level: 1 }], chosenFeatureChoices: { "classfeature:enemy:choice:0": ["Undead"] } };
    insert.run("ranger", JSON.stringify({ levels: [{ level: 1, features: [{ id: "enemy", choices: [{ id: "enemy-choice", kind: "selection" }] }] }] }));
    assert.deepEqual(repairClassFeatGrantOwnership(db, oldKeys, "5.5e").chosenFeatureChoices, { "classfeature:enemy-choice": ["Undead"] });
  } finally { db.close(); }
});
