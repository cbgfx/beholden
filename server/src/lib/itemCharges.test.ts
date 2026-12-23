import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { openDb, type Db } from "./db.js";
import { rollMissingItemCharges } from "./itemCharges.js";

function addItem(db: Db, id: string, uses: unknown) {
  db.prepare("INSERT INTO compendium_items (id, ruleset, name, data_json) VALUES (?, '5.5e', ?, ?)")
    .run(id, id, JSON.stringify({ id, name: id, ...(uses === undefined ? {} : { uses }) }));
}

test("a rolled maximum is filled in once, and nothing else is touched", () => {
  const db = openDb(":memory:");
  try {
    addItem(db, "stealer", { max: "1d8+1", recover: false });
    addItem(db, "bare", "1d6+1");
    addItem(db, "wand", { max: 7, recover: "1d6+1" });
    addItem(db, "rope", undefined);
    const inventory: Array<Record<string, any>> = [
      { id: "a", itemId: "stealer" },
      { id: "b", itemId: "bare", charges: 0 },
      { id: "c", itemId: "stealer", chargesMax: 4, charges: 2 },
      { id: "d", itemId: "wand" },
      { id: "e", itemId: "rope" },
      { id: "f", itemId: "stealer", source: "custom" },
      { id: "g", itemId: "not-imported" },
      { id: "h", itemId: "stealer", itemRuleset: "5e" },
    ];
    const untouched = structuredClone(inventory.slice(2));

    assert.equal(rollMissingItemCharges(db, inventory, "5.5e"), true);
    assert.ok(inventory[0]!.chargesMax >= 2 && inventory[0]!.chargesMax <= 9);
    assert.equal(inventory[0]!.charges, inventory[0]!.chargesMax);
    assert.deepEqual(inventory[0]!.uses, { max: "1d8+1", recover: false }, "a long rest must see that these never return");
    assert.ok(inventory[1]!.chargesMax >= 2 && inventory[1]!.chargesMax <= 7);
    assert.equal(inventory[1]!.charges, 0, "charges already spent stay spent");
    assert.deepEqual(inventory.slice(2), untouched);

    const rolled = structuredClone(inventory);
    assert.equal(rollMissingItemCharges(db, inventory, "5.5e"), false);
    assert.deepEqual(inventory, rolled);
  } finally { db.close(); }
});

test("items already on sheets get their number at startup and keep it", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "beholden-charges-"));
  const file = path.join(dir, "test.db");
  const reopen = <T>(run: (db: Db) => T): T => { const db = openDb(file); try { return run(db); } finally { db.close(); } };
  const read = (db: Db) => JSON.parse(db.prepare("SELECT character_data_json FROM user_characters WHERE id = 'c'").pluck().get() as string);
  try {
    reopen((db) => {
      db.prepare("INSERT INTO users (id, username, passhash, name, created_at, updated_at) VALUES ('u', 'u', 'x', 'U', 1, 1)").run();
      const insert = db.prepare("INSERT INTO user_characters (id, user_id, name, ruleset, character_data_json, created_at, updated_at) VALUES (?, 'u', 'C', '5.5e', ?, 1, 1)");
      insert.run("c", JSON.stringify({ inventory: [{ id: "a", name: "Stealer", itemId: "stealer" }] }));
    });
    // The compendium entry arrives after the first start.
    reopen((db) => {
      assert.equal(read(db).inventory[0].chargesMax, undefined);
      addItem(db, "stealer", { max: "1d8+1", recover: false });
    });
    const first = reopen(read);
    assert.ok(first.inventory[0].chargesMax >= 2);
    assert.deepEqual(reopen(read), first);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
