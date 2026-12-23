import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import test from "node:test";
import Database from "better-sqlite3";
import express from "express";
import { SCHEMA_SQL } from "../lib/dbSchema.js";
import { zodErrorMiddleware } from "../lib/validate.js";
import type { ServerContext } from "../server/context.js";
import { registerAdventureRoutes } from "./adventures.js";

const DM = { userId: "dm", username: "dm", isAdmin: false };

function seedDb() {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  const t = Date.now();
  db.prepare("INSERT INTO users (id, username, passhash, name, created_at, updated_at) VALUES ('dm', 'dm', 'h', 'DM', ?, ?)").run(t, t);
  db.prepare("INSERT INTO campaigns (id, name, ruleset, created_at, updated_at) VALUES ('camp', 'Campaign', '5.5e', ?, ?)").run(t, t);
  db.prepare("INSERT INTO campaign_membership (id, campaign_id, user_id, role, created_at, updated_at) VALUES ('member', 'camp', 'dm', 'dm', ?, ?)").run(t, t);
  db.prepare("INSERT INTO adventures (id, campaign_id, name, status, sort, created_at, updated_at) VALUES ('adv', 'camp', 'Chapter', 'active', 1, ?, ?)").run(t, t);
  return db;
}

async function withServer(db: Database.Database, run: (call: (method: string, path: string, body?: unknown, actor?: "dm" | "player") => Promise<{ status: number; body: any }>) => Promise<void>) {
  let counter = 0;
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.user = req.header("x-test-actor") === "player" ? { userId: "player", username: "player", isAdmin: false } : DM; next(); });
  registerAdventureRoutes(app, {
    db,
    broadcast: () => {},
    helpers: { now: () => Date.now(), uid: () => `generated-${++counter}` },
  } as unknown as ServerContext);
  app.use(zodErrorMiddleware);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as net.AddressInfo).port;
  const call = (method: string, path: string, body?: unknown, actor: "dm" | "player" = "dm") => new Promise<{ status: number; body: any }>((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const request = http.request({ hostname: "127.0.0.1", port, method, path, headers: {
      "x-test-actor": actor,
      ...(payload ? { "content-type": "application/json", "content-length": String(payload.length) } : {}),
    } }, (response) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () => resolve({ status: response.statusCode ?? 0, body: JSON.parse(Buffer.concat(chunks).toString("utf8")) }));
    });
    request.on("error", reject);
    if (payload) request.write(payload);
    request.end();
  });
  try { await run(call); } finally { await new Promise<void>((resolve) => server.close(() => resolve())); }
}

test("an exported adventure is accepted by the import schema", async () => {
  const db = seedDb();
  await withServer(db, async (call) => {
    const exported = await call("GET", "/api/adventures/adv/export");
    assert.equal(exported.status, 200);
    assert.equal(exported.body.version, 2);
    const imported = await call("POST", "/api/campaigns/camp/adventures/import", exported.body);
    assert.equal(imported.status, 200);
    assert.equal(imported.body.name, "Chapter (Imported)");
    const importedAgain = await call("POST", "/api/campaigns/camp/adventures/import", exported.body);
    assert.equal(importedAgain.status, 200);
    assert.equal(importedAgain.body.name, "Chapter (Imported 2)");
  });
  db.close();
});

test("deleting an adventure cascades through all owned records", async () => {
  const db = seedDb();
  const t = Date.now();
  db.prepare("INSERT INTO encounters (id,campaign_id,adventure_id,name,status,sort,created_at,updated_at) VALUES ('enc','camp','adv','Fight','Open',1,?,?)").run(t, t);
  db.prepare("INSERT INTO notes (id,campaign_id,adventure_id,title,text,sort,created_at,updated_at) VALUES ('note','camp','adv','Note','Text',1,?,?)").run(t, t);
  db.prepare("INSERT INTO treasure (id,campaign_id,adventure_id,source,name,text,qty,sort,created_at,updated_at) VALUES ('loot','camp','adv','custom','Loot','',1,1,?,?)").run(t, t);
  await withServer(db, async (call) => assert.equal((await call("DELETE", "/api/adventures/adv")).status, 200));
  for (const table of ["adventures", "encounters", "notes", "treasure"]) {
    assert.equal(db.prepare(`SELECT COUNT(*) FROM ${table}`).pluck().get(), 0, table);
  }
  db.close();
});

test("encounter loot stays with its encounter through export and import", async () => {
  const db = seedDb();
  for (const [id, name, sort] of [["enc-a", "First", 1], ["enc-b", "Second", 2]] as const)
    db.prepare("INSERT INTO encounters (id,campaign_id,adventure_id,name,status,sort,created_at,updated_at) VALUES (?,'camp','adv',?,'Open',?,1,1)").run(id, name, sort);
  for (const [id, encounterId] of [["Gem", "enc-b"], ["Map", null]] as const)
    db.prepare("INSERT INTO treasure (id,campaign_id,adventure_id,encounter_id,source,name,text,qty,sort,created_at,updated_at) VALUES (?,'camp','adv',?,'custom',?,'',1,1,1,1)").run(id, encounterId, id);
  await withServer(db, async (call) => {
    const exported = (await call("GET", "/api/adventures/adv/export")).body;
    const imported = await call("POST", "/api/campaigns/camp/adventures/import", exported);
    assert.equal(imported.status, 200);
    const loot = db.prepare("SELECT t.name, e.name AS encounter FROM treasure t LEFT JOIN encounters e ON e.id = t.encounter_id WHERE t.adventure_id = ? ORDER BY t.name").all(imported.body.id) as Array<{ name: string; encounter: string | null }>;
    assert.deepEqual(loot.map((row) => [row.name, row.encounter]), [["Gem", "Second"], ["Map", null]]);

    // Files exported before loot named its encounter still import, as loot of the adventure.
    for (const entry of exported.adventure.treasure) delete entry.encounterIndex;
    assert.equal((await call("POST", "/api/campaigns/camp/adventures/import", exported)).status, 200);
    exported.adventure.treasure[0].encounterIndex = 9;
    assert.equal((await call("POST", "/api/campaigns/camp/adventures/import", exported)).status, 400);
  });
  db.close();
});

test("import leaves out players and NPCs this campaign does not have, and rejects unknown items", async () => {
  const db = seedDb();
  await withServer(db, async (call) => {
    const base = { format: "beholden.adventure", version: 2, compendium: [], adventure: { name: "Imported", encounters: [], notes: [], treasure: [] } };
    const player = structuredClone(base);
    player.adventure.encounters = [{ name: "Fight", combatants: [
      { baseType: "player", baseId: "missing", name: "Missing", label: "Missing" },
      { baseType: "inpc", baseId: "missing-npc", name: "Guide", label: "Guide" },
      { baseType: "world", name: "Lair", label: "Lair" },
    ] }] as any;
    const imported = await call("POST", "/api/campaigns/camp/adventures/import", player);
    assert.equal(imported.status, 200);
    assert.deepEqual(imported.body.skippedCombatants, ["Missing", "Guide"]);
    assert.deepEqual(db.prepare("SELECT base_type FROM combatants").pluck().all(), ["world"]);
    const item = structuredClone(base);
    item.adventure.treasure = [{ source: "compendium", itemId: "missing", name: "Missing item" }] as any;
    assert.equal((await call("POST", "/api/campaigns/camp/adventures/import", item)).status, 400);
  });
  db.close();
});

test("campaign players can read the adventure listing but cannot export DM records", async () => {
  const db = seedDb();
  try {
    db.exec("INSERT INTO users (id,username,passhash,name,created_at,updated_at) VALUES ('player','player','h','Player',1,1)");
    db.exec("INSERT INTO campaign_membership (id,campaign_id,user_id,role,created_at,updated_at) VALUES ('player-member','camp','player','player',1,1)");
    await withServer(db, async (call) => {
      assert.equal((await call("GET", "/api/adventures/adv", undefined, "player")).status, 200);
      assert.equal((await call("GET", "/api/adventures/adv/export", undefined, "player")).status, 403);
    });
  } finally { db.close(); }
});

test("adventure round trips remap condition casters to imported combatants", async () => {
  const db = seedDb();
  try {
    db.exec("INSERT INTO encounters(id,campaign_id,adventure_id,name,created_at,updated_at) VALUES ('fight','camp','adv','Fight',1,1)");
    const add = db.prepare("INSERT INTO combatants (id,encounter_id,base_type,base_id,snapshot_json,live_json,created_at,updated_at) VALUES (?,'fight','world',?,?,?,1,1)");
    add.run("old-caster", "world-caster", JSON.stringify({ name: "Caster", label: "Caster" }), JSON.stringify({
      conditions: [{ key: "concentration", concentrationId: "session" }],
    }));
    add.run("old-target", "world-target", JSON.stringify({ name: "Target", label: "Target" }), JSON.stringify({
      conditions: [{ key: "hexed", casterId: "old-caster", concentrationId: "session" }],
    }));
    await withServer(db, async (call) => {
      const exported = await call("GET", "/api/adventures/adv/export");
      const imported = await call("POST", "/api/campaigns/camp/adventures/import", exported.body);
      assert.equal(imported.status, 200);
      const actors = db.prepare("SELECT c.id,c.base_id,c.live_json FROM combatants c JOIN encounters e ON e.id=c.encounter_id WHERE e.adventure_id=?")
        .all(imported.body.id) as Array<{ id: string; base_id: string; live_json: string }>;
      const caster = actors.find((actor) => actor.base_id === "world-caster")!;
      const target = actors.find((actor) => actor.base_id === "world-target")!;
      assert.notEqual(caster.id, "old-caster");
      assert.deepEqual(JSON.parse(target.live_json).conditions, [{ key: "hexed", casterId: caster.id, concentrationId: "session" }]);
    });
  } finally { db.close(); }
});

test("currency treasure must be a real coin", async () => {
  const db = seedDb();
  try {
    await withServer(db, async (call) => {
      const load = (treasure: unknown, compendium: unknown[] = []) => call("POST", "/api/campaigns/camp/adventures/import", {
        format: "beholden.adventure", version: 2, compendium, adventure: { name: "Loot", treasure: [treasure] },
      });

      for (const bad of [
        { name: "Zandria Rescue Payment (Gold Piece)", type: "Currency", qty: 250 },
        { name: "250 gp", type: null, type_key: "currency" },
      ]) {
        const response = await load(bad);
        assert.equal(response.status, 400);
        assert.match(response.body.message, /not a coin.*Gold Piece \(GP\)/);
      }
      for (const name of ["Platinum Piece (PP)", "Gold Piece (GP)", "Electrum Piece (EP)", "Silver Piece (SP)", "Copper Piece (CP)"]) {
        assert.equal((await load({ name, type: "Currency", type_key: "currency", qty: 250 })).status, 200, name);
      }
      // Valuables that merely mention gold are ordinary treasure, not coins.
      assert.equal((await load({ name: "Gold ring (25 gp)", type: "Other" })).status, 200);

      // Compendium catalogs file gems and art objects under Currency too, so linked items are allowed.
      db.prepare("INSERT INTO compendium_items (id, ruleset, name, data_json) VALUES ('i_ruby', '5.5e', 'Ruby', ?)")
        .run(JSON.stringify({ id: "i_ruby", ruleset: "5.5e", name: "Ruby", source: "Test", type: "Currency", rarity: "common", description: "A gem." }));
      assert.equal((await load({ source: "compendium", itemId: "i_ruby", name: "Ruby", type: "Currency" })).status, 200);

      // Older adventures may already hold mislabelled treasure. Their exports must still import.
      db.prepare("INSERT INTO treasure (id, campaign_id, adventure_id, source, name, type, type_key, text, qty, sort, created_at, updated_at) VALUES ('old', 'camp', 'adv', 'custom', 'Scavenged Valuables', 'Currency', 'currency', '', 1, 1, 1, 1)").run();
      const exported = await call("GET", "/api/adventures/adv/export");
      assert.equal(exported.body.adventure.treasure[0].type, "Other");
      assert.equal((await call("POST", "/api/campaigns/camp/adventures/import", exported.body)).status, 200);
    });
  } finally { db.close(); }
});
