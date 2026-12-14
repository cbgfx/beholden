/** GET /api/compendium/spell-conditions: both apps build their spell conditions from this answer. */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import Database from "better-sqlite3";
import { SCHEMA_SQL } from "../../lib/dbSchema.js";
import { signToken, testAuth } from "../../tests/helpers/testAuth.js";
import { importNativeCompendiumBatch } from "../../services/compendium/nativeCompendium.js";
import { batch } from "../../services/compendium/nativeCompendium.fixtures.js";
import { registerSpellRoutes } from "./spells.js";
import type { ServerContext } from "../../server/context.js";

describe("GET /api/compendium/spell-conditions", () => {
  let server: Server;
  let db: Database.Database;
  const token = signToken({ userId: "test-dm", username: "dm", isAdmin: true });

  async function conditions(query = "", authorized = true) {
    const { port } = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${port}/api/compendium/spell-conditions${query}`, {
      headers: authorized ? { Authorization: `Bearer ${token}` } : {},
    });
    return { status: response.status, body: response.ok ? await response.json() as Array<Record<string, unknown>> : [] };
  }

  before(async () => {
    db = new Database(":memory:");
    db.exec(SCHEMA_SQL);
    const spell = { level: 1, description: ["Test spell."] };
    importNativeCompendiumBatch(db, batch("spells", [
      { ...spell, id: "s_hex", ruleset: "5.5e", name: "Hex", concentrationCondition: "hexed", conditionOptions: { name: "Hexed", repeatablePerCaster: true, selectAbility: true } },
      { ...spell, id: "s_mage_armor", ruleset: "5.5e", name: "Mage Armor", selfCastCondition: "mage_armor", conditionOptions: { name: "Mage Armor", unarmoredAc: { base: 13, ability: "dex" } } },
      { ...spell, id: "s_mage_armor", ruleset: "5e", name: "Mage Armor", selfCastCondition: "mage_armor", conditionOptions: { name: "Mage Armor", unarmoredAc: { base: 14, ability: "dex" } } },
      { ...spell, id: "s_plain", ruleset: "5.5e", name: "Plain" },
    ]));
    const app = express();
    app.use(testAuth);
    registerSpellRoutes(app, { db } as unknown as ServerContext, (_req, _res, next) => next());
    await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", () => resolve()); });
  });

  after(async () => {
    await new Promise<void>((resolve) => { server.close(() => resolve()); });
    db.close();
  });

  it("describes each condition from its spell", async () => {
    const { body } = await conditions("?ruleset=5.5e");
    assert.deepEqual(body, [
      { key: "hexed", name: "Hexed", needsCaster: true, repeatablePerCaster: true, selectAbility: true, unarmoredAc: null },
      { key: "mage_armor", name: "Mage Armor", needsCaster: false, repeatablePerCaster: false, selectAbility: false, unarmoredAc: { base: 13, ability: "dex" } },
    ]);
  });

  it("prefers the asked ruleset and fills in what it lacks from the other", async () => {
    const { body } = await conditions("?ruleset=5e");
    assert.deepEqual(body.map((row) => row.key).sort(), ["hexed", "mage_armor"]);
    assert.deepEqual(body.find((row) => row.key === "mage_armor")?.unarmoredAc, { base: 14, ability: "dex" });
  });

  it("returns both condition types when a spell defines both", async () => {
    importNativeCompendiumBatch(db, batch("spells", [{
      id: "s_dual", ruleset: "5.5e", name: "Dual Spell", level: 1, description: ["Test spell."],
      concentrationCondition: "dual_target", selfCastCondition: "dual_self",
    }]));
    const { body } = await conditions();
    assert.equal(body.find((row) => row.key === "dual_target")?.needsCaster, true);
    assert.equal(body.find((row) => row.key === "dual_self")?.needsCaster, false);
  });

  it("requires a signed-in user", async () => {
    assert.equal((await conditions("", false)).status, 401);
  });
});
