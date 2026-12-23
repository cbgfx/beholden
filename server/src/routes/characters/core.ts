import type { Express } from "express";
import { z } from "zod";
import type { ServerContext } from "../../server/context.js";
import { requireParam } from "../../lib/routeHelpers.js";
import { parseBody } from "../../lib/validate.js";
import { rowToCharacterSheet, CHARACTER_SHEET_COLS } from "../../lib/db.js";
import { withAbsoluteImageUrl } from "../../lib/routeImageUrl.js";
import { requireAuth } from "../../middleware/auth.js";
import { toCharacterCampaignAssignmentDto, toCharacterSheetDto } from "../../lib/apiActors.js";
import { getAssignments, getAssignmentsForCharacters, assignmentsToJson, mergeLiveStats } from "../../services/characters.js";
import { deleteCharacterWithPlayers } from "../../services/characterDeletion.js";
import {
  collectCampaignSharedNotes,
  inventoryRevOf,
  spellStateRevOf,
  requireOwnedCharacter,
  toCharacterSheetDtoInput,
} from "./helpers.js";
import { registerCharacterFieldPatchRoutes } from "./fieldPatchRoutes.js";
import { atomic, commitAware } from "../../server/atomicRoute.js";
import { registerCharacterBinderRoutes } from "./binderRoutes.js";
import { registerCharacterCampaignRoutes } from "./campaignRoutes.js";
import { registerCharacterCreateRoute } from "./createRoute.js";
import { registerCharacterImageRoutes } from "./imageRoutes.js";
import { registerCharacterUpdateRoute } from "./updateRoute.js";

/**
 * Player-owned characters. They exist on their own and can join any number of campaigns.
 * This file reads, archives and deletes them; the files beside it do the rest.
 */
export function registerCharacterRoutes(app: Express, context: ServerContext) {
  // Live updates from every route below wait until its writes are saved (server/atomicRoute.ts).
  const ctx = commitAware(context);
  const { db } = ctx;
  const { now } = ctx.helpers;

  registerCharacterFieldPatchRoutes(app, ctx);
  registerCharacterBinderRoutes(app, ctx);
  registerCharacterCreateRoute(app, ctx);
  registerCharacterUpdateRoute(app, ctx);
  registerCharacterCampaignRoutes(app, ctx);
  registerCharacterImageRoutes(app, ctx);

  // MARK: - GET /api/me/characters
  app.get("/api/me/characters", requireAuth, (req, res) => {
    const userId = req.user!.userId;
    const chars = db
      .prepare(`SELECT ${CHARACTER_SHEET_COLS} FROM user_characters WHERE user_id = ? ORDER BY updated_at DESC`)
      .all(userId) as Record<string, unknown>[];

    const sheets = chars.map((c) => rowToCharacterSheet(c));
    const assignmentsByChar = getAssignmentsForCharacters(db, sheets.map((s) => s.id));
    const result = sheets.map((char) => {
      const assignments = assignmentsByChar.get(char.id) ?? [];
      return { ...withAbsoluteImageUrl(req, toCharacterSheetDto(
        toCharacterSheetDtoInput(
          mergeLiveStats(db, char, assignments),
          toCharacterCampaignAssignmentDto(assignmentsToJson(assignments)),
        ),
      )), inventoryRev: inventoryRevOf(char.characterData), spellStateRev: spellStateRevOf(char.characterData) };
    });

    res.json(result);
  });

  // MARK: - GET /api/me/characters/:id
  app.get("/api/me/characters/:id", requireAuth, (req, res) => {
    const charId = requireParam(req, res, "id");
    if (!charId) return;
    const userId = req.user!.userId;
    const row = db
      .prepare(`SELECT ${CHARACTER_SHEET_COLS} FROM user_characters WHERE id = ? AND user_id = ?`)
      .get(charId, userId) as Record<string, unknown> | undefined;
    if (!row) return res.status(404).json({ ok: false, message: "Not found" });

    const char = rowToCharacterSheet(row);
    const assignments = getAssignments(db, char.id);
    const merged = mergeLiveStats(db, char, assignments);
    const binderIdentity = db.prepare(`
      SELECT b.id AS binderId, b.name AS binderName
      FROM binder_player_characters bpc
      JOIN binder_records br ON br.id = bpc.mortal_id
      JOIN binders b ON b.id = br.binder_id
      WHERE bpc.character_id = ?
    `).get(charId) ?? null;

    res.json({
      binderIdentity,
      ...withAbsoluteImageUrl(req, toCharacterSheetDto(
        toCharacterSheetDtoInput(
          merged,
          toCharacterCampaignAssignmentDto(assignmentsToJson(assignments)),
          collectCampaignSharedNotes(db, assignments, charId),
        ),
      )),
      inventoryRev: inventoryRevOf(char.characterData),
      spellStateRev: spellStateRevOf(char.characterData),
    });
  });

  // MARK: - PATCH /api/me/characters/:id/activity
  app.patch("/api/me/characters/:id/activity", requireAuth, (req, res) => {
    const charId = requireParam(req, res, "id");
    if (!charId) return;
    const body = parseBody(z.object({ isActive: z.boolean() }).strict(), req);
    const result = db.prepare(`
      UPDATE user_characters
      SET is_active = ?, updated_at = ?
      WHERE id = ? AND user_id = ?
    `).run(body.isActive ? 1 : 0, now(), charId, req.user!.userId);
    if (result.changes === 0) return res.status(404).json({ ok: false, message: "Not found" });
    res.json({ ok: true, isActive: body.isActive });
  });

  // MARK: - DELETE /api/me/characters/:id
  app.delete("/api/me/characters/:id", requireAuth, atomic(db, (req, res) => {
    const charId = requireParam(req, res, "id");
    if (!charId) return;
    if (!requireOwnedCharacter(db, charId, req.user!.userId, res)) return;

    // Its campaign players, their places in encounters and its portraits go with it.
    deleteCharacterWithPlayers(ctx, charId);
    res.json({ ok: true });
  }));
}
