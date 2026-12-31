import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { openDb } from "../../lib/db.js";
import { generateDefaultSrdCompendium, seedDefaultSrdCompendium } from "./defaultSrdCompendium.js";
import { importNativeCompendiumDocument } from "./nativeCompendium.js";
import { retireReplacedEntries } from "./replacedEntries.js";

const srd = JSON.parse(fs.readFileSync(new URL("../../../../shared/src/srd/default_compendium_5.5e.json", import.meta.url), "utf8")) as Record<string, Array<Record<string, unknown>>>;
const copy = (category: string, id: string, changes: Record<string, unknown>) => ({ ...srd[category]!.find((entry) => entry.id === id)!, source: "Book", ...changes });
const book = {
  format: "beholden.compendium", schema: "grand",
  spells: [copy("spells", "s_acid_arrow", { id: "s_melfs_acid_arrow", name: "Melf's Acid Arrow" })],
  items: [copy("items", "i_handy_haversack", { id: "i_hewards_handy_haversack", name: "Heward's Handy Haversack" })],
};

test("a book entry takes the place of its free twin wherever that one is used", () => {
  const db = openDb(":memory:");
  try {
    seedDefaultSrdCompendium(db);
    const sheet = {
      proficiencies: { spells: [{ id: "s_acid_arrow", name: "Acid Arrow" }, { name: "Acid Arrow" }] },
      classSpellSelections: { main: { chosenSpells: ["s_acid_arrow", "s_light"], slotsBySpell: { s_acid_arrow: 2 } } },
      concentrationSpell: "Acid Arrow",
      inventory: [{ itemId: "i_handy_haversack", name: "Handy Haversack" }, { itemId: "i_handy_haversack", name: "Bob's old bag" }],
      notes: "Learned Acid Arrow.",
    };
    db.prepare("INSERT INTO users (id, username, passhash, name, is_admin, created_at, updated_at) VALUES ('u', 'u', 'x', 'U', 0, 1, 1)").run();
    db.prepare("INSERT INTO user_characters (id, user_id, name, character_data_json, created_at, updated_at) VALUES ('ch', 'u', 'Hero', ?, 1, 1)").run(JSON.stringify(sheet));

    importNativeCompendiumDocument(db, book);

    const saved = JSON.parse(db.prepare("SELECT character_data_json FROM user_characters").pluck().get() as string);
    assert.deepEqual(saved.proficiencies.spells, [{ id: "s_melfs_acid_arrow", name: "Melf's Acid Arrow" }, { name: "Melf's Acid Arrow" }]);
    assert.deepEqual(saved.classSpellSelections.main, { chosenSpells: ["s_melfs_acid_arrow", "s_light"], slotsBySpell: { s_melfs_acid_arrow: 2 } });
    assert.equal(saved.concentrationSpell, "Melf's Acid Arrow");
    assert.deepEqual(saved.inventory, [{ itemId: "i_hewards_handy_haversack", name: "Heward's Handy Haversack" }, { itemId: "i_hewards_handy_haversack", name: "Bob's old bag" }]);
    assert.equal(saved.notes, "Learned Acid Arrow.");
    const ids = () => db.prepare("SELECT id FROM compendium_spells WHERE id LIKE '%acid_arrow' UNION SELECT id FROM compendium_items WHERE id LIKE '%haversack' ORDER BY id").pluck().all();
    assert.deepEqual(ids(), ["i_hewards_handy_haversack", "s_melfs_acid_arrow"]);
    // Nothing in the compendium itself still points at them, and entries without a book twin stay.
    for (const table of ["compendium_classes", "compendium_monsters", "compendium_items", "compendium_feats", "compendium_races"]) {
      assert.equal(db.prepare(`SELECT count(*) FROM ${table} WHERE instr(data_json, '"s_acid_arrow"')`).pluck().get(), 0, table);
    }
    assert.ok(db.prepare("SELECT 1 FROM compendium_spells WHERE id = 's_tiny_hut'").get());

    // Neither filling in missing free rules nor importing the file again brings a twin back.
    generateDefaultSrdCompendium(db);
    importNativeCompendiumDocument(db, srd);
    assert.deepEqual(ids(), ["i_hewards_handy_haversack", "s_melfs_acid_arrow"]);
  } finally { db.close(); }
});

test("the misspelled elixir is corrected without waiting for a book, keeping what was changed in it", () => {
  const db = openDb(":memory:");
  try {
    const entry = { id: "i_elixer_of_health", ruleset: "5.5e", name: "Elixer of Health", type: "Potion", description: "House version" };
    db.prepare("INSERT INTO compendium_items (id, ruleset, name, name_key, type, data_json) VALUES (?, '5.5e', ?, 'elixer of health', 'Potion', ?)").run(entry.id, entry.name, JSON.stringify(entry));
    retireReplacedEntries(db);
    const rows = db.prepare("SELECT id, name, data_json FROM compendium_items").all() as Array<{ id: string; name: string; data_json: string }>;
    assert.equal(rows.length, 1);
    assert.deepEqual([rows[0]!.id, rows[0]!.name], ["i_elixir_of_health", "Elixir of Health"]);
    assert.deepEqual(JSON.parse(rows[0]!.data_json), { ...entry, id: "i_elixir_of_health", name: "Elixir of Health" });
  } finally { db.close(); }
});
