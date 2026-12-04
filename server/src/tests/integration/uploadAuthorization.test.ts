import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import express from "express";
import sharp from "sharp";
import { openDb } from "../../lib/db.js";
import { createSession } from "../../lib/sessionAuth.js";
import { requireCurrentAccount } from "../../middleware/auth.js";
import { registerCampaignRoutes } from "../../routes/campaigns/core.js";
import { registerCharacterRoutes } from "../../routes/characters/core.js";
import type { ServerContext } from "../../server/context.js";

for (const action of ["revoke", "demote", "membership", "delete"] as const) test(`campaign upload rechecks access after image processing: ${action}`, async () => {
  await withUpload(async ({ db, request, directory, duringUpload }) => {
    if (action === "membership") {
      db.prepare("UPDATE users SET is_admin=0 WHERE id='user'").run();
      db.prepare("INSERT INTO campaign_membership(id,campaign_id,user_id,role,created_at,updated_at) VALUES ('membership','campaign','user','dm',1,1)").run();
    }
    duringUpload(() => {
      if (action === "revoke") db.prepare("UPDATE auth_sessions SET revoked_at=1").run();
      if (action === "demote") db.prepare("UPDATE users SET is_admin=0 WHERE id='user'").run();
      if (action === "membership") db.prepare("DELETE FROM campaign_membership").run();
      if (action === "delete") db.prepare("DELETE FROM campaigns WHERE id='campaign'").run();
    });
    const response = await request("/api/campaigns/campaign/image");
    assert.equal(response.status, action === "revoke" ? 401 : action === "delete" ? 404 : 403);
    assert.equal(fs.readFileSync(path.join(directory, "campaign-images", "campaign.webp"), "utf8"), "original");
  });
});

for (const action of ["delete", "transfer"] as const) test(`character upload cannot write a portrait after ${action} during image processing`, async () => {
  await withUpload(async ({ db, request, directory, duringUpload }) => {
    duringUpload(() => {
      if (action === "delete") db.prepare("DELETE FROM user_characters WHERE id='hero'").run();
      else db.prepare("UPDATE user_characters SET user_id='other' WHERE id='hero'").run();
    });
    const response = await request("/api/me/characters/hero/image");
    assert.equal(response.status, 404);
    assert.equal(fs.existsSync(path.join(directory, "character-images", "hero.webp")), false);
  });
});

async function withUpload(run: (harness: {
  db: ReturnType<typeof openDb>; directory: string;
  request: (url: string) => Promise<Response>;
  duringUpload: (change: () => void) => void;
}) => Promise<void>) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "beholden-upload-access-"));
  const db = openDb(":memory:");
  for (const id of ["user", "other"]) db.prepare("INSERT INTO users(id,username,name,passhash,is_admin,created_at,updated_at) VALUES (?,?,?,'hash',1,1,1)").run(id, id, id);
  db.prepare("INSERT INTO campaigns(id,name,created_at,updated_at) VALUES ('campaign','Campaign',1,1)").run();
  db.prepare("INSERT INTO user_characters(id,user_id,name,created_at,updated_at) VALUES ('hero','user','Hero',1,1)").run();
  fs.mkdirSync(path.join(directory, "campaign-images"));
  fs.writeFileSync(path.join(directory, "campaign-images", "campaign.webp"), "original");
  const image = await sharp({ create: { width: 2, height: 2, channels: 3, background: "red" } }).png().toBuffer();
  let change = () => {};
  const ctx = {
    db, fs, path, os, paths: { dataDir: directory }, broadcast: () => {},
    helpers: { now: Date.now, uid: randomUUID },
    imageUpload: { single: () => (req: express.Request, _res: express.Response, next: express.NextFunction) => {
      req.file = { mimetype: "image/png", buffer: image } as Express.Multer.File;
      queueMicrotask(change);
      next();
    } },
  } as unknown as ServerContext;
  const app = express(); app.use(express.json()); app.use(requireCurrentAccount(db));
  registerCampaignRoutes(app, ctx); registerCharacterRoutes(app, ctx);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const session = createSession(db, "user");
  try {
    await run({ db, directory, duringUpload: next => { change = next; }, request: url => fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${url}`, {
      method: "POST", headers: { Cookie: `beholden_session=${session.token}`, "X-Beholden-CSRF": session.csrfToken },
    }) });
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    db.close(); fs.rmSync(directory, { recursive: true, force: true });
  }
}
