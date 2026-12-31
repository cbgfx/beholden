/**
 * Who may change what, for every route that changes something, through the real server.
 *
 * Each route is listed here with who it is for, and is then called by the people it is not for. The
 * list is written by hand on purpose: a route that loses its check no longer matches it, and a new
 * route fails the test until somebody decides here who may use it.
 */
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { createSession } from "../../lib/sessionAuth.js";
import { openDb } from "../../lib/db.js";
import { createServer } from "../../server/createServer.js";

/** The people: Rin plays in the campaign Dee runs. Sam runs another one, and has nothing here.
 * Vic may only look into the Binder; Col may edit it, but does not own it. */
const PEOPLE = ["player", "dm", "stranger", "viewer", "collaborator"] as const;
type Person = (typeof PEOPLE)[number];

const ROUTES: Record<string, { denied: Person[]; answer: number; message?: string; routes: string }> = {
  admin: { denied: ["player", "dm", "stranger"], answer: 403, routes: `
    POST /api/admin/database/import
    POST /api/admin/users
    PUT /api/admin/users/:userId
    DELETE /api/admin/users/:userId
    POST /api/admin/campaigns/:campaignId/members
    PUT /api/admin/campaigns/:campaignId/members/:membershipId
    DELETE /api/admin/campaigns/:campaignId/members/:membershipId
    POST /api/campaigns
    DELETE /api/campaigns/:campaignId
    POST /api/campaigns/import
    POST /api/campaigns/import/preview
    DELETE /api/compendium
    POST /api/compendium/native/import
    POST /api/compendium/srd/generate
    POST /api/compendium/native/import-preview
    POST /api/compendium/native/manifest
    POST /api/compendium/native/preview
    POST /api/update` },
  "DM of any campaign": { denied: ["player"], answer: 403, routes: `
    POST /api/binders
    POST /api/binders/import
    POST /api/binders/import/preview
    POST /api/compendium/items
    PUT /api/compendium/items/:itemId
    DELETE /api/compendium/items/:itemId
    POST /api/compendium/monsters
    PUT /api/compendium/monsters/:monsterId
    DELETE /api/compendium/monsters/:monsterId
    POST /api/spells
    PUT /api/spells/:spellId
    DELETE /api/spells/:spellId` },
  "DM of this campaign": { denied: ["player", "stranger"], answer: 403, routes: `
    PUT /api/campaigns/:campaignId
    PATCH /api/campaigns/:campaignId/binder-content
    PUT /api/campaigns/:campaignId/binder
    POST /api/campaigns/:campaignId/fullRest
    POST /api/campaigns/:campaignId/image
    DELETE /api/campaigns/:campaignId/image
    POST /api/campaigns/:campaignId/adventures
    POST /api/campaigns/:campaignId/adventures/import
    POST /api/campaigns/:campaignId/adventures/reorder
    PUT /api/adventures/:adventureId
    DELETE /api/adventures/:adventureId
    POST /api/adventures/:adventureId/encounters
    POST /api/adventures/:adventureId/encounters/reorder
    PUT /api/encounters/:encounterId
    DELETE /api/encounters/:encounterId
    POST /api/encounters/:encounterId/duplicate
    POST /api/encounters/:encounterId/reset
    POST /api/encounters/:encounterId/undo
    POST /api/encounters/:encounterId/award-xp
    POST /api/encounters/:encounterId/prompt-initiative
    PUT /api/encounters/:encounterId/combatState
    POST /api/encounters/:encounterId/combatants/addPlayers
    POST /api/encounters/:encounterId/combatants/addPlayer
    POST /api/encounters/:encounterId/combatants/addCreature
    POST /api/encounters/:encounterId/combatants/addMonster
    POST /api/encounters/:encounterId/combatants/addWorldAction
    POST /api/encounters/:encounterId/combatants/addInpc
    POST /api/encounters/:encounterId/combatants/bulkHp
    PUT /api/encounters/:encounterId/combatants/:combatantId
    DELETE /api/encounters/:encounterId/combatants/:combatantId
    POST /api/campaigns/:campaignId/inpcs
    POST /api/campaigns/:campaignId/inpcs/from-binder
    PUT /api/inpcs/:inpcId
    DELETE /api/inpcs/:inpcId
    POST /api/campaigns/:campaignId/notes
    POST /api/campaigns/:campaignId/notes/reorder
    POST /api/adventures/:adventureId/notes
    POST /api/adventures/:adventureId/notes/reorder
    PUT /api/notes/:noteId
    DELETE /api/notes/:noteId
    POST /api/notes/:noteId/move
    POST /api/campaigns/:campaignId/board/columns
    POST /api/campaigns/:campaignId/board/cards
    POST /api/campaigns/:campaignId/board/columns/reorder
    PUT /api/campaigns/:campaignId/board/columns/:columnId
    DELETE /api/campaigns/:campaignId/board/columns/:columnId
    POST /api/campaigns/:campaignId/board/import
    PUT /api/campaigns/:campaignId/sharedNotes/:noteId
    DELETE /api/campaigns/:campaignId/sharedNotes/:noteId
    POST /api/campaigns/:campaignId/sharedNotes/reorder
    PUT /api/players/:playerId/sharedNotes/:noteId
    DELETE /api/players/:playerId/sharedNotes/:noteId
    POST /api/players/:playerId/sharedNotes/reorder
    POST /api/campaigns/:campaignId/players
    PUT /api/players/:playerId
    DELETE /api/players/:playerId
    POST /api/players/:playerId/life-status
    POST /api/players/:playerId/image
    DELETE /api/players/:playerId/image
    POST /api/campaigns/:campaignId/treasure
    POST /api/adventures/:adventureId/treasure
    POST /api/encounters/:encounterId/treasure
    POST /api/treasure/:treasureId/award
    PATCH /api/treasure/:treasureId/qty
    DELETE /api/treasure/:treasureId
    POST /api/campaigns/:campaignId/bastions
    PATCH /api/campaigns/:campaignId/bastions/:bastionId
    DELETE /api/campaigns/:campaignId/bastions/:bastionId
    PUT /api/campaigns/:campaignId/bastions/:bastionId/maintain
    PUT /api/campaigns/:campaignId/bastions/:bastionId/players/:playerId
    DELETE /api/campaigns/:campaignId/bastions/:bastionId/players/:playerId
    PUT /api/campaigns/:campaignId/bastions/:bastionId/facilities/:facilityId/size` },
  "anyone in this campaign": { denied: ["stranger"], answer: 403, routes: `
    POST /api/campaigns/:campaignId/touch
    POST /api/campaigns/:campaignId/party-inventory
    PUT /api/campaigns/:campaignId/party-inventory/:itemId
    PATCH /api/campaigns/:campaignId/party-inventory/:itemId/quantity
    DELETE /api/campaigns/:campaignId/party-inventory/:itemId
    POST /api/campaigns/:campaignId/party-inventory/transfer
    PATCH /api/campaigns/:campaignId/party-currency
    POST /api/campaigns/:campaignId/bastions/:bastionId/facilities
    PATCH /api/campaigns/:campaignId/bastions/:bastionId/facilities/:facilityId
    DELETE /api/campaigns/:campaignId/bastions/:bastionId/facilities/:facilityId
    POST /api/encounters/:encounterId/combatants/:combatantId/initiative
    POST /api/encounters/:encounterId/combatants/:combatantId/reaction` },
  "the character's own player": { denied: ["dm", "stranger"], answer: 404, routes: `
    PUT /api/me/characters/:id
    DELETE /api/me/characters/:id
    PATCH /api/me/characters/:id/activity
    PATCH /api/me/characters/:id/binder-identity
    POST /api/me/characters/:id/assign
    POST /api/me/characters/:id/unassign
    PATCH /api/me/characters/:id/conditions
    PATCH /api/me/characters/:id/hp
    PATCH /api/me/characters/:id/deathSaves
    PATCH /api/me/characters/:id/overrides
    PATCH /api/me/characters/:id/inspiration
    POST /api/me/characters/:id/image
    DELETE /api/me/characters/:id/image
    PUT /api/me/characters/:id/sharedNotes/:noteId
    DELETE /api/me/characters/:id/sharedNotes/:noteId
    POST /api/me/characters/:id/sharedNotes/reorder
    DELETE /api/me/characters/:characterId/initiative-prompt` },
  "the Binder's owner": { denied: ["player", "stranger", "viewer", "collaborator"], answer: 404, message: "Binder not found", routes: `
    PUT /api/binders/:binderId/members
    DELETE /api/binders/:binderId/members/:userId
    DELETE /api/binders/:binderId` },
  "the Binder's editors": { denied: ["player", "stranger", "viewer"], answer: 404, message: "Binder not found", routes: `
    PATCH /api/binders/:binderId
    PUT /api/binders/:binderId/mentions
    POST /api/binders/:binderId/items
    PATCH /api/binders/:binderId/items/:recordId
    DELETE /api/binders/:binderId/items/:recordId
    POST /api/binders/:binderId/events
    PATCH /api/binders/:binderId/events/:recordId
    DELETE /api/binders/:binderId/events/:recordId
    POST /api/binders/:binderId/relationships
    DELETE /api/binders/:binderId/relationships/:relationshipId
    POST /api/binders/:binderId/locations/:recordId/map
    DELETE /api/binders/:binderId/locations/:recordId/map
    POST /api/binders/:binderId/mortals
    PATCH /api/binders/:binderId/mortals/:mortalId
    POST /api/binders/:binderId/mortals/:mortalId/image
    DELETE /api/binders/:binderId/mortals/:mortalId
    POST /api/binders/:binderId/organizations/:organizationId/leader-character
    POST /api/binders/:binderId/reference/:referenceType
    PATCH /api/binders/:binderId/reference/:referenceType/:recordId
    DELETE /api/binders/:binderId/reference/:referenceType/:recordId
    POST /api/binders/:binderId/reference/deities/:recordId/image
    POST /api/binders/:binderId/reference/deities/:deityId/domains/:domainId
    DELETE /api/binders/:binderId/reference/deities/:deityId/domains/:domainId` },
  "the Binder's readers": { denied: ["player", "stranger"], answer: 404, message: "Binder not found", routes: `
    POST /api/binders/:binderId/records/exists` },
  "anyone signed in": { denied: [], answer: 401, routes: `
    POST /api/auth/logout
    DELETE /api/auth/sessions/:sessionId
    POST /api/auth/sessions/revoke-others
    PUT /api/me/profile
    PUT /api/me/workspaces/:workspace
    POST /api/me/characters
    POST /api/compendium/items/lookup
    POST /api/compendium/items/preview
    POST /api/compendium/feats/lookup
    POST /api/spells/lookup` },
  "anyone at all": { denied: [], answer: 200, routes: `
    POST /api/auth/login` },
};

/** The records the paths point at. They exist, so that "not found" can only mean "not yours". */
const IDS: Record<string, string> = {
  campaignId: "camp", adventureId: "adv", encounterId: "enc", combatantId: "fighter", playerId: "row", inpcId: "ally",
  noteId: "note", columnId: "column", treasureId: "loot", bastionId: "keep", facilityId: "hall", binderId: "binder",
  id: "hero", characterId: "hero", userId: "player", referenceType: "countries",
};
/** These read the request before asking whose character it is, so they need a proper one. */
const BODIES: Record<string, unknown> = {
  "/api/me/characters/:id/activity": { isActive: false },
  "/api/me/characters/:id/binder-identity": { age: 30 },
  "/api/me/characters/:id/sharedNotes/reorder": { ids: [] },
};
const fill = (route: string) => route.replace(/:(\w+)/g, (_all, name: string) => IDS[name] ?? "some-id");

function seed(db: ReturnType<typeof openDb>) {
  const insert = (table: string, row: Record<string, unknown>) => {
    const names = db.prepare(`SELECT name FROM pragma_table_info(?)`).pluck().all(table) as string[];
    const full: Record<string, unknown> = { ...(names.includes("created_at") ? { created_at: 1 } : {}), ...(names.includes("updated_at") ? { updated_at: 1 } : {}), ...row };
    db.prepare(`INSERT INTO ${table} (${Object.keys(full).join(",")}) VALUES (${Object.keys(full).map(() => "?").join(",")})`).run(...Object.values(full));
  };
  for (const id of PEOPLE) insert("users", { id, username: id, name: id, passhash: "x" });
  insert("binders", { id: "binder", owner_user_id: "dm", name: "Binder", name_key: "binder" });
  insert("binder_memberships", { binder_id: "binder", user_id: "viewer", role: "viewer" });
  insert("binder_memberships", { binder_id: "binder", user_id: "collaborator", role: "collaborator" });
  insert("campaigns", { id: "camp", name: "Ours", binder_id: "binder" });
  insert("campaigns", { id: "elsewhere", name: "Another table" });
  insert("campaign_membership", { id: "m1", campaign_id: "camp", user_id: "dm", role: "dm" });
  insert("campaign_membership", { id: "m2", campaign_id: "camp", user_id: "player", role: "player" });
  insert("campaign_membership", { id: "m3", campaign_id: "elsewhere", user_id: "stranger", role: "dm" });
  insert("user_characters", { id: "hero", user_id: "player", name: "Hero" });
  insert("players", { id: "row", campaign_id: "camp", character_id: "hero", live_json: "{}" });
  insert("adventures", { id: "adv", campaign_id: "camp", name: "Chapter" });
  insert("encounters", { id: "enc", campaign_id: "camp", adventure_id: "adv", name: "Ambush" });
  insert("inpcs", { id: "ally", campaign_id: "camp", name: "Ally", hp_max: 5, hp_current: 5, ac: 10 });
  insert("notes", { id: "note", campaign_id: "camp" });
  insert("treasure", { id: "loot", campaign_id: "camp" });
}

test("every changing route refuses the people it is not for", async (t) => {
  const directory = mkdtempSync(path.join(tmpdir(), "beholden-permissions-"));
  const settings = { PORT: "0", HOST: "127.0.0.1", BEHOLDEN_DATA_DIR: directory, BEHOLDEN_DB_PATH: path.join(directory, "test.db"), BEHOLDEN_ADMIN_USER: "boss", BEHOLDEN_ADMIN_PASS: "boss-password" };
  const previous = Object.fromEntries(Object.keys(settings).map((key) => [key, process.env[key]]));
  Object.assign(process.env, settings);
  const server = createServer();
  const db = openDb(settings.BEHOLDEN_DB_PATH);
  t.after(async () => {
    db.close();
    server.httpServer.closeAllConnections();
    await server.close();
    for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    rmSync(directory, { recursive: true, force: true });
  });
  if (!server.httpServer.listening) await once(server.httpServer, "listening");
  const origin = `http://127.0.0.1:${(server.httpServer.address() as { port: number }).port}`;
  seed(db);

  const sessions = new Map(PEOPLE.map((id) => [id, createSession(db, id)]));
  const call = async (person: Person | null, method: string, route: string, body: unknown = {}) => {
    const session = person && sessions.get(person)!;
    const response = await fetch(origin + route, {
      method, body: JSON.stringify(body),
      headers: { "Content-Type": "application/json", Origin: origin, ...(session ? { Cookie: `beholden_session=${session.token}`, "X-Beholden-CSRF": session.csrfToken } : {}) },
    });
    const text = await response.text();
    let message = "";
    try { message = (JSON.parse(text) as { message?: string }).message ?? ""; } catch { /* not every answer is JSON */ }
    return { status: response.status, message };
  };
  const listed = Object.entries(ROUTES).flatMap(([who, group]) =>
    group.routes.trim().split(/\n\s*/).map((line) => { const [method, route] = line.split(" "); return { who, group, method: method!, route: route! }; }));

  await t.test("the list holds every route that changes something", () => {
    const stack = (server.app as unknown as { router: { stack: Array<{ route?: { path: string | string[]; methods: Record<string, boolean> } }> } }).router.stack;
    const real = stack.flatMap(({ route }) => !route ? [] : [route.path].flat().flatMap((entry) =>
      Object.keys(route.methods).filter((method) => ["post", "put", "patch", "delete"].includes(method)).map((method) => `${method.toUpperCase()} ${entry}`)));
    assert.deepEqual(listed.map(({ method, route }) => `${method} ${route}`).sort(), real.sort());
  });

  const tables = () => ["campaigns", "campaign_membership", "adventures", "encounters", "players", "user_characters", "inpcs", "notes", "treasure", "binders", "binder_memberships", "users"]
    .map((table) => db.prepare(`SELECT * FROM ${table}`).all());
  const before = tables();
  const wrong: string[] = [];
  await Promise.all(listed.map(async ({ who, group, method, route }) => {
    for (const person of group.denied) {
      const answer = await call(person, method, fill(route), BODIES[route]);
      if (answer.status !== group.answer || (group.message && answer.message !== group.message))
        wrong.push(`${method} ${route} is for ${who}, but answers the ${person} with ${answer.status} ${answer.message}`);
    }
    if (who === "anyone at all") return;
    const signedOut = await call(null, method, fill(route));
    if (signedOut.status !== 401) wrong.push(`${method} ${route} answers without signing in: ${signedOut.status}`);
  }));
  assert.deepEqual(wrong, []);
  assert.deepEqual(tables(), before, "nothing was changed by any of it");

  await t.test("the character's own player does get through, so the 404 meant 'not yours'", async () => {
    const own = listed.filter(({ who, route }) => who === "the character's own player" && !route.includes("sharedNotes/:noteId") && !route.includes("binder-identity"));
    for (const { method, route } of own.sort((a, b) => Number(a.route.endsWith(":id")) - Number(b.route.endsWith(":id")) || b.method.localeCompare(a.method))) {
      assert.notEqual((await call("player", method, fill(route), BODIES[route])).status, 404, `${method} ${route}`);
      if (method === "DELETE" && route.endsWith("/:id")) assert.equal(db.prepare("SELECT 1 FROM user_characters WHERE id='hero'").get(), undefined);
    }
  });

  await t.test("a player cannot put a character into a campaign they are not in", async () => {
    db.prepare("INSERT INTO user_characters (id,user_id,name,created_at,updated_at) VALUES ('second','player','Second',1,1)").run();
    const answer = await call("player", "POST", "/api/me/characters/second/assign", { campaignIds: ["elsewhere"] });
    assert.equal(answer.status, 200);
    assert.equal(db.prepare("SELECT count(*) FROM players WHERE campaign_id='elsewhere'").pluck().get(), 0);
  });
});
