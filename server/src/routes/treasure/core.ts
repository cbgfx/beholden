import { z } from "zod";
import type { Express } from "express";
import type Database from "better-sqlite3";
import type { ServerContext } from "../../server/context.js";
import { requireCampaignExists, requireParam } from "../../lib/routeHelpers.js";
import { parseBody } from "../../lib/validate.js";
import { rowToTreasure, nextSortFor, TREASURE_COLS } from "../../lib/db.js";
import { toTreasureDto } from "../../lib/apiCollections.js";
import { dmOrAdmin, memberOrAdmin } from "../../middleware/campaignAuth.js";
import type { StoredTreasureState } from "../../server/userData.js";
import { parseStoredPresentationEntry } from "../../services/compendium/storedCompendium.js";
import { registerTreasureAwardRoute } from "./award.js";

const TreasureQtyBody = z.object({
  qty: z.number().int().min(1),
});

const TreasureCreateBody = z.discriminatedUnion("source", [
  z.object({
    source: z.literal("compendium"),
    itemId: z.string(),
    qty: z.number().int().min(1).optional(),
  }),
  z.object({
    source: z.literal("custom"),
    qty: z.number().int().min(1).optional(),
    custom: z.object({
      name: z.string().trim().min(1),
      rarity: z.string().nullable().optional(),
      type: z.string().nullable().optional(),
      attunement: z.boolean().optional(),
      magic: z.boolean().optional(),
      text: z.string().optional(),
    }).optional(),
  }),
]);

export function treasureRuleset(db: Database.Database, campaignId: string): string {
  return (db.prepare("SELECT ruleset FROM campaigns WHERE id=?").get(campaignId) as { ruleset: string } | undefined)?.ruleset ?? "5.5e";
}

export function hydrateTreasureEntry(db: Database.Database, entry: ReturnType<typeof rowToTreasure>) {
  if (!entry.itemId) return entry;
  const itemRow = db
    .prepare("SELECT name, rarity, type, type_key, attunement, magic, data_json FROM compendium_items WHERE id = ? AND ruleset = ?")
    .get(entry.itemId, treasureRuleset(db, entry.campaignId)) as
      | {
          name: string;
          rarity: string | null;
          type: string | null;
          type_key: string | null;
          attunement: number;
          magic: number;
          data_json: string;
        }
      | undefined;
  if (!itemRow) return entry;
  const itemData = parseStoredPresentationEntry("items", itemRow.data_json);
  const itemText = Array.isArray(itemData.text) ? itemData.text.join("\n\n") : (itemData.text ?? "");
  const hasPlaceholderName = !String(entry.name ?? "").trim() || entry.name === "New Item";
  return {
    ...entry,
    // Legacy rows may have source mismatches; if itemId resolves, prefer real compendium metadata.
    source: entry.source === "compendium" ? entry.source : (hasPlaceholderName ? "compendium" : entry.source),
    name: hasPlaceholderName ? String(itemRow.name ?? "").trim() || entry.name : entry.name,
    rarity: itemRow.rarity ?? entry.rarity,
    type: itemRow.type ?? entry.type,
    type_key: itemRow.type_key ?? entry.type_key,
    attunement: Boolean(itemRow.attunement),
    magic: Boolean(itemRow.magic),
    text: entry.text || String(itemText ?? ""),
  };
}

export function registerTreasureRoutes(app: Express, ctx: ServerContext) {
  const { db } = ctx;
  const { uid, now, normalizeKey } = ctx.helpers;
  const isListView = (value: unknown): boolean => {
    const raw = String(value ?? "").trim().toLowerCase();
    return raw === "list" || raw === "summary" || raw === "compact";
  };
  const emitTreasureChange = (args: {
    campaignId: string;
    adventureId?: string | null;
    encounterId?: string | null;
    action: "upsert" | "delete" | "refresh";
    treasureId?: string;
    treasure?: ReturnType<typeof toTreasureDto>;
  }) => {
    ctx.broadcast("treasure:delta", {
      campaignId: args.campaignId,
      adventureId: args.adventureId ?? null,
      encounterId: args.encounterId ?? null,
      action: args.action,
      ...(args.treasureId ? { treasureId: args.treasureId } : {}),
      ...(args.treasure ? { treasure: args.treasure } : {}),
    });
  };

  function readTreasureList(
    scope: "campaign" | "adventure" | "encounter",
    scopeId: string,
  ) {
    const where = scope === "campaign"
      ? "t.campaign_id = ? AND t.adventure_id IS NULL"
      : scope === "adventure"
        ? "t.adventure_id = ?"
        : "t.encounter_id = ?";
    const rows = db.prepare(`
      SELECT
        t.id, t.campaign_id, t.adventure_id, t.encounter_id, t.item_id,
        CASE
          WHEN TRIM(COALESCE(t.name, '')) = '' OR t.name = 'New Item'
            THEN COALESCE(NULLIF(TRIM(ci.name), ''), t.name)
          ELSE t.name
        END AS resolved_name,
        COALESCE(ci.rarity, t.rarity) AS resolved_rarity,
        COALESCE(ci.type, t.type) AS resolved_type,
        CASE WHEN ci.id IS NULL THEN t.attunement ELSE ci.attunement END AS resolved_attunement,
        CASE WHEN ci.id IS NULL THEN t.magic ELSE ci.magic END AS resolved_magic,
        t.qty, t.sort, t.updated_at
      FROM treasure t
      LEFT JOIN compendium_items ci ON ci.id = t.item_id AND ci.ruleset = (SELECT ruleset FROM campaigns WHERE id = t.campaign_id)
      WHERE ${where}
      ORDER BY COALESCE(t.sort, 9999) ASC, t.updated_at DESC
    `).all(scopeId) as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      id: row.id,
      campaignId: row.campaign_id,
      adventureId: row.adventure_id,
      encounterId: row.encounter_id,
      itemId: row.item_id,
      name: row.resolved_name,
      qty: row.qty,
      rarity: row.resolved_rarity,
      type: row.resolved_type,
      attunement: Boolean(row.resolved_attunement),
      magic: Boolean(row.resolved_magic),
      sort: row.sort,
      updatedAt: row.updated_at,
    }));
  }

  // MARK: - GET /api/campaigns/:campaignId/treasure
  app.get("/api/campaigns/:campaignId/treasure", memberOrAdmin(db), (req, res) => {
    const campaignId = requireParam(req, res, "campaignId");
    if (!campaignId) return;
    if (!requireCampaignExists(db, campaignId, res)) return;
    if (isListView(req.query.view)) return res.json(readTreasureList("campaign", campaignId));
    const rows = db
      .prepare(
        `SELECT ${TREASURE_COLS} FROM treasure WHERE campaign_id = ? AND adventure_id IS NULL ORDER BY COALESCE(sort, 9999) ASC, updated_at DESC`
      )
      .all(campaignId) as Record<string, unknown>[];
    const treasure = rows.map(rowToTreasure).map((entry) => hydrateTreasureEntry(db, entry));
    res.json(treasure.map(toTreasureDto));
  });

  // MARK: - GET /api/adventures/:adventureId/treasure
  app.get("/api/adventures/:adventureId/treasure", memberOrAdmin(db), (req, res) => {
    const adventureId = requireParam(req, res, "adventureId");
    if (!adventureId) return;
    const a = db.prepare("SELECT id FROM adventures WHERE id = ?").get(adventureId);
    if (!a) return res.status(404).json({ ok: false, message: "Adventure not found" });
    if (isListView(req.query.view)) return res.json(readTreasureList("adventure", adventureId));
    const rows = db
      .prepare(
        `SELECT ${TREASURE_COLS} FROM treasure WHERE adventure_id = ? ORDER BY COALESCE(sort, 9999) ASC, updated_at DESC`
      )
      .all(adventureId) as Record<string, unknown>[];
    const treasure = rows.map(rowToTreasure).map((entry) => hydrateTreasureEntry(db, entry));
    res.json(treasure.map(toTreasureDto));
  });

  // MARK: - GET /api/encounters/:encounterId/treasure
  app.get("/api/encounters/:encounterId/treasure", memberOrAdmin(db), (req, res) => {
    const encounterId = requireParam(req, res, "encounterId");
    if (!encounterId) return;
    const e = db.prepare("SELECT id FROM encounters WHERE id = ?").get(encounterId);
    if (!e) return res.status(404).json({ ok: false, message: "Encounter not found" });
    if (isListView(req.query.view)) return res.json(readTreasureList("encounter", encounterId));
    const rows = db
      .prepare(
        `SELECT ${TREASURE_COLS} FROM treasure WHERE encounter_id = ? ORDER BY COALESCE(sort, 9999) ASC, updated_at DESC`
      )
      .all(encounterId) as Record<string, unknown>[];
    const treasure = rows.map(rowToTreasure).map((entry) => hydrateTreasureEntry(db, entry));
    res.json(treasure.map(toTreasureDto));
  });

  // MARK: - GET /api/treasure/:treasureId
  app.get("/api/treasure/:treasureId", memberOrAdmin(db), (req, res) => {
    const treasureId = requireParam(req, res, "treasureId");
    if (!treasureId) return;
    const row = db
      .prepare(`SELECT ${TREASURE_COLS} FROM treasure WHERE id = ?`)
      .get(treasureId) as Record<string, unknown> | undefined;
    if (!row) return res.status(404).json({ ok: false, message: "Treasure not found" });
    res.json(toTreasureDto(hydrateTreasureEntry(db, rowToTreasure(row))));
  });

  // MARK: - PATCH /api/treasure/:treasureId/qty
  app.patch("/api/treasure/:treasureId/qty", dmOrAdmin(db), (req, res) => {
    const treasureId = requireParam(req, res, "treasureId");
    if (!treasureId) return;
    const row = db
      .prepare(`SELECT ${TREASURE_COLS} FROM treasure WHERE id = ?`)
      .get(treasureId) as Record<string, unknown> | undefined;
    if (!row) return res.status(404).json({ ok: false, message: "Treasure not found" });
    const { qty } = parseBody(TreasureQtyBody, req);
    const treasure = hydrateTreasureEntry(db, rowToTreasure(row));
    const t = now();
    db.prepare(
      "UPDATE treasure SET source = ?, item_id = ?, name = ?, rarity = ?, type = ?, type_key = ?, attunement = ?, magic = ?, text = ?, qty = ?, updated_at = ? WHERE id = ?",
    ).run(
      treasure.source,
      treasure.itemId,
      treasure.name,
      treasure.rarity,
      treasure.type,
      treasure.type_key,
      treasure.attunement ? 1 : 0,
      treasure.magic ? 1 : 0,
      treasure.text,
      qty,
      t,
      treasureId,
    );
    const updatedRow = db
      .prepare(`SELECT ${TREASURE_COLS} FROM treasure WHERE id = ?`)
      .get(treasureId) as Record<string, unknown>;
    const dto = toTreasureDto(hydrateTreasureEntry(db, rowToTreasure(updatedRow)));
    emitTreasureChange({
      campaignId: treasure.campaignId,
      adventureId: treasure.adventureId ?? null,
      encounterId: treasure.encounterId ?? null,
      action: "upsert",
      treasureId,
      treasure: dto,
    });
    res.json(dto);
  });

  registerTreasureAwardRoute(app, ctx);

  // MARK: - POST /api/campaigns/:campaignId/treasure
  app.post("/api/campaigns/:campaignId/treasure", dmOrAdmin(db), (req, res) => {
    const campaignId = requireParam(req, res, "campaignId");
    if (!campaignId) return;
    if (!requireCampaignExists(db, campaignId, res)) return;
    const b = parseBody(TreasureCreateBody, req);
    const out = createTreasureEntry({
      campaignId, adventureId: null,
      source: b.source,
      itemId: b.source === "compendium" ? b.itemId : undefined,
      custom: b.source === "custom" ? b.custom : undefined,
      qty: b.qty,
    });
    if (out.error) return res.status(out.error.status).json({ ok: false, message: out.error.message });
    const dto = toTreasureDto(hydrateTreasureEntry(db, out.entry));
    emitTreasureChange({
      campaignId,
      adventureId: null,
      encounterId: null,
      action: "upsert",
      treasureId: out.entry.id,
      treasure: dto,
    });
    res.json(dto);
  });

  // MARK: - POST /api/adventures/:adventureId/treasure
  app.post("/api/adventures/:adventureId/treasure", dmOrAdmin(db), (req, res) => {
    const adventureId = requireParam(req, res, "adventureId");
    if (!adventureId) return;
    const aRow = db
      .prepare("SELECT campaign_id FROM adventures WHERE id = ?")
      .get(adventureId) as { campaign_id: string } | undefined;
    if (!aRow) return res.status(404).json({ ok: false, message: "Adventure not found" });
    const b = parseBody(TreasureCreateBody, req);
    const out = createTreasureEntry({
      campaignId: aRow.campaign_id, adventureId,
      source: b.source,
      itemId: b.source === "compendium" ? b.itemId : undefined,
      custom: b.source === "custom" ? b.custom : undefined,
      qty: b.qty,
    });
    if (out.error) return res.status(out.error.status).json({ ok: false, message: out.error.message });
    const dto = toTreasureDto(hydrateTreasureEntry(db, out.entry));
    emitTreasureChange({
      campaignId: aRow.campaign_id,
      adventureId,
      encounterId: null,
      action: "upsert",
      treasureId: out.entry.id,
      treasure: dto,
    });
    res.json(dto);
  });

  // MARK: - POST /api/encounters/:encounterId/treasure
  app.post("/api/encounters/:encounterId/treasure", dmOrAdmin(db), (req, res) => {
    const encounterId = requireParam(req, res, "encounterId");
    if (!encounterId) return;
    const eRow = db
      .prepare("SELECT campaign_id, adventure_id FROM encounters WHERE id = ?")
      .get(encounterId) as { campaign_id: string; adventure_id: string } | undefined;
    if (!eRow) return res.status(404).json({ ok: false, message: "Encounter not found" });
    const b = parseBody(TreasureCreateBody, req);
    const out = createTreasureEntry({
      campaignId: eRow.campaign_id, adventureId: eRow.adventure_id, encounterId,
      source: b.source,
      itemId: b.source === "compendium" ? b.itemId : undefined,
      custom: b.source === "custom" ? b.custom : undefined,
      qty: b.qty,
    });
    if (out.error) return res.status(out.error.status).json({ ok: false, message: out.error.message });
    const dto = toTreasureDto(hydrateTreasureEntry(db, out.entry));
    emitTreasureChange({
      campaignId: eRow.campaign_id,
      adventureId: eRow.adventure_id,
      encounterId,
      action: "upsert",
      treasureId: out.entry.id,
      treasure: dto,
    });
    res.json(dto);
  });

  // MARK: - DELETE /api/treasure/:treasureId
  app.delete("/api/treasure/:treasureId", dmOrAdmin(db), (req, res) => {
    const treasureId = requireParam(req, res, "treasureId");
    if (!treasureId) return;
    const row = db
      .prepare(`SELECT ${TREASURE_COLS} FROM treasure WHERE id = ?`)
      .get(treasureId) as Record<string, unknown> | undefined;
    if (!row) return res.status(404).json({ ok: false, message: "Treasure not found" });
    const t = rowToTreasure(row);
    db.prepare("DELETE FROM treasure WHERE id = ?").run(treasureId);
    emitTreasureChange({
      campaignId: t.campaignId,
      adventureId: t.adventureId ?? null,
      encounterId: t.encounterId ?? null,
      action: "delete",
      treasureId,
    });
    res.json({ ok: true });
  });

  type TreasureResult =
    | { entry: ReturnType<typeof rowToTreasure>; error?: never }
    | { error: { status: number; message: string }; entry?: never };

  function createTreasureEntry({
    campaignId,
    adventureId,
    encounterId,
    source,
    itemId,
    custom,
    qty: qtyRaw,
  }: {
    campaignId: string;
    adventureId?: string | null;
    encounterId?: string | null;
    source: "compendium" | "custom";
    itemId?: unknown;
    custom?: unknown;
    qty?: unknown;
  }): TreasureResult {
    const qty = Math.max(1, Math.round(Number(qtyRaw ?? 1))) || 1;
    const id = uid();
    const t = now();

    let entry: StoredTreasureState = {
      source,
      itemId: itemId != null ? String(itemId) : null,
      name: "New Item",
      rarity: null,
      type: null,
      type_key: null,
      attunement: false,
      magic: false,
      text: "",
      qty,
    };

    if (source === "compendium") {
      const itRow = db
        .prepare("SELECT name, data_json FROM compendium_items WHERE id = ? AND ruleset = ?")
        .get(String(itemId ?? ""), treasureRuleset(db, campaignId)) as { name: string; data_json: string } | undefined;
      if (!itRow)
        return { error: { status: 404, message: "Item not found in compendium" } };
      const it = parseStoredPresentationEntry("items", itRow.data_json);
      entry = {
        source,
        itemId: String(itemId ?? ""),
        name: String(itRow.name ?? "").trim() || "New Item",
        rarity: typeof it.rarity === "string" ? it.rarity : null,
        type: typeof it.type === "string" ? it.type : null,
        type_key: typeof (it.typeKey ?? it.type_key) === "string" ? String(it.typeKey ?? it.type_key) : null,
        attunement: Boolean(it.attunement),
        magic: Boolean(it.magic),
        text: Array.isArray(it.text) ? it.text.join("\n\n") : String(it.text ?? ""),
        qty,
      };
    } else {
      const c = (custom as Record<string, unknown>) ?? {};
      const type = c.type != null ? String(c.type).trim() : null;
      entry = {
        source,
        itemId: null,
        name: String(c.name ?? "New Item").trim() || "New Item",
        rarity: c.rarity != null ? String(c.rarity).trim() : null,
        type,
        type_key: type ? normalizeKey(type) : null,
        attunement: Boolean(c.attunement),
        magic: Boolean(c.magic),
        text: c.text != null ? String(c.text) : "",
        qty,
      };
    }

    const sort = encounterId
      ? nextSortFor(db, "treasure", "encounter_id", encounterId)
      : adventureId
        ? nextSortFor(db, "treasure", "adventure_id", adventureId)
        : nextSortFor(db, "treasure", "campaign_id", campaignId);

    db.prepare(`
      INSERT INTO treasure
        (id, campaign_id, adventure_id, encounter_id, source, item_id, name, rarity, type, type_key, attunement, magic, text, qty, sort, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      campaignId,
      adventureId ?? null,
      encounterId ?? null,
      entry.source,
      entry.itemId,
      entry.name,
      entry.rarity,
      entry.type,
      entry.type_key,
      entry.attunement ? 1 : 0,
      entry.magic ? 1 : 0,
      entry.text,
      entry.qty,
      sort,
      t,
      t
    );

    const createdEntry = rowToTreasure(
      db.prepare(`SELECT ${TREASURE_COLS} FROM treasure WHERE id = ?`).get(id) as Record<string, unknown>
    );
    return { entry: createdEntry };
  }
}
