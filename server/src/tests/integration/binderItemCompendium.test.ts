import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { openDb } from "../../lib/db.js";
import { createServer } from "../../server/createServer.js";

test("Binder items promote and explicitly update compendium entries atomically", async (t) => {
  const directory = mkdtempSync(path.join(tmpdir(), "beholden-server-regression-"));
  const settings = { PORT: "0", HOST: "127.0.0.1", BEHOLDEN_DATA_DIR: directory,
    BEHOLDEN_DB_PATH: path.join(directory, "test.db"), BEHOLDEN_ADMIN_USER: "audit-admin", BEHOLDEN_ADMIN_PASS: "audit-password" };
  const previous = Object.fromEntries(Object.keys(settings).map((key) => [key, process.env[key]]));
  Object.assign(process.env, settings);
  const server = createServer();

  let database: ReturnType<typeof openDb> | undefined;
  t.after(async () => {
    for (const client of server.wss.clients) client.terminate();
    server.httpServer.closeAllConnections();
    await server.close();
    for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    database?.close();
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

  const binderResponse = await request("/api/binders", "POST", { name: "Homebrew", currentDateText: "Day 1", currentDateSort: 1 });
  assert.equal(binderResponse.status, 201);
  const binder = await binderResponse.json() as { id: string };
  const route = `/api/binders/${binder.id}/items`;
  const entry = { name: "Voss Blade", ruleset: "5.5e", type: "Melee Weapon", rarity: "rare", source: "Homebrew", weapon: { damage: "1d8", damageType: "slashing" }, description: ["A storied blade."] };
  let item: { id: string; compendium_item_id: string; compendium_item_ruleset: string };
  database = openDb(settings.BEHOLDEN_DB_PATH);
  const count = () => Number(database!.prepare("SELECT COUNT(*) FROM compendium_items").pluck().get());

  await t.test("creates and links a reusable item without publishing private Binder fields", async () => {
    const before = count();
    const response = await request(route, "POST", { name: entry.name, description: "Campaign history", dmNotes: "Secret curse", compendiumDraft: { mode: "create", entry } });
    assert.equal(response.status, 201, await response.clone().text());
    item = await response.json() as typeof item;
    assert(item.compendium_item_id);
    assert.equal(item.compendium_item_ruleset, "5.5e");
    assert.equal(count(), before + 1);
    const saved = await (await request(`/api/compendium/items/${item.compendium_item_id}?view=grand&ruleset=5.5e`)).json() as Record<string, unknown>;
    assert.deepEqual(saved.description, entry.description);
    assert.deepEqual(saved.weapon, entry.weapon);
    assert(!JSON.stringify(saved).includes("Secret curse"));
    assert(!JSON.stringify(saved).includes("Campaign history"));
    const duplicate = await request(route, "POST", { name: entry.name, compendiumDraft: { mode: "create", entry } });
    assert.equal(duplicate.status, 201);
    assert.notEqual((await duplicate.json() as typeof item).compendium_item_id, item.compendium_item_id);
    assert.equal(count(), before + 2);
  });
  await t.test("ordinary edits do not propagate, explicit updates preserve mechanics and edition", async () => {
    assert.equal((await request(`${route}/${item.id}`, "PATCH", { description: "Revised Binder text" })).status, 200);
    const get = async () => await (await request(`/api/compendium/items/${item.compendium_item_id}?view=grand&ruleset=5.5e`)).json() as Record<string, unknown>;
    assert.deepEqual((await get()).description, entry.description);
    const response = await request(`${route}/${item.id}`, "PATCH", { compendiumDraft: { mode: "update", entry: { ...await get(), description: ["Revised reusable text"] } } });
    assert.equal(response.status, 200, await response.clone().text());
    const saved = await get();
    assert.deepEqual(saved.weapon, entry.weapon);
    assert.deepEqual(saved.description, ["Revised reusable text"]);
    assert.equal((await request(`${route}/${item.id}`, "PATCH", { compendiumDraft: { mode: "update", entry: { ...entry, ruleset: "5e" } } })).status, 400);
    assert.deepEqual((await get()).description, ["Revised reusable text"]);
  });
  await t.test("rolls back compendium creation when the later Binder write fails", async () => {
    const before = count();
    database!.exec("CREATE TRIGGER reject_item BEFORE INSERT ON binder_items BEGIN SELECT RAISE(ABORT, 'test Binder write failure'); END");
    try {
      assert.equal((await request(route, "POST", { name: "Failed", compendiumDraft: { mode: "create", entry } })).status, 500);
      assert.equal(count(), before);
      assert.equal(database!.prepare("SELECT COUNT(*) FROM binder_records WHERE name='Failed'").pluck().get(), 0);
    } finally { database!.exec("DROP TRIGGER reject_item"); }
    const invalid = await request(route, "POST", { name: "Invalid", compendiumDraft: { mode: "create", entry: { name: "Missing required mechanics" } } });
    assert.equal(invalid.status, 400);
    assert.equal(count(), before);
  });
  await t.test("rolls back an explicit compendium update when its Binder update fails", async () => {
    const url = `/api/compendium/items/${item.compendium_item_id}?view=grand&ruleset=5.5e`;
    const previousEntry = await (await request(url)).json();
    database!.exec("CREATE TRIGGER reject_update BEFORE UPDATE ON binder_items BEGIN SELECT RAISE(ABORT, 'test Binder update failure'); END");
    try {
      const response = await request(`${route}/${item.id}`, "PATCH", { name: "Should roll back", compendiumDraft: { mode: "update", entry: { ...entry, description: ["Should roll back"] } } });
      assert.equal(response.status, 500);
      assert.deepEqual(await (await request(url)).json(), previousEntry);
      assert.equal(database!.prepare("SELECT name FROM binder_records WHERE id=?").pluck().get(item.id), entry.name);
    } finally { database!.exec("DROP TRIGGER reject_update"); }
  });
  await t.test("Binder access alone does not grant permission to publish to the compendium", async () => {
    const owner = database!.prepare("SELECT id FROM users WHERE username='audit-admin'").pluck().get();
    database!.prepare("UPDATE users SET is_admin=0 WHERE id=?").run(owner);
    try {
      assert.equal((await request(route, "POST", { name: "Plain Binder item" })).status, 201);
      assert.equal((await request(route, "POST", { name: "Forbidden", compendiumDraft: { mode: "create", entry } })).status, 403);
    } finally { database!.prepare("UPDATE users SET is_admin=1 WHERE id=?").run(owner); }
  });
});
