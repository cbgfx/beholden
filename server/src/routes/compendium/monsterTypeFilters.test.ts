import assert from "node:assert/strict";
import { test } from "node:test";
import express from "express";
import type { AddressInfo } from "node:net";
import { openDb } from "../../lib/db.js";
import { registerMonsterRoutes } from "./monsters.js";
import type { ServerContext } from "../../server/context.js";

test("monster facets and filters reconcile legacy case/plural variants and expose unrestricted habitats", async () => {
  const db = openDb(":memory:");
  for (const [index, type] of ["Humanoid", "humanoid", "humanoids", "Giant", "Giants"].entries()) {
    db.prepare("INSERT INTO compendium_monsters(id,ruleset,name,name_key,type_key,environment,data_json) VALUES (?,'5e',?,?,?,'any','{}')").run(`m${index}`, `Monster ${index}`, `monster ${index}`, type);
  }
  const app = express(); registerMonsterRoutes(app, { db } as ServerContext, (_req, _res, next) => next());
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const facets = await (await fetch(`${base}/api/compendium/monsters/facets`)).json() as { types: string[]; environments: string[] };
    assert.deepEqual(facets.types, ["giant", "humanoid"]);
    assert.deepEqual(facets.environments, ["any"]);
    const rows = await (await fetch(`${base}/api/compendium/search?types=humanoid&env=any&withTotal=1`)).json() as { total: number };
    assert.equal(rows.total, 3);
  } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); db.close(); }
});
