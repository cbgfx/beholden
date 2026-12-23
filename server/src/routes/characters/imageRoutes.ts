import type { Express } from "express";
import type { ServerContext } from "../../server/context.js";
import { requireParam } from "../../lib/routeHelpers.js";
import { requireAuth, recheckRequestAccess } from "../../middleware/auth.js";
import { getAssignedPlayers } from "../../services/characters.js";
import { installPreparedImage, prepareUploadedImage } from "../../lib/imageHelpers.js";
import { absolutizePublicUrlForRequest } from "../../lib/publicUrl.js";
import { syncLinkedMortalPortraitFromCharacter } from "../../services/binders/linkedCharacterSync.js";
import { requireOwnedCharacter, makeEmitPlayerChange } from "./helpers.js";

/** A character's portrait. */
export function registerCharacterImageRoutes(app: Express, ctx: ServerContext) {
  const { db } = ctx;
  const { now } = ctx.helpers;
  const emitPlayerChange = makeEmitPlayerChange(ctx);

  // MARK: - POST /api/me/characters/:id/image
  app.post("/api/me/characters/:id/image", requireAuth, ctx.imageUpload.single("image"), async (req, res) => {
    const charId = requireParam(req, res, "id");
    if (!charId) return;
    if (!requireOwnedCharacter(db, charId, req.user!.userId, res)) return;
    const prepared = await prepareUploadedImage(req.file);
    if (!prepared.ok) return res.status(400).json({ ok: false, message: prepared.message });
    if (!recheckRequestAccess(db, req, res, requireAuth)) return;
    if (!requireOwnedCharacter(db, charId, req.user!.userId, res)) return;
    const thumbnail = prepared.image;

    const imagesDir = ctx.path.join(ctx.paths.dataDir, "character-images");
    const filename = `${charId}.webp`;
    installPreparedImage(ctx, imagesDir, charId, thumbnail);
    const imageUrl = `/character-images/${filename}`;
    const t = now();
    db.transaction(() => {
      db.prepare("UPDATE user_characters SET image_url = ?, image_updated_at = ?, updated_at = ? WHERE id = ?").run(imageUrl, t, t, charId);
      syncLinkedMortalPortraitFromCharacter(db, charId, imageUrl, t);
    })();
    // Campaign players show the sheet's portrait unless the DM chose one for the campaign.
    for (const { player_id, campaign_id } of getAssignedPlayers(db, charId)) {
      emitPlayerChange({ campaignId: campaign_id, action: "upsert", playerId: player_id, characterId: charId });
    }
    res.json({ ok: true, imageUrl: absolutizePublicUrlForRequest(req, imageUrl) });
  });

  // MARK: - DELETE /api/me/characters/:id/image
  app.delete("/api/me/characters/:id/image", requireAuth, (req, res) => {
    const charId = requireParam(req, res, "id");
    if (!charId) return;
    if (!requireOwnedCharacter(db, charId, req.user!.userId, res)) return;
    const imagesDir = ctx.path.join(ctx.paths.dataDir, "character-images");
    const imgPath = ctx.path.join(imagesDir, `${charId}.webp`);
    try { if (ctx.fs.existsSync(imgPath)) ctx.fs.unlinkSync(imgPath); } catch { /* best-effort */ }
    const t = now();
    db.transaction(() => {
      db.prepare("UPDATE user_characters SET image_url = NULL, image_updated_at = ?, updated_at = ? WHERE id = ?").run(t, t, charId);
      syncLinkedMortalPortraitFromCharacter(db, charId, null, t);
    })();
    // Campaign players show the sheet's portrait unless the DM chose one for the campaign.
    for (const { player_id, campaign_id } of getAssignedPlayers(db, charId)) {
      emitPlayerChange({ campaignId: campaign_id, action: "upsert", playerId: player_id, characterId: charId });
    }
    res.json({ ok: true });
  });
}
