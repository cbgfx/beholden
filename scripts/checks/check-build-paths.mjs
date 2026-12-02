#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { build } from "vite";

const root = fs.realpathSync.native(path.resolve(import.meta.dirname, "../.."));
for (const app of ["web-dm", "web-player"]) {
  const canonical = path.join(root, app).replaceAll("\\", "/");
  const roots = process.platform === "win32"
    ? [canonical.replace(/^[a-z]:/i, (drive) => drive.toUpperCase()), canonical.replace(/^[a-z]:/i, (drive) => drive.toLowerCase())]
    : [canonical];
  const summaries = [];
  for (const appRoot of roots) {
    let summary;
    await build({ root: appRoot, configFile: `${appRoot}/vite.config.ts`, logLevel: "silent", build: { write: false },
      plugins: [{ name: "verify-module-identities", generateBundle(_options, bundle) {
        const chunks = Object.values(bundle).filter((entry) => entry.type === "chunk");
        const ids = chunks.flatMap((chunk) => Object.keys(chunk.modules));
        const realFiles = ids.filter((id) => !id.startsWith("\0"));
        if (process.platform === "win32") assert.equal(new Set(realFiles.map((id) => id.toLowerCase())).size, new Set(realFiles).size, `${app}: duplicated modules under different path casing`);
        const visited = new Set();
        const visit = (chunk) => {
          if (visited.has(chunk.fileName)) return;
          visited.add(chunk.fileName);
          for (const dependency of chunk.imports) if (bundle[dependency]?.type === "chunk") visit(bundle[dependency]);
        };
        for (const chunk of chunks.filter((entry) => entry.isEntry)) visit(chunk);
        summary = { bytes: [...visited].reduce((total, file) => total + gzipSync(bundle[file].code).byteLength, 0), modules: ids.length };
      } }],
    });
    summaries.push(summary);
  }
  assert.deepEqual(summaries[0], summaries.at(-1), `${app}: drive-letter casing changes the build`);
  console.log(`ok: ${app} canonical module graph, ${(summaries[0].bytes / 1024).toFixed(2)} KiB startup gzip${roots.length > 1 ? " for both drive-letter cases" : ""}`);
}
