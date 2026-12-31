import assert from "node:assert/strict";
import test from "node:test";
import { openDb } from "../../lib/db.js";
import { generateDefaultSrdCompendium, seedDefaultSrdCompendium } from "./defaultSrdCompendium.js";

test("default SRD seeding runs once and preserves later edits and deletions", () => {
  const db = openDb(":memory:");
  try {
    const first = seedDefaultSrdCompendium(db);
    assert.equal(first.imported, 2013);

    db.prepare(`
      UPDATE compendium_items
      SET name = 'Customized Acid', data_json = '{"id":"i_acid","ruleset":"5.5e","name":"Customized Acid"}'
      WHERE id = 'i_acid' AND ruleset = '5.5e'
    `).run();
    db.prepare("DELETE FROM compendium_spells WHERE id = 's_acid_splash' AND ruleset = '5.5e'").run();

    const second = seedDefaultSrdCompendium(db);
    assert.equal(second.imported, 0);
    assert.equal(
      db.prepare("SELECT name FROM compendium_items WHERE id = 'i_acid' AND ruleset = '5.5e'").pluck().get(),
      "Customized Acid",
    );
    assert.equal(db.prepare("SELECT 1 FROM compendium_spells WHERE id = 's_acid_splash' AND ruleset = '5.5e'").get(), undefined);
  } finally {
    db.close();
  }
});

test("manual SRD generation restores missing entries without replacing edits", () => {
  const db = openDb(":memory:");
  try {
    seedDefaultSrdCompendium(db);
    db.prepare(`
      UPDATE compendium_items
      SET name = 'Customized Acid', data_json = '{"id":"i_acid","ruleset":"5.5e","name":"Customized Acid"}'
      WHERE id = 'i_acid' AND ruleset = '5.5e'
    `).run();
    db.prepare("DELETE FROM compendium_spells WHERE id = 's_acid_splash' AND ruleset = '5.5e'").run();

    const generated = generateDefaultSrdCompendium(db);
    assert.equal(generated.imported, 1);
    assert.equal(
      db.prepare("SELECT name FROM compendium_items WHERE id = 'i_acid' AND ruleset = '5.5e'").pluck().get(),
      "Customized Acid",
    );
    assert.ok(db.prepare("SELECT 1 FROM compendium_spells WHERE id = 's_acid_splash' AND ruleset = '5.5e'").get());
  } finally {
    db.close();
  }
});

test("startup backfills newly-scoped modifiers into matching legacy SRD items", () => {
  const db = openDb(":memory:");
  try {
    seedDefaultSrdCompendium(db);
    const row = db.prepare("SELECT data_json FROM compendium_items WHERE id = 'i_bracers_of_archery' AND ruleset = '5.5e'").get() as { data_json: string };
    const legacy = JSON.parse(row.data_json);
    delete legacy.modifiers[0].weaponNames;
    db.prepare("UPDATE compendium_items SET data_json = ? WHERE id = 'i_bracers_of_archery' AND ruleset = '5.5e'").run(JSON.stringify(legacy));
    const defenseRow = db.prepare("SELECT data_json FROM compendium_items WHERE id = 'i_bracers_of_defense' AND ruleset = '5.5e'").get() as { data_json: string };
    const legacyDefense = JSON.parse(defenseRow.data_json);
    delete legacyDefense.modifiers[0].requiresNoArmor;
    delete legacyDefense.modifiers[0].requiresNoShield;
    db.prepare("UPDATE compendium_items SET data_json = ? WHERE id = 'i_bracers_of_defense' AND ruleset = '5.5e'").run(JSON.stringify(legacyDefense));
    const staffRow = db.prepare("SELECT data_json FROM compendium_items WHERE id = 'i_quarterstaff_of_the_acrobat' AND ruleset = '5.5e'").get() as { data_json: string };
    const legacyStaff = JSON.parse(staffRow.data_json);
    legacyStaff.modifiers.unshift({ target: "ac", amount: 5 });
    db.prepare("UPDATE compendium_items SET data_json = ? WHERE id = 'i_quarterstaff_of_the_acrobat' AND ruleset = '5.5e'").run(JSON.stringify(legacyStaff));
    db.prepare("DELETE FROM application_metadata WHERE key = 'default_srd_modifier_metadata_v2'").run();

    seedDefaultSrdCompendium(db);
    const updated = JSON.parse((db.prepare("SELECT data_json FROM compendium_items WHERE id = 'i_bracers_of_archery' AND ruleset = '5.5e'").get() as { data_json: string }).data_json);
    assert.deepEqual(updated.modifiers[0].weaponNames, ["Longbow", "Shortbow"]);
    const updatedDefense = JSON.parse((db.prepare("SELECT data_json FROM compendium_items WHERE id = 'i_bracers_of_defense' AND ruleset = '5.5e'").get() as { data_json: string }).data_json);
    assert.equal(updatedDefense.modifiers[0].requiresNoArmor, true);
    assert.equal(updatedDefense.modifiers[0].requiresNoShield, true);
    const updatedStaff = JSON.parse((db.prepare("SELECT data_json FROM compendium_items WHERE id = 'i_quarterstaff_of_the_acrobat' AND ruleset = '5.5e'").get() as { data_json: string }).data_json);
    assert.equal(updatedStaff.modifiers.some((modifier: { target: string; amount: number }) => modifier.target === "ac" && modifier.amount === 5), false);
  } finally {
    db.close();
  }
});

test("every bundled 2024 class grants a feat at level 19", () => {
  const db = openDb(":memory:");
  try {
    seedDefaultSrdCompendium(db);
    const rows = db.prepare("SELECT name, data_json FROM compendium_classes WHERE ruleset = '5.5e'").all() as Array<{ name: string; data_json: string }>;
    assert.equal(rows.length, 12);
    for (const row of rows) {
      const level = (JSON.parse(row.data_json) as { levels: Array<{ level: number; abilityScoreImprovement?: boolean }> }).levels.find((entry) => entry.level === 19);
      assert.equal(level?.abilityScoreImprovement, true, row.name);
    }
  } finally { db.close(); }
});

test("SRD slot roll upgrade preserves custom rolls and restores staff damage", () => {
  const db = openDb(":memory:");
  try {
    seedDefaultSrdCompendium(db);
    const read = (id: string) => JSON.parse(db.prepare("SELECT data_json FROM compendium_spells WHERE id=?").pluck().get(id) as string);
    for (const id of ["s_fireball", "s_lightning_bolt"]) {
      const spell = read(id);
      assert.equal(spell.rolls.find((r: { level: number }) => r.level === 7).formula, "12d6");
      spell.rolls = spell.rolls.slice(0, 1);
      if (id === "s_lightning_bolt") spell.rolls[0].formula = "9d6";
      db.prepare("UPDATE compendium_spells SET data_json=? WHERE id=?").run(JSON.stringify(spell), id);
    }
    db.prepare("DELETE FROM application_metadata WHERE key='srd.slotRolls.v1'").run();
    seedDefaultSrdCompendium(db);
    assert.equal(read("s_fireball").rolls.length, 7);
    assert.equal(read("s_lightning_bolt").rolls[0].formula, "9d6");
  } finally {
    db.close();
  }
});

test("a spell whose dice grow with a higher slot has rolls for every slot", () => {
  const db = openDb(":memory:");
  try {
    seedDefaultSrdCompendium(db);
    const spells = (db.prepare("SELECT data_json FROM compendium_spells").pluck().all() as string[]).map((json) => JSON.parse(json) as { name: string; level: number; description: string | string[]; rolls?: Array<{ formula: string; level?: number }> });
    const missing = spells.filter((spell) => {
      const higher = [spell.description].flat().join(" ").split("Using a Higher-Level Spell Slot").slice(1).join(" ");
      const levels = new Set(spell.rolls?.map((roll) => roll.level));
      return spell.level > 0 && spell.rolls?.length && /increases? by \d+d\d+[^.]*for (?:each|every) spell slot level above/.test(higher)
        && Array.from({ length: 10 - spell.level }, (_, index) => spell.level + index).some((level) => !levels.has(level));
    });
    assert.deepEqual(missing.map((spell) => spell.name), []);
    const rolls = (name: string) => spells.find((spell) => spell.name === name)!.rolls!.map((roll) => `${roll.level}: ${roll.formula}`);
    assert.deepEqual(rolls("Flame Strike"), ["5: 5d6+5d6", "6: 6d6+6d6", "7: 7d6+7d6", "8: 8d6+8d6", "9: 9d6+9d6"]);
    assert.deepEqual(rolls("Disintegrate"), ["6: 10d6+40", "7: 13d6+40", "8: 16d6+40", "9: 19d6+40"]);
  } finally {
    db.close();
  }
});
