import assert from "node:assert/strict";
import { test } from "node:test";
import { openDb } from "../../lib/db.js";
import type { BroadcastFn } from "../../server/events.js";
import { announceMortalChange, mortalUses } from "./announceMortal.js";

test("a Mortal's change reaches every campaign, fight and player it appears in, even once deleted", () => {
  const db = openDb(":memory:");
  try {
    db.exec(`
      INSERT INTO users (id,username,passhash,name,is_admin,created_at,updated_at) VALUES ('owner','owner','x','Owner',0,1,1);
      INSERT INTO binders (id,owner_user_id,name,name_key,created_at,updated_at) VALUES ('binder','owner','World','world',1,1);
      INSERT INTO campaigns (id,name,binder_id,created_at,updated_at) VALUES ('camp','Camp','binder',1,1);
      INSERT INTO adventures (id,campaign_id,name,created_at,updated_at) VALUES ('adv','camp','Adv',1,1);
      INSERT INTO encounters (id,campaign_id,adventure_id,name,created_at,updated_at) VALUES ('fight','camp','adv','Fight',1,1);
      INSERT INTO binder_records (id,binder_id,record_type,name,name_key,visibility,created_at,updated_at) VALUES
        ('noble','binder','mortal','Noble','noble','dm',1,1), ('hero','binder','mortal','Hero','hero','dm',1,1);
      INSERT INTO mortals (id,mortal_type,created_at,updated_at) VALUES ('noble','npc',1,1), ('hero','player_character',1,1);
      INSERT INTO binder_npcs (mortal_id,hp_max,hp_current,ac,created_at,updated_at) VALUES ('noble',9,9,15,1,1);
      INSERT INTO inpcs (id,campaign_id,binder_mortal_id,name,friendly,hp_max,hp_current,ac,created_at,updated_at) VALUES ('inpc','camp','noble','Noble',1,9,9,15,1,1);
      INSERT INTO combatants (id,encounter_id,base_type,base_id,snapshot_json,live_json,created_at,updated_at) VALUES ('c','fight','inpc','inpc','{}','{}',1,1);
      INSERT INTO user_characters (id,user_id,name,hp_max,hp_current,created_at,updated_at) VALUES ('sheet','owner','Hero',10,10,1,1);
      INSERT INTO players (id,campaign_id,user_id,character_id,player_name,character_name,hp_max,hp_current,ac,live_json,created_at,updated_at) VALUES ('p','camp','owner','sheet','Owner','Hero',10,10,10,'{}',1,1);
      INSERT INTO binder_player_characters (mortal_id,player_id,character_id,created_at,updated_at) VALUES ('hero','p','sheet',1,1);
    `);
    const sent: Array<[string, any]> = [];
    const broadcast = ((type: string, payload: unknown) => { sent.push([type, payload]); }) as BroadcastFn;

    const noble = mortalUses(db, "noble");
    db.exec("DELETE FROM binder_records WHERE id = 'noble'");
    announceMortalChange(db, broadcast, noble);
    assert.deepEqual(sent, [
      ["inpcs:delta", { campaignId: "camp", action: "refresh" }],
      ["encounter:combatantsDelta", { encounterId: "fight", action: "refresh" }],
    ]);

    sent.length = 0;
    announceMortalChange(db, broadcast, mortalUses(db, "hero"));
    assert.deepEqual(sent, [["players:delta", { campaignId: "camp", action: "upsert", playerId: "p", characterId: "sheet" }]]);
  } finally { db.close(); }
});
