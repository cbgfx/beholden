import assert from "node:assert/strict";
import { test } from "node:test";
import Database from "better-sqlite3";
import { SCHEMA_SQL } from "../../lib/dbSchema.js";
import { migrateCostlySpellMaterials } from "./costlySpellMaterials.js";
import { parseStoredPresentationEntry } from "./storedCompendium.js";
import { projectGrandSpell } from "./grandCompendium.spell.js";

function spell(id: string, material: string, costlyMaterial?: boolean) {
  return {
    id,
    ruleset: "5.5e",
    name: "Test spell",
    casting: { components: { material, ...(costlyMaterial === undefined ? {} : { costlyMaterial }) } },
    description: ["Test description."],
  };
}

test("spell presentation uses the compendium flag without inferring it from the text", () => {
  assert.equal(projectGrandSpell(spell("s_off", "a gem worth 50 GP")).costlyMaterial, false);
  assert.equal(projectGrandSpell(spell("s_on", "an engraved gem", true)).costlyMaterial, true);
});

test("backfills listed costs on existing spells and preserves explicit compendium choices", () => {
  const db = new Database(":memory:");
  try {
    db.exec(SCHEMA_SQL);
    const insert = db.prepare("INSERT INTO compendium_spells (id, ruleset, name, data_json) VALUES (?, ?, ?, ?)");
    for (const entry of [
      spell("s_existing", "gold dust worth 25+ GP, which the spell consumes"),
      spell("s_unpriced", "an eye of newt"),
      spell("s_explicit", "a gem worth 50 GP", false),
    ]) insert.run(entry.id, entry.ruleset, entry.name, JSON.stringify(entry));

    assert.equal(migrateCostlySpellMaterials(db), true);
    const read = db.prepare("SELECT data_json FROM compendium_spells WHERE id = ?").pluck();
    assert.equal(parseStoredPresentationEntry("spells", read.get("s_existing") as string).costlyMaterial, true);
    assert.equal(parseStoredPresentationEntry("spells", read.get("s_unpriced") as string).costlyMaterial, false);
    assert.equal(parseStoredPresentationEntry("spells", read.get("s_explicit") as string).costlyMaterial, false);
  } finally {
    db.close();
  }
});
