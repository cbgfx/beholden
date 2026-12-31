/**
 * Campaign and adventure notes are the DM's own: the plot, the villain's real plan, what the party
 * has not worked out yet. Both player apps show shared notes instead and have never fetched these,
 * but every read route used to accept any member of the campaign - so a player could read the DM's
 * notes straight from the API, and the WebSocket pushed each edit to them as it was typed.
 *
 * These tests pin the whole surface: who may read, who may write, and that a note stays inside the
 * campaign and adventure it belongs to.
 */
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import test from "node:test";
import Database from "better-sqlite3";
import express from "express";
import { SCHEMA_SQL } from "../lib/dbSchema.js";
import { zodErrorMiddleware } from "../lib/validate.js";
import { displayNoteTitle } from "../lib/dbConverters.js";
import type { ServerContext } from "../server/context.js";
import { registerNoteRoutes } from "./notes.js";
import { registerPlotBoardRoutes } from "./plotBoard.js";
import { mergeOrder, registerPlotBoardFileRoutes } from "./plotBoardFile.js";
import { registerReorderRoutes } from "./reorder.js";

type Actor = { userId: string; username: string; isAdmin: boolean };

const DM: Actor = { userId: "dm", username: "dm", isAdmin: false };
const PLAYER: Actor = { userId: "player", username: "player", isAdmin: false };
const OUTSIDER: Actor = { userId: "outsider", username: "outsider", isAdmin: false };
const ADMIN: Actor = { userId: "admin", username: "admin", isAdmin: true };

function seedDb(): Database.Database {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  db.function("note_display_title", { deterministic: true }, displayNoteTitle);
  const t = Date.now();

  for (const actor of [DM, PLAYER, OUTSIDER, ADMIN]) {
    db.prepare("INSERT INTO users (id, username, passhash, name, created_at, updated_at) VALUES (?, ?, 'h', ?, ?, ?)")
      .run(actor.userId, actor.username, actor.username, t, t);
  }
  for (const [id, name] of [["camp-1", "Ours"], ["camp-2", "Someone else's"]]) {
    db.prepare("INSERT INTO campaigns (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)").run(id, name, t, t);
  }
  db.prepare("INSERT INTO campaign_membership (id, campaign_id, user_id, role, created_at, updated_at) VALUES ('m1', 'camp-1', 'dm', 'dm', ?, ?)").run(t, t);
  db.prepare("INSERT INTO campaign_membership (id, campaign_id, user_id, role, created_at, updated_at) VALUES ('m2', 'camp-1', 'player', 'player', ?, ?)").run(t, t);
  db.prepare("INSERT INTO campaign_membership (id, campaign_id, user_id, role, created_at, updated_at) VALUES ('m3', 'camp-2', 'outsider', 'dm', ?, ?)").run(t, t);

  db.prepare("INSERT INTO adventures (id, campaign_id, name, sort, created_at, updated_at) VALUES ('adv-1', 'camp-1', 'Chapter One', 1, ?, ?)").run(t, t);
  db.prepare("INSERT INTO adventures (id, campaign_id, name, sort, created_at, updated_at) VALUES ('adv-2', 'camp-2', 'Elsewhere', 1, ?, ?)").run(t, t);
  return db;
}

type Call = (method: string, path: string, body?: unknown) => Promise<{ status: number; body: any }>;

/**
 * Notes go out in one shape, nested as `scope` / `content` / `meta`. The list view sends the same
 * thing with the text left out; it used to send a flat object of its own, so the same note arrived
 * differently depending on which endpoint you asked. These helpers read the wire shape as sent.
 */
const titleOf = (dto: any): string => dto?.content?.title;
const textOf = (dto: any): string => dto?.content?.text;

/** A new card or column, with the id the browser makes up for it. */
let entries = 0;
const entry = (name: string) => ({ id: `client-made-id-${String(++entries).padStart(4, "0")}`, name });
async function addColumn(dm: Call, campaignId: string, name: string) {
  const column = entry(name);
  assert.equal((await dm("POST", `/api/campaigns/${campaignId}/board/columns`, { entries: [column] })).status, 200);
  return column.id;
}

async function withNoteServer(db: Database.Database, run: (call: (actor: Actor) => Call) => Promise<void>) {
  let counter = 0;
  const app = express();
  // The real server allows a 2MB body, so the size a note may be is decided by the route, not
  // by body-parser's much smaller default.
  app.use(express.json({ limit: "2mb" }));
  // The acting user is swapped per request by the header the helper below sets.
  app.use((req, _res, next) => {
    const actorId = String(req.headers["x-test-actor"] ?? "dm");
    const actor = [DM, PLAYER, OUTSIDER, ADMIN].find((entry) => entry.userId === actorId) ?? DM;
    req.user = { ...actor };
    next();
  });
  const ctx = {
    db,
    broadcast: () => {},
    helpers: { now: () => Date.now(), uid: () => `note-${++counter}` },
  } as unknown as ServerContext;
  registerNoteRoutes(app, ctx);
  registerPlotBoardRoutes(app, ctx);
  registerPlotBoardFileRoutes(app, ctx);
  registerReorderRoutes(app, ctx);
  // The real server turns a rejected body into a 400 the same way.
  app.use(zodErrorMiddleware);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as net.AddressInfo).port;

  const call = (actor: Actor): Call => (method, path, body) => new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const request = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path,
        method,
        headers: {
          "x-test-actor": actor.userId,
          ...(payload ? { "content-type": "application/json", "content-length": String(payload.length) } : {}),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk) => chunks.push(chunk as Buffer));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let parsed: unknown = text;
          try { parsed = JSON.parse(text); } catch { /* keep the raw text */ }
          resolve({ status: res.statusCode ?? 0, body: parsed });
        });
      },
    );
    request.on("error", reject);
    if (payload) request.write(payload);
    request.end();
  });

  try {
    await run(call);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test("a note goes through its whole life for the DM", async () => {
  const db = seedDb();
  await withNoteServer(db, async (call) => {
    const dm = call(DM);

    const created = await dm("POST", "/api/campaigns/camp-1/notes", { title: "The cult", text: "They meet at midnight." });
    assert.equal(created.status, 200);
    assert.equal(titleOf(created.body), "The cult");
    assert.equal(created.body.scope.campaignId, "camp-1");
    assert.equal(created.body.scope.adventureId, null);

    const read = await dm("GET", `/api/notes/${created.body.id}`);
    assert.equal(textOf(read.body), "They meet at midnight.");

    const updated = await dm("PUT", `/api/notes/${created.body.id}`, { title: "The cult", text: "Midnight, under the docks." });
    assert.equal(textOf(updated.body), "Midnight, under the docks.");

    const list = await dm("GET", "/api/campaigns/camp-1/notes");
    assert.equal(list.body.length, 1);

    // The compact view is what the panel lists: the same shape, with the body left out.
    const compact = await dm("GET", "/api/campaigns/camp-1/notes?view=list");
    assert.equal(titleOf(compact.body[0]), "The cult");
    assert.equal(textOf(compact.body[0]), "");
    assert.equal(compact.body[0].scope.campaignId, "camp-1");
    assert.equal(compact.body[0].scope.adventureId, null);
    assert.equal(typeof compact.body[0].meta.sort, "number");

    assert.equal((await dm("DELETE", `/api/notes/${created.body.id}`)).status, 200);
    assert.equal((await dm("GET", "/api/campaigns/camp-1/notes")).body.length, 0);
    // A note that is gone cannot be traced back to a campaign, so the guard refuses before the
    // route runs: an unknown id reads as 403 to a DM, not 404. It fails closed, which is the right
    // way round - it just means "not found" is only ever seen by an admin.
    assert.equal((await dm("GET", `/api/notes/${created.body.id}`)).status, 403);
    assert.equal((await call(ADMIN)("GET", `/api/notes/${created.body.id}`)).status, 404);
  });
  db.close();
});

test("an adventure note belongs to that adventure's campaign", async () => {
  const db = seedDb();
  await withNoteServer(db, async (call) => {
    const dm = call(DM);
    const created = await dm("POST", "/api/adventures/adv-1/notes", { title: "Room 4", text: "Trapped chest." });
    assert.equal(created.status, 200);
    assert.equal(created.body.scope.campaignId, "camp-1");
    assert.equal(created.body.scope.adventureId, "adv-1");

    // It is an adventure note, so it stays out of the campaign-level list.
    assert.equal((await dm("GET", "/api/campaigns/camp-1/notes")).body.length, 0);
    assert.equal((await dm("GET", "/api/adventures/adv-1/notes")).body.length, 1);

    assert.equal((await dm("POST", "/api/adventures/no-such-adventure/notes", { text: "x" })).status, 403);
  });
  db.close();
});

test("the DM's notes are not readable by their players", async () => {
  const db = seedDb();
  await withNoteServer(db, async (call) => {
    const note = await call(DM)("POST", "/api/campaigns/camp-1/notes", { title: "Secret", text: "The mayor is the villain." });
    await call(DM)("POST", "/api/adventures/adv-1/notes", { title: "Room 4", text: "Trapped chest." });

    for (const [label, actor] of [["a player in the campaign", PLAYER], ["a DM of another campaign", OUTSIDER]] as const) {
      const as = call(actor);
      for (const path of ["/api/campaigns/camp-1/notes", "/api/campaigns/camp-1/notes?view=list", "/api/adventures/adv-1/notes", `/api/notes/${note.body.id}`]) {
        assert.equal((await as("GET", path)).status, 403, `${label} must not read ${path}`);
      }
      assert.equal((await as("POST", "/api/campaigns/camp-1/notes", { text: "mine now" })).status, 403, label);
      assert.equal((await as("PUT", `/api/notes/${note.body.id}`, { text: "edited" })).status, 403, label);
      assert.equal((await as("DELETE", `/api/notes/${note.body.id}`)).status, 403, label);
      assert.equal((await as("POST", "/api/campaigns/camp-1/notes/reorder", { ids: [note.body.id] })).status, 403, label);
    }

    // The note survived every attempt above.
    assert.equal(textOf((await call(DM)("GET", `/api/notes/${note.body.id}`)).body), "The mayor is the villain.");
    // An admin still sees everything.
    assert.equal((await call(ADMIN)("GET", "/api/campaigns/camp-1/notes")).status, 200);
  });
  db.close();
});

test("reordering only touches notes in the scope it was asked about", async () => {
  const db = seedDb();
  await withNoteServer(db, async (call) => {
    const dm = call(DM);
    const first = (await dm("POST", "/api/campaigns/camp-1/notes", { title: "First", text: "a" })).body;
    const second = (await dm("POST", "/api/campaigns/camp-1/notes", { title: "Second", text: "b" })).body;
    const adventureNote = (await dm("POST", "/api/adventures/adv-1/notes", { title: "Adventure", text: "c" })).body;
    const foreign = (await call(OUTSIDER)("POST", "/api/campaigns/camp-2/notes", { title: "Theirs", text: "d" })).body;

    const rejected = await dm("POST", "/api/campaigns/camp-1/notes/reorder", {
      ids: [second.id, first.id, adventureNote.id, foreign.id],
    });
    assert.equal(rejected.status, 400, "foreign and out-of-scope IDs make the reorder stale");

    const reorder = await dm("POST", "/api/campaigns/camp-1/notes/reorder", {
      ids: [second.id, first.id],
    });
    assert.equal(reorder.status, 200);

    const listed = (await dm("GET", "/api/campaigns/camp-1/notes")).body.map(titleOf);
    assert.deepEqual(listed, ["Second", "First"]);

    // The adventure note and the other campaign's note kept the sort they were given on creation.
    const sortOf = (id: string) => (db.prepare("SELECT sort FROM notes WHERE id = ?").get(id) as { sort: number }).sort;
    assert.equal(sortOf(adventureNote.id), 1, "an adventure note is not reordered by the campaign list");
    assert.equal(sortOf(foreign.id), 1, "another campaign's notes are never touched");
  });
  db.close();
});

test("adventures and their encounters are reordered only as a complete list", async () => {
  const db = seedDb();
  const t = Date.now();
  db.prepare("INSERT INTO adventures (id, campaign_id, name, sort, created_at, updated_at) VALUES ('adv-1b', 'camp-1', 'Chapter Two', 2, ?, ?)").run(t, t);
  for (const [id, sort] of [["enc-1", 1], ["enc-2", 2]] as const) {
    db.prepare("INSERT INTO encounters (id, campaign_id, adventure_id, name, status, sort, created_at, updated_at) VALUES (?, 'camp-1', 'adv-1', ?, 'Open', ?, ?, ?)").run(id, id, sort, t, t);
  }
  const order = (table: string, parent: string, value: string) => db.prepare(`SELECT id FROM ${table} WHERE ${parent} = ? ORDER BY sort`).pluck().all(value);
  await withNoteServer(db, async (call) => {
    const dm = call(DM);
    const chapters = "/api/campaigns/camp-1/adventures/reorder", fights = "/api/adventures/adv-1/encounters/reorder";
    // A list from a browser that has not seen the newest entry, names one twice, or names a stranger's.
    for (const ids of [["adv-1b"], ["adv-1b", "adv-1b"], ["adv-1b", "adv-1", "adv-2"], ["adv-1b", "adv-2"]]) {
      assert.equal((await dm("POST", chapters, { ids })).status, 400, ids.join());
    }
    assert.equal((await dm("POST", fights, { ids: ["enc-2"] })).status, 400);
    assert.deepEqual(order("adventures", "campaign_id", "camp-1"), ["adv-1", "adv-1b"]);

    assert.equal((await dm("POST", chapters, { ids: ["adv-1b", "adv-1"] })).status, 200);
    assert.equal((await dm("POST", fights, { ids: ["enc-2", "enc-1"] })).status, 200);
    assert.deepEqual(order("adventures", "campaign_id", "camp-1"), ["adv-1b", "adv-1"]);
    assert.deepEqual(order("encounters", "adventure_id", "adv-1"), ["enc-2", "enc-1"]);
  });
  db.close();
});

test("a note with no title of its own is listed by its first line", async () => {
  const db = seedDb();
  await withNoteServer(db, async (call) => {
    const dm = call(DM);
    // "Note" is what the editor sends for an untitled note; the display title then follows the text.
    const created = await dm("POST", "/api/campaigns/camp-1/notes", { title: "Note", text: "Ambush at the ford\nThree bandits." });
    assert.equal(titleOf(created.body), "Ambush at the ford");
    assert.equal(created.body.content.titleIsDerived, true, "so an editor knows not to write it back");
    assert.equal(titleOf((await dm("GET", "/api/campaigns/camp-1/notes?view=list")).body[0]), "Ambush at the ford");

    // Editing only the text leaves the note untitled, so its listed title follows the new first line.
    await dm("PUT", `/api/notes/${created.body.id}`, { text: "Ambush at the bridge\nThree bandits." });
    const afterTextEdit = await dm("GET", `/api/notes/${created.body.id}`);
    assert.equal(titleOf(afterTextEdit.body), "Ambush at the bridge");
    assert.equal(afterTextEdit.body.content.titleIsDerived, true);

    // Giving it a title of its own stops it following the text.
    await dm("PUT", `/api/notes/${created.body.id}`, { title: "The ford" });
    const afterTitle = await dm("GET", `/api/notes/${created.body.id}`);
    assert.equal(titleOf(afterTitle.body), "The ford");
    assert.equal(afterTitle.body.content.titleIsDerived, false);
  });
  db.close();
});

test("a note has a size, and something too big is refused rather than stored", async () => {
  const db = seedDb();
  await withNoteServer(db, async (call) => {
    const dm = call(DM);

    const tooMuchText = await dm("POST", "/api/campaigns/camp-1/notes", { title: "Big", text: "x".repeat(200_001) });
    assert.equal(tooMuchText.status, 400);
    assert.match(JSON.stringify(tooMuchText.body), /title|text/i, "the message says which field");

    const tooLongTitle = await dm("POST", "/api/campaigns/camp-1/notes", { title: "t".repeat(501), text: "x" });
    assert.equal(tooLongTitle.status, 400);

    // Nothing was written by either attempt.
    assert.equal((await dm("GET", "/api/campaigns/camp-1/notes")).body.length, 0);

    // A long note is still a perfectly ordinary note.
    const accepted = await dm("POST", "/api/campaigns/camp-1/notes", { title: "Big", text: "x".repeat(100_000) });
    assert.equal(accepted.status, 200);

    // The same limits apply to an edit, and a refused edit leaves the note as it was.
    const refusedEdit = await dm("PUT", `/api/notes/${accepted.body.id}`, { text: "y".repeat(200_001) });
    assert.equal(refusedEdit.status, 400);
    assert.equal(textOf((await dm("GET", `/api/notes/${accepted.body.id}`)).body).length, 100_000);
  });
  db.close();
});

test("the board has columns of its own, holding campaign notes and never adventure notes", async () => {
  const db = seedDb();
  db.pragma("foreign_keys = ON");
  await withNoteServer(db, async (call) => {
    const dm = call(DM);
    const board = "/api/campaigns/camp-1/board";
    const column = async (name: string) => addColumn(dm, "camp-1", name);
    const one = await column("Chapter 1");
    const two = await column("Chapter 2");
    const card = async (title: string, boardColumnId?: string) =>
      (await dm("POST", "/api/campaigns/camp-1/notes", { title, boardColumnId })).body.id as string;
    const a = await card("A");
    await card("B", one);
    const c = await card("C", one);
    const adventureNote = (await dm("POST", "/api/adventures/adv-1/notes", { title: "Not here" })).body.id;
    const read = async () => {
      const { columns, notes } = (await dm("GET", board)).body;
      const inColumn = (id: string | null) => notes.filter((note: any) => note.content.boardColumnId === id).map(titleOf).join("");
      return [["", inColumn(null)], ...columns.map((entry: any) => [entry.name, inColumn(entry.id)])];
    };
    assert.deepEqual(await read(), [["", "A"], ["Chapter 1", "BC"], ["Chapter 2", ""]]);

    // Dropped in front of a card, marked done, edited: it stays where it is and stays done.
    assert.equal((await dm("PUT", `/api/notes/${a}`, { done: true })).body.content.done, true);
    assert.equal((await dm("POST", `/api/notes/${a}/move`, { columnId: one, beforeId: c })).status, 200);
    assert.equal((await dm("PUT", `/api/notes/${a}`, { text: "Edited" })).body.content.done, true);
    assert.deepEqual(await read(), [["", ""], ["Chapter 1", "BAC"], ["Chapter 2", ""]]);
    assert.equal((await dm("POST", `/api/notes/${adventureNote}/move`, { columnId: one })).status, 400);

    await dm("PUT", `${board}/columns/${two}`, { name: "Finale" });
    assert.equal((await dm("POST", `${board}/columns/reorder`, { ids: [two] })).status, 400);
    await dm("POST", `${board}/columns/reorder`, { ids: [two, one] });
    assert.deepEqual((await read()).map(([name]) => name), ["", "Finale", "Chapter 1"]);

    // Columns are shown or hidden on the campaign page one by one, or all but one at once.
    const hidden = async () => (await dm("GET", `${board}/columns`)).body.filter((entry: any) => entry.hidden).map((entry: any) => entry.name);
    await dm("PUT", `${board}/columns/${one}`, { hidden: true });
    await dm("PUT", `${board}/columns/${one}`, { name: "Chapter 1" });
    assert.deepEqual(await hidden(), ["Chapter 1"], "renaming leaves it hidden");
    await dm("PUT", `${board}/columns/${one}`, { hidden: false });
    assert.deepEqual(await hidden(), []);
    // The lists the campaign page reads say which column each note is in.
    const listed = (await dm("GET", "/api/campaigns/camp-1/notes?view=list")).body;
    assert.ok(listed.length === 3 && listed.every((note: any) => note.content.boardColumnId === one));

    // Deleting a column deletes the notes in it, and only those.
    await card("Kept");
    await card("Also kept", two);
    await dm("DELETE", `${board}/columns/${one}`);
    assert.deepEqual(await read(), [["", "Kept"], ["Finale", "Also kept"]]);
    assert.equal(db.prepare("SELECT COUNT(*) FROM notes WHERE id = ?").pluck().get(a), 0);
    assert.equal((await dm("GET", `/api/notes/${adventureNote}`)).status, 200);
    assert.equal(db.prepare("SELECT COUNT(*) FROM adventures WHERE campaign_id = 'camp-1'").pluck().get(), 1);
  });
});

test("the board is the DM's alone and stays inside one campaign", async () => {
  const db = seedDb();
  await withNoteServer(db, async (call) => {
    const board = "/api/campaigns/camp-1/board";
    const column = await addColumn(call(DM), "camp-1", "Mine");
    const id = (await call(DM)("POST", "/api/campaigns/camp-1/notes", { title: "Secret" })).body.id;
    for (const actor of [PLAYER, OUTSIDER]) {
      const as = call(actor);
      for (const [method, path, body] of [
        ["GET", board], ["GET", `${board}/columns`], ["POST", `${board}/columns`, { entries: [entry("x")] }], ["POST", `${board}/cards`, { columnId: null, entries: [entry("x")] }], ["PUT", `${board}/columns/${column}`, { name: "x" }],
        ["DELETE", `${board}/columns/${column}`], ["POST", `${board}/columns/reorder`, { ids: [column] }], ["POST", `/api/notes/${id}/move`, { columnId: column }],
      ] as const) assert.equal((await as(method, path, body)).status, 403, `${method} ${path}`);
    }
    // The other campaign's DM cannot reach this column through their own campaign.
    const other = call(OUTSIDER);
    assert.equal((await other("PUT", `/api/campaigns/camp-2/board/columns/${column}`, { name: "x" })).status, 404);
    assert.equal((await other("DELETE", `/api/campaigns/camp-2/board/columns/${column}`)).status, 404);
    assert.equal((await other("POST", "/api/campaigns/camp-2/notes", { title: "x", boardColumnId: column })).status, 400);
    const theirs = (await other("POST", "/api/campaigns/camp-2/notes", { title: "x" })).body.id;
    assert.equal((await other("POST", `/api/notes/${theirs}/move`, { columnId: column })).status, 400);
  });
});

test("a board file carries the whole board to another campaign, and importing it again changes nothing", async () => {
  const db = seedDb();
  db.pragma("foreign_keys = ON");
  db.prepare("INSERT INTO campaign_membership (id, campaign_id, user_id, role, created_at, updated_at) VALUES ('m4', 'camp-2', 'dm', 'dm', 1, 1)").run();
  await withNoteServer(db, async (call) => {
    const dm = call(DM);
    const from = "/api/campaigns/camp-1";
    const to = "/api/campaigns/camp-2";
    const one = await addColumn(dm, "camp-1", "Chapter 1");
    const empty = await addColumn(dm, "camp-1", "Empty");
    await dm("PUT", `${from}/board/columns/${one}`, { hidden: true });
    const a = (await dm("POST", `${from}/notes`, { title: "World truths", text: "Magic is fading." })).body.id;
    const b = (await dm("POST", `${from}/notes`, { title: "B", text: "- [x] Seen", boardColumnId: one })).body.id;
    const c = (await dm("POST", `${from}/notes`, { text: "First line names it", boardColumnId: one })).body.id;
    await dm("PUT", `/api/notes/${b}`, { done: true });
    await dm("POST", "/api/adventures/adv-1/notes", { title: "Adventure note" });

    const file = (await dm("GET", `${from}/board/export`)).body;
    assert.deepEqual(file, {
      format: "beholden.board", version: 1,
      board: {
        cards: [{ id: a, title: "World truths", text: "Magic is fading.", done: false }],
        columns: [
          { id: one, name: "Chapter 1", hidden: true, cards: [{ id: b, title: "B", text: "- [x] Seen", done: true }, { id: c, title: "Note", text: "First line names it", done: false }] },
          { id: empty, name: "Empty", hidden: false, cards: [] },
        ],
      },
    });
    // On the same board, and on another one, where the ids belong to someone else's cards.
    assert.deepEqual((await dm("POST", `${from}/board/import`, file)).body, { columns: 0, cards: 0, updated: 0, unchanged: 3 });
    assert.deepEqual((await dm("POST", `${to}/board/import`, file)).body, { columns: 2, cards: 3, updated: 0, unchanged: 0 });
    assert.deepEqual((await dm("POST", `${to}/board/import`, file)).body, { columns: 0, cards: 0, updated: 0, unchanged: 3 });
    const withoutIds = (value: unknown) => JSON.parse(JSON.stringify(value, (key, entry) => (key === "id" ? undefined : entry)));
    const copy = (await dm("GET", `${to}/board/export`)).body;
    assert.deepEqual(withoutIds(copy), withoutIds(file));
    assert.notEqual(copy.board.cards[0].id, a);
    assert.deepEqual((await dm("GET", `${from}/board/export`)).body, file, "the first campaign is untouched");

    // New cards for a column that is already there join it, whatever its capitals.
    const more = { format: "beholden.board", version: 1, board: { columns: [{ name: " chapter 1", cards: [{ title: "C" }] }] } };
    assert.deepEqual((await dm("POST", `${to}/board/import`, more)).body, { columns: 0, cards: 1, updated: 0, unchanged: 0 });
    assert.deepEqual((await dm("GET", `${to}/board/export`)).body.board.columns[0].cards.map((card: any) => card.title), ["B", "Note", "C"]);
  });
});

test("a rewritten board updates its own cards and columns, and leaves alone what it does not mention", async () => {
  const db = seedDb();
  db.pragma("foreign_keys = ON");
  await withNoteServer(db, async (call) => {
    const dm = call(DM);
    const url = "/api/campaigns/camp-1/board";
    const column = async (name: string) => addColumn(dm, "camp-1", name);
    const one = await column("Chapter 1");
    const two = await column("Chapter 2");
    const card = async (title: string, boardColumnId: string) =>
      (await dm("POST", "/api/campaigns/camp-1/notes", { title, text: `About ${title}`, boardColumnId })).body.id as string;
    const [a, b, c] = [await card("A", one), await card("B", one), await card("C", one)];
    const d = await card("D", two);
    const adventureNote = (await dm("POST", "/api/adventures/adv-1/notes", { title: "Not a card" })).body.id;

    const rewritten = { format: "beholden.board", version: 1, board: { columns: [
      { id: two, name: "Finale", cards: [{ id: a, title: "A, rewritten" }, { id: d, text: "New text", done: true }] },
      { id: one, name: "Chapter 1", cards: [{ id: c }, { title: "New" }, { id: adventureNote, title: "Added, not taken" }] },
    ] } };
    assert.deepEqual((await dm("POST", `${url}/import`, rewritten)).body, { columns: 0, cards: 2, updated: 3, unchanged: 1 });
    const { board } = (await dm("GET", `${url}/export`)).body;
    assert.deepEqual(board.columns.map((entry: any) => [entry.id, entry.name]), [[two, "Finale"], [one, "Chapter 1"]]);
    assert.deepEqual(board.columns[0].cards, [
      { id: a, title: "A, rewritten", text: "About A", done: false },
      { id: d, title: "D", text: "New text", done: true },
    ]);
    assert.deepEqual(board.columns[1].cards.map((entry: any) => entry.title), ["B", "C", "New", "Added, not taken"]);
    assert.equal(board.columns[1].cards[0].id, b);
    assert.equal((await dm("GET", "/api/adventures/adv-1/notes")).body.length, 1);
  });
});

test("a file's order is fitted into the board's", () => {
  const merge = (current: string, file: string, added = "") => mergeOrder([...current], [...file], (id) => added.includes(id)).join("");
  assert.equal(merge("abc", "cab"), "cab");
  assert.equal(merge("abcd", "ac"), "abcd", "already in order");
  assert.equal(merge("abcd", "db"), "acdb");
  assert.equal(merge("abc", "axb", "x"), "axbc");
  assert.equal(merge("abc", "xb", "x"), "axbc");
  assert.equal(merge("abc", "xy", "xy"), "abcxy");
});

test("a bad board file says what is wrong and imports nothing, and only the DM may use one", async () => {
  const db = seedDb();
  await withNoteServer(db, async (call) => {
    const url = "/api/campaigns/camp-1/board";
    const file = (board: unknown) => ({ format: "beholden.board", version: 1, board });
    for (const [body, message] of [
      [{ format: "beholden.adventure", version: 2, adventure: {} }, /not a plot board file/u],
      [{ ...file({}), version: 9 }, /not supported/u],
      [file({ cards: [{ title: "Fine" }], columns: [{ name: "A", notes: [] }] }), /board\.columns\.0: .*notes/u],
      [file({ cards: [{ title: "Fine" }, { title: " " }] }), /board\.cards\.1: A card needs a title or text/u],
      [file({ cards: [{ id: "x", title: "One" }], columns: [{ name: "A", cards: [{ id: "x", title: "Two" }] }] }), /Two cards have the id "x"/u],
    ] as const) {
      const response = await call(DM)("POST", `${url}/import`, body);
      assert.equal(response.status, 400);
      assert.match(response.body.message, message);
    }
    assert.equal(db.prepare("SELECT COUNT(*) FROM notes").pluck().get(), 0);
    assert.equal((await call(PLAYER)("GET", `${url}/export`)).status, 403);
    assert.equal((await call(PLAYER)("POST", `${url}/import`, file({}))).status, 403);
  });
});

test("several cards are added in order, all or none, and only once however often they are sent", async () => {
  const db = seedDb();
  await withNoteServer(db, async (call) => {
    const dm = call(DM);
    const board = "/api/campaigns/camp-1/board";
    const column = await addColumn(dm, "camp-1", "Chapter 1");
    const cards = Array.from({ length: 40 }, (_, index) => entry(`Card ${index}`));
    const titles = async () => (await dm("GET", board)).body.notes.map(titleOf);
    assert.equal((await dm("POST", `${board}/cards`, { columnId: column, entries: cards })).status, 200);
    // The reply got lost, so the browser sends the same cards again.
    assert.equal((await dm("POST", `${board}/cards`, { columnId: column, entries: cards })).status, 200);
    assert.deepEqual(await titles(), cards.map((card) => card.name));

    // One bad line in the middle: nothing of it is kept.
    const bad = [entry("Good"), entry("x".repeat(201)), entry("Also good")];
    assert.equal((await dm("POST", `${board}/cards`, { columnId: column, entries: bad })).status, 400);
    assert.equal((await dm("POST", `${board}/cards`, { columnId: "gone", entries: [entry("Good")] })).status, 400);
    assert.equal((await titles()).length, cards.length);
  });
});

test("a text written over an outdated version is refused, and the title is not in its way", async () => {
  await withNoteServer(seedDb(), async (call) => {
    const dm = call(DM);
    const { id } = (await dm("POST", "/api/campaigns/camp-1/notes", { title: "Plot", text: "First" })).body;
    const save = (body: unknown) => dm("PUT", `/api/notes/${id}`, body);
    assert.equal((await save({ text: "From the laptop", previousText: "First" })).status, 200);
    const refused = await save({ text: "From the tablet", previousText: "First" });
    assert.equal(refused.status, 409);
    assert.equal(refused.body.code, "note-conflict");
    assert.equal(textOf((await dm("GET", `/api/notes/${id}`)).body), "From the laptop");
    assert.equal((await save({ title: "Renamed" })).status, 200);
    // Sent again after a lost reply: it already says this, so there is nothing to refuse.
    assert.equal((await save({ text: "From the laptop", previousText: "First" })).status, 200);
    assert.equal((await save({ text: "From the tablet", previousText: "From the laptop" })).status, 200);
  });
});
