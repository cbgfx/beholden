import { canonicalizeClassFeatChoices, classFeatChoiceDefinitions } from "@beholden/shared/domain/classFeatChoices";
import { buildClassLevelReduction } from "@beholden/shared/domain/progressionReduction";
import { buildInitialHpProgressionHistory } from "@beholden/shared/domain/progressionHp";
import { convertBetaCharacterBuild } from "../../services/convertBetaCharacterBuild.js";
import { classOptionGroups } from "@beholden/shared/domain/classFeatureChoices";
import { createCharacterBuildData } from "../../services/characterBuildService.js";
import { projectCharacterBuild, stripCharacterBuildViews } from "@beholden/shared/domain/characterBuild";
import { encodeCharacterBuildMutation } from "@beholden/shared/domain/characterBuildCommands";
/**
 * HTTP-level regression coverage for optimistic-concurrency on character inventory saves
 * (PUT /api/me/characters/:id + the `inventoryRev` / `expectedInventoryRev` handshake).
 *
 * `characterData.inventory` is written wholesale by several actors — the player's own
 * inventory panel and combat actions, and a DM's treasure award. Without a guard, two
 * near-simultaneous writers silently overwrite each other. These tests confirm the server
 * hands out a revision, echoes a fresh one on every write, and rejects (409) an inventory
 * PUT whose `expectedInventoryRev` no longer matches the stored inventory.
 */
import assert from "node:assert/strict";
import { describe, it, before, after, beforeEach } from "node:test";
import http from "node:http";
import net from "node:net";
import express from "express";
import Database from "better-sqlite3";
import multer from "multer";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import { openDb } from "../../lib/db.js";
import { signToken, testAuth } from "../../tests/helpers/testAuth.js";
import { zodErrorMiddleware } from "../../lib/validate.js";
import { registerCharacterRoutes } from "./core.js";
import { ensureCharacterCreationTokenColumn } from "../../lib/migrations/characterCreationTokenMigration.js";
import { buildCharacterExportV2 } from "@beholden/shared/domain/characterExport";
import { addSheetFeat, removeSheetFeat } from "@beholden/shared/domain/featOrigins";
import type { ServerContext } from "../../server/context.js";

describe("character inventory saves: optimistic concurrency (inventoryRev)", () => {
  const parseTestJSON = (text: string): any => { const value = JSON.parse(text); return value?.characterBuild ? projectCharacterBuild(value) : value; };
  const fixtureBuild = (data: Record<string, any>, ruleset = "5e") => stripCharacterBuildViews(createCharacterBuildData(db, { ...data, characterBuild: undefined }, ruleset));
  it("reduces a legacy Warlock and saves the same invocations again without stale effects or levels",async()=>{
    db.prepare("INSERT OR REPLACE INTO compendium_classes(id,ruleset,name,data_json) VALUES ('y_warlock','5e','Warlock',?)").run(JSON.stringify({id:'y_warlock',name:'Warlock',levels:[]}));
    for(const [id,name]of[['y_agonizing','Agonizing Blast'],['y_armor','Armor of Shadows']])db.prepare("INSERT OR REPLACE INTO compendium_class_talents(id,ruleset,name,kind,data_json) VALUES (?,'5e',?,'invocation',?)").run(id,name,JSON.stringify({id,name,prerequisite:{level:2}}));
    const ids=['y_agonizing','y_armor'];
    const classes=[{id:'warlock',classId:'y_warlock',className:'Warlock',level:4}];
    const data={age:30,gender:'male',classes,classSpellSelections:{warlock:{chosenInvocations:ids}},progressionSelectionOccurrences:ids.map(id=>({occurrenceId:id,kind:'invocation',valueId:id,sourceKey:'class:warlock:invocations',classEntryId:'warlock',classLevel:4,characterLevel:4})),proficiencies:{invocations:ids.map((id,index)=>({id,name:index?'Armor of Shadows':'Agonizing Blast',source:'Warlock',level:4}))},hpProgressionHistory:buildInitialHpProgressionHistory({level:4,hitDie:8,constitution:10,hpMax:23,hpMethod:'average',classEntryId:'warlock'})};
    const created=await request('POST','/api/me/characters',{name:'Warlock',ruleset:'5e',level:4,hpMax:23,hpCurrent:13,characterData:data});assert.equal(created.status,200,JSON.stringify(created.body));
    const url=`/api/me/characters/${created.body.id}`;
    const stored=()=>parseTestJSON(db.prepare('SELECT character_data_json FROM user_characters WHERE id=?').pluck().get(created.body.id) as string);
    const revision=()=>db.prepare('SELECT updated_at FROM user_characters WHERE id=?').pluck().get(created.body.id);
    assert.ok(stored().progressionSelectionOccurrences.every((entry:any)=>entry.classLevel===null));
    // A real later acquisition is revoked; a creator snapshot is kept while legal.
    const current=stored();
    const acquired={...current,characterBuild:{...current.characterBuild,records:current.characterBuild.records.map((entry:any)=>entry.kind==='invocation'?{...entry,acquiredAt:{classLevel:4,characterLevel:4}}:entry)}};
    const back=buildClassLevelReduction({classEntryId:'warlock',classes,characterData:acquired,level:4,hpMax:23,hpCurrent:13});if('error'in back)throw Error(back.error);
    const reduced=await request('PUT',url,{expectedCharacterRevision:revision(),progressionClassEntryId:'warlock',level:3,hpMax:back.hpMax,hpCurrent:back.hpCurrent,characterData:back.characterData});assert.equal(reduced.status,200,JSON.stringify(reduced.body));
    assert.deepEqual(stored().proficiencies.invocations,[]);
    const reselected={...stored(),classSpellSelections:data.classSpellSelections,proficiencies:data.proficiencies,progressionSelectionOccurrences:data.progressionSelectionOccurrences};
    const saved=await request('PUT',url,{expectedCharacterRevision:revision(),characterData:reselected});assert.equal(saved.status,200,JSON.stringify(saved.body));
    assert.deepEqual(stored().proficiencies.invocations.map((entry:any)=>entry.id),ids);
    assert.ok(stored().progressionSelectionOccurrences.every((entry:any)=>entry.classLevel===null));
    assert.ok(stored().characterBuild.records.filter((entry:any)=>entry.kind==='invocation').every((entry:any)=>!entry.acquiredAt));
  });
  let db: Database.Database;
  let server: http.Server;
  let port: number;
  let seq = 0;

  const userId = "user-1";
  const characterId = "character-1";
  const token = signToken({ userId, username: "player", isAdmin: false });

  function request(method: string, url: string, body: unknown, raw = false): Promise<{ status: number; body: Record<string, unknown> }> {
    return new Promise((resolve, reject) => {
      const payload = body !== undefined ? JSON.stringify(raw ? body : encodeCharacterBuildMutation(body)) : undefined;
      const req = http.request(
        {
          hostname: "127.0.0.1", port, path: url, method,
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
            ...(payload ? { "Content-Length": Buffer.byteLength(payload) } : {}),
          },
        },
        (res) => {
          let data = "";
          res.on("data", (chunk: Buffer) => { data += chunk; });
          res.on("end", () => {
            try {
              resolve({ status: res.statusCode ?? 0, body: parseTestJSON(data) as Record<string, unknown> });
            } catch {
              resolve({ status: res.statusCode ?? 0, body: data as unknown as Record<string, unknown> });
            }
          });
        },
      );
      req.on("error", reject);
      if (payload) req.write(payload);
      req.end();
    });
  }

  const getChar = () => request("GET", `/api/me/characters/${characterId}`, undefined);
  // Current callers include the authored revision for build edits. Tests of the
  // missing-revision boundary use request directly or declare a progression action.
  const putChar = (body: any) => request("PUT", `/api/me/characters/${characterId}`,
    body.characterData && !body.progressionClassEntryId && body.expectedCharacterRevision === undefined
      && ["classes", "extraFeatIds", "chosenFeatOptions", "chosenLevelUpFeats", "characterBuild"].some((key) => key in body.characterData)
      ? { ...body, expectedCharacterRevision: db.prepare("SELECT updated_at FROM user_characters WHERE id=?").pluck().get(characterId) } : body);

  function storedInventoryNames(): string[] {
    const row = db.prepare("SELECT character_data_json FROM user_characters WHERE id = ?").get(characterId) as
      | { character_data_json: string | null } | undefined;
    const data = parseTestJSON(row?.character_data_json ?? "{}") as { inventory?: Array<{ name?: string }> };
    return Array.isArray(data.inventory) ? data.inventory.map((i) => String(i.name)) : [];
  }

  before(async () => {
    // Fully migrated, like production: a retried creation also updates Binder links.
    db = openDb(":memory:");
    const t = Date.now();
    db.prepare("INSERT INTO users (id, username, passhash, name, is_admin, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)")
      .run(userId, "player", "x", "Player", t, t);

    const upload = multer({ storage: multer.memoryStorage() });
    const ctx: ServerContext = {
      runtime: { appName: "test", host: "127.0.0.1", port: 0, dataDir: "" },
      paths: {
        dataDir: "", dbPath: ":memory:", webDistDir: "", hasWebDist: false,
        webPlayerDistDir: "", hasWebPlayerDist: false, repoRootDir: "",
      },
      os, fs, path, db,
      broadcast: (() => {}) as unknown as ServerContext["broadcast"],
      upload, imageUpload: upload, compendiumUpload: upload, dbImportUpload: upload,
      helpers: {
        now: () => Date.now() + (++seq),
        uid: () => `gen-${++seq}`,
        normalizeKey: (s: string) => s.toLowerCase().replace(/[^\w]+/g, "_").replace(/^_+|_+$/g, ""),
        parseLeadingInt: () => null,
        normalizeHp: (v: unknown) => v,
        ensureCombat: () => {},
        nextLabelNumber: () => 1,
        createPlayerCombatant: (() => ({})) as unknown as ServerContext["helpers"]["createPlayerCombatant"],
        seedDefaultConditions: () => {},
      },
    };

    const app = express();
    app.use(express.json());
    app.use("/api", testAuth);
    registerCharacterRoutes(app, ctx);
    app.use(zodErrorMiddleware);

    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = (server.address() as net.AddressInfo).port;
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    db.close();
  });

  beforeEach(() => {
    for (const ruleset of ["5e", "5.5e"]) for (const [id, name] of [["c_fighter", "Fighter"], ["c_wizard", "Wizard"], ["c_cleric", "Cleric"], ["c_barbarian", "Barbarian"]]) {
      db.prepare("INSERT OR IGNORE INTO compendium_classes(id,ruleset,name,data_json) VALUES (?,?,?,?)").run(id, ruleset, name, JSON.stringify({ id, name, levels: [4,8,12,16,19].map(level=>({level,abilityScoreImprovement:true,features:[]})) }));
    }
    const t = Date.now();
    db.prepare(`INSERT OR REPLACE INTO user_characters
      (id, user_id, name, ruleset, hp_max, hp_current, character_data_json, created_at, updated_at)
      VALUES (?, ?, ?, '5e', 20, 20, ?, ?, ?)`)
      .run(characterId, userId, "Hero",
        JSON.stringify(fixtureBuild({ age: 20, gender: "male", inventory: [{ id: "i1", name: "Rope" }], inventoryContainers: [] })),
        t, t);
  });

  it("upgrades existing character tables with an idempotent creation-token constraint", () => {
    const legacy = new Database(":memory:");
    try {
      legacy.exec("CREATE TABLE user_characters (id TEXT PRIMARY KEY, user_id TEXT NOT NULL)");
      ensureCharacterCreationTokenColumn(legacy);
      ensureCharacterCreationTokenColumn(legacy);
      legacy.prepare("INSERT INTO user_characters (id, user_id, creation_token) VALUES ('a', 'u', 'token')").run();
      assert.throws(() => legacy.prepare("INSERT INTO user_characters (id, user_id, creation_token) VALUES ('b', 'u', 'token')").run());
    } finally {
      legacy.close();
    }
  });

  it("returns the original character when a creation token is retried", async () => {
    const body = {
      creationToken: "creator-request-0001",
      name: "Idempotent Hero",
      ruleset: "5.5e",
      level: 1,
      characterData: { age: 30, gender: "male" },
    };
    const first = await request("POST", "/api/me/characters", body);
    const retry = await request("POST", "/api/me/characters", body);
    assert.equal(first.status, 200);
    assert.equal(retry.status, 200);
    assert.equal(retry.body.id, first.body.id);
    const count = db.prepare("SELECT COUNT(*) AS count FROM user_characters WHERE user_id = ? AND creation_token = ?")
      .get(userId, body.creationToken) as { count: number };
    assert.equal(count.count, 1);
  });

  it("a retry with the same creation token saves what the player changed since", async () => {
    const body = { creationToken: "creator-request-0002", name: "First", ruleset: "5.5e", level: 1, characterData: { age: 30, gender: "male", hair: "red" } };
    const first = await request("POST", "/api/me/characters", body);
    const retry = await request("POST", "/api/me/characters", {
      ...body, name: "Second", ruleset: "5e", characterData: { age: 31, gender: "male" },
    });
    assert.equal(retry.status, 200);
    assert.equal(retry.body.id, first.body.id);
    const rows = db.prepare("SELECT id, name, ruleset, character_data_json FROM user_characters WHERE creation_token = ?")
      .all(body.creationToken) as Array<{ name: string; ruleset: string; character_data_json: string }>;
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.name, "Second");
    assert.equal(rows[0]!.ruleset, "5e");
    assert.deepEqual(JSON.parse(rows[0]!.character_data_json), { age: 31, gender: "male", characterBuild: { version: 1, classes: [], records: [], hpHistory: [], changes: [] } }, "nothing from the first attempt is left behind");
    // A third attempt still counts as the same unopened character.
    assert.equal((await request("POST", "/api/me/characters", { ...body, name: "Third" })).body.id, first.body.id);
  });

  it("a retry never overwrites a character that has been used since it was created", async () => {
    const body = { creationToken: "creator-request-0003", name: "Played", ruleset: "5.5e", level: 1, characterData: { age: 30, gender: "male" } };
    const first = await request("POST", "/api/me/characters", body);
    db.prepare("UPDATE user_characters SET hp_current = 3, updated_at = created_at + 5000 WHERE id = ?").run(first.body.id);
    const retry = await request("POST", "/api/me/characters", { ...body, name: "Overwrite" });
    assert.equal(retry.status, 409);
    assert.equal(retry.body.code, "creation-token-used");
    const row = db.prepare("SELECT name, hp_current FROM user_characters WHERE id = ?").get(first.body.id) as { name: string; hp_current: number };
    assert.equal(row.name, "Played");
    assert.equal(row.hp_current, 3);
  });

  it("restores portable live state when creating a character from an export", async () => {
    const created = await request("POST", "/api/me/characters", {
      name: "Imported Hero",
      ruleset: "5e",
      hpMax: 24,
      // Death saves only exist at 0 hit points; the database clears them above that.
      hpCurrent: 0,
      characterData: { age: 30, gender: "male" },
      conditions: [{ key: "Poisoned" }],
      overrides: { tempHp: 6, acBonus: 2, hpMaxBonus: 3, inspiration: true },
      deathSaves: { success: 2, fail: 1 },
      sharedNotes: "Remember the silver key.",
      isActive: false,
    });

    assert.equal(created.status, 200);
    const row = db.prepare(`SELECT live_json, death_saves_success, death_saves_fail, shared_notes, is_active
      FROM user_characters WHERE id = ?`).get(created.body.id) as Record<string, unknown>;
    const live = parseTestJSON(String(row.live_json)) as Record<string, unknown>;
    assert.deepEqual(live.conditions, [{ key: "poisoned" }]);
    assert.deepEqual(live.overrides, { tempHp: 6, acBonus: 2, hpMaxBonus: 3, inspiration: true });
    assert.equal(row.death_saves_success, 2);
    assert.equal(row.death_saves_fail, 1);
    assert.equal(row.shared_notes, "Remember the silver key.");
    assert.equal(row.is_active, 0);
  });

  it("GET returns an inventoryRev and PUT echoes a fresh one", async () => {
    const initial = await getChar();
    assert.equal(initial.status, 200);
    assert.equal(typeof initial.body.inventoryRev, "string");

    const saved = await putChar({
      characterData: { inventory: [{ id: "i1", name: "Rope" }, { id: "i2", name: "Torch" }] },
      expectedInventoryRev: initial.body.inventoryRev,
    });
    assert.equal(saved.status, 200);
    assert.equal(typeof saved.body.inventoryRev, "string");
    assert.notEqual(saved.body.inventoryRev, initial.body.inventoryRev, "rev advances when inventory changes");
    assert.deepEqual(storedInventoryNames(), ["Rope", "Torch"]);
  });

  it("rejects an inventory PUT whose expectedInventoryRev is stale, leaving the sheet untouched", async () => {
    const { body: { inventoryRev: staleRev } } = await getChar();

    // Another writer (second device / DM award) changes the stored inventory.
    await putChar({
      characterData: { inventory: [{ id: "i1", name: "Rope" }, { id: "i3", name: "Lantern" }] },
      expectedInventoryRev: staleRev,
    });

    const conflict = await putChar({
      characterData: { inventory: [{ id: "i1", name: "Rope" }, { id: "i2", name: "Torch" }] },
      expectedInventoryRev: staleRev,
    });
    assert.equal(conflict.status, 409);
    assert.equal(conflict.body.code, "stale-inventory");
    assert.deepEqual(storedInventoryNames(), ["Rope", "Lantern"], "the losing write must not touch the sheet");
  });

  it("preserves the winning state across stale delete, move, quantity, charge, and currency edits", async () => {
    const losingEdits = [
      [],
      [{ id: "i1", name: "Rope", quantity: 1, containerId: "pack" }],
      [{ id: "i1", name: "Rope", quantity: 2 }],
      [{ id: "i1", name: "Rope", quantity: 1, charges: 1, chargesMax: 3 }],
      [{ id: "i1", name: "Rope", quantity: 1 }, { id: "gp", name: "GP", quantity: 50 }],
    ];
    for (const [index, inventory] of losingEdits.entries()) {
      const opened = await getChar();
      const staleRev = opened.body.inventoryRev as string;
      const winnerName = `Winner ${index}`;
      const winner = await putChar({
        expectedInventoryRev: staleRev,
        characterData: {
          inventory: [{ id: `winner-${index}`, name: winnerName, quantity: 1 }],
          inventoryContainers: [{ id: "pack", name: "Pack" }],
        },
      });
      assert.equal(winner.status, 200);
      const losing = await putChar({
        expectedInventoryRev: staleRev,
        characterData: { inventory, inventoryContainers: [{ id: "pack", name: "Pack" }] },
      });
      assert.equal(losing.status, 409);
      assert.equal(losing.body.code, "stale-inventory");
      assert.deepEqual(storedInventoryNames(), [winnerName]);
    }
  });

  it("requires spell-state revision and rejects a stale slot-map replacement", async () => {
    const opened = await getChar();
    const spellStateRev = opened.body.spellStateRev as string;
    assert.equal(typeof spellStateRev, "string");

    const missing = await putChar({ characterData: { usedSpellSlots: { "1": 1 } } });
    assert.equal(missing.status, 428);
    assert.equal(missing.body.code, "spell-state-revision-required");

    const winner = await putChar({
      expectedSpellStateRev: spellStateRev,
      characterData: { usedSpellSlots: { "1": 1 } },
    });
    assert.equal(winner.status, 200);
    assert.notEqual(winner.body.spellStateRev, spellStateRev);

    const stale = await putChar({
      expectedSpellStateRev: spellStateRev,
      characterData: { usedSpellSlots: { "1": 2 } },
    });
    assert.equal(stale.status, 409);
    assert.equal(stale.body.code, "stale-spell-state");
    const stored = parseTestJSON(db.prepare("SELECT character_data_json FROM user_characters WHERE id = ?").pluck().get(characterId) as string);
    assert.deepEqual(stored.usedSpellSlots, { "1": 1 });
  });

  it("requires and enforces a whole-character revision for progression transitions", async () => {
    const opened = await getChar();
    const revision = Number(opened.body.updatedAt);
    const missing = await putChar({
      progressionClassEntryId: "fighter",
      level: 2,
      characterData: { classes: [{ id: "fighter", classId: "fighter", className: "Fighter", level: 2 }] },
    });
    assert.equal(missing.status, 428);
    assert.equal(missing.body.code, "character-revision-required");

    db.prepare("UPDATE user_characters SET hp_current = 17, updated_at = ? WHERE id = ?").run(revision + 100, characterId);
    const stale = await putChar({
      progressionClassEntryId: "fighter",
      expectedCharacterRevision: revision,
      level: 2,
      characterData: { classes: [{ id: "fighter", classId: "fighter", className: "Fighter", level: 2 }] },
    });
    assert.equal(stale.status, 409);
    assert.equal(stale.body.code, "stale-character");
    const stored = db.prepare("SELECT level, hp_current FROM user_characters WHERE id = ?").get(characterId) as { level: number; hp_current: number };
    assert.deepEqual(stored, { level: 1, hp_current: 17 });
  });

  it("simulates a DM treasure award (direct character_data_json write) then blocks the stale player save", async () => {
    const { body: { inventoryRev: playerRev } } = await getChar();

    const row = db.prepare("SELECT character_data_json FROM user_characters WHERE id = ?").get(characterId) as { character_data_json: string };
    const data = parseTestJSON(row.character_data_json) as Record<string, unknown>;
    (data.inventory as Array<Record<string, unknown>>).push({ id: "award", name: "Sunblade" });
    db.prepare("UPDATE user_characters SET character_data_json = ?, updated_at = ? WHERE id = ?")
      .run(JSON.stringify(fixtureBuild(data)), Date.now(), characterId);

    const stale = await putChar({
      characterData: { inventory: [{ id: "i1", name: "Rope" }, { id: "i2", name: "Torch" }] },
      expectedInventoryRev: playerRev,
    });
    assert.equal(stale.status, 409);
    assert.ok(storedInventoryNames().includes("Sunblade"), "the awarded item survives");
  });

  it("does not guard a PUT that carries a stale rev but no inventory fields", async () => {
    const { body: { inventoryRev: staleRev } } = await getChar();
    await putChar({ characterData: { inventory: [{ id: "i1", name: "Rope" }, { id: "i9", name: "Bedroll" }] }, expectedInventoryRev: staleRev });

    const hpOnly = await putChar({ hpCurrent: 12, expectedInventoryRev: staleRev });
    assert.equal(hpOnly.status, 200, "a non-inventory PUT is unaffected by a stale inventory rev");
  });

  it("rejects an inventory PUT with no expectedInventoryRev, leaving the sheet untouched", async () => {
    const unguarded = await putChar({ characterData: { inventory: [{ id: "i1", name: "Rope" }, { id: "i2", name: "Torch" }] } });
    assert.equal(unguarded.status, 428);
    assert.equal(unguarded.body.code, "inventory-revision-required");
    assert.deepEqual(storedInventoryNames(), ["Rope"]);
  });

  it("also requires the revision when replacing inventory containers", async () => {
    const unguarded = await putChar({ characterData: { inventoryContainers: [{ id: "pack", name: "Pack" }] } });
    assert.equal(unguarded.status, 428);
    assert.equal(unguarded.body.code, "inventory-revision-required");
  });

  it("rejects structurally invalid inventory without changing the stored sheet", async () => {
    const { body: { inventoryRev } } = await getChar();
    const invalid = await putChar({
      expectedInventoryRev: inventoryRev,
      characterData: { inventory: [{ id: "i1", name: "Rope", quantity: 0 }] },
    });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.body.code, "invalid-inventory");
    assert.deepEqual(storedInventoryNames(), ["Rope"]);
  });
  it("rejects over-level creation before normalization or insertion", async () => {
    const before = db.prepare("SELECT COUNT(*) AS count FROM user_characters").get();
    const response = await request("POST", "/api/me/characters", {
      name: "Invalid", ruleset: "5.5e", level: 20,
      characterData: { age: 20, gender: "male", classes: [
        { id: "fighter", classId: "c_fighter", level: 20 },
        { id: "wizard", classId: "c_wizard", level: 1 },
      ] },
    });
    assert.equal(response.status, 400);
    assert.equal(response.body.code, "invalid-progression");
    assert.deepEqual(db.prepare("SELECT COUNT(*) AS count FROM user_characters").get(), before);
  });

  it("rejects malformed progression without changing HP or stored data", async () => {
    const before = db.prepare("SELECT * FROM user_characters WHERE id = ?").get(characterId);
    for (const classes of [
      [{ classId: "c_fighter", level: 2.5 }],
      [{ classId: "c_fighter", level: 0 }],
      [{ classId: "c_fighter", level: "4" }],
      [{ classId: "c_fighter", level: 2 }, { classId: "c_fighter", level: 2 }],
      [{ id: "same", classId: "c_fighter", level: 2 }, { id: "same", classId: "c_wizard", level: 2 }],
    ]) {
      const response = await putChar({ hpMax: 99, level: 4, characterData: { classes } });
      assert.equal(response.status, 400);
      assert.equal(response.body.code, "invalid-progression");
      assert.deepEqual(db.prepare("SELECT * FROM user_characters WHERE id = ?").get(characterId), before);
    }
  });

  it("rejects a declared total that disagrees with the class records", async () => {
    const response = await putChar({ level: 8, characterData: { classes: [{ classId: "c_cleric", level: 7 }] } });
    assert.equal(response.status, 400);
    assert.equal(response.body.code, "invalid-progression");
  });

  it("rejects HP history that does not reconcile with the resulting sheet", async () => {
    const before = db.prepare("SELECT hp_max, character_data_json FROM user_characters WHERE id = ?").get(characterId);
    const response = await putChar({
      level: 2, hpMax: 30,
      characterData: {
        classes: [{ id: "fighter", classId: "c_fighter", level: 2 }],
        hpProgressionHistory: [{
          characterLevelBefore: 0, characterLevelAfter: 2, classEntryId: "fighter", classLevelAfter: 2,
          baseHpMaxBefore: 0, baseHpMaxAfter: 20, levelHpGain: 20, hpMethod: "manual", hitDieResult: null,
          constitutionBefore: 10, constitutionAfter: 10, constitutionHpAdjustment: 0,
        }],
      },
    });
    assert.equal(response.status, 400);
    assert.equal(response.body.code, "invalid-hp-progression");
    assert.deepEqual(db.prepare("SELECT hp_max, character_data_json FROM user_characters WHERE id = ?").get(characterId), before);
  });

  it("accepts valid multiclass advancement and reduction", async () => {
    for (const fighterLevel of [4, 3]) {
      const response = await putChar({ level: fighterLevel + 1, characterData: { classes: [
        { id: "fighter", classId: "c_fighter", level: fighterLevel },
        { id: "wizard", classId: "c_wizard", level: 1 },
      ] } });
      assert.equal(response.status, 200);
      assert.equal((db.prepare("SELECT level FROM user_characters WHERE id = ?").get(characterId) as { level: number }).level, fighterLevel + 1);
    }
  });

  it("derives an omitted total and preserves permanent proficiencies on advancement", async () => {
    await putChar({ level: 1, characterData: { classes: [{ id: "cleric", classId: "c_cleric", level: 1 }],
      proficiencies: { skills: [{ name: "Religion", source: "Cleric", classEntryId: "cleric" }] } } });
    const response = await putChar({ characterData: { classes: [{ id: "cleric", classId: "c_cleric", level: 2 }],
      proficiencies: { skills: [] } } });
    assert.equal(response.status, 200);
    const stored = db.prepare("SELECT level, character_data_json FROM user_characters WHERE id = ?").get(characterId) as { level: number; character_data_json: string };
    assert.equal(stored.level, 2);
    const data = parseTestJSON(stored.character_data_json) as { proficiencies: { skills: Array<{ name: string }> } };
    assert.equal(data.proficiencies.skills.some((entry) => entry.name === "Religion"), true);
  });

  it("keeps unrelated edits possible for a legacy character without class records", async () => {
    const response = await putChar({ color: "#123456" });
    assert.equal(response.status, 200);
    assert.equal((db.prepare("SELECT color FROM user_characters WHERE id = ?").get(characterId) as { color: string }).color, "#123456");
  });

  it("reduces progression without resubmitting inventory, preserving the stored inventory and revision", async () => {
    const stored = db.prepare("SELECT character_data_json FROM user_characters WHERE id=?").pluck().get(characterId) as string;
    const data = { ...parseTestJSON(stored), inventoryRev: 7, classes: [{ id: "primary", classId: "c_cleric", className: "Cleric", level: 2 }] };
    db.prepare("UPDATE user_characters SET level=2,character_data_json=? WHERE id=?").run(JSON.stringify(fixtureBuild(data)), characterId);
    const before = await getChar();
    const result = await putChar({ progressionClassEntryId: "primary", expectedCharacterRevision: db.prepare("SELECT updated_at FROM user_characters WHERE id=?").pluck().get(characterId), level: 1, hpMax: 10, hpCurrent: 10, characterData: { classes: [{ ...data.classes[0], level: 1 }] } });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    const saved = await getChar();
    const row = db.prepare("SELECT level,character_data_json FROM user_characters WHERE id=?").get(characterId) as { level: number; character_data_json: string };
    const characterData = parseTestJSON(row.character_data_json);
    assert.equal(row.level, 1);
    assert.equal(saved.body.inventoryRev, before.body.inventoryRev);
    assert.deepEqual(characterData.inventory, data.inventory);
    assert.deepEqual(characterData.inventoryContainers, []);
    assert.equal(characterData.inventoryRev, 7);
  });

  it("validates feat acquisition levels and required damage choices on character creation", async () => {
    const insert = db.prepare("INSERT OR REPLACE INTO compendium_feats (id,ruleset,name,data_json) VALUES (?,'5.5e',?,?)");
    insert.run("new-boon", "New Boon", JSON.stringify({ id: "new-boon", category: "E", prerequisite: { level: 19 } }));
    insert.run("elemental", "Elemental Adept", JSON.stringify({ id: "elemental", mechanics: { choices: [{ id: "damage", type: "damage_type", count: 1, options: ["Acid", "Fire"] }] } }));
    const body = (featId: string, characterLevel: number, chosenFeatOptions = {}) => ({ name: "Choice test", ruleset: "5.5e", level: 19, hpMax: 10, characterData: { age: 30, gender: "male", classes: [{ id: "primary", className: "Wizard", level: 19 }], chosenLevelUpFeats: [{ type: "feat", featId, classEntryId: "primary", classLevel: 4, characterLevel }], chosenFeatOptions } });
    const early = await request("POST", "/api/me/characters", body("new-boon", 4));
    assert.equal(early.status, 400); assert.equal(early.body.code, "invalid-progression-eligibility");
    const missing = await request("POST", "/api/me/characters", body("elemental", 4));
    assert.equal(missing.status, 400); assert.match(String(missing.body.message), /requires 1 selection/);
    const validBody = body("elemental", 4, { "levelupfeat:4:elemental:damage": ["Fire"] });
    const valid = await request("POST", "/api/me/characters", { ...validBody, characterData: { ...validBody.characterData, progressionSchemaVersion: 3 } });
    assert.equal(valid.status, 200, JSON.stringify(valid.body));
    const revision = db.prepare("SELECT updated_at FROM user_characters WHERE id=?").pluck().get(valid.body.id);
    const update = (options: Record<string, string[]>) => request("PUT", `/api/me/characters/${valid.body.id}`, { expectedCharacterRevision: revision, progressionClassEntryId: "primary", characterData: { chosenFeatOptions: options } });
    const incomplete = await update({});
    assert.equal(incomplete.status, 400); assert.match(String(incomplete.body.message), /requires 1 selection/);
    const complete = await update({ "levelupfeat:4:elemental:damage": ["Acid"] });
    assert.equal(complete.status, 200, JSON.stringify(complete.body));
  });

  it("exports and restores sheet feats with their own ability choices, without making them class-owned", async () => {
    db.prepare("INSERT OR REPLACE INTO compendium_feats (id,ruleset,name,data_json) VALUES (?,'5.5e',?,?)")
      .run("sheet-asi", "Ability Score Improvement", JSON.stringify({ name: "Ability Score Improvement", prerequisite: { level: 4 }, mechanics: { choices: [{ id: "ability_1", type: "ability_score", count: 1, options: ["str"] }] } }));
    const data = { age: 30, gender: "male", progressionSchemaVersion: 3, classes: [{ id: "primary", className: "Barbarian", level: 1 }], extraFeatIds: ["sheet-asi"], extraFeatAbilityChoices: { "sheet-asi": ["str"] } };
    db.prepare("UPDATE user_characters SET ruleset='5.5e',level=1,character_data_json=? WHERE id=?").run(JSON.stringify(fixtureBuild(data)), characterId);
    const original = await getChar();
    // Use the application's real portable export schema and the full HTTP create boundary.
    const dto = original.body as any;
    const exported = buildCharacterExportV2({ ...dto, ...dto.sheet, ...dto.live, characterData: dto.characterData });
    const portable = { ...exported.character, color: exported.character.color ?? undefined };
    const restored = await request("POST", "/api/me/characters", { ...portable, restoreFromExport: true });
    assert.equal(restored.status, 200, JSON.stringify(restored.body));
    const stored = parseTestJSON(db.prepare("SELECT character_data_json FROM user_characters WHERE id=?").pluck().get(restored.body.id) as string);
    assert.deepEqual(stored.extraFeatIds, data.extraFeatIds);
    assert.deepEqual(stored.extraFeatAbilityChoices, data.extraFeatAbilityChoices);
    assert.equal((stored.progressionSelectionOccurrences ?? []).some((entry: any) => entry.valueId === "sheet-asi" && entry.classEntryId), false);
    // A new class grant still has to complete the feat's choices.
    const grant = await request("POST", "/api/me/characters", { ...portable, restoreFromExport: true,
      characterData: { ...data, chosenFeatOptions: { "classfeatgrant:primary:1:style:0": ["sheet-asi"] } } });
    assert.equal(grant.status, 409);
    assert.equal(grant.body.code, "character-rebuild-required");
  });

  it("recognises the gold in a character file exported before coins carried a currency code", async () => {
    const data = { age: 30, gender: "male", progressionSchemaVersion: 3, classes: [{ id: "primary", className: "Barbarian", level: 1 }],
      inventory: [{ id: "coins", name: "GP", quantity: 42, source: "custom" }, { id: "rope", name: "Rope", quantity: 1, source: "custom" }] };
    db.prepare("UPDATE user_characters SET ruleset='5.5e',level=1,character_data_json=? WHERE id=?").run(JSON.stringify(fixtureBuild(data)), characterId);
    const dto = (await getChar()).body as any;
    const exported = buildCharacterExportV2({ ...dto, ...dto.sheet, ...dto.live });
    const restored = await request("POST", "/api/me/characters", { ...exported.character, color: exported.character.color ?? undefined, restoreFromExport: true });
    assert.equal(restored.status, 200, JSON.stringify(restored.body));
    const stored = parseTestJSON(db.prepare("SELECT character_data_json FROM user_characters WHERE id=?").pluck().get(restored.body.id) as string);
    assert.deepEqual(stored.inventory.map((item: any) => item.currencyCode ?? null), ["GP", null]);
  });

  it("persists an explicit sheet source through saving, exporting, and restoring", async () => {
    db.prepare("INSERT OR REPLACE INTO compendium_feats (id,ruleset,name,data_json) VALUES ('manual-feat','5e','Manual Feat','{}')").run();
    const next = addSheetFeat({}, "manual-feat", ["str"], 1);
    const saved = await putChar({ characterData: next });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const current = await getChar(); const dto = current.body as any;
    const record = dto.characterData.progressionSelectionOccurrences.find((entry: any) => entry.valueId === "manual-feat");
    assert.equal(record.featSource, "sheet"); assert.equal(record.classEntryId, null); assert.equal(record.characterLevel, 1);
    const exported = buildCharacterExportV2({ ...dto, ...dto.sheet, ...dto.live });
    const restored = await request("POST", "/api/me/characters", { ...exported.character, color: exported.character.color ?? undefined, restoreFromExport: true });
    assert.equal(restored.status, 200, JSON.stringify(restored.body));
    const stored = parseTestJSON(db.prepare("SELECT character_data_json FROM user_characters WHERE id=?").pluck().get(restored.body.id) as string);
    assert.deepEqual(stored.progressionSelectionOccurrences.find((entry: any) => entry.valueId === "manual-feat"), record);
    assert.deepEqual(stored.extraFeatAbilityChoices, { "manual-feat": ["str"] });
  });

  it("permits feat add/remove after derived-stat sync without allowing stale authored overwrites", async () => {
    const revision = () => db.prepare("SELECT updated_at FROM user_characters WHERE id=?").pluck().get(characterId) as number;
    const originalRevision = revision();
    const sync = await putChar({ syncedHpMax: 40, syncedAc: 14, syncedSpeed: 30 });
    assert.equal(sync.status, 200);
    assert.equal(revision(), originalRevision, "derived caches do not advance the authored revision");
    const addition = addSheetFeat({}, "alert", [], 1);
    const added = await putChar({ expectedCharacterRevision: originalRevision, characterData: addition });
    assert.equal(added.status, 200, JSON.stringify(added.body));
    const afterAdd = revision();
    await putChar({ syncedHpMax: 42, syncedAc: 15 });
    const removed = await putChar({ expectedCharacterRevision: afterAdd, characterData: { characterBuild: removeSheetFeat((await getChar()).body.characterData as any, "alert").characterBuild } });
    assert.equal(removed.status, 200, JSON.stringify(removed.body));
    const beforeOtherTab = revision();
    await putChar({ name: "Changed in another tab" });
    const stale = await putChar({ expectedCharacterRevision: beforeOtherTab, characterData: addition });
    assert.equal(stale.status, 409);
    const stored = parseTestJSON(db.prepare("SELECT character_data_json FROM user_characters WHERE id=?").pluck().get(characterId) as string);
    assert.deepEqual(stored.extraFeatIds, []);
  });

  it("accepts a new sheet feat with unmet prerequisites, while retaining explicit sheet ownership", async () => {
    db.prepare("INSERT OR REPLACE INTO compendium_feats (id,ruleset,name,data_json) VALUES ('defense','5e','Defense',?)")
      .run(JSON.stringify({id:"defense",prerequisite:{feature:"fighting_style"}}));
    const current=await getChar();
    const added=addSheetFeat(current.body.characterData as any,"defense",[],1);
    const response=await putChar({expectedCharacterRevision:current.body.updatedAt,characterData:{characterBuild:added.characterBuild}});
    assert.equal(response.status,200,JSON.stringify(response.body));
    const saved=(await getChar()).body.characterData as any;
    assert.ok(saved.characterBuild.records.some((entry:any)=>entry.kind==="feat"&&entry.source.kind==="sheet"&&entry.value.featId==="defense"));
    const classGrant={...saved.characterBuild,records:saved.characterBuild.records.map((entry:any)=>entry.kind==="feat"?{...entry,source:{kind:"class",ownerId:"missing",classLevel:1}}:entry)};
    const refused=await putChar({characterData:{characterBuild:classGrant}});assert.equal(refused.status,400);
  });

  it("replaces a class style explicitly, stores only the build, and ignores raw shadow fields", async () => {
    const detail = { id: "paladin", name: "Paladin", levels: [{ level: 2, features: [{ id: "style", name: "Fighting Style", choices: [{ kind: "feat", category: "F" }] }] }] };
    db.prepare("INSERT OR REPLACE INTO compendium_classes (id,ruleset,name,data_json) VALUES ('paladin','5.5e','Paladin',?)").run(JSON.stringify(detail));
    for (const feat of ["defense", "archery"]) db.prepare("INSERT OR REPLACE INTO compendium_feats (id,ruleset,name,data_json) VALUES (?,'5.5e',?,?)").run(feat, feat, JSON.stringify({ id: feat, category: "F" }));
    const created = await request("POST", "/api/me/characters", { name: "Paladin", ruleset: "5.5e", level: 2, hpMax: 15,
      characterData: { age: 30, gender: "male", classes: [{ id: "paladin", classId: "paladin", className: "Paladin", level: 2 }], chosenClassFeatIds: { "Fighting Style": "defense" } } });
    assert.equal(created.status, 200, JSON.stringify(created.body));
    const row = () => db.prepare("SELECT updated_at,character_data_json FROM user_characters WHERE id=?").get(created.body.id) as any;
    const url = `/api/me/characters/${created.body.id}`;
    const revision = row().updated_at;
    const missingRevision = await request("PUT", url, { characterData: { chosenClassFeatIds: { "Fighting Style": "archery" } } });
    assert.equal(missingRevision.status, 428);
    const change = await request("PUT", url, { expectedCharacterRevision: revision, characterData: { chosenClassFeatIds: { "Fighting Style": "archery" } } });
    assert.equal(change.status, 200, JSON.stringify(change.body));
    assert.deepEqual(parseTestJSON(row().character_data_json).extraFeatIds, ["archery"]);
    const raw = JSON.parse(row().character_data_json);
    for (const field of ["classes", "extraFeatIds", "chosenFeatOptions", "proficiencies", "acquisitionLevels"]) assert.equal(field in raw, false, field);
    const shadow = await request("PUT", url, { expectedCharacterRevision: row().updated_at, characterData: { ...raw, extraFeatIds: ["defense"] } }, true);
    assert.equal(shadow.status, 200, JSON.stringify(shadow.body));
    assert.deepEqual(parseTestJSON(row().character_data_json).extraFeatIds, ["archery"]);
    const stale = await request("PUT", url, { expectedCharacterRevision: revision, characterData: { chosenClassFeatIds: { "Fighting Style": "defense" } } });
    assert.equal(stale.status, 409);
    const invalid = JSON.parse(row().character_data_json);
    invalid.characterBuild.records.find((entry: any) => entry.kind === "feat").parentId = "missing";
    const rejected = await request("PUT", url, { expectedCharacterRevision: row().updated_at, characterData: invalid }, true);
    assert.equal(rejected.status, 400);
    assert.deepEqual(parseTestJSON(row().character_data_json).extraFeatIds, ["archery"]);
  });

  it("restores duplicate historical Ranger picks, flags repair and still blocks new duplicates", async () => {
    const detail = { id: "duplicate-ranger", levels: [1, 6].map((level) => ({ level, features: [{ id: `enemy${level}`, name: "Favored Enemy", choices: [{ id: `enemy${level}`, kind: "selection", label: "Favored Enemy", count: 1, options: ["Beasts", "Fey"] }] }] })) };
    db.prepare("INSERT OR REPLACE INTO compendium_classes (id,ruleset,name,data_json) VALUES ('duplicate-ranger','5e','Ranger',?)").run(JSON.stringify(detail));
    const data = { progressionSchemaVersion: 2, age: 30, gender: "male", classes: [{ id: "ranger", classId: "duplicate-ranger", className: "Ranger", level: 6 }], chosenFeatureChoices: { "classfeature:enemy1": ["Beasts"], "classfeature:enemy6": ["Beasts"] } };
    const input = { name: "Old Ranger", ruleset: "5e", level: 6, hpMax: 44, conScore: 10, characterData: data };
    const rejected = await request("POST", "/api/me/characters", input);
    assert.equal(rejected.status, 400); assert.match(String(rejected.body.message), /same option twice/);
    const before = db.prepare("SELECT COUNT(*) FROM user_characters").pluck().get();
    const restored = await request("POST", "/api/me/characters", { ...input, restoreFromExport: true });
    assert.equal(restored.status, 409); assert.equal(restored.body.code, "character-rebuild-required");
    assert.equal(db.prepare("SELECT COUNT(*) FROM user_characters").pluck().get(), before);
    const conversion = convertBetaCharacterBuild(db, input);
    assert.equal(conversion.ok, false, "duplicate choices require rebuilding, not silent repair");
    const corrected = { ...data, chosenFeatureChoices: { ...data.chosenFeatureChoices, "classfeature:enemy6": ["Fey"] } };
    const converted = convertBetaCharacterBuild(db, { ...input, characterData: corrected });
    assert.equal(converted.ok, true, JSON.stringify(converted));
    if (!converted.ok) return;
    const imported = await request("POST", "/api/me/characters", { ...converted.character, restoreFromExport: true });
    assert.equal(imported.status, 200, JSON.stringify(imported.body));
    assert.deepEqual(parseTestJSON(db.prepare("SELECT character_data_json FROM user_characters WHERE id=?").pluck().get(imported.body.id) as string).chosenFeatureChoices, corrected.chosenFeatureChoices);
  });

  it("preserves a real raw-data Champion style through create and update, then revokes its subclass grant on change", async () => {
    const raw = parseTestJSON(fs.readFileSync(new URL("../../../../shared/src/testing/fixtures/subclassOptionProgression.json", import.meta.url), "utf8")).c_fighter;
    db.prepare("INSERT OR REPLACE INTO compendium_classes (id,ruleset,name,data_json) VALUES (?,?,?,?)").run(raw.id, "5.5e", raw.name, JSON.stringify(raw));
    for (const [id, name] of [["f_test_defense", "Defense"], ["f_test_archery", "Archery"]]) db.prepare("INSERT OR REPLACE INTO compendium_feats (id,ruleset,name,data_json) VALUES (?,?,?,?)").run(id, "5.5e", name, JSON.stringify({ id, name, category: "F" }));
    const definitions = classFeatChoiceDefinitions(raw, "fighter");
    const first = definitions.find((entry) => entry.classLevel === 1)!, additional = definitions.find((entry) => entry.classLevel === 7)!;
    const initial = canonicalizeClassFeatChoices({ age: 30, gender: "male", progressionSchemaVersion: 3, classes: [{ id: "fighter", classId: raw.id, className: "Fighter", level: 7, subclass: "Champion" }], chosenClassFeatIds: { [first.featureName]: "f_test_defense", [additional.featureName]: "f_test_archery" }, chosenFeatOptions: {}, extraFeatIds: [] }, definitions, true);
    const created = await request("POST", "/api/me/characters", { name: "Raw Champion", ruleset: "5.5e", level: 7, hpMax: 50, conScore: 10, characterData: initial });
    assert.equal(created.status, 200, JSON.stringify(created.body));
    const stored = () => db.prepare("SELECT updated_at, character_data_json FROM user_characters WHERE id=?").get(created.body.id) as any;
    const assertBoth = () => { const data = parseTestJSON(stored().character_data_json); assert.deepEqual(data.chosenFeatOptions[additional.key], ["f_test_archery"]); assert.deepEqual(data.extraFeatIds, ["f_test_defense", "f_test_archery"]); assert.equal(data.progressionSelectionOccurrences.filter((entry: any) => entry.kind === "extra-feat").length, 2); };
    assertBoth();
    const saved = await request("PUT", `/api/me/characters/${created.body.id}`, { expectedCharacterRevision: stored().updated_at, characterData: { classes: initial.classes } });
    assert.equal(saved.status, 200, JSON.stringify(saved.body)); assertBoth();
    const changed = await request("PUT", `/api/me/characters/${created.body.id}`, { expectedCharacterRevision: stored().updated_at, characterData: { classes: initial.classes.map((entry) => ({ ...entry, subclass: "Battle Master" })) } });
    assert.equal(changed.status, 200, JSON.stringify(changed.body));
    assert.deepEqual(parseTestJSON(stored().character_data_json).extraFeatIds, ["f_test_defense"]);
  });

  it("converts wrong option levels offline and refuses to repair them in normal imports", async () => {
    const raw = parseTestJSON(fs.readFileSync(new URL("../../../../shared/src/testing/fixtures/subclassOptionProgression.json", import.meta.url), "utf8")).c_cleric;
    db.prepare("INSERT OR REPLACE INTO compendium_classes (id,ruleset,name,data_json) VALUES (?,?,?,?)").run(raw.id, "5.5e", raw.name, JSON.stringify(raw));
    const name = raw.levels.find((row: any) => row.level === 1).features.find((feature: any) => feature.id === "level_1_feature_5").name;
    const invalid = { age: 30, gender: "male", progressionSchemaVersion: 3, classes: [{ id: "cleric", classId: raw.id, className: "Cleric", level: 4 }], chosenFeatureChoices: { "classchoice:c_cleric:cc_divine_order": ["cco_protector"] }, chosenOptionals: [name], acquisitionLevels: { [`optional:${name}`]: 5 }, progressionSelectionOccurrences: [{ occurrenceId: "wrong-option-level", kind: "optional", valueId: name, sourceKey: "class:cleric:optionals", classEntryId: "cleric", classLevel: 5, characterLevel: 5 }] };
    const input = { name: "Stuck Cleric", ruleset: "5.5e", level: 4, hpMax: 30, characterData: invalid };
    const refused = await request("POST", "/api/me/characters", { ...input, restoreFromExport: true });
    assert.equal(refused.status, 409);
    const converted = convertBetaCharacterBuild(db, input);
    assert.equal(converted.ok, true, JSON.stringify(converted));
    if (!converted.ok) return;
    const created = await request("POST", "/api/me/characters", { ...converted.character, restoreFromExport: true });
    assert.equal(created.status, 200, JSON.stringify(created.body));
    const row = db.prepare("SELECT character_data_json FROM user_characters WHERE id=?").pluck().get(created.body.id) as string;
    const data = parseTestJSON(row);
    assert.equal(data.acquisitionLevels[`optional:${name}`], 1);
    assert.equal(JSON.parse(row).acquisitionLevels, undefined);
  });

  it("refuses old imports without writing or guessing their ambiguous class ownership", async () => {
    const input = { restoreFromExport: true, name: "Old multiclass", ruleset: "5e", level: 5, hpMax: 35,
      characterData: { age: 30, gender: "male", classes: [{ id: "fighter", className: "Fighter", level: 4 }, { id: "wizard", className: "Wizard", level: 1 }],
        chosenLevelUpFeats: [{ level: 4, type: "asi", abilityBonuses: { str: 2 } }] } };
    const before = db.prepare("SELECT COUNT(*) FROM user_characters").pluck().get();
    const original = JSON.stringify(input);
    const response = await request("POST", "/api/me/characters", input);
    assert.equal(response.status, 409); assert.equal(response.body.code, "character-rebuild-required");
    assert.equal(db.prepare("SELECT COUNT(*) FROM user_characters").pluck().get(), before);
    const converted = convertBetaCharacterBuild(db, input);
    assert.equal(converted.ok, false);
    assert.equal(JSON.stringify(input), original);
  });

  it("creates both 5e Ranger paths and edits and advances an existing original Ranger", async () => {
    const fixture = parseTestJSON(fs.readFileSync(path.resolve("../shared/src/testing/fixtures/characterChoices.json"), "utf8"));
    const ranger = fixture["5e"].find((entry: any) => entry.name === "Ranger");
    db.prepare("INSERT OR REPLACE INTO compendium_classes (id,ruleset,name,data_json) VALUES (?,'5e',?,?)").run(ranger.id, ranger.name, JSON.stringify(ranger));
    for (const level of [1, 5]) {
      for (const original of [false, true]) {
        const characterData: any = { age: 30, gender: "male", progressionSchemaVersion: 3,
          classes: [{ id: "ranger", classId: ranger.id, className: "Ranger", level }],
          chosenOptionals: original ? ["Favored Enemy", "Natural Explorer"] : ["Favored Foe", "Deft Explorer", "Canny"],
          chosenFeatureChoices: original ? { "classfeature:fc_ranger_favored_enemy_1": ["Undead"], "classfeature:fc_ranger_favored_terrain_1": ["Forest"] } : {},
        };
        for (const group of classOptionGroups(ranger, level)) {
          const pick = group.options.find((option: any) => option.names.some((name: string) => characterData.chosenOptionals.includes(name))) ?? group.options[0];
          characterData.chosenFeatureChoices[group.key] = [pick.id];
        }
        const response = await request("POST", "/api/me/characters", { name: "Ranger", ruleset: "5e", level, hpMax: 40, hpCurrent: 30, characterData });
        assert.equal(response.status, 200, JSON.stringify(response.body));
        if (level === 5 && original) {
          const url = `/api/me/characters/${response.body.id}`;
          const revision = () => db.prepare("SELECT updated_at FROM user_characters WHERE id=?").pluck().get(response.body.id);
          const edited = await request("PUT", url, { expectedCharacterRevision: revision(), characterData });
          assert.equal(edited.status, 200, JSON.stringify(edited.body));
          const advanced = await request("PUT", url, { expectedCharacterRevision: revision(), progressionClassEntryId: "ranger", level: 6, hpMax: 46, hpCurrent: 36,
            characterData: { ...characterData, classes: [{ ...characterData.classes[0], level: 6 }], chosenFeatureChoices: { ...characterData.chosenFeatureChoices,
              "classfeature:fc_ranger_favored_enemy_6": ["Fey"], "classfeature:fc_ranger_favored_terrain_6": ["Coast"] } } });
          assert.equal(advanced.status, 200, JSON.stringify(advanced.body));
        }
      }
    }
  });

});
