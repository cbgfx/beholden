/**
 * Character sheets: rests and live state, through the real routes.
 *
 * - The DM's Full Rest only reset HP, temporary bonuses and conditions on the campaign rows. Spell
 *   slots, class resources, hit dice, exhaustion, death saves, concentration and item charges on
 *   each sheet stayed spent. It is now the same long rest as the player's own button.
 * - A character in no campaign could not hold a condition or inspiration: both lived only on
 *   campaign rows, so the server answered OK and the change was gone on reload. The sheet now keeps
 *   its own copy, which a new campaign starts from and a character leaving its last one keeps.
 */
import assert from "node:assert/strict";
import { characterBuildFromView } from "@beholden/shared/domain/characterBuildView";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import express from "express";
import multer from "multer";
import { characterDataAfterLongRest, recoverItemCharges } from "@beholden/shared/domain/longRest";
import { openDb } from "../../lib/db.js";
import { mergeLiveJson, takeSheetColumnKeys } from "../../lib/sheetLiveColumns.js";
import { zodErrorMiddleware } from "../../lib/validate.js";
import type { ServerContext } from "../../server/context.js";
import { registerCampaignRoutes } from "../campaigns/core.js";
import { registerCharacterRoutes } from "./core.js";

type Call = (method: string, urlPath: string, body?: unknown, as?: "player" | "dm") => Promise<{ status: number; body: any }>;

async function withServer(run: (call: Call, db: ServerContext["db"], events: Array<{ type: string; payload: any }>) => Promise<void>) {
  const db = openDb(":memory:");
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "beholden-sheet-test-"));
  let seq = 0;
  const t0 = Date.now();
  db.prepare("INSERT INTO users (id, username, passhash, name, is_admin, created_at, updated_at) VALUES ('user-1', 'rin', 'x', 'Rin', 0, ?, ?)").run(t0, t0);
  db.prepare("INSERT INTO users (id, username, passhash, name, is_admin, created_at, updated_at) VALUES ('dm-1', 'dm', 'x', 'DM', 0, ?, ?)").run(t0, t0);
  db.prepare("INSERT INTO campaigns (id, name, created_at, updated_at) VALUES ('camp-1', 'Camp', ?, ?)").run(t0, t0);
  db.prepare("INSERT INTO campaign_membership (id, campaign_id, user_id, role, created_at, updated_at) VALUES ('m-1', 'camp-1', 'user-1', 'player', ?, ?)").run(t0, t0);
  db.prepare("INSERT INTO campaign_membership (id, campaign_id, user_id, role, created_at, updated_at) VALUES ('m-2', 'camp-1', 'dm-1', 'dm', ?, ?)").run(t0, t0);

  const events: Array<{ type: string; payload: any }> = [];
  const upload = multer({ storage: multer.memoryStorage() });
  const ctx = {
    db, fs, path, os,
    paths: { dataDir },
    broadcast: (type: string, payload: unknown) => { events.push({ type, payload }); },
    upload, imageUpload: upload, compendiumUpload: upload, dbImportUpload: upload,
    helpers: {
      now: () => Date.now() + (++seq),
      uid: () => `gen-${++seq}`,
      normalizeKey: (s: string) => s.toLowerCase().replace(/[^\w]+/g, "_"),
      parseLeadingInt: () => null,
      normalizeHp: (v: unknown) => v,
      ensureCombat: () => {},
      nextLabelNumber: () => 1,
      createPlayerCombatant: () => ({}),
      seedDefaultConditions: () => {},
    },
  } as unknown as ServerContext;

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = (req.headers["x-test-actor"] === "dm"
      ? { userId: "dm-1", username: "dm", name: "DM", isAdmin: false }
      : { userId: "user-1", username: "rin", name: "Rin", isAdmin: false }) as never;
    next();
  });
  registerCharacterRoutes(app, ctx);
  registerCampaignRoutes(app, ctx);
  app.use(zodErrorMiddleware);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as net.AddressInfo).port;

  const call: Call = (method, urlPath, body, as = "player") => new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const request = http.request({
      hostname: "127.0.0.1", port, path: urlPath, method,
      headers: { "x-test-actor": as, ...(payload ? { "content-type": "application/json", "content-length": String(payload.length) } : {}) },
    }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk) => chunks.push(chunk as Buffer));
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        let parsed: unknown = text;
        try { parsed = JSON.parse(text); } catch { /* keep the text */ }
        resolve({ status: res.statusCode ?? 0, body: parsed });
      });
    });
    request.on("error", reject);
    if (payload) request.write(payload);
    request.end();
  });

  try {
    await run(call, db, events);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

// Seeds a sheet as a migrated database holds it: live state and app-worked stats in their columns.
function seedCharacter(db: ServerContext["db"], characterData: Record<string, unknown>, sheet: { hpCurrent?: number; deathSaves?: [number, number] } = {}) {
  const t = Date.now();
  const full = { age: 30, gender: "female", ...characterData };
  const taken = takeSheetColumnKeys(full);
  db.prepare(`INSERT INTO user_characters
    (id, user_id, name, ruleset, hp_max, hp_current, death_saves_success, death_saves_fail, character_data_json, live_json, created_at, updated_at)
    VALUES ('char-ash', 'user-1', 'Ash', '5.5e', 20, ?, ?, ?, ?, ?, ?, ?)`)
    .run(sheet.hpCurrent ?? 20, sheet.deathSaves?.[0] ?? 0, sheet.deathSaves?.[1] ?? 0,
      JSON.stringify(taken ? taken.data : full), mergeLiveJson("{}", taken?.values.live), t, t);
}
const storedLive = (db: ServerContext["db"]) =>
  JSON.parse((db.prepare("SELECT live_json AS j FROM user_characters WHERE id = 'char-ash'").get() as { j: string }).j) as Record<string, any>;

const storedData = (db: ServerContext["db"]) =>
  JSON.parse((db.prepare("SELECT character_data_json AS j FROM user_characters WHERE id = 'char-ash'").get() as { j: string }).j) as Record<string, any>;

// MARK: - The long rest rules

test("the shared long rest restores what a night restores, and only that", () => {
  const rested: Record<string, any> = characterDataAfterLongRest({
    resources: [
      { key: "rage", name: "Rage", current: 0, max: 3, reset: "L" },
      { key: "ki", name: "Focus", current: 1, max: 5, reset: "SL" },
      { key: "wish", name: "Once ever", current: 0, max: 1, reset: "" },
    ],
    usedSpellSlots: { "1": 2, "3": 1 },
    hitDiceSpent: { "10": 3 },
    exhaustion: 2,
    concentrationSpell: "Bless",
    inventory: [
      { id: "wand", name: "Wand", uses: { max: 7, recover: "1d6+1" }, charges: 1, chargesMax: 7 },
      { id: "staff", name: "Staff", uses: 5, charges: 0 },
      { id: "orb", name: "Spent Orb", uses: { max: 3, recover: false }, charges: 0, chargesMax: 3 },
      { id: "rope", name: "Rope" },
    ],
    notes: "untouched",
  }, () => 4);

  assert.deepEqual(rested.resources.map((resource: { current: number }) => resource.current), [3, 5, 0]);
  assert.deepEqual(rested.usedSpellSlots, {});
  assert.equal("hitDiceSpent" in rested, false, "nothing spent: every hit die is back");
  assert.equal(rested.exhaustion, 1);
  assert.equal(rested.concentrationSpell, null);
  assert.deepEqual(rested.inventory.map((item: { charges?: number }) => item.charges), [5, 5, 0, undefined]);
  assert.equal(rested.notes, "untouched");
  // A recovery roll never goes past the maximum.
  assert.equal(recoverItemCharges({ uses: { max: 7, recover: "1d6+1" }, charges: 6, chargesMax: 7 }, () => 4).charges, 7);
});

// MARK: - Full Rest

test("the DM's Full Rest is a real long rest on each linked sheet", async () => {
  await withServer(async (call, db, events) => {
    seedCharacter(db, {
      resources: [{ key: "rage", name: "Rage", current: 0, max: 3, reset: "L" }],
      usedSpellSlots: { "1": 2 },
      hitDiceSpent: { "12": 4 },
      exhaustion: 2,
      concentrationSpell: "Bless",
      inventory: [{ id: "staff", name: "Staff", uses: 5, charges: 0 }],
      sheetOverrides: { tempHp: 6, acBonus: 2, hpMaxBonus: 4, permanent: { hpMaxBonus: true } },
    }, { hpCurrent: 3, deathSaves: [1, 2] });
    assert.equal((await call("POST", "/api/me/characters/char-ash/assign", { campaignIds: ["camp-1"] })).status, 200);
    const playerId = (db.prepare("SELECT id FROM players WHERE character_id = 'char-ash'").get() as { id: string }).id;

    const rest = await call("POST", "/api/campaigns/camp-1/fullRest", undefined, "dm");
    assert.equal(rest.status, 200, JSON.stringify(rest.body));

    const data = storedData(db);
    assert.equal(data.resources[0].current, 3, "rage back");
    assert.deepEqual(data.usedSpellSlots, {}, "slots back");
    assert.equal("hitDiceSpent" in data, false, "hit dice back");
    assert.equal(data.exhaustion, 1);
    assert.equal(data.concentrationSpell, null);
    assert.equal(data.inventory[0].charges, 5, "item charges back");
    const { inspiration: _inspiration, ...restedBonuses } = storedLive(db).overrides;
    assert.deepEqual(restedBonuses, { tempHp: 0, acBonus: 0, hpMaxBonus: 4, abilityScores: {}, permanent: { hpMaxBonus: true } },
      "temp HP and the one-night bonus gone, the permanent one kept");

    const sheet = db.prepare("SELECT hp_current AS hp, death_saves_success AS s, death_saves_fail AS f FROM user_characters WHERE id = 'char-ash'").get() as { hp: number; s: number; f: number };
    assert.deepEqual(sheet, { hp: 24, s: 0, f: 0 }, "full HP, counting the permanent bonus; death saves cleared");

    const sheetView = (await call("GET", "/api/me/characters/char-ash")).body;
    assert.equal(sheetView.live.hpCurrent, 24);
    assert.equal("hpCurrent" in sheetView.sheet, false, "current HP has one wire owner under live");
    assert.ok(events.some((event) => event.type === "players:delta" && event.payload.campaignId === "camp-1"), "open sheets reload");
    assert.ok(playerId);
  });
});

test("the DM's Full Rest restores Heroic Inspiration from a structured species trait", async () => {
  await withServer(async (call, db) => {
    db.prepare(`INSERT INTO compendium_races
      (id, ruleset, name, name_key, size, speed, data_json)
      VALUES (?, '5.5e', 'Human', 'human', 'Medium', 30, ?)`)
      .run("human", JSON.stringify({
        id: "human",
        name: "Human",
        traits: [{
          id: "resourceful",
          name: "Resourceful",
          text: "You regain Heroic Inspiration when you finish a Long Rest.",
          effects: [{ type: "resource_grant", resourceKey: "heroic_inspiration" }],
        }],
      }));
    seedCharacter(db, { characterBuild: characterBuildFromView({ raceId: "human" }, { classes: [] }) });
    assert.equal((await call("POST", "/api/me/characters/char-ash/assign", { campaignIds: ["camp-1"] })).status, 200);

    const rest = await call("POST", "/api/campaigns/camp-1/fullRest", undefined, "dm");
    assert.equal(rest.status, 200, JSON.stringify(rest.body));
    assert.equal(storedLive(db).overrides.inspiration, true);
  });
});

test("only the campaign's DM may call a Full Rest, rename or archive it", async () => {
  await withServer(async (call) => {
    assert.equal((await call("POST", "/api/campaigns/camp-1/fullRest", undefined, "player")).status, 403);
    assert.equal((await call("PUT", "/api/campaigns/camp-1", { name: "Mine now", isActive: false }, "player")).status, 403);
    assert.equal((await call("PUT", "/api/campaigns/camp-1", { name: "x".repeat(129) }, "dm")).status, 400, "an oversized name is refused");
    const renamed = await call("PUT", "/api/campaigns/camp-1", { name: "The Long Night" }, "dm");
    assert.equal(renamed.status, 200);
    assert.equal(renamed.body.name, "The Long Night");
  });
});

test("Full Rest never overwrites a sheet whose data cannot be read", async () => {
  await withServer(async (call, db) => {
    seedCharacter(db, {});
    assert.equal((await call("POST", "/api/me/characters/char-ash/assign", { campaignIds: ["camp-1"] })).status, 200);
    db.prepare("UPDATE user_characters SET character_data_json = '{not json' WHERE id = 'char-ash'").run();
    assert.equal((await call("POST", "/api/campaigns/camp-1/fullRest", undefined, "dm")).status, 200);
    assert.equal((db.prepare("SELECT character_data_json AS j FROM user_characters WHERE id = 'char-ash'").get() as { j: string }).j, "{not json");
  });
});

// MARK: - Prepared spells

test("old-format build edits require rebuilding and leave prepared spells untouched", async () => {
  await withServer(async (call, db) => {
    seedCharacter(db, { proficiencies: { spells: [{ name: "Bless", source: "Cleric", classEntryId: "cleric" }] } });
    const before = storedData(db);
    const spellStateRev = (await call("GET", "/api/me/characters/char-ash")).body.spellStateRev;
    const response = await call("PUT", "/api/me/characters/char-ash", {
      expectedSpellStateRev: spellStateRev, characterData: { preparedSpells: ["bless"], classSpellSelections: { cleric: { preparedSpells: ["bless"] } } },
    });
    assert.equal(response.status, 409); assert.equal(response.body.code, "character-rebuild-required");
    assert.deepEqual(storedData(db), before);
  });
});

test("an older tab still sending hit dice left has them stored as spent", async () => {
  await withServer(async (call, db) => {
    seedCharacter(db, { hd: 10, classes: [{ id: "f", classId: "c_fighter", className: "Fighter", level: 5 }] });
    const saved = await call("PUT", "/api/me/characters/char-ash", { characterData: { hitDiceCurrent: 3, hitDiceCurrentBySize: { "10": 3 } } });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const data = storedData(db);
    assert.deepEqual(data.hitDiceSpent, { "10": 2 });
    assert.equal("hitDiceCurrent" in data || "hitDiceCurrentBySize" in data, false);
  });
});

test("a save or creation still sending live state or worked-out stats in the data puts them in their columns", async () => {
  await withServer(async (call, db) => {
    seedCharacter(db, {});
    const saved = await call("PUT", "/api/me/characters/char-ash", {
      syncedSpeed: 35,
      characterData: { sheetOverrides: { tempHp: 2, acBonus: 0, hpMaxBonus: 0 }, derivedHpMax: 31 },
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const row = db.prepare("SELECT character_data_json AS data, live_json AS live, derived_hp_max AS hp, derived_speed AS speed FROM user_characters WHERE id = 'char-ash'").get() as
      { data: string; live: string; hp: number; speed: number };
    const data = JSON.parse(row.data);
    for (const key of ["sheetOverrides", "derivedHpMax", "derivedSpeed", "derivedAc"]) assert.equal(key in data, false, `${key} is not kept in the data`);
    assert.equal(JSON.parse(row.live).overrides.tempHp, 2);
    assert.deepEqual([row.hp, row.speed], [31, 35]);
  });
});

test("a character carries its worked-out maximum to whoever reads it", async () => {
  // The home list shows the maximum with feats and items in it. It used to read the copy in the
  // character's data; once that copy was removed the list fell back to the base maximum, because
  // the character the server sent did not carry the column.
  await withServer(async (call, db) => {
    seedCharacter(db, {});
    const saved = await call("PUT", "/api/me/characters/char-ash", { syncedHpMax: 31, syncedSpeed: 35 });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const one = await call("GET", "/api/me/characters/char-ash");
    assert.equal(one.body.sheet.derivedHpMax, 31);
    assert.equal(one.body.sheet.derivedSpeed, 35);
    const list = await call("GET", "/api/me/characters");
    assert.equal(list.body[0].sheet.derivedHpMax, 31);
  });
});

// MARK: - Older sheets still save

test("a sheet whose stored gender was capitalised still saves", async () => {
  // The identity check ran on the stored data, so an older character with "Male" rather than
  // "male" had every save refused - HP, inventory, notes and all - with no way to correct it.
  await withServer(async (call, db) => {
    seedCharacter(db, { gender: "Male", age: "24" });
    const saved = await call("PUT", "/api/me/characters/char-ash", { hpCurrent: 7 });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal((db.prepare("SELECT hp_current AS hp FROM user_characters WHERE id = 'char-ash'").get() as { hp: number }).hp, 7);
  });
});

test("a sheet with no identity at all is still refused", async () => {
  await withServer(async (call, db) => {
    seedCharacter(db, { gender: null, age: null });
    const saved = await call("PUT", "/api/me/characters/char-ash", { hpCurrent: 7 });
    assert.equal(saved.status, 400);
  });
});

// MARK: - A character in no campaign

test("a character in no campaign keeps its conditions and inspiration", async () => {
  await withServer(async (call, db) => {
    seedCharacter(db, {});

    const set = await call("PATCH", "/api/me/characters/char-ash/conditions", { conditions: [{ key: "poisoned" }], previousConditions: [] });
    assert.equal(set.status, 200, JSON.stringify(set.body));
    assert.equal((await call("PATCH", "/api/me/characters/char-ash/inspiration", { inspiration: true })).status, 200);

    const reloaded = (await call("GET", "/api/me/characters/char-ash")).body;
    assert.deepEqual(reloaded.live.conditions.map((condition: { key: string }) => condition.key), ["poisoned"]);
    assert.equal(reloaded.live.overrides?.inspiration, true);

    // A stale second tab is refused, as it is in a campaign.
    const stale = await call("PATCH", "/api/me/characters/char-ash/conditions", { conditions: [], previousConditions: [] });
    assert.equal(stale.status, 409);
  });
});

test("dropping to zero HP ends rage and every tracked form of concentration", async () => {
  await withServer(async (call, db) => {
    seedCharacter(db, { concentrationSpell: "Bless" });
    const set = await call("PATCH", "/api/me/characters/char-ash/conditions", {
      conditions: [{ key: "rage" }, { key: "concentration" }, { key: "poisoned" }],
      previousConditions: [],
    });
    assert.equal(set.status, 200, JSON.stringify(set.body));

    const dropped = await call("PUT", "/api/me/characters/char-ash", { hpCurrent: 0 });
    assert.equal(dropped.status, 200, JSON.stringify(dropped.body));
    assert.deepEqual(storedLive(db).conditions.map((condition: { key: string }) => condition.key), ["poisoned"]);
    assert.equal(storedData(db).concentrationSpell, null);
  });
});

test("one home: the sheet's live state is what every campaign shows, and leaving a campaign loses nothing", async () => {
  await withServer(async (call, db) => {
    seedCharacter(db, {});
    await call("PATCH", "/api/me/characters/char-ash/conditions", { conditions: [{ key: "poisoned" }], previousConditions: [] });
    await call("PATCH", "/api/me/characters/char-ash/inspiration", { inspiration: true });

    assert.equal((await call("POST", "/api/me/characters/char-ash/assign", { campaignIds: ["camp-1"] })).status, 200);
    const playerId = (db.prepare("SELECT id FROM players WHERE character_id = 'char-ash'").get() as { id: string }).id;
    // The campaign reads the character's own state; nothing was copied onto its row.
    const player = db.prepare("SELECT live_json AS j, hp_current AS hp FROM player_rows WHERE id = ?").get(playerId) as { j: string; hp: number };
    const live = JSON.parse(player.j);
    assert.deepEqual(live.conditions.map((condition: { key: string }) => condition.key), ["poisoned"]);
    assert.equal(live.overrides.inspiration, true);

    // The player's own change is seen by the campaign at once, without any copying.
    await call("PATCH", "/api/me/characters/char-ash/conditions", { conditions: [{ key: "prone" }], previousConditions: [{ key: "poisoned" }] });
    const after = JSON.parse((db.prepare("SELECT live_json AS j FROM player_rows WHERE id = ?").get(playerId) as { j: string }).j);
    assert.deepEqual(after.conditions.map((condition: { key: string }) => condition.key), ["prone"]);

    // Leaving the campaign changes nothing about the character.
    assert.equal((await call("POST", "/api/me/characters/char-ash/unassign", { campaignId: "camp-1" })).status, 200);
    const sheet = (await call("GET", "/api/me/characters/char-ash")).body;
    assert.deepEqual(sheet.live.conditions.map((condition: { key: string }) => condition.key), ["prone"]);
    assert.equal(sheet.live.overrides?.inspiration, true);
  });
});

for (const data of ["null", "{not json"]) test(`Full Rest clears failed death saves even with ${data} character data`, async () => {
  await withServer(async (call, db) => {
    seedCharacter(db, {}, {hpCurrent:0,deathSaves:[0,2]});
    assert.equal((await call("POST","/api/me/characters/char-ash/assign",{campaignIds:["camp-1"]})).status,200);
    db.prepare("UPDATE user_characters SET character_data_json=? WHERE id='char-ash'").run(data);
    assert.equal((await call("POST","/api/campaigns/camp-1/fullRest",undefined,"dm")).status,200);
    const state = db.prepare("SELECT hp_current AS hp,death_saves_success AS success,death_saves_fail AS fail,is_dead AS dead,character_data_json AS data FROM user_characters WHERE id='char-ash'").get() as {hp:number;success:number;fail:number;dead:number;data:string};
    assert.equal(state.hp,20); assert.equal(state.success,0); assert.equal(state.fail,0); assert.equal(state.dead,0);
    if(data !== "null") assert.equal(state.data,data);
  });
});

for (const ruleset of ['5e','5.5e']) test(`death-save PATCH persists distinct success/failure values and linked reads (${ruleset})`, async () => {
  await withServer(async (call,db) => {
    seedCharacter(db,{}, {hpCurrent:0});
    db.prepare("UPDATE user_characters SET ruleset=? WHERE id='char-ash'").run(ruleset);
    assert.equal((await call('POST','/api/me/characters/char-ash/assign',{campaignIds:['camp-1']})).status,200);
    const changed=await call('PATCH','/api/me/characters/char-ash/deathSaves',{success:2,fail:1});
    assert.equal(changed.status,200,JSON.stringify(changed.body));
    assert.deepEqual(changed.body.deathSaves,{success:2,fail:1});
    const sheet=await call('GET','/api/me/characters/char-ash');
    assert.equal(sheet.status,200);assert.deepEqual(sheet.body.live.deathSaves,{success:2,fail:1});
    assert.deepEqual(db.prepare("SELECT death_saves_success AS success,death_saves_fail AS fail FROM user_characters WHERE id='char-ash'").get(),{success:2,fail:1});
    assert.deepEqual(db.prepare("SELECT death_saves_success AS success,death_saves_fail AS fail FROM player_rows WHERE character_id='char-ash'").get(),{success:2,fail:1});
    const replaced=await call('PATCH','/api/me/characters/char-ash/deathSaves',{success:1,fail:2});
    assert.equal(replaced.status,200);assert.deepEqual(replaced.body.deathSaves,{success:1,fail:2});
    assert.deepEqual((await call('GET','/api/me/characters/char-ash')).body.live.deathSaves,{success:1,fail:2});
  });
});
test('death-save PATCH refuses a different account without changing the sheet', async () => {
  await withServer(async(call,db)=>{
    seedCharacter(db,{}, {hpCurrent:0,deathSaves:[1,2]});
    const refused=await call('PATCH','/api/me/characters/char-ash/deathSaves',{success:2,fail:1},'dm');
    assert.equal(refused.status,404);
    assert.deepEqual(db.prepare("SELECT death_saves_success AS success,death_saves_fail AS fail FROM user_characters WHERE id='char-ash'").get(),{success:1,fail:2});
  });
});
test('death-save PATCH clamps counters independently and persists the normalized response',async()=>{
  await withServer(async(call,db)=>{
    seedCharacter(db,{}, {hpCurrent:0});
    for(const [input,expected] of [[{success:99.8,fail:-2},{success:3,fail:0}],[{success:-7,fail:3.9},{success:0,fail:3}]] as const){
      const saved=await call('PATCH','/api/me/characters/char-ash/deathSaves',input);
      assert.equal(saved.status,200);assert.deepEqual(saved.body.deathSaves,expected);
      assert.deepEqual((await call('GET','/api/me/characters/char-ash')).body.live.deathSaves,expected);
      assert.deepEqual(db.prepare("SELECT death_saves_success AS success,death_saves_fail AS fail FROM user_characters WHERE id='char-ash'").get(),expected);
    }
  });
});

test("a long rest commits live changes with HP recovery and refuses stale conditions before saving", async () => {
  await withServer(async (call, db) => {
    seedCharacter(db, {});
    const path = "/api/me/characters/char-ash";
    db.prepare("UPDATE user_characters SET hp_current = 0, death_saves_fail = 2, live_json = ? WHERE id = 'char-ash'")
      .run(JSON.stringify({ conditions: [{ key: "unconscious" }], overrides: { tempHp: 7 } }));
    const expectedCharacterRevision = (await call("GET", path)).body.updatedAt;
    const liveState = { previousConditions: [] as { key: string }[], conditions: [], overrides: { tempHp: 0, acBonus: 0, hpMaxBonus: 0 }, resetDeathSaves: true };
    const stale = await call("PUT", path, { hpCurrent: 12, liveState, expectedCharacterRevision });
    assert.equal(stale.status, 409);
    assert.equal(db.prepare("SELECT hp_current FROM user_characters WHERE id = 'char-ash'").pluck().get(), 0);
    liveState.previousConditions.push({ key: "unconscious" });
    const rested = await call("PUT", path, { hpCurrent: 12, liveState, expectedCharacterRevision });
    assert.equal(rested.status, 200);
    assert.equal(rested.body.live.hpCurrent, 12);
    assert.deepEqual(rested.body.live.conditions, []);
    assert.equal(rested.body.live.overrides?.tempHp ?? 0, 0);
    assert.deepEqual(rested.body.live.deathSaves, { success: 0, fail: 0 });
  });
});

test("a stale form change cannot replace newer temporary HP", async () => {
  await withServer(async (call, db) => {
    seedCharacter(db, {});
    const path = "/api/me/characters/char-ash";
    const snapshot = (await call("GET", path)).body;
    assert.equal((await call("PATCH", path + "/overrides", { tempHp: 9, acBonus: 0, hpMaxBonus: 0 })).status, 200);
    const liveState = {
      previousConditions: snapshot.live.conditions,
      conditions: [{ key: "polymorphed", originalHpCurrent: 20 }],
      overrides: { tempHp: 0, acBonus: 2, hpMaxBonus: -13 },
    };
    const result = await call("PUT", path, { hpCurrent: 7, liveState, expectedCharacterRevision: snapshot.updatedAt });
    assert.equal(result.status, 409);
    assert.equal(result.body.code, "stale-character");
    assert.equal((await call("GET", path)).body.live.overrides.tempHp, 9);
  });
});

test("self-cast conditions commit with their spell slots or item charges", async () => {
  await withServer(async (call, db) => {
    const wand = { id: "wand", name: "Wand", quantity: 1, charges: 3, chargesMax: 3 };
    seedCharacter(db, { inventory: [wand] });
    const path = "/api/me/characters/char-ash";
    const snapshot = (await call("GET", path)).body;
    assert.equal((await call("PATCH", path + "/conditions", { conditions: [{ key: "prone" }] })).status, 200);
    const edit = { previousConditions: [], conditions: [{ key: "mage_armor" }] };
    const slots = { usedSpellSlots: { "1": 1 } };
    const inventory = [{ ...wand, charges: 2 }];
    for (const payload of [
      { characterData: slots, expectedSpellStateRev: snapshot.spellStateRev },
      { characterData: { inventory }, expectedInventoryRev: snapshot.inventoryRev },
    ]) {
      assert.equal((await call("PUT", path, { ...payload, liveState: edit })).status, 409);
    }
    const unspent = (await call("GET", path)).body;
    assert.equal(unspent.characterData.usedSpellSlots?.["1"] ?? 0, 0);
    assert.equal(unspent.characterData.inventory[0].charges, 3);

    const cast = await call("PUT", path, {
      expectedSpellStateRev: snapshot.spellStateRev,
      characterData: slots,
      liveState: { previousConditions: [{ key: "prone" }], conditions: [{ key: "prone" }, { key: "mage_armor" }] },
    });
    assert.equal(cast.status, 200, JSON.stringify(cast.body));
    assert.equal(cast.body.characterData.usedSpellSlots["1"], 1);
    assert.equal(cast.body.live.conditions[1].key, "mage_armor");
    const castFromItem = await call("PUT", path, {
      expectedInventoryRev: snapshot.inventoryRev,
      characterData: { inventory },
      liveState: {
        previousConditions: cast.body.live.conditions,
        conditions: [...cast.body.live.conditions, { key: "invisible" }],
      },
    });
    assert.equal(castFromItem.status, 200, JSON.stringify(castFromItem.body));
    assert.equal(castFromItem.body.characterData.inventory[0].charges, 2);
    assert.equal(castFromItem.body.live.conditions[2].key, "invisible");
  });
});

// MARK: - Taking damage and healing

const HP = "/api/me/characters/char-ash/hp";
const setLive = (db: ServerContext["db"], hp: number, live: Record<string, unknown>) =>
  db.prepare("UPDATE user_characters SET hp_current = ?, live_json = ? WHERE id = 'char-ash'").run(hp, JSON.stringify(live));
const noBonuses = { tempHp: 0, acBonus: 0, hpMaxBonus: 0 };

test("damage is taken from the HP the server has, temporary HP first, in one write", async () => {
  await withServer(async (call, db) => {
    seedCharacter(db, {});
    // The DM changed the HP to 12 and gave 5 temporary HP; the player's screen has not heard yet.
    setLive(db, 12, { overrides: { ...noBonuses, tempHp: 5, inspiration: true }, conditions: [{ key: "concentration" }] });
    const hit = await call("PATCH", HP, { kind: "damage", amount: 8 });
    assert.equal(hit.status, 200, JSON.stringify(hit.body));
    assert.equal(hit.body.hpCurrent, 9);
    assert.equal(hit.body.overrides.tempHp, 0);
    assert.equal(hit.body.overrides.inspiration, true, "inspiration is not a casualty");
    assert.equal(hit.body.concentrationDc, 10);
    assert.equal(storedLive(db).overrides.tempHp, 0);
  });
});

test("healing stops at the worked-out maximum plus any bonus, not at the sheet's base one", async () => {
  await withServer(async (call, db) => {
    seedCharacter(db, {}, { hpCurrent: 0, deathSaves: [1, 2] });
    db.exec("UPDATE user_characters SET derived_hp_max = 26");
    setLive(db, 0, { overrides: { ...noBonuses, hpMaxBonus: 4 }, conditions: [{ key: "unconscious" }] });
    const healed = await call("PATCH", HP, { kind: "heal", amount: 99 });
    assert.equal(healed.body.hpCurrent, 30);
    assert.deepEqual(healed.body.deathSaves, { success: 0, fail: 0 });
    assert.deepEqual(healed.body.conditions, []);
  });
});

test("damage past a form's HP breaks it: temporary HP is spent, the rest carries over, concentration goes on", async () => {
  await withServer(async (call, db) => {
    seedCharacter(db, {});
    setLive(db, 6, {
      overrides: { tempHp: 5, acBonus: -3, hpMaxBonus: -9 },
      conditions: [{ key: "concentration", concentrationId: "c1" }, { key: "polymorphed", originalHpCurrent: 18, originalAcBonus: 1, originalHpMaxBonus: 2 }],
    });
    const hit = await call("PATCH", HP, { kind: "damage", amount: 24 });
    // 5 temporary, 6 from the form, 13 carried over to the 18 HP from before the transformation.
    assert.equal(hit.body.hpCurrent, 5);
    assert.deepEqual([hit.body.overrides.tempHp, hit.body.overrides.acBonus, hit.body.overrides.hpMaxBonus], [0, 1, 2]);
    assert.deepEqual(hit.body.conditions.map((condition: { key: string }) => condition.key), ["concentration"]);
    assert.equal(hit.body.concentrationDc, 12);
  });
});

test("dropping to 0 ends concentration without asking for a save", async () => {
  await withServer(async (call, db) => {
    seedCharacter(db, { concentrationSpell: "Bless" });
    setLive(db, 3, { overrides: noBonuses, conditions: [{ key: "concentration" }] });
    const hit = await call("PATCH", HP, { kind: "damage", amount: 40 });
    assert.equal(hit.body.hpCurrent, 0);
    assert.equal(hit.body.concentrationDc, null);
    assert.equal(storedData(db).concentrationSpell, null);
    db.exec("UPDATE user_characters SET is_dead = 1");
    assert.equal((await call("PATCH", HP, { kind: "heal", amount: 5 })).status, 409);
  });
});

// MARK: - Rolled item charges

test("creating or saving a sheet rolls missing item charges once and keeps a number it is sent", async () => {
  await withServer(async (call, db) => {
    db.prepare("INSERT INTO compendium_items (id, ruleset, name, data_json) VALUES ('i_stealer', '5.5e', 'Stealer', ?)")
      .run(JSON.stringify({ uses: { max: "1d8+1", recover: false } }));
    const created = await call("POST", "/api/me/characters", {
      name: "Bo", ruleset: "5.5e",
      characterData: { age: 30, gender: "female", inventory: [{ id: "a", name: "Stealer", itemId: "i_stealer", quantity: 1 }] },
    });
    assert.equal(created.status, 200, JSON.stringify(created.body));
    const start = JSON.parse(db.prepare("SELECT character_data_json FROM user_characters WHERE name = 'Bo'").pluck().get() as string);
    assert.ok(start.inventory[0].chargesMax >= 2);

    seedCharacter(db, { inventory: [] });
    const before = await call("GET", "/api/me/characters/char-ash");
    const saved = await call("PUT", "/api/me/characters/char-ash", {
      expectedInventoryRev: before.body.inventoryRev,
      characterData: { inventory: [
        { id: "a", name: "Stealer", itemId: "i_stealer", quantity: 1 },
        { id: "b", name: "Stealer", itemId: "i_stealer", quantity: 1, chargesMax: 5, charges: 1 },
      ] },
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const [rolled, sent] = storedData(db).inventory;
    assert.ok(rolled.chargesMax >= 2 && rolled.charges === rolled.chargesMax);
    assert.deepEqual([sent.chargesMax, sent.charges], [5, 1]);
    const after = await call("GET", "/api/me/characters/char-ash");
    assert.equal(saved.body.inventoryRev, after.body.inventoryRev, "the next save must not look stale");
  });
});

// MARK: - All or nothing

test("joining two campaigns or saving a sheet is undone completely when part of it fails", async () => {
  await withServer(async (call, db, events) => {
    seedCharacter(db, {});
    const t = Date.now();
    db.prepare("INSERT INTO campaigns (id, name, created_at, updated_at) VALUES ('camp-2', 'Second', ?, ?)").run(t, t);
    db.prepare("INSERT INTO campaign_membership (id, campaign_id, user_id, role, created_at, updated_at) VALUES ('m-3', 'camp-2', 'user-1', 'player', ?, ?)").run(t, t);
    db.prepare("INSERT INTO binders (id, owner_user_id, name, name_key, created_at, updated_at) VALUES ('binder-1', 'dm-1', 'World', 'world', ?, ?)").run(t, t);
    db.prepare("UPDATE campaigns SET binder_id = 'binder-1' WHERE id = 'camp-1'").run();
    const players = () => db.prepare("SELECT COUNT(*) FROM player_rows WHERE character_id = 'char-ash'").pluck().get();

    db.exec("CREATE TRIGGER fail_second BEFORE INSERT ON players WHEN NEW.campaign_id = 'camp-2' BEGIN SELECT RAISE(ABORT, 'disk full'); END");
    assert.equal((await call("POST", "/api/me/characters/char-ash/assign", { campaignIds: ["camp-1", "camp-2"] })).status, 500);
    assert.equal(players(), 0, "not left in only the first campaign");
    assert.deepEqual(events, []);
    db.exec("DROP TRIGGER fail_second");

    assert.equal((await call("POST", "/api/me/characters/char-ash/assign", { campaignIds: ["camp-1", "camp-2"] })).status, 200);
    assert.equal(players(), 2);

    // A renamed character also renames its Binder entry. If that fails, the sheet keeps its old name.
    assert.ok(db.prepare("SELECT mortal_id FROM binder_player_characters WHERE character_id = 'char-ash'").pluck().get());
    events.length = 0;
    db.exec("CREATE TRIGGER fail_binder BEFORE UPDATE ON binder_records BEGIN SELECT RAISE(ABORT, 'disk full'); END");
    assert.equal((await call("PUT", "/api/me/characters/char-ash", { name: "Cinder" })).status, 500);
    assert.equal(db.prepare("SELECT name FROM user_characters WHERE id = 'char-ash'").pluck().get(), "Ash");
    assert.deepEqual(events, []);
  });
});
