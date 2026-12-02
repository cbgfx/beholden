import assert from "node:assert/strict";
import test from "node:test";
import { openDb } from "../../lib/db.js";
import { correctSpellFacts, migrateSpellFactCorrections } from "./spellFactCorrections.js";
import { computeContentHashSync } from "@beholden/shared/domain/compendium/computeContentHashSync";
test("repairs missing Eldritch Blast damage in stored and imported facts without replacing authored rolls", () => {
  const db = openDb(":memory:");
  try {
    const spell = { id: "s_eldritch_blast", ruleset: "5.5e", name: "Eldritch Blast", level: 0, check: "attack" };
    db.prepare("INSERT INTO compendium_spells (id,ruleset,name,level,data_json) VALUES ('s_eldritch_blast','5.5e','Eldritch Blast',0,?)").run(JSON.stringify(spell));
    assert.equal(migrateSpellFactCorrections(db), true);
    const row = db.prepare("SELECT data_json,content_hash FROM compendium_spells WHERE id='s_eldritch_blast'").get() as { data_json: string; content_hash: string };
    const repaired = JSON.parse(row.data_json);
    assert.deepEqual(repaired.rolls, [{ formula: "1d10", level: 0, effect: "force" }]);
    assert.deepEqual(correctSpellFacts(spell), repaired);
    assert.equal(row.content_hash, computeContentHashSync(repaired));
    assert.equal(correctSpellFacts(repaired), repaired);
  } finally { db.close(); }
});
