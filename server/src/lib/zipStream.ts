// server/src/lib/zipStream.ts
// Streams a ZIP download straight into an HTTP response, built on fflate's streaming Zip.
// Entries are added one at a time and the response's backpressure is respected, so large
// files (database backups, image folders) never have to sit in memory as a whole.

import fs from "node:fs";
import path from "node:path";
import type { Readable } from "node:stream";
import type { Response } from "express";
import { Zip, ZipDeflate } from "fflate";
import { errorMessage } from "./errors.js";

// Keep synchronous compression cheap and skip it for formats that are already compressed.
// Already-compressed images still go through Deflate, at level 0 (stored blocks, no CPU spent
// compressing), rather than a plain stored entry. Streamed entries end with a data descriptor,
// and the streaming reader used on import (fflate's Unzip) finds an entry's end by scanning for
// ZIP signatures. If an image's raw bytes happen to contain one, a plain stored entry would be
// cut short without any error; inside a Deflate stream the cut is caught as a broken entry.
const COMPRESSED_IMAGE = /\.(?:avif|gif|jpe?g|png|webp)$/i;

export interface ZipBuilder {
  /** Add an in-memory text entry (stored as UTF-8). */
  addText(name: string, text: string): Promise<void>;
  /** Add an entry whose bytes come from a readable stream; resolves once the stream is fully consumed. */
  addStream(name: string, stream: Readable): Promise<void>;
  /** Add one file from disk under the given entry name. */
  addFile(name: string, absolutePath: string): Promise<void>;
  /** Add every file below a directory, recursively, as `<prefix>/<relative path>`. */
  addDirectory(absolutePath: string, prefix: string): Promise<void>;
}

/**
 * Stream a ZIP into `res`. `build` adds the entries; the archive is closed once it resolves.
 * The caller sets Content-Type / Content-Disposition first.
 *
 * If something fails before any byte was sent, the client gets a plain 500 with the message.
 * If the download had already started, the connection is destroyed instead: appending an error
 * message to half a ZIP would hand the client a corrupt file that looks complete.
 */
export async function streamZipResponse(res: Response, build: (zip: ZipBuilder) => Promise<void>): Promise<void> {
  let zipError: Error | null = null;

  // fflate calls this synchronously whenever compressed output is ready.
  const zip = new Zip((error, chunk, final) => {
    if (error) { zipError = error; return; }
    if (!res.destroyed) res.write(chunk);
    if (final && !res.destroyed) res.end();
  });

  // Stop early when the client went away or fflate reported a problem.
  const checkAlive = () => {
    if (zipError) throw zipError;
    if (res.destroyed) throw new Error("The client closed the download.");
  };

  // Wait for the response buffer to empty before compressing more, so a slow client
  // doesn't make the server buffer the whole archive.
  const waitForDrain = async () => {
    if (!res.writableNeedDrain || res.destroyed) return;
    await new Promise<void>((resolve) => {
      const done = () => { res.off("drain", done); res.off("close", done); resolve(); };
      res.on("drain", done);
      res.on("close", done);
    });
  };

  // Feed one entry chunk by chunk; an empty final push marks the entry complete.
  const addChunks = async (name: string, chunks: AsyncIterable<Uint8Array | string>) => {
    checkAlive();
    const entry = new ZipDeflate(name, { level: COMPRESSED_IMAGE.test(name) ? 0 : 1 });
    zip.add(entry);
    for await (const chunk of chunks) {
      entry.push(typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk);
      checkAlive();
      await waitForDrain();
      checkAlive();
    }
    entry.push(new Uint8Array(0), true);
    await waitForDrain();
    checkAlive();
  };

  const builder: ZipBuilder = {
    addText: (name, text) => addChunks(name, (async function* () { yield Buffer.from(text, "utf8"); })()),
    async addStream(name, stream) {
      try {
        await addChunks(name, stream);
      } catch (error) {
        stream.destroy();
        throw error;
      }
    },
    addFile(name, absolutePath) {
      checkAlive();
      return builder.addStream(name, fs.createReadStream(absolutePath));
    },
    async addDirectory(absolutePath, prefix) {
      const entries = await fs.promises.readdir(absolutePath, { recursive: true, withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        const file = path.join(entry.parentPath, entry.name);
        // ZIP entry names always use forward slashes, whatever the host OS.
        const relative = path.relative(absolutePath, file).split(path.sep).join("/");
        await builder.addFile(`${prefix}/${relative}`, file);
      }
    },
  };

  try {
    await build(builder);
    zip.end();
    checkAlive();
  } catch (error) {
    if (res.destroyed) return;
    if (res.headersSent) {
      res.destroy(error instanceof Error ? error : undefined);
    } else {
      res.removeHeader("Content-Disposition");
      res.status(500).type("text/plain").end(errorMessage(error, "Could not build the ZIP file."));
    }
  }
}
