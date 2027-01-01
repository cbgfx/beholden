import assert from "node:assert/strict";
import test from "node:test";
import Database from "better-sqlite3";
import { characterProgressionEligibilityProblem } from "./characterProgressionEligibility.js";

function fixture() {
  const db = new Database(":memory:");
  db.exec(`
    CREATE TABLE compendium_feats (id TEXT, ruleset TEXT, name TEXT, data_json TEXT);
    CREATE TABLE compendium_class_talents (id TEXT, ruleset TEXT, name TEXT, kind TEXT, data_json TEXT);
    CREATE TABLE compendium_classes (id TEXT, ruleset TEXT, data_json TEXT);
    CREATE TABLE compendium_spells (id TEXT, ruleset TEXT, level INTEGER, data_json TEXT);
  `);
  db.prepare("INSERT INTO compendium_feats VALUES (?, ?, ?, ?)").run("f_eligible", "5.5e", "Eligible", JSON.stringify({ id: "f_eligible", prerequisite: { level: 4, ability: { any: ["wis"], min: 13 } } }));
  db.prepare("INSERT INTO compendium_feats VALUES (?, ?, ?, ?)").run("f_once", "5.5e", "Once", JSON.stringify({ id: "f_once" }));
  db.prepare("INSERT INTO compendium_feats VALUES (?, ?, ?, ?)").run("f_choice", "5.5e", "Choice Feat", JSON.stringify({ id: "f_choice", name: "Choice Feat", mechanics: { choices: [{ id: "skill", count: 1, options: ["Arcana", "History"] }] } }));
  db.prepare("INSERT INTO compendium_classes VALUES (?, ?, ?)").run("wizard", "5.5e", JSON.stringify({ id: "wizard", levels: [{ level: 4, abilityScoreImprovement: true }] }));
  db.prepare("INSERT INTO compendium_class_talents VALUES (?, ?, ?, ?, ?)").run("ct_high", "5.5e", "High Invocation", "invocation", JSON.stringify({ id: "ct_high", prerequisite: { level: 5 } }));
  db.prepare("INSERT INTO compendium_class_talents VALUES (?, ?, ?, ?, ?)").run("ct_repeat", "5.5e", "Repeat", "invocation", JSON.stringify({ id: "ct_repeat", repeatable: true }));
  return db;
}

test("new level-up feats must meet level prerequisites when acquired, not at the final build level", () => {
  const db = fixture();
  try {
    db.prepare("INSERT INTO compendium_feats VALUES (?, ?, ?, ?)").run("boon", "5.5e", "Boon", JSON.stringify({ id: "boon", name: "Boon", category: "E", prerequisite: { level: 19 } }));
    db.prepare("UPDATE compendium_classes SET data_json=? WHERE id='wizard'").run(JSON.stringify({ id: "wizard", levels: [{ level: 4, abilityScoreImprovement: true }, { level: 19, abilityScoreImprovement: true }] }));
    const base = { classes: [{ id: "primary", classId: "wizard", level: 19 }], proficiencies: {} };
    const selected = (level: number) => args({ ...base, chosenLevelUpFeats: [{ type: "feat", featId: "boon", classEntryId: "primary", classLevel: level, characterLevel: level }] }, 19);
    assert.match(characterProgressionEligibilityProblem(db, selected(4)) ?? "", /requires character level 19/);
    assert.equal(characterProgressionEligibilityProblem(db, selected(19)), null);
  } finally { db.close(); }
});

const args = (characterData: Record<string, unknown>, level = 4) => ({
  ruleset: "5.5e" as const, level, scores: { str: 10, dex: 10, con: 10, int: 10, wis: 14, cha: 10 }, characterData: { progressionSchemaVersion: 2, ...characterData },
});

test("accepts known Force-damage attack cantrips for 2024 invocation prerequisites", () => {
  const db = fixture();
  try {
    db.prepare("INSERT INTO compendium_class_talents VALUES ('blast','5.5e','Agonizing Blast','invocation',?)").run(JSON.stringify({ prerequisite: { cantrip: "damage" } }));
    db.prepare("INSERT INTO compendium_spells VALUES ('eldritch','5.5e',0,?)").run(JSON.stringify({ check: "attack", rolls: [{ effect: "force" }] }));
    const data = { classes: [{ id: "warlock", level: 2 }], classSpellSelections: { warlock: { chosenCantrips: ["eldritch"], chosenInvocations: ["blast"] } } };
    assert.equal(characterProgressionEligibilityProblem(db, args(data, 2)), null);
    db.prepare("UPDATE compendium_spells SET data_json=? WHERE id='eldritch'").run(JSON.stringify({ rolls: [{ effect: "healing" }] }));
    assert.match(characterProgressionEligibilityProblem(db, args(data, 2)) ?? "", /eligible damage cantrip/);
  } finally { db.close(); }
});

test("progression eligibility leaves beta records to the explicit repair boundary", () => {
  const db = fixture();
  try {
    assert.equal(characterProgressionEligibilityProblem(db, {
      ...args({}), characterData: { classes: [{ id: "legacy", classId: "missing", level: 4 }] },
    }), null);
  } finally { db.close(); }
});

test("progression eligibility accepts canonical eligible feats and repeatable invocations", () => {
  const db = fixture();
  try {
    assert.equal(characterProgressionEligibilityProblem(db, args({
      classes: [{ id: "warlock", className: "Warlock", level: 5 }], extraFeatIds: ["f_eligible"],
      classSpellSelections: { warlock: { chosenInvocations: ["ct_repeat", "ct_repeat"] } }, proficiencies: {},
    }, 5)), null);
  } finally { db.close(); }
});

test("progression eligibility rejects unknown, duplicate, and level-ineligible selections", () => {
  const db = fixture();
  try {
    assert.match(characterProgressionEligibilityProblem(db, args({ classes: [{ id: "warlock", level: 4 }], extraFeatIds: ["missing"], proficiencies: {} })) ?? "", /does not exist/u);
    assert.match(characterProgressionEligibilityProblem(db, args({ classes: [{ id: "warlock", level: 4 }], extraFeatIds: ["f_once", "f_once"], proficiencies: {} })) ?? "", /more than once/u);
    assert.match(characterProgressionEligibilityProblem(db, args({ classes: [{ id: "warlock", level: 4 }], classSpellSelections: { warlock: { chosenInvocations: ["ct_high"] } }, proficiencies: {} })) ?? "", /class level 5/u);
  } finally { db.close(); }
});

test("progression eligibility enforces canonical ASI levels and feat options", () => {
  const db = fixture();
  try {
    const classes = [{ id: "wizard-entry", classId: "wizard", className: "Wizard", level: 5 }];
    assert.equal(characterProgressionEligibilityProblem(db, args({
      classes,
      chosenLevelUpFeats: [{ type: "feat", featId: "f_choice", classEntryId: "wizard-entry", classLevel: 4, characterLevel: 4 }],
      chosenFeatOptions: { "levelupfeat:4:f_choice:skill": ["Arcana"] },
      proficiencies: {},
    }, 5)), null);
    assert.match(characterProgressionEligibilityProblem(db, args({
      classes,
      chosenLevelUpFeats: [{ type: "feat", featId: "f_choice", classEntryId: "wizard-entry", classLevel: 3, characterLevel: 3 }],
      chosenFeatOptions: { "levelupfeat:3:f_choice:skill": ["Arcana"] },
      proficiencies: {},
    }, 5)) ?? "", /does not grant/u);
    assert.match(characterProgressionEligibilityProblem(db, args({
      classes,
      chosenLevelUpFeats: [{ type: "feat", featId: "f_choice", classEntryId: "wizard-entry", classLevel: 4, characterLevel: 4 }],
      chosenFeatOptions: {},
      proficiencies: {},
    }, 5)) ?? "", /requires 1 selection/u);
    assert.match(characterProgressionEligibilityProblem(db, args({
      classes,
      chosenLevelUpFeats: [{ type: "feat", featId: "f_choice", classEntryId: "wizard-entry", classLevel: 4, characterLevel: 4 }],
      chosenFeatOptions: { "levelupfeat:4:f_choice:skill": ["Stealth"] },
      proficiencies: {},
    }, 5)) ?? "", /invalid selection/u);
  } finally { db.close(); }
});

test("progression eligibility grandfathers an unchanged beta feat choice but validates edits", () => {
  const db = fixture();
  try {
    const stored = {
      progressionSchemaVersion: 3,
      classes: [{ id: "wizard-entry", classId: "wizard", className: "Wizard", level: 5 }],
      chosenLevelUpFeats: [{ type: "feat", featId: "f_choice", classEntryId: "wizard-entry", classLevel: 4, characterLevel: 4 }],
      chosenFeatOptions: {}, proficiencies: {},
    };
    assert.equal(characterProgressionEligibilityProblem(db, { ...args(stored, 5), previousCharacterData: stored }), null);
    assert.match(characterProgressionEligibilityProblem(db, {
      ...args({ ...stored, chosenFeatOptions: { "levelupfeat:4:f_choice:skill": ["Stealth"] } }, 5),
      previousCharacterData: stored,
    }) ?? "", /invalid selection/u);
  } finally { db.close(); }
});

test("feats already on the sheet do not block an unrelated level-up", () => {
  const db = fixture();
  try {
    const classes = [{ id: "wizard-entry", classId: "wizard", className: "Wizard", level: 3 }];
    // The sheet adds feats without the creator's choice records, and without checking prerequisites.
    const stored = { progressionSchemaVersion: 3, classes, extraFeatIds: ["f_choice", "f_eligible"], extraFeatAbilityChoices: { f_choice: ["str"] }, proficiencies: {} };
    const levelled = { ...stored, classes: [{ ...classes[0], level: 2 }] };
    assert.equal(characterProgressionEligibilityProblem(db, { ...args(levelled, 2), previousCharacterData: stored }), null);
    // A feat arriving with this change is still checked, and so is one an invocation grants.
    assert.match(characterProgressionEligibilityProblem(db, { ...args(stored, 3), previousCharacterData: { ...stored, extraFeatIds: [] } }) ?? "", /requires/u);
    assert.match(characterProgressionEligibilityProblem(db, {
      ...args({ ...stored, extraFeatIds: ["f_choice"], chosenFeatOptions: { "invocation:lesson": ["f_choice"] } }, 4),
      previousCharacterData: { ...stored, extraFeatIds: ["f_choice"], chosenFeatOptions: { "invocation:lesson": ["f_choice"] } },
    }) ?? "", /requires 1 selection/u);
  } finally { db.close(); }
});

test("Skill Expert cannot repeat another source's skill, but its own grant does not conflict on reopening", () => {
  const db = fixture();
  try {
    db.prepare("INSERT INTO compendium_feats VALUES (?,?,?,?)").run("expert", "5.5e", "Skill Expert", JSON.stringify({ id: "expert", name: "Skill Expert", mechanics: { choices: [{ id: "skill", type: "proficiency", count: 1, anyOf: ["skill"] }] } }));
    const data = (skill: string) => ({ classes: [{ id: "wizard", classId: "wizard", level: 4 }], chosenLevelUpFeats: [{ type: "feat", featId: "expert", level: 4, classLevel: 4, characterLevel: 4, classEntryId: "wizard" }], chosenFeatOptions: { "levelupfeat:4:expert:skill": [skill] }, proficiencies: { skills: [{ name: "Athletics", source: "Background" }, { name: skill, source: "Skill Expert", featId: "expert" }] } });
    assert.match(characterProgressionEligibilityProblem(db,args(data("Athletics")))!, /already granted/);
    assert.equal(characterProgressionEligibilityProblem(db,args(data("History"))),null);
  } finally { db.close(); }
});

test("a choice added to an already reached level does not block the next level-up", () => {
  const db = fixture();
  try {
    const totem = { level: 3, features: [{ id: "cf_totem", name: "Totem Spirit", choices: [{ id: "fc_totem", kind: "selection", count: 1, options: ["Bear", "Wolf"] }] }] };
    db.prepare("INSERT INTO compendium_classes VALUES ('barbarian','5.5e',?)").run(JSON.stringify({ id: "barbarian", levels: [totem] }));
    const at = (level: number, picked?: string[]) => ({
      progressionSchemaVersion: 2, classes: [{ id: "primary", classId: "barbarian", level }],
      ...(picked ? { chosenFeatureChoices: { "classfeature:fc_totem": picked } } : {}),
    });
    const problem = (previousLevel: number, next: Record<string, unknown>, previousPick?: string[]) =>
      characterProgressionEligibilityProblem(db, { ...args(next, 4), previousCharacterData: at(previousLevel, previousPick) });

    // The character was already level 3 before the compendium offered the choice.
    assert.equal(problem(3, at(4)), null);
    // Reaching level 3 now, or clearing a pick that was already made, still needs an answer.
    assert.match(problem(2, at(3)) ?? "", /Totem Spirit requires 1 selection/);
    assert.match(problem(3, at(4), ["Bear"]) ?? "", /Totem Spirit requires 1 selection/);
    // A pick that is made is always checked.
    assert.match(problem(3, at(4, ["Dragon"])) ?? "", /outside its canonical options/);
  } finally { db.close(); }
});

test("a new infusion needs its class level, but one already saved does not block other changes", () => {
  const db = fixture();
  try {
    db.prepare("INSERT INTO compendium_class_talents VALUES ('propulsion','5.5e','Arcane Propulsion Armor','infusion',?)").run(JSON.stringify({ prerequisite: { level: 14 } }));
    // Character level 15, but only the Artificer levels count.
    const data = (level: number) => ({ classes: [{ id: "artificer", level }, { id: "fighter", level: 15 - level }], proficiencies: { infusions: [{ id: "propulsion", name: "Arcane Propulsion Armor", classEntryId: "artificer" }] } });
    assert.match(characterProgressionEligibilityProblem(db, args(data(13), 15)) ?? "", /requires class level 14/);
    assert.equal(characterProgressionEligibilityProblem(db, args(data(14), 15)), null);
    assert.equal(characterProgressionEligibilityProblem(db, { ...args(data(13), 15), previousCharacterData: data(13) }), null);
    assert.equal(characterProgressionEligibilityProblem(db, { ...args(data(13), 15), restoringFromExport: true }), null);
  } finally { db.close(); }
});

test("a feat whose number of spells follows the Proficiency Bonus takes that many", () => {
  const db = fixture();
  try {
    db.prepare("INSERT INTO compendium_feats VALUES (?, ?, ?, ?)").run("ritual", "5.5e", "Ritual Caster", JSON.stringify({ id: "ritual", name: "Ritual Caster",
      mechanics: { choices: [{ id: "spells", type: "spell", count: 1, countFrom: "proficiency_bonus" }] } }));
    // Taken at character level 5, where the bonus is 3. At level 9 it is 4, so a fourth spell is allowed.
    const problem = (picked: number, level: number) => characterProgressionEligibilityProblem(db, args({
      classes: [{ id: "primary", classId: "wizard", level }], proficiencies: {},
      chosenLevelUpFeats: [{ type: "feat", featId: "ritual", classEntryId: "primary", classLevel: 4, characterLevel: 5 }],
      chosenFeatOptions: { "levelupfeat:5:ritual:spells": Array.from({ length: picked }, (_, index) => `spell_${index}`) },
    }, level));
    assert.equal(problem(3, 5), null);
    assert.match(problem(1, 5) ?? "", /requires 3 selections for spells/);
    assert.match(problem(4, 5) ?? "", /requires 3 selections for spells/);
    assert.equal(problem(3, 9), null);
    assert.equal(problem(4, 9), null);
  } finally { db.close(); }
});
