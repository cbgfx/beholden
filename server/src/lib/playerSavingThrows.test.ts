import assert from "node:assert/strict";
import { test } from "node:test";
import { openDb, CAMPAIGN_CHARACTER_COLS, rowToCampaignCharacter } from "./db.js";
import { toCampaignCharacterDto } from "./apiActors.js";

test("linked player saves reach the DM transport without exposing character-only content", () => {
  const db = openDb(":memory:");
  try {
    db.exec(`INSERT INTO users(id,username,name,passhash,created_at,updated_at) VALUES ('u','u','User','hash',1,1);
      INSERT INTO campaigns(id,name,created_at,updated_at) VALUES ('c','Campaign',1,1);
      INSERT INTO user_characters(id,user_id,name,character_data_json,created_at,updated_at) VALUES ('hero','u','Hero','{"proficiencies":{"saves":[{"name":"Dexterity","source":"Bard"},"Charisma"]},"biography":"private biography"}',1,1);
      INSERT INTO players(id,campaign_id,character_id,live_json,created_at,updated_at) VALUES ('p','c','hero','{}',1,1);`);
    const row = db.prepare(`SELECT ${CAMPAIGN_CHARACTER_COLS} FROM player_rows WHERE id='p'`).get() as Record<string, unknown>;
    const dto = toCampaignCharacterDto(rowToCampaignCharacter(row));
    assert.deepEqual(dto.sheet.savingThrowProficiencies, ["Dexterity", "Charisma"]);
    assert.equal(JSON.stringify(dto).includes("private biography"), false);
  } finally { db.close(); }
});

test("linked player saves include the starting class's saves from the compendium, in the character's ruleset", () => {
  const db = openDb(":memory:");
  try {
    // Real characters do not store class saves; the player sheet reads them from the class entry.
    // The 5e entry is deliberately different, to prove the character's own ruleset wins.
    db.exec(`INSERT INTO users(id,username,name,passhash,created_at,updated_at) VALUES ('u','u','User','hash',1,1);
      INSERT INTO campaigns(id,name,created_at,updated_at) VALUES ('c','Campaign',1,1);
      INSERT INTO compendium_classes(id,ruleset,name,data_json) VALUES
        ('c_bard','5.5e','Bard','{"proficiencies":{"savingThrows":["dex","cha"]}}'),
        ('c_bard','5e','Bard','{"proficiencies":{"savingThrows":["str"]}}');
      INSERT INTO user_characters(id,user_id,name,character_data_json,created_at,updated_at) VALUES
        ('bard','u','Bard','{"ruleset":"5.5e","characterBuild":{"classes":[{"classId":"c_bard"}]},"proficiencies":{"saves":[{"name":"Constitution","source":"Resilient"}]}}',1,1),
        ('blank','u','Blank','{}',1,1);
      INSERT INTO players(id,campaign_id,character_id,live_json,created_at,updated_at) VALUES ('p1','c','bard','{}',1,1),('p2','c','blank','{}',1,1);`);
    const read = (id: string) => toCampaignCharacterDto(rowToCampaignCharacter(
      db.prepare(`SELECT ${CAMPAIGN_CHARACTER_COLS} FROM player_rows WHERE id=?`).get(id) as Record<string, unknown>,
    )).sheet.savingThrowProficiencies;
    assert.deepEqual(read("p1"), ["Constitution", "dex", "cha"]);
    assert.deepEqual(read("p2") ?? [], []);
  } finally { db.close(); }
});
