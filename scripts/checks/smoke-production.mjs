import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import net from "node:net";
import WebSocket from "ws";
import { verifyPlayerHome } from "./production-browser.mjs";

// Bound network waits so a stalled service fails verification instead of hanging the command.
const request = (url, options = {}) => fetch(url, { ...options, signal: AbortSignal.timeout(15_000) });

const repo = fileURLToPath(new URL("../../", import.meta.url));
const directory = await mkdtemp(path.join(tmpdir(), "beholden-production-"));
const listener = net.createServer();
listener.listen(0, "127.0.0.1");
await once(listener, "listening");
const port = listener.address().port;
await new Promise((resolve) => listener.close(resolve));
const origin = `http://127.0.0.1:${port}`;
const inheritedEnv = { ...process.env };
delete inheritedEnv.BEHOLDEN_WEB_DIST;
delete inheritedEnv.BEHOLDEN_WEB_PLAYER_DIST;
// Use an isolated working directory as well as a temporary database, so local
// .env files and real campaign data cannot affect this check.
const child = spawn(process.execPath, [path.join(repo, "server/dist/runtime/main.js")], {
  cwd: directory,
  env: {
    ...inheritedEnv,
    NODE_ENV: "production",
    HOST: "127.0.0.1",
    PORT: String(port),
    BEHOLDEN_DATA_DIR: directory,
    BEHOLDEN_DB_PATH: path.join(directory, "smoke.db"),
    BEHOLDEN_ADMIN_USER: "smoke-admin",
    BEHOLDEN_ADMIN_PASS: "smoke-test-password",
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let logs = "";
child.stdout.on("data", (chunk) => { logs += chunk; });
child.stderr.on("data", (chunk) => { logs += chunk; });
let socket;
try {
  let ready = false;
  for (let attempt = 0; attempt < 200; attempt++) {
    if (child.exitCode !== null) throw new Error(`Production server exited: ${logs}`);
    try {
      const response = await request(`${origin}/api/health`);
      ready = response.ok && (await response.json()).database === "ready";
    } catch { /* wait for the listening socket */ }
    if (ready) break;
    await delay(100);
  }
  assert.ok(ready, `Production server did not become healthy: ${logs}`);
  console.log("Production smoke: server healthy.");
  // Public uploads must remain embeddable across the DM and Player domains.
  await writeFile(path.join(directory, "campaign-images", "smoke.webp"), Buffer.from("image-fixture"));
  const portrait = await request(`${origin}/campaign-images/smoke.webp?v=1`);
  assert.equal(portrait.status, 200);
  assert.match(portrait.headers.get("content-type"), /image\/webp/);
  assert.equal(portrait.headers.get("cross-origin-resource-policy"), "cross-origin");
  assert.equal(await portrait.text(), "image-fixture");

  console.log("Production smoke: public uploads served.");
  for (const route of ["/", "/campaigns/smoke", "/player/", "/player/characters/smoke"]) {
    const response = await request(`${origin}${route}`);
    assert.equal(response.status, 200, route);
    const html = await response.text();
    const script = /<script[^>]+src="([^"]+)"/.exec(html)?.[1];
    assert.ok(script, `No entry script at ${route}`);
    assert.ok(script.startsWith(route.startsWith("/player") ? "/player/assets/" : "/assets/"), script);
    const asset = await request(`${origin}${script}`);
    assert.equal(asset.status, 200, script);
    assert.match(asset.headers.get("content-type"), /javascript/);
  }
  console.log("Production smoke: both SPA routes and assets served.");
  const login = await request(`${origin}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({ username: "smoke-admin", password: "smoke-test-password" }),
  });
  assert.equal(login.status, 200, await login.clone().text());
  const cookie = login.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie, "Login must set a session cookie");
  assert.equal((await login.json()).user.isAdmin, true);
  console.log("Production smoke: login accepted; checking Chrome.");
  await verifyPlayerHome(origin, cookie);
  console.log("Production smoke: checking authenticated WebSocket.");
  socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { cookie, origin }, handshakeTimeout: 5_000 });
  await once(socket, "open");
  const socketClosed = once(socket, "close");
  socket.close();
  await socketClosed;
  // Fresh startup must find the bundled SRD data, not silently skip seeding.
  assert.match(logs, /Imported \d+ default SRD compendium entries/);
  console.log("Production smoke passed: fresh database/SRD, both SPAs and assets, login worker, authenticated WebSocket.");
} finally {
  socket?.terminate();
  if (child.exitCode === null) {
    const stopped = once(child, "exit");
    child.kill();
    await stopped;
  }
  await rm(directory, { recursive: true, force: true });
}
