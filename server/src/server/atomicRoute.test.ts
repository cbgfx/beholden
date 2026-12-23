import assert from "node:assert/strict";
import { test } from "node:test";
import http from "node:http";
import type { AddressInfo } from "node:net";
import Database from "better-sqlite3";
import express from "express";
import { afterCommit, atomic, beforeCommit, commitAware } from "./atomicRoute.js";
import type { ServerContext } from "./context.js";

test("an atomic route saves everything or nothing, and tells others only what was saved", async () => {
  const db = new Database(":memory:");
  db.exec("CREATE TABLE notes (text TEXT NOT NULL)");
  const told: string[] = [];
  const ctx = commitAware({ db, broadcast: (type: string) => { told.push(type); } } as unknown as ServerContext);
  const write = (text: string | null) => db.prepare("INSERT INTO notes VALUES (?)").run(text);
  const saved = () => db.prepare("SELECT text FROM notes ORDER BY rowid").pluck().all();

  const app = express();
  app.post("/ok", atomic(db, (_req, res) => {
    beforeCommit(res, () => write("history"));
    write("one");
    ctx.broadcast("saved" as never, {} as never);
    assert.deepEqual(told, [], "nobody hears of it before it is saved");
    res.status(201).json({ ok: true });
  }));
  app.post("/refused", atomic(db, (_req, res) => {
    beforeCommit(res, () => write("history of nothing"));
    write("half");
    ctx.broadcast("refused" as never, {} as never);
    res.status(409).json({ ok: false, message: "No." });
  }));
  app.post("/broken", atomic(db, (_req, res) => {
    write("half");
    afterCommit(() => told.push("broken"));
    res.json({ ok: true });
    write(null);
  }));
  // The history entry is part of the save: if it can't be written, neither is the change.
  app.post("/no-history", atomic(db, (_req, res) => {
    beforeCommit(res, () => write(null));
    write("half");
    res.json({ ok: true });
  }));
  app.use(((_error, _req, res, _next) => { res.status(500).json({ ok: false }); }) as express.ErrorRequestHandler);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const post = async (path: string) => {
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, { method: "POST" });
    return { status: response.status, body: await response.json() };
  };
  try {
    assert.deepEqual(await post("/ok"), { status: 201, body: { ok: true } });
    assert.deepEqual(await post("/refused"), { status: 409, body: { ok: false, message: "No." } });
    assert.equal((await post("/broken")).status, 500);
    assert.equal((await post("/no-history")).status, 500);
    assert.deepEqual(saved(), ["one", "history"]);
    assert.deepEqual(told, ["saved"]);
    // An error must not leave later work waiting for a transaction that is over.
    afterCommit(() => told.push("outside"));
    assert.deepEqual(told, ["saved", "outside"]);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  }
});
