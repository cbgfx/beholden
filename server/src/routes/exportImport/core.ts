// server/src/routes/exportImport.ts
import type { Express } from "express";
import type { ServerContext } from "../../server/context.js";
import { requireParam } from "../../lib/routeHelpers.js";
import { errorMessage } from "../../lib/errors.js";
import { requireAdmin } from "../../middleware/auth.js";
import { dmOrAdmin } from "../../middleware/campaignAuth.js";
import {
  rowToCampaign,
  rowToAdventure,
  rowToEncounter,
  rowToCampaignCharacter,
  rowToINpc,
  rowToNote,
  storedNoteTitle,
  rowToPartyInventoryItem,
  rowToTreasure,
  rowToCondition,
  rowToEncounterActor,
  ADVENTURE_COLS,
  ENCOUNTER_COLS,
  CAMPAIGN_CHARACTER_COLS,
  INPC_COLS,
  NOTE_COLS,
  PARTY_INVENTORY_COLS,
  TREASURE_COLS,
  CONDITION_COLS,
  ENCOUNTER_ACTOR_COLS,
  parseJson,
} from "../../lib/db.js";
import { importCampaignDocument } from "./helpers.js";
import { previewCampaignImport } from "./preview.js";
import { CAMPAIGN_EXPORT_FORMAT, CAMPAIGN_EXPORT_VERSION } from "./schemas.js";
import { BASTION_SELECT } from "../bastions/helpers.js";

export function registerExportImportRoutes(app: Express, ctx: ServerContext) {
  const { db } = ctx;

  // MARK: - GET /api/campaigns/:campaignId/export
  app.get("/api/campaigns/:campaignId/export", dmOrAdmin(db), (req, res) => {
    const campaignId = requireParam(req, res, "campaignId");
    if (!campaignId) return;

    const campaignRow = db
      .prepare("SELECT id, name, color, ruleset, image_url, image_updated_at, shared_notes, campaign_story, campaign_notes, party_currency_json, is_active, binder_id, current_date_text, current_date_sort, created_at, updated_at FROM campaigns WHERE id = ?")
      .get(campaignId) as Record<string, unknown> | undefined;
    if (!campaignRow) return res.status(404).json({ ok: false, message: "Campaign not found" });

    const campaign = { ...rowToCampaign(campaignRow), partyCurrency: parseJson(campaignRow.party_currency_json, { PP: 0, GP: 0, SP: 0, CP: 0 }) };
    const adventures = Object.fromEntries(
      (db.prepare(`SELECT ${ADVENTURE_COLS} FROM adventures WHERE campaign_id = ?`).all(campaignId) as Record<string, unknown>[])
        .map(rowToAdventure)
        .map((adventure) => [adventure.id, adventure]),
    );
    const encounters = Object.fromEntries(
      (db.prepare(`SELECT ${ENCOUNTER_COLS} FROM encounters WHERE campaign_id = ?`).all(campaignId) as Record<string, unknown>[])
        .map(rowToEncounter)
        .map((encounter) => [encounter.id, encounter]),
    );
    const players = Object.fromEntries(
      (db.prepare(`SELECT ${CAMPAIGN_CHARACTER_COLS} FROM player_rows WHERE campaign_id = ?`).all(campaignId) as Record<string, unknown>[])
        .map(rowToCampaignCharacter)
        .map((player) => [player.id, player]),
    );
    const inpcs = Object.fromEntries(
      (db.prepare(`SELECT ${INPC_COLS} FROM inpcs WHERE campaign_id = ?`).all(campaignId) as Record<string, unknown>[])
        .map(rowToINpc)
        .map((npc) => [npc.id, npc]),
    );
    const boardColumns = Object.fromEntries(
      (db.prepare("SELECT id, name, hidden, sort, created_at AS createdAt FROM board_columns WHERE campaign_id = ?").all(campaignId) as Array<{ id: string; hidden: number }>)
        .map((column) => [column.id, { ...column, hidden: column.hidden === 1 }]),
    );
    const notes = Object.fromEntries(
      (db.prepare(`SELECT ${NOTE_COLS} FROM notes WHERE campaign_id = ?`).all(campaignId) as Record<string, unknown>[])
        .map(rowToNote)
        // A note with no title of its own must keep it that way through a backup, so the title it
        // is listed by still follows its text after a restore.
        .map((note) => [note.id, { ...note, title: storedNoteTitle(note) }]),
    );
    const treasure = Object.fromEntries(
      (db.prepare(`SELECT ${TREASURE_COLS} FROM treasure WHERE campaign_id = ?`).all(campaignId) as Record<string, unknown>[])
        .map(rowToTreasure)
        .map((entry) => [entry.id, entry]),
    );
    const partyInventory = Object.fromEntries(
      (db.prepare(`SELECT ${PARTY_INVENTORY_COLS} FROM party_inventory WHERE campaign_id = ?`).all(campaignId) as Record<string, unknown>[])
        .map(rowToPartyInventoryItem)
        .map((item) => [item.id, item]),
    );
    const conditions = Object.fromEntries(
      (db.prepare(`SELECT ${CONDITION_COLS} FROM conditions WHERE campaign_id = ?`).all(campaignId) as Record<string, unknown>[])
        .map(rowToCondition)
        .map((condition) => [condition.id, condition]),
    );
    const bastions = Object.fromEntries(
      (db.prepare(
        `SELECT ${BASTION_SELECT} FROM bastions b WHERE b.campaign_id = ?`
      ).all(campaignId) as Record<string, unknown>[])
        .map((row) => ({
          id: String(row.id),
          campaignId: String(row.campaign_id),
          name: String(row.name ?? ""),
          active: Number(row.active ?? 0) === 1,
          walled: Number(row.walled ?? 0) === 1,
          defendersArmed: Math.max(0, Math.floor(Number(row.defenders_armed ?? 0))),
          defendersUnarmed: Math.max(0, Math.floor(Number(row.defenders_unarmed ?? 0))),
          assignedPlayerIds: parseJson<string[]>(row.assigned_player_ids_json, []),
          assignedCharacterIds: parseJson<string[]>(row.assigned_character_ids_json, []),
          notes: String(row.notes ?? ""),
          maintainOrder: Number(row.maintain_order ?? 0) === 1,
          facilities: parseJson<unknown[]>(row.facilities_json, []),
          createdAt: Number(row.created_at ?? Date.now()),
          updatedAt: Number(row.updated_at ?? Date.now()),
        }))
        .map((entry) => [entry.id, entry]),
    );

    const combatantsByEncounter = new Map<string, ReturnType<typeof rowToEncounterActor>[]>();
    for (const row of db.prepare(
      `SELECT ${ENCOUNTER_ACTOR_COLS}
       FROM combatants
       WHERE encounter_id IN (SELECT id FROM encounters WHERE campaign_id = ?)
       ORDER BY encounter_id, COALESCE(sort, 9999), created_at`
    ).all(campaignId) as Record<string, unknown>[]) {
      const encounterId = row.encounter_id as string;
      if (!combatantsByEncounter.has(encounterId)) combatantsByEncounter.set(encounterId, []);
      combatantsByEncounter.get(encounterId)!.push(rowToEncounterActor(row));
    }

    const combats: Record<string, unknown> = {};
    for (const encounterId of Object.keys(encounters)) {
      const encounter = encounters[encounterId] as { combat?: { round?: number; activeCombatantId?: string | null }; createdAt?: number; updatedAt?: number } | undefined;
      if (!encounter) continue;
      combats[encounterId] = {
        encounterId,
        round: encounter.combat?.round ?? 1,
        activeIndex: 0,
        activeCombatantId: encounter.combat?.activeCombatantId ?? null,
        combatants: combatantsByEncounter.get(encounterId) ?? [],
        createdAt: encounter.createdAt,
        updatedAt: encounter.updatedAt,
      };
    }

    const body = {
      format: CAMPAIGN_EXPORT_FORMAT,
      version: CAMPAIGN_EXPORT_VERSION,
      exportedAt: new Date().toISOString(),
      campaign,
      adventures,
      encounters,
      players,
      inpcs,
      boardColumns,
      notes,
      partyInventory,
      treasure,
      conditions,
      bastions,
      combats,
    };

    res.setHeader("Content-Type", "application/json");
    res.setHeader("Content-Disposition", `attachment; filename=campaign_${campaignId}.json`);
    res.send(JSON.stringify(body, null, 2));
  });

  app.post("/api/campaigns/import/preview", requireAdmin, ctx.upload.single("file"), (req, res) => {
    if (!req.file) return res.status(400).json({ ok: false, message: "No file uploaded" });
    try {
      res.json(previewCampaignImport(db, JSON.parse(req.file.buffer.toString("utf-8"))));
    } catch (error) {
      res.status(400).json({ ok: false, message: errorMessage(error, "Preview failed") });
    }
  });

  // MARK: - POST /api/campaigns/import
  app.post("/api/campaigns/import", requireAdmin, ctx.upload.single("file"), (req, res) => {
    if (!req.file) return res.status(400).json({ ok: false, message: "No file uploaded" });

    let doc: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(req.file.buffer.toString("utf-8"));
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return res.status(400).json({ ok: false, message: "Invalid campaign JSON" });
      }
      doc = parsed as Record<string, unknown>;
    } catch {
      return res.status(400).json({ ok: false, message: "Invalid JSON" });
    }

    let campaignId: string;
    try {
      const preview = previewCampaignImport(db, doc);
      // Recheck at commit: a campaign created after preview must not be silently replaced.
      if (preview.existingName !== null && req.body?.replaceCampaignId !== preview.campaignId) {
        return res.status(409).json({ ok: false, message: "This campaign already exists. Preview it and explicitly choose Replace campaign." });
      }
      campaignId = importCampaignDocument(db, doc, ctx.helpers.uid, ctx.broadcast);
    } catch (error) {
      const message = errorMessage(error, "Import failed");
      return res.status(400).json({ ok: false, message });
    }

    ctx.broadcast("campaigns:changed", { campaignId });
    res.json({ ok: true, campaignId });
  });

  // MARK: - GET /api/user/export
  app.get("/api/user/export", requireAdmin, (_req, res) => {
    const campaigns = (
      db.prepare("SELECT id, name, color, ruleset, image_url, image_updated_at, shared_notes, campaign_story, campaign_notes, party_currency_json, created_at, updated_at FROM campaigns").all() as Record<string, unknown>[]
    ).map(rowToCampaign);
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Content-Disposition", "attachment; filename=userData.json");
    res.send(JSON.stringify({ campaigns }, null, 2));
  });
}
