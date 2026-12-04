// server/src/routes/compendium/admin.ts
// Admin routes for the canonical Beholden compendium.

import type { Express } from "express";
import { ZipArchive } from "archiver";
import { finished } from "node:stream/promises";
import type { ServerContext } from "../../server/context.js";
import { requireAdmin, recheckRequestAccess } from "../../middleware/auth.js";
import { errorMessage } from "../../lib/errors.js";
import {
  importNativeCompendiumDocument,
  importValidatedNativeCompendiumBatches,
  isNativeCompendiumCategory,
  NATIVE_COMPENDIUM_CATEGORIES,
  parseNativeCompendiumDocument,
  previewValidatedNativeCompendiumBatches,
  resolveNativeCompendiumManifest,
  type NativeCompendiumManifestRequest,
} from "../../services/compendium/nativeCompendium.js";
import { assertNativeCompendiumGuardrails } from "../../services/compendium/nativeCompendiumGuardrails.js";
import { record } from "../../lib/jsonRecord.js";
import { compendiumUploadDirectory } from "../../lib/upload.js";
import { consumeCompendiumPreview, stageCompendiumPreview } from "../../services/compendium/stagedCompendiumPreview.js";
import { nativeCompendiumExportFilename, streamNativeCompendiumCategory } from "../../services/compendium/nativeCompendiumStreaming.js";
import { generateDefaultSrdCompendium } from "../../services/compendium/defaultSrdCompendium.js";

/** Every table the compendium lives in: what "Clear compendium" empties. A test holds this to the
 * schema, so a new compendium table cannot be missed. Nothing outside the compendium breaks when
 * they are emptied: whatever points at a compendium row keeps its own copy (see referenceRegistry). */
export const COMPENDIUM_TABLES = [
  "compendium_monsters",
  "compendium_items",
  "compendium_spells",
  "compendium_class_talents",
  "compendium_classes",
  "compendium_races",
  "compendium_backgrounds",
  "compendium_feats",
  "compendium_deck_cards",
  "compendium_bastion_rules",
  "compendium_bastion_spaces",
  "compendium_bastion_orders",
  "compendium_bastion_facilities",
] as const;

export function registerCompendiumAdminRoutes(app: Express, ctx: ServerContext) {
  const { db } = ctx;
  const previewDirectory = compendiumUploadDirectory(ctx.paths.dataDir);

  function broadcastImport(out: ReturnType<typeof importNativeCompendiumDocument>): void {
    ctx.broadcast("compendium:changed", {
      nativeImported: true,
      category: out.batches.length === 1 ? out.batches[0]?.category ?? "unknown" : "bundle",
      imported: out.imported,
      total: out.total,
    });
  }

  // MARK: - DELETE /api/compendium
  app.delete("/api/compendium", requireAdmin, (_req, res) => {
    db.transaction(() => {
      for (const table of COMPENDIUM_TABLES) db.prepare(`DELETE FROM ${table}`).run();
    })();
    ctx.broadcast("compendium:changed", { cleared: true });
    res.json({ ok: true });
  });

  // MARK: - GET /api/compendium/native/:category/export
  app.get("/api/compendium/native/:category/export", requireAdmin, (req, res, next) => {
    const category = String(req.params.category ?? "");
    if (!isNativeCompendiumCategory(category)) {
      return res.status(400).json({ ok: false, message: "Unknown compendium category." });
    }
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename=beholden-compendium-${category}.json`,
    );
    const stream = streamNativeCompendiumCategory(db, category);
    stream.on("error", next);
    stream.pipe(res);
  });

  // MARK: - GET /api/compendium/native/export-all.zip
  app.get("/api/compendium/native/export-all.zip", requireAdmin, async (_req, res, next) => {
    const archive = new ZipArchive({ zlib: { level: 9 } });
    archive.on("error", next);
    res.setHeader("Content-Type", "application/zip");
    res.setHeader(
      "Content-Disposition",
      "attachment; filename=beholden-compendium-all.zip",
    );
    archive.pipe(res);
    for (const category of NATIVE_COMPENDIUM_CATEGORIES) {
      const stream = streamNativeCompendiumCategory(db, category);
      archive.append(stream, { name: nativeCompendiumExportFilename(category) });
      // Do not queue multiple active SQLite iterators behind the archive.
      await finished(stream);
    }
    await archive.finalize();
  });

  function parseUploadedJson(file: Express.Multer.File): unknown {
    const text = file.buffer
      ? file.buffer.toString("utf-8")
      : ctx.fs.readFileSync(file.path, "utf-8");
    return JSON.parse(text.replace(/^\uFEFF/u, ""));
  }

  function removeUploadedFile(file: Express.Multer.File | undefined): void {
    if (!file?.path) return;
    try { ctx.fs.unlinkSync(file.path); } catch { /* best-effort cleanup after request */ }
  }

  // MARK: - POST /api/compendium/native/import
  app.post("/api/compendium/native/import", requireAdmin, ctx.compendiumUpload.single("file"), (req, res) => {
    if (!req.file) return res.status(400).json({ ok: false, message: "No file uploaded" });
    try {
      if (!recheckRequestAccess(db, req, res, requireAdmin)) return;
      let document: unknown;
      try {
        document = parseUploadedJson(req.file);
      } catch {
        return res.status(400).json({ ok: false, message: "Invalid JSON." });
      }
      const out = importNativeCompendiumDocument(db, document);
      broadcastImport(out);
      return res.json({ ok: true, ...out });
    } catch (error) {
      const message = errorMessage(error, "Native compendium import failed.");
      return res.status(400).json({ ok: false, message });
    } finally {
      removeUploadedFile(req.file);
    }
  });

  // MARK: - POST /api/compendium/srd/generate
  app.post("/api/compendium/srd/generate", requireAdmin, (_req, res) => {
    try {
      const out = generateDefaultSrdCompendium(db);
      broadcastImport(out);
      return res.json({ ok: true, ...out });
    } catch (error) {
      const message = errorMessage(error, "Bundled SRD import failed.");
      return res.status(400).json({ ok: false, message });
    }
  });

  // MARK: - POST /api/compendium/native/import-preview
  app.post("/api/compendium/native/import-preview", requireAdmin, (req, res) => {
    const previewToken = String(req.body?.previewToken ?? "");
    try {
      const out = consumeCompendiumPreview(previewDirectory, previewToken, (batches) => {
        // Schema parsing is reused from preview. Guardrails are intentionally refreshed
        // because referenced compendium rows may have changed during the preview window.
        assertNativeCompendiumGuardrails(db, batches);
        return importValidatedNativeCompendiumBatches(db, batches);
      });
      broadcastImport(out);
      return res.json({ ok: true, ...out });
    } catch (error) {
      const message = errorMessage(error, "Staged compendium import failed.");
      return res.status(400).json({ ok: false, message });
    }
  });

  // MARK: - POST /api/compendium/native/manifest
  app.post("/api/compendium/native/manifest", requireAdmin, (req, res) => {
    try {
      const body = record(req.body);
      const hashesInput = record(body.hashes);
      const hashes: Record<string, string> = {};
      for (const [key, value] of Object.entries(hashesInput)) {
        if (typeof value !== "string") {
          return res.status(400).json({ ok: false, message: `Manifest hash for "${key}" must be a string.` });
        }
        hashes[key] = value;
      }
      const request: NativeCompendiumManifestRequest = {
        version: Number(body.version),
        category: String(body.category ?? "") as NativeCompendiumManifestRequest["category"],
        hashes,
      };
      const result = resolveNativeCompendiumManifest(db, request);
      return res.json({ ok: true, ...result });
    } catch (error) {
      const message = errorMessage(error, "Compendium manifest lookup failed.");
      return res.status(400).json({ ok: false, message });
    }
  });

  // MARK: - POST /api/compendium/native/preview
  app.post("/api/compendium/native/preview", requireAdmin, ctx.compendiumUpload.single("file"), (req, res) => {
    if (!req.file) return res.status(400).json({ ok: false, message: "No file uploaded" });
    try {
      if (!recheckRequestAccess(db, req, res, requireAdmin)) return;
      let document: unknown;
      try {
        document = parseUploadedJson(req.file);
      } catch {
        return res.status(400).json({ ok: false, message: "Invalid JSON." });
      }
      const batches = parseNativeCompendiumDocument(document);
      assertNativeCompendiumGuardrails(db, batches);
      const preview = previewValidatedNativeCompendiumBatches(db, batches);
      const previewToken = stageCompendiumPreview(previewDirectory, req.file.path, batches);
      return res.json({ ok: true, ...preview, previewToken });
    } catch (error) {
      const message = errorMessage(error, "Native compendium preview failed.");
      return res.status(400).json({ ok: false, message });
    } finally {
      removeUploadedFile(req.file);
    }
  });

}
