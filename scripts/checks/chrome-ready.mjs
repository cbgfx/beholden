import { readFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

// Chrome writes its ephemeral port to the fresh profile even when CI suppresses
// the DevTools banner. A port alone does not mean the HTTP server is ready.
export async function openChromeTarget(child, profile) {
  let logs = "", spawnError, lastError;
  child.stderr.on("data", chunk => { logs = (logs + chunk).slice(-8192); });
  child.on("error", error => { spawnError = error; });
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    if (spawnError) throw spawnError;
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error("Chrome exited before startup (" + (child.signalCode ?? child.exitCode) + "). " + logs);
    }
    let port;
    try {
      const file = await readFile(path.join(profile, "DevToolsActivePort"), "utf8");
      port = /^(\d+)\r?\n/.exec(file)?.[1];
    } catch (error) {
      if (error.code !== "ENOENT") lastError = error;
    }
    port ??= /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//.exec(logs)?.[1];
    if (port) {
      try {
        const response = await fetch("http://127.0.0.1:" + port + "/json/new?about:blank", {
          method: "PUT", signal: AbortSignal.timeout(2500),
        });
        if (!response.ok) throw new Error("DevTools HTTP " + response.status);
        const target = await response.json();
        if (target.webSocketDebuggerUrl) return target;
        throw new Error("DevTools returned no page socket");
      } catch (error) {
        lastError = error;
      }
    }
    await delay(100);
  }
  throw new Error("Chrome startup timed out after 45s. " + (lastError ?? "No DevTools port reported.") + "\n" + logs);
}
