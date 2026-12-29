import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import Database from "better-sqlite3";
import { migrateBattleSmithFacts } from "./battleSmithFacts.js";
import { migrateLegacyInventoryFacts, repairAwardedCoinTags } from "./legacyInventoryFacts.js";

test("legacy inventory migration tags saved coins and removes only unambiguous empty Waterskin sections", () => {
  const db = new Database(":memory:");
  try {
    db.exec("CREATE TABLE user_characters (id TEXT PRIMARY KEY, character_data_json TEXT)");
    const fixture = {
      inventory: [
        { name: "Gold Piece (GP)", quantity: 12 },
        { itemId: "i_waterskin" },
        { name: "Rope", containerId: "used" },
      ],
      inventoryContainers: [{ id: "empty", name: "Waterskin" }, { id: "used", name: "Waterskin" }],
    };
    const insert = db.prepare("INSERT INTO user_characters VALUES (?, ?)");
    insert.run("hero", JSON.stringify(fixture));
    insert.run("ambiguous", JSON.stringify({ ...fixture, inventoryContainers: [...fixture.inventoryContainers, { id: "manual", name: "Waterskin" }] }));
    const read = (id: string) => JSON.parse(db.prepare("SELECT character_data_json FROM user_characters WHERE id = ?").pluck().get(id) as string);
    assert.equal(migrateLegacyInventoryFacts(db), true);
    assert.equal(read("hero").inventory[0].currencyCode, "GP");
    assert.deepEqual(read("hero").inventoryContainers.map((container: { id: string }) => container.id), ["used"]);
    assert.equal(read("ambiguous").inventoryContainers.length, 3);
    const migrated = read("hero");
    assert.equal(migrateLegacyInventoryFacts(db), true);
    assert.deepEqual(read("hero"), migrated);
  } finally { db.close(); }
});

test("coin award repair retags affected stacks and preserves custom inventory", () => {
  const db = new Database(":memory:");
  try {
    db.exec("CREATE TABLE user_characters (id TEXT PRIMARY KEY, character_data_json TEXT)");
    const inventory = [
      { name: "GP", itemId: "legacy-gp", source: "compendium", currencyCode: null, quantity: 12 },
      { name: "GP", source: "custom", currencyCode: null, quantity: 2 },
    ];
    db.prepare("INSERT INTO user_characters VALUES (?, ?)").run("hero", JSON.stringify({ inventory }));
    const read = () => JSON.parse(db.prepare("SELECT character_data_json FROM user_characters").pluck().get() as string).inventory;
    assert.equal(repairAwardedCoinTags(db), true);
    const expected = [{ ...inventory[0], currencyCode: "GP" }, inventory[1]];
    assert.deepEqual(read(), expected);
    assert.equal(repairAwardedCoinTags(db), true);
    assert.deepEqual(read(), expected);
  } finally { db.close(); }
});

test("stored Battle Smith rules are converted once to one Intelligence-based Arcane Jolt pool", () => {
  const db = new Database(":memory:");
  try {
    db.exec("CREATE TABLE compendium_classes (id TEXT, ruleset TEXT, data_json TEXT, content_hash TEXT)");
    const fixture = readFileSync(new URL("../../../../web-player/src/domain/character/__fixtures__/battleSmithLegacy2024.json", import.meta.url), "utf8");
    db.prepare("INSERT INTO compendium_classes VALUES (?, ?, ?, NULL)").run("c_artificer", "5.5e", fixture);
    assert.equal(migrateBattleSmithFacts(db), true);
    const stored = db.prepare("SELECT data_json, content_hash FROM compendium_classes").get() as { data_json: string; content_hash: string };
    const classData = JSON.parse(stored.data_json);
    const spellFeature = classData.levels.find((row: { level: number }) => row.level === 3).features
      .find((feature: { name: string }) => feature.name === "Battle Smith Spells");
    assert.equal(spellFeature.subclass, "sc_artificer_battle_smith");
    assert.deepEqual(spellFeature.preparedSpellProgression[0].rows.map((row: { level: number }) => row.level), [3, 5, 9, 13, 17]);
    assert.deepEqual(spellFeature.preparedSpellProgression[0].rows[1].spells, ["Shining Smite", "Warding Bond"]);
    const jolt = classData.levels.flatMap((row: { features?: object[] }) => row.features ?? []).find((feature: { id: string }) => feature.id === "level_9_feature_4");
    assert.deepEqual(jolt.effects.find((effect: { resourceKey: string }) => effect.resourceKey === "arcane_jolt").max, { kind: "ability_mod", ability: "int", min: 1 });
    assert.ok(stored.content_hash);
    assert.equal(migrateBattleSmithFacts(db), true);
    assert.deepEqual(db.prepare("SELECT data_json, content_hash FROM compendium_classes").get(), stored);
  } finally { db.close(); }
});
