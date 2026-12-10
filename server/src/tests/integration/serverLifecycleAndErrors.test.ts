import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import WebSocket from "ws";
import { createServer as createHttpServer } from "node:http";
import sharp from "sharp";
import { openDb } from "../../lib/db.js";
import { createServer } from "../../server/createServer.js";

test("real server preserves request errors, credentials, Binder clearing, and closes connected browsers", async (t) => {
  const directory = mkdtempSync(path.join(tmpdir(), "beholden-server-regression-"));
  const settings = { PORT: "0", HOST: "127.0.0.1", BEHOLDEN_DATA_DIR: directory,
    BEHOLDEN_DB_PATH: path.join(directory, "test.db"), BEHOLDEN_ADMIN_USER: "audit-admin", BEHOLDEN_ADMIN_PASS: "audit-password" };
  const previous = Object.fromEntries(Object.keys(settings).map((key) => [key, process.env[key]]));
  Object.assign(process.env, settings);
  const server = createServer();
  let closing: Promise<void> | undefined;
  t.after(async () => {
    for (const client of server.wss.clients) client.terminate();
    server.httpServer.closeAllConnections();
    await (closing ?? server.close());
    for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    rmSync(directory, { recursive: true, force: true });
  });
  if (!server.httpServer.listening) await once(server.httpServer, "listening");
  const address = server.httpServer.address();
  assert(address && typeof address === "object");
  const origin = `http://127.0.0.1:${address.port}`;
  const login = await fetch(origin + "/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json", Origin: origin }, body: JSON.stringify({ username: "audit-admin", password: "audit-password" }) });
  assert.equal(login.status, 200);
  const { csrfToken } = await login.json() as { csrfToken: string };
  const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
  const request = (route: string, method = "GET", body?: unknown) => fetch(origin + route, {
    method, headers: { Cookie: cookie, Origin: origin, "X-Beholden-CSRF": csrfToken, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
  // Forward a successful write, then cut the downstream socket before its reply arrives.
  const loseReply = async (write: () => Promise<Response>) => {
    let committed = false;
    const proxy = createHttpServer(async (_req, res) => {
      const response = await write();
      await response.arrayBuffer();
      committed = response.ok;
      res.destroy();
    }).listen(0, "127.0.0.1");
    await once(proxy, "listening");
    const address = proxy.address();
    assert(address && typeof address === "object");
    try { await assert.rejects(fetch(`http://127.0.0.1:${address.port}`)); assert(committed); }
    finally { await new Promise<void>((resolve) => proxy.close(() => resolve())); }
  };

  await t.test("missing API reads and writes return JSON rather than Express's HTML error page", async () => {
    for (const method of ["GET", "PATCH", "PUT"]) {
      const response = await request("/api/__missing_route__", method, method === "GET" ? undefined : {});
      assert.equal(response.status, 404);
      assert.match(response.headers.get("content-type") ?? "", /application\/json/);
      assert.deepEqual(await response.json(), { ok: false, code: "api-route-not-found", message: `API route not found: ${method} /api/__missing_route__` });
    }
  });
  await t.test("an incorrect current password is a validation error and keeps the session usable", async () => {
    const response = await request("/api/me/profile", "PUT", { currentPassword: "mistyped", newPassword: "new-password" });
    assert.equal(response.status, 422);
    assert.equal((await response.json() as { message: string }).message, "Current password is incorrect");
    assert.equal((await request("/api/auth/me")).status, 200);
  });
  await t.test("malformed JSON retains its 400 status through the production error handler", async () => {
    const response = await request("/api/me/profile", "PUT", "{broken");
    assert.equal(response.status, 400);
    assert.notEqual((await response.json() as { message: string }).message, "Internal server error");
  });
  const created = await request("/api/binders", "POST", { name: "Test Binder", description: "Before", currentDateText: "Day 1", currentDateSort: 1 });
  assert.equal(created.status, 201);
  const binder = await created.json() as { id: string };
  await t.test("invalid place parents retain their meaningful client-error status", async () => {
    const response = await request(`/api/binders/${binder.id}/reference/countries`, "POST", { name: "Country", parentId: "missing" });
    assert.equal(response.status, 400);
    assert.notEqual((await response.json() as { message: string }).message, "Internal server error");
  });
  await t.test("an explicit null clears the Binder description while omission preserves it", async () => {
    assert.equal((await request(`/api/binders/${binder.id}`, "PATCH", { name: "Renamed" })).status, 200);
    const before = await (await request(`/api/binders/${binder.id}`)).json() as { description: string | null };
    assert.equal(before.description, "Before");
    assert.equal((await request(`/api/binders/${binder.id}`, "PATCH", { description: null })).status, 200);
    const after = await (await request(`/api/binders/${binder.id}`)).json() as { description: string | null };
    assert.equal(after.description, null);
  });
  await t.test("a character leader can be restored on retry without creating a second mortal", async () => {
    const database = openDb(settings.BEHOLDEN_DB_PATH);
    try {
      const owner = database.prepare("SELECT id FROM users WHERE username=?").pluck().get("audit-admin");
      database.prepare("INSERT INTO user_characters(id,user_id,name,created_at,updated_at) VALUES ('hero',?,'Hero',1,1)").run(owner);
      const organizationResponse = await request(`/api/binders/${binder.id}/reference/organizations`, "POST", { name: "Guild" });
      assert.equal(organizationResponse.status, 201);
      const organization = await organizationResponse.json() as { id: string };
      const leaderRoute = `/api/binders/${binder.id}/organizations/${organization.id}/leader-character`;
      await loseReply(() => request(leaderRoute, "POST", { characterId: "hero" }));
      assert.equal((await request(leaderRoute, "POST", { characterId: "hero" })).status, 200);
      assert.equal((await request(`/api/binders/${binder.id}/reference/organizations/${organization.id}`, "PATCH", { leaderId: null })).status, 200);
      assert.equal((await request(leaderRoute, "POST", { characterId: "hero" })).status, 200);
      const otherBinder = await (await request("/api/binders", "POST", { name: "Other Binder", currentDateText: "Day 1", currentDateSort: 1 })).json() as { id: string };
      const otherOrganization = await (await request(`/api/binders/${otherBinder.id}/reference/organizations`, "POST", { name: "Other Guild" })).json() as { id: string };
      assert.equal((await request(`/api/binders/${otherBinder.id}/organizations/${otherOrganization.id}/leader-character`, "POST", { characterId: "hero" })).status, 400);
      assert.equal(database.prepare("SELECT COUNT(*) FROM binder_player_characters WHERE character_id='hero'").pluck().get(), 1);
    } finally { database.close(); }
  });
  await t.test("a lost map reply can be retried without losing detail or duplicating attachments", async () => {
    const locationResponse = await request(`/api/binders/${binder.id}/reference/locations`, "POST", { name: "Lost reply map" });
    assert.equal(locationResponse.status, 201);
    const location = await locationResponse.json() as { id: string };
    const mapRoute = `/api/binders/${binder.id}/locations/${location.id}/map`;
    const image = await sharp({ create: { width: 1800, height: 1200, channels: 3, background: "blue" } }).png().toBuffer();
    const upload = () => {
      const body = new FormData(); body.append("image", new Blob([new Uint8Array(image)], { type: "image/png" }), "map.png");
      return fetch(origin + mapRoute, { method: "POST", headers: { Cookie: cookie, Origin: origin, "X-Beholden-CSRF": csrfToken }, body });
    };
    await loseReply(upload);
    const before = new Uint8Array(await (await request(mapRoute)).arrayBuffer());
    assert.equal((await upload()).status, 200);
    const after = new Uint8Array(await (await request(mapRoute)).arrayBuffer());
    assert.deepEqual(after, before);
    assert.equal((await sharp(after).metadata()).width, 1800);
    const database = openDb(settings.BEHOLDEN_DB_PATH);
    try { assert.equal(database.prepare("SELECT COUNT(*) FROM binder_location_maps WHERE id=?").pluck().get(location.id), 1); }
    finally { database.close(); }
  });
  await t.test("shutdown finishes even while an authenticated browser WebSocket stays open", async () => {
    const socket = new WebSocket(origin.replace("http:", "ws:") + "/ws", { headers: { Cookie: cookie, Origin: origin } });
    await once(socket, "open");
    const disconnected = once(socket, "close");
    closing = server.close();
    let timer: ReturnType<typeof setTimeout>;
    try {
      await Promise.race([closing, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("Shutdown hung with a browser connected")), 2000); })]);
      await disconnected;
    } finally { clearTimeout(timer!); socket.terminate(); }
  });
});
