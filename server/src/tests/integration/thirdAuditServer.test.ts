/**
 * Server rules that were found missing in the December 2026 audits, each through its real route:
 * who may change a Binder NPC, hit points while transformed, hit points above the maximum, notes
 * that mention deleted records, and what an adventure may bring into the Compendium.
 */
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import express from "express";
import multer from "multer";
import { openDb } from "../../lib/db.js";
import { zodErrorMiddleware } from "../../lib/validate.js";
import { registerAdventureRoutes } from "../../routes/adventures.js";
import { registerAdminRoutes } from "../../routes/adminRoutes.js";
import { registerBinderMortalRoutes } from "../../routes/binders/mortals.js";
import { registerBinderReferenceRoutes } from "../../routes/binders/references.js";
import { registerCampaignRoutes } from "../../routes/campaigns/core.js";
import { registerCharacterRoutes } from "../../routes/characters/core.js";
import { registerCombatRoutes } from "../../routes/combat/core.js";
import { registerEncounterRoutes } from "../../routes/encounters.js";
import { registerInpcRoutes } from "../../routes/inpcs.js";
import { registerPlayerRoutes } from "../../routes/players.js";
import type { ServerContext } from "../../server/context.js";

type Call = (as: string, method: string, path: string, body?: unknown) => Promise<{ status: number; body: any }>;

/** "owner" owns the Binder and the campaign; "guest" only runs a second campaign attached to it. */
async function withServer(run: (call: Call, db: ServerContext["db"], events: Array<{ type: string; payload: any }>) => Promise<void>) {
  const db = openDb(":memory:");
  const sql = (text: string) => db.prepare(text).run();
  for (const [id, admin] of [["owner", 0], ["guest", 0], ["admin", 1]] as const) {
    sql(`INSERT INTO users (id,username,passhash,name,is_admin,created_at,updated_at) VALUES ('${id}','${id}','h','${id}',${admin},1,1)`);
  }
  sql("INSERT INTO binders (id,owner_user_id,name,name_key,created_at,updated_at) VALUES ('b','owner','World','world',1,1)");
  sql("INSERT INTO binder_records (id,binder_id,record_type,name,name_key,visibility,created_at,updated_at) VALUES ('noble','b','mortal','Noble','noble','dm',1,1)");
  sql("INSERT INTO mortals (id,gender,mortal_type,created_at,updated_at) VALUES ('noble','male','npc',1,1)");
  sql("INSERT INTO compendium_monsters (id,ruleset,name,name_key,data_json) VALUES ('m_noble','5.5e','Noble','noble','{}')");
  sql("INSERT INTO binder_npcs (mortal_id,monster_id,hp_max,hp_current,ac,created_at,updated_at) VALUES ('noble','m_noble',20,20,15,1,1)");
  for (const [camp, dm] of [["c1", "owner"], ["c2", "guest"]]) {
    sql(`INSERT INTO campaigns (id,name,binder_id,created_at,updated_at) VALUES ('${camp}','${camp}','b',1,1)`);
    sql(`INSERT INTO campaign_membership (id,campaign_id,user_id,role,created_at,updated_at) VALUES ('m-${camp}','${camp}','${dm}','dm',1,1)`);
    sql(`INSERT INTO adventures (id,campaign_id,name,created_at,updated_at) VALUES ('a-${camp}','${camp}','A',1,1)`);
    sql(`INSERT INTO encounters (id,campaign_id,adventure_id,name,created_at,updated_at) VALUES ('e-${camp}','${camp}','a-${camp}','E',1,1)`);
    sql(`INSERT INTO inpcs (id,campaign_id,monster_id,binder_mortal_id,name,friendly,hp_max,hp_current,ac,created_at,updated_at) VALUES ('n-${camp}','${camp}','m_noble','noble','Noble',1,20,20,15,1,1)`);
    sql(`INSERT INTO combatants (id,encounter_id,base_type,base_id,snapshot_json,live_json,created_at,updated_at) VALUES ('f-${camp}','e-${camp}','inpc','n-${camp}','{"name":"Noble","label":"Noble","friendly":true,"color":"lightgreen","hpMax":20,"ac":15}','{"hpCurrent":20}',1,1)`);
    // One character, playing in both campaigns.
    if (camp === "c1") sql("INSERT INTO user_characters (id,user_id,name,level,hp_max,hp_current,ac,speed,character_data_json,created_at,updated_at) VALUES ('hero','owner','Hero',5,30,30,14,30,'{\"concentrationSpell\":\"Bless\"}',1,1)");
    sql(`INSERT INTO players (id,campaign_id,user_id,character_id,player_name,character_name,class_name,species,level,hp_max,hp_current,ac,speed,live_json,created_at,updated_at) VALUES ('p-${camp}','${camp}','owner','hero','O','Hero','Wizard','Elf',5,30,30,14,30,'{}',1,1)`);
  }
  let seq = 100;
  const events: Array<{ type: string; payload: any }> = [];
  const upload = multer({ storage: multer.memoryStorage() });
  const ctx = {
    db, upload, imageUpload: upload, compendiumUpload: upload, dbImportUpload: upload, paths: { dataDir: "unused" },
    fs: { existsSync: () => false }, path: { join: (...parts: string[]) => parts.join("/") },
    broadcast: (type: string, payload: unknown) => events.push({ type, payload }),
    helpers: { now: () => ++seq, uid: () => `new-${++seq}`, normalizeKey: (s: string) => s.toLowerCase() },
  } as unknown as ServerContext;
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const userId = String(req.headers["x-test-actor"]);
    req.user = { userId, username: userId, name: userId, isAdmin: userId === "admin" } as never;
    next();
  });
  for (const register of [registerAdventureRoutes, registerAdminRoutes, registerBinderMortalRoutes, registerBinderReferenceRoutes, registerCampaignRoutes, registerCharacterRoutes, registerCombatRoutes, registerEncounterRoutes, registerInpcRoutes, registerPlayerRoutes]) register(app, ctx);
  app.use(zodErrorMiddleware);
  app.use(((error: { status?: number }, _req, res, _next) => { res.status(error.status ?? 500).json({ ok: false, message: String(error) }); }) as express.ErrorRequestHandler);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call: Call = async (as, method, path, body) => {
    const response = await fetch(base + path, { method, headers: { "x-test-actor": as, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  try { await run(call, db, events); } finally { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); db.close(); }
}

const live = (db: ServerContext["db"], id: string) => JSON.parse(db.prepare("SELECT live_json FROM combatants WHERE id=?").pluck().get(id) as string);
const snapshot = (db: ServerContext["db"], id: string) => JSON.parse(db.prepare("SELECT snapshot_json FROM combatants WHERE id=?").pluck().get(id) as string);
const npcHp = (db: ServerContext["db"]) => db.prepare("SELECT hp_current FROM binder_npcs WHERE mortal_id='noble'").pluck().get();
const heroHp = (db: ServerContext["db"]) => db.prepare("SELECT hp_current FROM user_characters WHERE id='hero'").pluck().get();

test("a DM who can only read the Binder cannot rewrite its NPC, but still runs it", () => withServer(async (call, db) => {
  const refused = await call("guest", "PUT", "/api/inpcs/n-c2", { expectedUpdatedAt: 1, name: "Renamed", hpMax: 99 });
  assert.equal(refused.status, 403);
  assert.equal(db.prepare("SELECT name FROM binder_records WHERE id='noble'").pluck().get(), "Noble");
  // Label, side and wounds belong to the campaign. The full form is sent, with the rest unchanged.
  const allowed = await call("guest", "PUT", "/api/inpcs/n-c2", { expectedUpdatedAt: 1, name: "Noble", hpMax: 20, ac: 15, friendly: false, label: "Traitor", hpCurrent: 11 });
  assert.equal(allowed.status, 200);
  assert.deepEqual([snapshot(db, "f-c2").friendly, snapshot(db, "f-c2").label, snapshot(db, "f-c2").color], [false, "Traitor", "red"]);
  assert.equal(snapshot(db, "f-c1").friendly, true, "the other campaign keeps its own side");
  assert.equal((await call("owner", "PUT", "/api/inpcs/n-c1", { expectedUpdatedAt: allowed.body.updatedAt, name: "Duke" })).status, 200);
  assert.equal(db.prepare("SELECT name FROM binder_records WHERE id='noble'").pluck().get(), "Duke");
}));

test("a transformed NPC keeps its own hit points outside the fight", () => withServer(async (call, db) => {
  const path = "/api/encounters/e-c1/combatants/f-c1";
  await call("owner", "PUT", path, { hpCurrent: 14 });
  assert.equal(npcHp(db), 14);
  await call("owner", "PUT", path, {
    hpCurrent: 40, overrides: { tempHp: 0, acBonus: 0, hpMaxBonus: 20 },
    conditions: [{ key: "polymorphed", originalHpCurrent: 14, originalAcBonus: 0, originalHpMaxBonus: 0 }],
  });
  assert.equal(live(db, "f-c1").hpCurrent, 40);
  assert.equal(npcHp(db), 14, "the beast's hit points stay in the fight");
  assert.equal(live(db, "f-c2").hpCurrent, 14);
  // Damage is taken from the form, not from the NPC's own hit points.
  await call("owner", "PUT", path, { hpDelta: { kind: "damage", amount: 10 } });
  assert.equal(live(db, "f-c1").hpCurrent, 30);
  await call("owner", "PUT", path, { hpDelta: { kind: "damage", amount: 34 } });
  assert.equal(live(db, "f-c1").hpCurrent, 10, "four points carry over into the noble");
  assert.equal(npcHp(db), 10);
}));

test("losing a hit point bonus takes the hit points above the maximum along", () => withServer(async (call, db) => {
  const bonus = { tempHp: 0, acBonus: 0, hpMaxBonus: 10 };
  await call("owner", "PATCH", "/api/me/characters/hero/overrides", bonus);
  db.prepare("UPDATE user_characters SET hp_current=40 WHERE id='hero'").run();
  const cleared = await call("owner", "PATCH", "/api/me/characters/hero/overrides", { ...bonus, hpMaxBonus: 0 });
  assert.equal(cleared.body.hpCurrent, 30);
  assert.equal(heroHp(db), 30);

  await call("owner", "PUT", "/api/encounters/e-c1/combatants/f-c1", { hpCurrent: 30, overrides: bonus });
  assert.equal(live(db, "f-c1").hpCurrent, 30);
  await call("owner", "PUT", "/api/encounters/e-c1/combatants/f-c1", { overrides: { ...bonus, hpMaxBonus: 0 } });
  assert.equal(live(db, "f-c1").hpCurrent, 20);

  // A permanent loss of maximum hit points is still there after a night's sleep.
  await call("owner", "PATCH", "/api/me/characters/hero/overrides", { ...bonus, hpMaxBonus: -8, permanent: { hpMaxBonus: true } });
  await call("owner", "POST", "/api/campaigns/c1/fullRest");
  assert.equal(heroHp(db), 22);
}));

test("a rest is announced in every campaign the character plays in", () => withServer(async (call, _db, events) => {
  await call("owner", "POST", "/api/campaigns/c1/fullRest");
  assert.deepEqual(events.filter((event) => event.type === "players:delta").map((event) => event.payload.campaignId).sort(), ["c1", "c2"]);
}));

test("the roster changes only the bonuses it is sent, and 0 hit points end concentration", () => withServer(async (call, db, events) => {
  await call("owner", "PUT", "/api/players/p-c1", { overrides: { acBonus: 2 }, conditions: [{ key: "concentration" }] });
  await call("owner", "PUT", "/api/players/p-c1", { overrides: { tempHp: 5 } });
  const stored = () => JSON.parse(db.prepare("SELECT live_json FROM user_characters WHERE id='hero'").pluck().get() as string);
  assert.deepEqual([stored().overrides.acBonus, stored().overrides.tempHp], [2, 5]);
  events.length = 0;
  await call("owner", "PUT", "/api/players/p-c1", { hpCurrent: 0 });
  assert.equal(stored().conditions.some((condition: { key: string }) => condition.key === "concentration"), false);
  assert.equal(db.prepare("SELECT json_extract(character_data_json,'$.concentrationSpell') FROM user_characters WHERE id='hero'").pluck().get(), null);
  assert.deepEqual([...new Set(events.filter((event) => event.type === "players:delta").map((event) => event.payload.campaignId))].sort(), ["c1", "c2"]);
}));

test("a note that mentions a deleted record, or a broken link, can still be saved", () => withServer(async (call, db) => {
  const notes = "[Gone](/binder/b/mortals/deleted) [Odd](/binder/b/mortals/50%) [Noble](/binder/b/mortals/noble)";
  assert.equal((await call("owner", "PATCH", "/api/binders/b/mortals/noble", { notes })).status, 200);
  assert.deepEqual(db.prepare("SELECT target_record_id FROM binder_record_mentions WHERE source_record_id='noble'").pluck().all(), ["noble"]);
}));

test("an organization keeps its DM notes", () => withServer(async (call) => {
  const made = await call("owner", "POST", "/api/binders/b/reference/organizations", { name: "Cult", dmNotes: "Secretly good" });
  assert.equal(made.body.dmNotes, "Secretly good");
  const changed = await call("owner", "PATCH", `/api/binders/b/reference/organizations/${made.body.id}`, { dmNotes: "Truly evil" });
  assert.equal(changed.body.dmNotes, "Truly evil");
}));

test("a user who owns a Binder is not deleted with it", () => withServer(async (call, db) => {
  const refused = await call("admin", "DELETE", "/api/admin/users/owner");
  assert.equal(refused.status, 409);
  assert.match(refused.body.message, /World/);
  assert.equal((await call("admin", "DELETE", "/api/admin/users/guest")).status, 200);
  assert.equal(db.prepare("SELECT count(*) FROM users").pluck().get(), 2);
}));

test("a copied encounter keeps an important NPC's wounds, and only its own combatants can take a turn", () => withServer(async (call, db) => {
  await call("owner", "PUT", "/api/encounters/e-c1/combatants/f-c1", { hpCurrent: 6 });
  const copy = await call("owner", "POST", "/api/encounters/e-c1/duplicate");
  assert.equal(JSON.parse(db.prepare("SELECT live_json FROM combatants WHERE encounter_id=?").pluck().get(copy.body.id) as string).hpCurrent, 6);
  assert.equal((await call("owner", "PUT", "/api/encounters/e-c1", { combat: { activeCombatantId: "f-c2" } })).status, 400);
}));

const item = (id: string, name: string) => ({ id, ruleset: "5.5e", name, type: "Wondrous Item", magical: true, rarity: "rare", description: "A thing.", source: "Test" });
const adventure = (category: string, entries: unknown[]) => ({
  format: "beholden.adventure", version: 2,
  compendium: [{ format: "beholden.compendium", schema: "grand", category, entries }],
  adventure: { name: "Imported", encounters: [], notes: [], treasure: [] },
});

test("a DM's adventure adds what the Compendium lacks and never replaces what it has; an admin's may", () => withServer(async (call, db) => {
  const path = "/api/campaigns/c1/adventures/import";
  const names = () => db.prepare("SELECT name FROM compendium_items ORDER BY id").pluck().all();
  const first = await call("owner", "POST", path, adventure("items", [item("i_a", "Original")]));
  assert.equal(first.status, 200, JSON.stringify(first.body));
  const second = await call("owner", "POST", path, adventure("items", [item("i_a", "Changed"), item("i_b", "New")]));
  assert.equal(second.status, 200, JSON.stringify(second.body));
  assert.deepEqual(names(), ["Original", "New"]);
  const refused = await call("owner", "POST", path, adventure("feats", [{ id: "f_x", ruleset: "5.5e", name: "Cheat" }]));
  assert.equal(refused.status, 400);
  assert.equal(db.prepare("SELECT count(*) FROM compendium_feats WHERE id='f_x'").pluck().get(), 0);
  assert.equal((await call("admin", "POST", path, adventure("items", [item("i_a", "Changed")]))).status, 200);
  assert.deepEqual(names(), ["Changed", "New"]);
}));
