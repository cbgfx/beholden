import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { installPreparedImage } from "./imageHelpers.js";

for (const failure of ["write", "rename", "none"] as const) test(`image replacement preserves the existing image on ${failure} failure`, () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "beholden-image-install-"));
  const filename = path.join(directory, "hero.webp");
  fs.writeFileSync(filename, "original");
  const io = { ...fs };
  if (failure === "write") io.writeFileSync = ((target: fs.PathOrFileDescriptor) => {
    fs.writeFileSync(target, "partial");
    throw new Error("disk full");
  }) as typeof fs.writeFileSync;
  if (failure === "rename") io.renameSync = (() => { throw new Error("file locked"); }) as typeof fs.renameSync;
  try {
    const install = () => installPreparedImage({ fs: io, path }, directory, "hero", Buffer.from("replacement"));
    if (failure === "none") install();
    else assert.throws(install, failure === "write" ? /disk full/ : /file locked/);
    assert.equal(fs.readFileSync(filename, "utf8"), failure === "none" ? "replacement" : "original");
    assert.deepEqual(fs.readdirSync(directory), ["hero.webp"]);
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
});
