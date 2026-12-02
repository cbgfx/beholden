#!/usr/bin/env node
import assert from "node:assert/strict";
import { createServer } from "node:http";
import Database from "better-sqlite3";
import express from "express";
import { register } from "tsx/esm/api";

// Exercise the source routes and serializers used by the server, with disposable data.
const unregister = register();
const [{ SCHEMA_SQL }, { displayNoteTitle }, { registerNoteRoutes }, { registerTreasureRoutes }, { sendWsEvent }] = await Promise.all([
  import("../../server/src/lib/dbSchema.ts"), import("../../server/src/lib/dbConverters.ts"),
  import("../../server/src/routes/notes.ts"), import("../../server/src/routes/treasure/core.ts"), import("../../server/src/server/ws.ts"),
]);
const db = new Database(":memory:");
db.exec(SCHEMA_SQL);
db.function("note_display_title", { deterministic: true }, displayNoteTitle);
const timestamp = 1_700_000_000_000;
db.prepare("INSERT INTO campaigns (id, name, created_at, updated_at) VALUES ('c_1', 'Campaign', ?, ?)").run(timestamp, timestamp);
db.prepare("INSERT INTO notes (id, campaign_id, title, text, created_at, updated_at) VALUES ('n_1', 'c_1', 'Important Note', ?, ?, ?)").run("x".repeat(1200), timestamp, timestamp);
db.prepare("INSERT INTO treasure (id, campaign_id, name, text, created_at, updated_at) VALUES ('t_1', 'c_1', 'Treasure', ?, ?, ?)").run("x".repeat(1600), timestamp, timestamp);
const app = express();
app.use((req, _res, next) => { req.user = { userId: "budget-admin", username: "budget-admin", isAdmin: true }; next(); });
const ctx = { db, helpers: { now: () => timestamp, uid: () => "unused" }, broadcast: () => {} };
registerNoteRoutes(app, ctx);
registerTreasureRoutes(app, ctx);
const server = createServer(app);
try {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const read = async (route) => {
    const response = await fetch(origin + route);
    assert.equal(response.status, 200, route);
    const text = await response.text();
    const rows = JSON.parse(text);
    assert.equal(rows.length, 1, "the budget must measure a real row, not an empty list");
    return { row: rows[0], bytes: Buffer.byteLength(text, "utf8") };
  };
  const [noteFull, noteList, treasureFull, treasureList] = await Promise.all([
    read("/api/campaigns/c_1/notes"), read("/api/campaigns/c_1/notes?view=list"),
    read("/api/campaigns/c_1/treasure"), read("/api/campaigns/c_1/treasure?view=list"),
  ]);
  assert.equal(noteFull.row.content.text.length, 1200);
  assert.equal(noteList.row.id, "n_1");
  assert.equal(noteList.row.content.text, "");
  assert.equal(treasureFull.row.entry.text.length, 1600);
  assert.equal(treasureList.row.id, "t_1");
  assert.equal(treasureList.row.name, "Treasure");
  assert(noteList.bytes <= noteFull.bytes * 0.35, `notes list budget exceeded: ${noteList.bytes}B / ${noteFull.bytes}B`);
  assert(treasureList.bytes <= treasureFull.bytes * 0.30, `treasure list budget exceeded: ${treasureList.bytes}B / ${treasureFull.bytes}B`);
  const messages = [];
  sendWsEvent({ readyState: 1, OPEN: 1, send: (message) => messages.push(message) }, "encounter:combatantsDelta", { encounterId: "e_1", action: "refresh" });
  assert.equal(messages.length, 1);
  assert.deepEqual(JSON.parse(messages[0]), { type: "encounter:combatantsDelta", payload: { encounterId: "e_1", action: "refresh" } });
  const refreshBytes = Buffer.byteLength(messages[0], "utf8");
  assert(refreshBytes <= 120, `combatants refresh budget exceeded: ${refreshBytes}B > 120B`);
  console.log(`ok: actual notes list ${noteList.bytes}B (full ${noteFull.bytes}B)`);
  console.log(`ok: actual treasure list ${treasureList.bytes}B (full ${treasureFull.bytes}B)`);
  console.log(`ok: production WebSocket refresh serialization ${refreshBytes}B`);
} finally {
  server.closeAllConnections();
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  db.close();
  await unregister();
}
