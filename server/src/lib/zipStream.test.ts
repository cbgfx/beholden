/**
 * ZIP downloads (database backup, compendium export, Binder export with images) are streamed
 * through streamZipResponse. These tests serve a ZIP from a real Express app and read it back with
 * the same readers the app uses on import, so a download is proven to round-trip.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import express from "express";
import { unzipSync } from "fflate";
import { streamZipResponse, type ZipBuilder } from "./zipStream.js";
import { unzipBinderArchive } from "../routes/binders/core.js";

/** Serve one ZIP built by `build` and return the HTTP response. */
async function download(build: (zip: ZipBuilder) => Promise<void>) {
  const app = express();
  app.get("/zip", async (_req, res) => {
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", "attachment; filename=test.zip");
    await streamZipResponse(res, build);
  });
  const server = app.listen(0);
  try {
    const { port } = server.address() as { port: number };
    return await fetch(`http://127.0.0.1:${port}/zip`);
  } finally {
    server.close();
  }
}

test("text, stream, file and directory entries round-trip through the app's own ZIP reader", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "beholden-zipstream-"));
  try {
    fs.writeFileSync(path.join(dir, "portrait.png"), Buffer.from([1, 2, 3]));
    fs.mkdirSync(path.join(dir, "folder", "nested"), { recursive: true });
    fs.writeFileSync(path.join(dir, "folder", "a.png"), "a");
    fs.writeFileSync(path.join(dir, "folder", "nested", "b.png"), "b");
    // Bigger than one read chunk, so the stream path really sends several pieces.
    const large = Buffer.alloc(300 * 1024, 7);

    const response = await download(async (zip) => {
      await zip.addText("binder.json", '{"ok":true}');
      await zip.addStream("images/mortals/large.png", Readable.from([large.subarray(0, 1000), large.subarray(1000)]));
      await zip.addFile("images/mortals/portrait.png", path.join(dir, "portrait.png"));
      await zip.addDirectory(path.join(dir, "folder"), "images/deities");
    });
    assert.equal(response.status, 200);
    const bytes = Buffer.from(await response.arrayBuffer());

    // The streaming reader Binder imports use.
    const entries = unzipBinderArchive(bytes);
    assert.equal(new TextDecoder().decode(entries["binder.json"]), '{"ok":true}');
    assert.deepEqual([...entries["images/mortals/portrait.png"]!], [1, 2, 3]);
    assert.equal(Buffer.compare(Buffer.from(entries["images/mortals/large.png"]!), large), 0);

    // Directory entries use forward slashes and keep their nesting.
    const all = unzipSync(bytes);
    assert.equal(new TextDecoder().decode(all["images/deities/a.png"]), "a");
    assert.equal(new TextDecoder().decode(all["images/deities/nested/b.png"]), "b");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("an image whose bytes contain a ZIP signature is never silently truncated on import", async () => {
  // The streaming reader ends a data-descriptor entry at the first ZIP signature it sees. If the
  // entry were stored as-is, the image would come back cut short with no error. Inside a Deflate
  // stream the cut leaves an incomplete stream, so the import refuses the file instead.
  const image = Buffer.alloc(1000, 1);
  Buffer.from([0x50, 0x4b, 0x07, 0x08]).copy(image, 500);
  const response = await download(async (zip) => {
    await zip.addText("binder.json", '{"ok":true}');
    await zip.addStream("images/mortals/hero.png", Readable.from([image]));
  });
  const bytes = Buffer.from(await response.arrayBuffer());
  let entries: Record<string, Uint8Array> | null = null;
  try { entries = unzipBinderArchive(bytes); } catch { /* refusing the archive is the safe outcome */ }
  if (entries) assert.equal(Buffer.compare(Buffer.from(entries["images/mortals/hero.png"]!), image), 0);
});

test("a failure before anything was sent becomes a plain 500, not a download", async () => {
  const response = await download(async () => {
    throw new Error("snapshot missing");
  });
  assert.equal(response.status, 500);
  assert.equal(response.headers.get("content-disposition"), null);
  assert.equal(await response.text(), "snapshot missing");
});

test("a source failure after the response starts aborts the ZIP body", async () => {
  let fail!: () => void;
  const clientHasHeaders = new Promise<void>((resolve) => { fail = resolve; });
  const response = await download((zip) => zip.addStream("image.png", Readable.from((async function* () {
    yield Buffer.alloc(128 * 1024);
    await clientHasHeaders;
    throw new Error("image read failed");
  })())));
  assert.equal(response.status, 200);
  fail();
  await assert.rejects(response.arrayBuffer());
});

test("a stalled client stops pulling data and cancellation releases the source", { timeout: 5000 }, async () => {
  const totalChunks = 512;
  let produced = 0;
  let release!: () => void;
  const released = new Promise<void>((resolve) => { release = resolve; });
  const response = await download((zip) => zip.addStream("image.png", Readable.from((async function* () {
    try {
      while (produced < totalChunks) {
        produced++;
        yield Buffer.alloc(64 * 1024);
      }
    } finally {
      release();
    }
  })())));
  try {
    await delay(100);
    assert.ok(produced < totalChunks, "a stalled client should not pull the whole ZIP into memory");
  } finally {
    await response.body!.cancel();
  }
  await released;
  assert.ok(produced < totalChunks, "cancellation should stop reading the source");
});
