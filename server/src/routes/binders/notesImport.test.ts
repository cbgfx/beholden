import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import express from "express";
import multer from "multer";
import { openDb } from "../../lib/db.js";
import type { ServerContext } from "../../server/context.js";
import { registerBinderRoutes } from "./core.js";

test("an uploaded export offers its own Binder only to people who may edit it, and writes notes there", async () => {
  const db = openDb(":memory:");
  const sql = (text: string) => db.prepare(text).run();
  for (const id of ["owner", "other"]) sql(`INSERT INTO users (id,username,passhash,name,is_admin,created_at,updated_at) VALUES ('${id}','${id}','h','${id}',0,1,1)`);
  sql("INSERT INTO binders (id,owner_user_id,name,name_key,color,current_date_text,current_date_sort,created_at,updated_at) VALUES ('b','owner','Tarentha','tarentha','#38b6ff','1',1,1,1)");
  sql("INSERT INTO campaigns (id,name,binder_id,created_at,updated_at) VALUES ('c','Frozen','b',1,1)");
  // Both are DMs somewhere, so both may use the import; only the owner may edit this Binder.
  sql("INSERT INTO campaign_membership VALUES ('m1','c','owner','dm',1,1)");
  sql("INSERT INTO campaigns (id,name,created_at,updated_at) VALUES ('d','Elsewhere',1,1)");
  sql("INSERT INTO campaign_membership VALUES ('m2','d','other','dm',1,1)");
  sql("INSERT INTO binder_records (id,binder_id,record_type,name,name_key,visibility,created_at,updated_at) VALUES ('aela','b','mortal','Aela','aela','dm',1,1)");
  sql("INSERT INTO mortals (id,gender,life_status,mortal_type,description,created_at,updated_at) VALUES ('aela','female','alive','npc','old',1,1)");
  let userId = "other";
  const app = express();
  app.use((req, _res, next) => { req.user = { userId, isAdmin: false } as NonNullable<typeof req.user>; next(); });
  registerBinderRoutes(app, {
    db, upload: multer({ storage: multer.memoryStorage() }), broadcast: () => {},
    helpers: { uid: randomUUID, now: () => 100, normalizeKey: (value: string) => value.toLowerCase() },
  } as unknown as ServerContext);
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/binders`;
  const send = (path: string, document: unknown, notesMode?: string) => {
    const body = new FormData();
    body.append("file", new Blob([JSON.stringify(document)], { type: "application/json" }), "binder.json");
    if (notesMode) body.append("notesMode", notesMode);
    return fetch(`${base}${path}`, { method: "POST", body });
  };
  const note = () => db.prepare("SELECT description FROM mortals WHERE id='aela'").pluck().get();
  try {
    userId = "owner";
    const document = await (await fetch(`${base}/b/export`)).json() as { data: { mortals: Array<Record<string, unknown>> } };
    document.data.mortals[0]!.description = "new";
    const preview = await (await send("/import/preview", document)).json() as { existing: unknown };
    assert.deepEqual(preview.existing, { binderId: "b", name: "Tarentha", changed: 1, editedSince: [] });

    userId = "other";
    assert.equal((await (await send("/import/preview", document)).json() as { existing: unknown }).existing, null);
    assert.equal((await send("/import", document, "replace")).status, 404);
    assert.equal(note(), "old");

    userId = "owner";
    assert.equal((await send("/import", document, "wrong")).status, 400);
    assert.deepEqual(await (await send("/import", document, "update")).json(), { binderId: "b", name: "Tarentha", updated: 1, kept: 0 });
    assert.equal(note(), "new");
    assert.equal(db.prepare("SELECT count(*) FROM binders").pluck().get(), 1);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }
});
