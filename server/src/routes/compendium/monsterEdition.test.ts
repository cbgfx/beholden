import assert from "node:assert/strict";
import { test } from "node:test";
import express from "express";
import type { AddressInfo } from "node:net";
import { openDb } from "../../lib/db.js";
import { registerMonsterRoutes } from "./monsters.js";
import type { ServerContext } from "../../server/context.js";

test("a monster in both editions loads in the preferred one, and one in a single edition always loads", async () => {
  const db = openDb(":memory:");
  const add = db.prepare("INSERT INTO compendium_monsters(id,ruleset,name,name_key,type_key,environment,data_json) VALUES (?,?,?,?,'beast','any',?)");
  for (const [id, ruleset, name] of [["m_wolf", "5e", "Old Wolf"], ["m_wolf", "5.5e", "New Wolf"], ["m_bear", "5e", "Old Bear"]] as const) {
    add.run(id, ruleset, name, name.toLowerCase(), JSON.stringify({ id, ruleset, name }));
  }
  const app = express();
  registerMonsterRoutes(app, { db } as ServerContext, (_req, _res, next) => next());
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const get = async (path: string) => {
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/compendium/monsters/${path}`);
    return { status: response.status, name: ((await response.json()) as { name?: string }).name };
  };
  try {
    assert.deepEqual(await get("m_wolf?preferRuleset=5e&view=metrics"), { status: 200, name: "Old Wolf" });
    assert.deepEqual(await get("m_wolf?preferRuleset=5.5e&view=metrics"), { status: 200, name: "New Wolf" });
    assert.deepEqual(await get("m_bear?preferRuleset=5.5e&view=metrics"), { status: 200, name: "Old Bear" });
    assert.equal((await get("m_wolf")).status, 409, "without an edition there is still no guessing");
    assert.equal((await get("m_bear?ruleset=5.5e")).status, 404, "an exact edition stays exact");
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  }
});
