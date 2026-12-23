import type { Express } from "express";
import type { ServerContext } from "../../server/context.js";
import { requireParam } from "../../lib/routeHelpers.js";
import { parseBody } from "../../lib/validate.js";
import { rowToCharacterSheet, CHARACTER_SHEET_COLS } from "../../lib/db.js";
import { requireAuth } from "../../middleware/auth.js";
import { buildCampaignCharacterLiveState, buildMirroredPlayerSnapshot, insertProjectedPlayerRow } from "../../services/characters.js";
import { removePlayerFromCampaign } from "../../services/characterDeletion.js";
import { AssignBody, UnassignBody, makeEmitPlayerChange } from "./helpers.js";
import { ensureLinkedBinderMortalForCharacter } from "../../services/binders/linkedPlayerIdentity.js";
import { atomic } from "../../server/atomicRoute.js";

/** Bringing a character into campaigns, and taking it out of one. */
export function registerCharacterCampaignRoutes(app: Express, ctx: ServerContext) {
  const { db } = ctx;
  const { uid, now } = ctx.helpers;
  const emitPlayerChange = makeEmitPlayerChange(ctx);

  // MARK: - POST /api/me/characters/:id/assign
  app.post("/api/me/characters/:id/assign", requireAuth, atomic(db, (req, res) => {
    const charId = requireParam(req, res, "id");
    if (!charId) return;
    const userId = req.user!.userId;
    const isAdmin = Boolean(req.user!.isAdmin);

    const existing = db
      .prepare(`SELECT ${CHARACTER_SHEET_COLS} FROM user_characters WHERE id = ? AND user_id = ?`)
      .get(charId, userId) as Record<string, unknown> | undefined;
    if (!existing) return res.status(404).json({ ok: false, message: "Not found" });
    const char = rowToCharacterSheet(existing);

    const { campaignIds } = parseBody(AssignBody, req);
    const t = now();
    const results: { campaignId: string; playerId: string }[] = [];
    const snapshot = buildMirroredPlayerSnapshot(char);

    for (const campaignId of campaignIds) {
      // Verify user is a member of the campaign (admins are always allowed)
      if (!isAdmin) {
        const membership = db
          .prepare("SELECT id FROM campaign_membership WHERE campaign_id = ? AND user_id = ?")
          .get(campaignId, userId);
        if (!membership) continue;
      }

      const existing_link = db
        .prepare("SELECT id FROM player_rows WHERE campaign_id = ? AND character_id = ?")
        .get(campaignId, charId) as { id: string } | undefined;

      // Already in the campaign: its player reads the sheet, so there is nothing to bring up to date.
      if (existing_link?.id) {
        emitPlayerChange({ campaignId, action: "upsert", playerId: existing_link.id, characterId: charId });
        results.push({ campaignId, playerId: existing_link.id });
        continue;
      }

      // The row's profile and live columns are required, so they are filled from the sheet, but a
      // linked player is always read from its sheet (lib/playerRowsView.ts); only the portrait
      // column means something here - a DM's campaign portrait - and it starts empty.
      const playerId = uid();
      insertProjectedPlayerRow(db, {
        playerId,
        campaignId,
        characterId: charId,
        snapshot,
        liveState: buildCampaignCharacterLiveState(char),
        createdAt: t,
        updatedAt: t,
        userId,
      });
      emitPlayerChange({ campaignId, action: "upsert", playerId, characterId: charId });
      results.push({ campaignId, playerId });
    }

    ensureLinkedBinderMortalForCharacter(db, charId, ctx.helpers);

    res.json({ ok: true, results });
  }));

  // MARK: - POST /api/me/characters/:id/unassign
  app.post("/api/me/characters/:id/unassign", requireAuth, atomic(db, (req, res) => {
    const charId = requireParam(req, res, "id");
    if (!charId) return;
    const userId = req.user!.userId;

    const existing = db
      .prepare("SELECT id FROM user_characters WHERE id = ? AND user_id = ?")
      .get(charId, userId) as { id: string } | undefined;
    if (!existing) return res.status(404).json({ ok: false, message: "Not found" });

    const { campaignId } = parseBody(UnassignBody, req);

    const link = db
      .prepare("SELECT id FROM player_rows WHERE character_id = ? AND campaign_id = ?")
      .get(charId, campaignId) as { id: string } | undefined;

    // Leaving the campaign means leaving its encounters too.
    if (link?.id) removePlayerFromCampaign(ctx, { id: link.id, campaignId, characterId: charId });

    res.json({ ok: true });
  }));
}
