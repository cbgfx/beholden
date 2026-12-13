import assert from "node:assert/strict";
import test from "node:test";
import { openDb } from "../db.js";
import { compactClassEntry } from "../../services/compendium/classCompaction.js";
import { computeContentHashSync } from "@beholden/shared/domain/compendium/computeContentHashSync";
import { grantEpicBoonFeats } from "./epicBoonFeatMigration.js";

const boonClass = (feature: Record<string, unknown>) => ({
  id: "c_test", ruleset: "5.5e", name: "Tester", descriptions: ["Text."], hitDie: 8,
  proficiencies: { savingThrows: ["str"], skills: { choose: 0, from: [] }, armor: [], weapons: [] },
  levels: [{ level: 18 }, { level: 19, features: [{ id: "boon", description: "Text.", ...feature }] }],
});
const grantsFeat = (entry: Record<string, unknown>) =>
  (entry.levels as Array<{ level: number; abilityScoreImprovement?: boolean }>).filter((level) => level.abilityScoreImprovement).map((level) => level.level);

test("an imported Epic Boon level grants a feat choice, and other features do not", () => {
  const authored = boonClass({ name: "Gift of the Stars" });
  const explicit = { ...authored, levels: authored.levels.map((level) => ({ ...level, abilityScoreImprovement: level.level === 19 })) };
  assert.deepEqual(grantsFeat(compactClassEntry(explicit)), [19]);
  assert.deepEqual(grantsFeat(compactClassEntry(boonClass({ name: "Epic Boon" }))), []);
  assert.deepEqual(grantsFeat(compactClassEntry(boonClass({ name: "Level 19: Epic Boon Mastery" }))), []);
  assert.deepEqual(grantsFeat(compactClassEntry(boonClass({ name: "Epic Boon", subclass: "sc_test_path" }))), []);
});

test("stored classes gain the Epic Boon feat choice once, and unreadable rows are left alone", () => {
  const db = openDb(":memory:");
  try {
    const insert = db.prepare("INSERT INTO compendium_classes (id, ruleset, name, data_json) VALUES (?, '5.5e', ?, ?)");
    insert.run("c_test", "Tester", JSON.stringify(boonClass({ name: "Level 19: Epic Boon" })));
    insert.run("c_other", "Other", JSON.stringify({ ...boonClass({ name: "Something Else" }), id: "c_other" }));
    const read = (id: string) => db.prepare("SELECT data_json, content_hash FROM compendium_classes WHERE id = ?").get(id) as { data_json: string; content_hash: string | null };
    const otherBefore = read("c_other");

    assert.equal(grantEpicBoonFeats(db), true);
    const stored = JSON.parse(read("c_test").data_json) as Record<string, unknown>;
    assert.deepEqual(grantsFeat(stored), [19]);
    assert.equal(read("c_test").content_hash, computeContentHashSync(stored));
    assert.deepEqual(read("c_other"), otherBefore);

    insert.run("c_broken", "Broken", "{not json, Epic Boon");
    assert.equal(grantEpicBoonFeats(db), false, "not finished, so the ledger tries again next start");
    assert.equal(read("c_broken").data_json, "{not json, Epic Boon");
  } finally { db.close(); }
});
