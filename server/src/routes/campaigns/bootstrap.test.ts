import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import express from "express";
import { openDb } from "../../lib/db.js";
import type { ServerContext } from "../../server/context.js";
import { registerCampaignBootstrapRoute } from "./bootstrap.js";

test("campaign bootstrap enforces access and returns its stable collection shape", async (t) => {
  const db = openDb(":memory:");
  const now = Date.now();
  db.prepare(`
    INSERT INTO campaigns (id, name, color, image_url, shared_notes, created_at, updated_at)
    VALUES ('campaign-1', 'Test', NULL, NULL, '', ?, ?)
  `).run(now, now);
  db.prepare(`
    INSERT INTO notes (id, campaign_id, adventure_id, title, text, sort, created_at, updated_at)
    VALUES ('note-1', 'campaign-1', NULL, 'Note', '\n# Inferred title\nBody', 1, ?, ?)
  `).run(now, now);
  db.exec(`
    INSERT INTO board_columns (id,campaign_id,name,hidden,sort,created_at) VALUES ('second','campaign-1','Chapter 2',1,2,1),('first','campaign-1','Chapter 1',0,1,1);
    UPDATE notes SET board_column_id = 'second' WHERE id = 'note-1';
  `);
  db.prepare("UPDATE campaigns SET ruleset = '5e' WHERE id = 'campaign-1'").run();
  const insertItem = db.prepare("INSERT INTO compendium_items (id,ruleset,name,data_json) VALUES ('dual',?,?,?)");
  insertItem.run("5e", "Old edition", "{}");
  insertItem.run("5.5e", "New edition", "{}");
  db.exec("INSERT INTO treasure (id,campaign_id,source,item_id,name,text,qty,sort,created_at,updated_at) VALUES ('loot','campaign-1','compendium','dual','Saved name','',1,1,1,1)");
  db.exec(`
    INSERT INTO users (id,username,passhash,name,created_at,updated_at) VALUES ('owner','owner','x','Owner',1,1);
    INSERT INTO binders (id,owner_user_id,name,name_key,created_at,updated_at) VALUES ('binder','owner','World','world',1,1);
    UPDATE campaigns SET binder_id = 'binder' WHERE id = 'campaign-1';
    INSERT INTO binder_records (id,binder_id,record_type,name,name_key,visibility,created_at,updated_at)
      VALUES ('knight','binder','mortal','Knight','knight','dm',1,1);
    INSERT INTO mortals (id,mortal_type,image_url,image_updated_at,created_at,updated_at)
      VALUES ('knight','npc','/binder-mortal-images/knight.webp',42,1,1);
    INSERT INTO inpcs (id,campaign_id,binder_mortal_id,name,friendly,hp_max,hp_current,ac,created_at,updated_at)
      VALUES ('npc','campaign-1','knight','Knight',1,52,52,18,1,1);
  `);
  t.after(() => db.close());

  const app = express();
  app.use((req, _res, next) => {
    req.user = req.header("x-test-user") === "admin"
      ? { userId: "admin", username: "admin", isAdmin: true }
      : { userId: "outsider", username: "outsider", isAdmin: false };
    next();
  });
  registerCampaignBootstrapRoute(app, { db } as unknown as ServerContext);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  const address = server.address();
  assert(address && typeof address === "object");
  const url = `http://127.0.0.1:${address.port}/api/campaigns/campaign-1/bootstrap`;

  const forbidden = await fetch(url, { headers: { "x-test-user": "outsider" } });
  assert.equal(forbidden.status, 403);

  const allowed = await fetch(url, { headers: { "x-test-user": "admin" } });
  assert.equal(allowed.status, 200);
  const body = await allowed.json() as Record<string, unknown>;
  assert.deepEqual(Object.keys(body).sort(), ["adventures", "boardColumns", "inpcs", "notes", "players", "treasure"]);
  for (const value of Object.values(body)) assert(Array.isArray(value));
  const [npc] = body.inpcs as Array<{ imageUrl: string }>;
  assert.equal(npc?.imageUrl, "/binder-mortal-images/knight.webp?v=42");
  // Notes go out in the same nested shape everywhere, with the text left out of a list view.
  const note = (body.notes as Array<{ content: { title: string; text: string; titleIsDerived: boolean } }>)[0];
  assert.equal(note?.content.title, "Inferred title");
  assert.equal(note?.content.text, "");
  assert.equal(note?.content.titleIsDerived, true);

  // The page groups its notes by these, so both the columns and the link to them have to be there.
  assert.deepEqual(body.boardColumns, [{ id: "first", name: "Chapter 1", hidden: false }, { id: "second", name: "Chapter 2", hidden: true }]);
  assert.equal((note?.content as { boardColumnId?: string } | undefined)?.boardColumnId, "second");

  const treasure = body.treasure as Array<{ name: string }>;
  assert.deepEqual(treasure.map((entry) => entry.name), ["Saved name"]);

  const missing = await fetch(url.replace("campaign-1", "missing"), { headers: { "x-test-user": "admin" } });
  assert.equal(missing.status, 404);
});
