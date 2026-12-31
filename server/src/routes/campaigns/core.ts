// server/src/routes/campaigns.ts
import { z } from "zod";
import type { Express } from "express";
import { deferBroadcasts } from "../../server/deferredBroadcast.js";
import type { ServerContext } from "../../server/context.js";
import { parseBody } from "../../lib/validate.js";
import { requireCampaignExists, requireParam } from "../../lib/routeHelpers.js";
import { rowToCampaign, rowToCampaignCharacter, CAMPAIGN_CHARACTER_COLS } from "../../lib/db.js";
import { effectiveMaxHp, overridesAfterLongRest, resolvePolymorphRevert } from "@beholden/shared/domain/actors";
import { conditionsAfterRest } from "@beholden/shared/domain/conditions";
import { broadcastPlayerCombatantChanges, getAssignedPlayers, updateCampaignCharacterLive } from "../../services/characters.js";
import { longRestCharacterSheet } from "../../services/longRest.js";
import { rowToEncounterActor } from "../../lib/db.js";
import { ENCOUNTER_ACTOR_COLS } from "../../lib/db.js";
import { buildEncounterActorLive, sweepPlayerConcentration, updateEncounterActor } from "../../services/combat.js";
import { endConditionsFromEncounters } from "../../services/combat.removal.js";
import { installPreparedImage, prepareUploadedImage, deleteImageFiles } from "../../lib/imageHelpers.js";
import { absolutizePublicUrlForRequest } from "../../lib/publicUrl.js";
import { withAbsoluteImageUrl } from "../../lib/routeImageUrl.js";
import { requireAdmin, recheckRequestAccess } from "../../middleware/auth.js";
import { dmOrAdmin, memberOrAdmin } from "../../middleware/campaignAuth.js";
import { atomic, commitAware } from "../../server/atomicRoute.js";

const CampaignUpsertBody = z.object({
  name: z.string().trim().max(128).optional(),
  // A CSS colour, used in style attributes: a hex value or a short colour name, nothing longer.
  color: z.string().trim().max(32).nullable().optional(),
  isActive: z.boolean().optional(),
  ruleset: z.enum(["5e", "5.5e"]).optional(),
});
const CampaignBinderContentBody = z.object({
  campaignStory: z.string().max(500_000).nullable().optional(),
  campaignNotes: z.string().max(500_000).nullable().optional(),
}).strict().refine((body) => Object.keys(body).length > 0, {
  message: "Campaign Story or Campaign Notes is required",
});

export function registerCampaignRoutes(app: Express, context: ServerContext) {
  const ctx = commitAware(context);
  const { db } = ctx;
  const { now, uid } = ctx.helpers;

  // MARK: - GET /api/campaigns
  app.get("/api/campaigns", (req, res) => {
    const user = req.user!;
    const rows = user.isAdmin
      ? db.prepare(`
          SELECT c.id, c.name, c.color, c.image_url, c.image_updated_at, c.shared_notes, c.campaign_story, c.campaign_notes,
                 c.binder_id, c.current_date_text, c.current_date_sort, c.ruleset, c.is_active, c.created_at, c.updated_at,
                 COUNT(p.id) AS player_count
          FROM campaigns c
          LEFT JOIN player_rows p ON p.campaign_id = c.id
          GROUP BY c.id
          ORDER BY c.updated_at DESC
        `).all() as Record<string, unknown>[]
      : db.prepare(`
          SELECT c.id, c.name, c.color, c.image_url, c.image_updated_at, c.shared_notes, c.campaign_story, c.campaign_notes,
                 c.binder_id, c.current_date_text, c.current_date_sort, c.ruleset, c.is_active, c.created_at, c.updated_at,
                 COUNT(p.id) AS player_count
          FROM campaigns c
          LEFT JOIN player_rows p ON p.campaign_id = c.id
          WHERE c.id IN (SELECT campaign_id FROM campaign_membership WHERE user_id = ? AND role = 'dm')
          GROUP BY c.id
          ORDER BY c.updated_at DESC
        `).all(user.userId) as Record<string, unknown>[];

    res.json(rows.map((r) => withAbsoluteImageUrl(req, {
      ...rowToCampaign(r),
      playerCount: r.player_count as number,
    })));
  });

  // Player-facing: all campaigns the current user is a member of (any role).

  // MARK: - GET /api/me/campaigns
  app.get("/api/me/campaigns", (req, res) => {
    const user = req.user!;
    const rows = db.prepare(`
        SELECT c.id, c.name, c.color, c.image_url, c.image_updated_at, c.shared_notes,
               c.binder_id, c.current_date_text, c.current_date_sort, c.ruleset, c.is_active, c.created_at, c.updated_at,
               COUNT(p.id) AS player_count
        FROM campaigns c
        LEFT JOIN player_rows p ON p.campaign_id = c.id
        WHERE c.is_active = 1
          AND EXISTS (
            SELECT 1
            FROM campaign_membership cm
            WHERE cm.campaign_id = c.id
              AND cm.user_id = ?
          )
        GROUP BY c.id
        ORDER BY c.updated_at DESC
      `).all(user.userId) as Record<string, unknown>[];
    res.json(rows.map((r) => withAbsoluteImageUrl(req, {
      ...rowToCampaign(r),
      playerCount: r.player_count as number,
    })));
  });

  // MARK: - POST /api/campaigns
  app.post("/api/campaigns", requireAdmin, atomic(db, (req, res) => {
    const body = parseBody(CampaignUpsertBody, req);
    const name = (body.name ?? "").toString().trim() || "New Campaign";
    const color = body.color ?? "#f59e0b";
    const ruleset = body.ruleset ?? "5.5e";
    const id = uid();
    const t = now();
    db.prepare(
      `INSERT INTO campaigns (id, name, color, ruleset, image_url, shared_notes, created_at, updated_at) VALUES (?, ?, ?, ?, NULL, '', ?, ?)`
    ).run(id, name, color, ruleset, t, t);
    ctx.helpers.seedDefaultConditions(id);
    ctx.broadcast("campaigns:changed", { campaignId: id });
    res.json(withAbsoluteImageUrl(req, {
      id,
      name,
      color,
      ruleset,
      imageUrl: null,
      sharedNotes: "",
      binderId: null,
      currentDate: { text: null, sort: null },
      isActive: true,
      createdAt: t,
      updatedAt: t,
    }));
  }));

  // MARK: - PUT /api/campaigns/:campaignId
  app.put("/api/campaigns/:campaignId", dmOrAdmin(db), (req, res) => {
    const campaignId = requireParam(req, res, "campaignId");
    if (!campaignId) return;
    const row = db.prepare(`
      SELECT id, name, color, image_url, image_updated_at, shared_notes, campaign_story, campaign_notes,
             binder_id, current_date_text, current_date_sort, ruleset, is_active, created_at, updated_at
      FROM campaigns WHERE id = ?
    `).get(campaignId) as Record<string, unknown> | undefined;
    if (!row) return res.status(404).json({ ok: false, message: "Campaign not found" });
    const body = parseBody(CampaignUpsertBody, req);
    const name = (body.name ?? "").toString().trim() || (row.name as string);
    const color = body.color !== undefined ? (body.color ?? null) : (row.color as string | null ?? null);
    const isActive = body.isActive ?? row.is_active !== 0;
    const ruleset = body.ruleset ?? (row.ruleset === "5e" ? "5e" : "5.5e");
    const t = now();
    db.prepare("UPDATE campaigns SET name = ?, color = ?, ruleset = ?, is_active = ?, updated_at = ? WHERE id = ?")
      .run(name, color, ruleset, isActive ? 1 : 0, t, campaignId);
    ctx.broadcast("campaigns:changed", { campaignId });
    res.json(withAbsoluteImageUrl(req, { ...rowToCampaign(row), name, color, ruleset, isActive, updatedAt: t }));
  });

  // MARK: - PATCH /api/campaigns/:campaignId/binder-content
  app.patch("/api/campaigns/:campaignId/binder-content", dmOrAdmin(db), (req, res) => {
    const campaignId = requireParam(req, res, "campaignId");
    if (!campaignId) return;
    const body = parseBody(CampaignBinderContentBody, req);
    const existing = db.prepare("SELECT campaign_story, campaign_notes FROM campaigns WHERE id = ?").get(campaignId) as
      | { campaign_story: string | null; campaign_notes: string | null }
      | undefined;
    if (!existing) return res.status(404).json({ ok: false, message: "Campaign not found" });
    const clean = (value: string | null | undefined, fallback: string | null) =>
      value === undefined ? fallback : value?.trim() || null;
    const campaignStory = clean(body.campaignStory, existing.campaign_story);
    const campaignNotes = clean(body.campaignNotes, existing.campaign_notes);
    const t = now();
    db.prepare("UPDATE campaigns SET campaign_story = ?, campaign_notes = ?, updated_at = ? WHERE id = ?")
      .run(campaignStory, campaignNotes, t, campaignId);
    ctx.broadcast("campaigns:changed", { campaignId });
    res.json({ ok: true, campaignId, campaignStory, campaignNotes, updatedAt: t });
  });

  // MARK: - DELETE /api/campaigns/:campaignId
  app.delete("/api/campaigns/:campaignId", requireAdmin, (req, res) => {
    const campaignId = requireParam(req, res, "campaignId");
    if (!campaignId) return;
    if (!requireCampaignExists(db, campaignId, res)) return;

    // FK CASCADE handles all related rows (adventures → encounters/combatants, players, inpcs, etc.)
    // The characters themselves are not deleted, so what its monsters did to them is ended first.
    const announceEndedConditions = db.transaction(() => {
      const encounterIds = db.prepare("SELECT id FROM encounters WHERE campaign_id = ?").pluck().all(campaignId) as string[];
      const announce = endConditionsFromEncounters(db, ctx.broadcast, encounterIds, now());
      db.prepare("DELETE FROM campaigns WHERE id = ?").run(campaignId);
      return announce;
    })();
    announceEndedConditions();

    // Best-effort removal of campaign image files.
    const imagesDir = ctx.path.join(ctx.paths.dataDir, "campaign-images");
    deleteImageFiles(ctx, imagesDir, campaignId);

    ctx.broadcast("campaigns:changed", { campaignId });
    res.json({ ok: true });
  });

  // Long Rest for the whole party - the same long rest as each player's own button. On every
  // player row and player combatant: full HP, temporary bonuses gone, death saves cleared, and every
  // condition a night outlasts ended. On every linked character sheet as well: spell slots, class
  // resources, hit dice and item charges back, one level of exhaustion gone, concentration over.
  // (A species trait granting Heroic Inspiration on a rest is still the player's own button: the
  // server does not read species traits.)

  // MARK: - POST /api/campaigns/:campaignId/fullRest
  app.post("/api/campaigns/:campaignId/fullRest", dmOrAdmin(db), (req, res) => {
    const campaignId = requireParam(req, res, "campaignId");
    if (!campaignId) return;
    if (!requireCampaignExists(db, campaignId, res)) return;

    const t = now();
    const playerRows = db
      .prepare(`SELECT ${CAMPAIGN_CHARACTER_COLS} FROM player_rows WHERE campaign_id = ?`)
      .all(campaignId) as Record<string, unknown>[];

    // A character in two of this DM's campaigns still rests once.
    const restedCharacterIds = new Set<string>();
    const restedPlayerIds = new Set<string>();
    const endedConcentration = new Map<string, { previous: NonNullable<ReturnType<typeof rowToCampaignCharacter>["conditions"]>; next: NonNullable<ReturnType<typeof rowToCampaignCharacter>["conditions"]> }>();
    const updates = deferBroadcasts(ctx.broadcast);

    // Reset all player combatants across every encounter in the campaign.
    const combatantRows = db.prepare(
      `SELECT ${ENCOUNTER_ACTOR_COLS}
       FROM combatants
       WHERE base_type = 'player'
         AND encounter_id IN (SELECT id FROM encounters WHERE campaign_id = ?)`
    ).all(campaignId) as Record<string, unknown>[];

    db.transaction(() => {
      for (const row of playerRows) {
        const player = rowToCampaignCharacter(row);
        if (player.isDead || (player.deathSaves?.fail ?? 0) >= 3) continue;
        // A polymorphed character reverts first: the condition holds the AC and HP maximum the form
        // replaced, so it has to be unwound rather than wiped along with the rest.
        // `player` is read from its one home, so for a linked character these are the sheet's own.
        const revert = resolvePolymorphRevert(player);
        const restedOverrides = overridesAfterLongRest(revert?.overrides ?? player.overrides);
        // Full HP means the maximum plus any bonus marked permanent, which outlives the night.
        const rested = {
          hpCurrent: effectiveMaxHp(player.hpMax, restedOverrides),
          overrides: restedOverrides,
          conditions: conditionsAfterRest(revert?.conditions ?? player.conditions, "long"),
        };
        if (player.characterId) {
          if (restedCharacterIds.has(player.characterId)) continue;
          restedCharacterIds.add(player.characterId);
          // The sheet: its live state plus everything else a long rest restores, in one write.
          longRestCharacterSheet(db, player.characterId, rested, t);
        } else {
          updateCampaignCharacterLive(db, player.id, player, { ...rested, deathSaves: { success: 0, fail: 0 } }, t);
        }
        restedPlayerIds.add(player.id);
        if (player.conditions?.some((condition) => condition.key === "concentration")) {
          const linkedPlayers = player.characterId ? getAssignedPlayers(db, player.characterId) : [{ player_id: player.id }];
          for (const { player_id } of linkedPlayers) {
            endedConcentration.set(player_id, { previous: player.conditions, next: rested.conditions });
          }
        }
      }

      // A player combatant holds only what belongs to the fight; its HP and conditions are the
      // player's, rested above.
      for (const row of combatantRows) {
        const combatant = rowToEncounterActor(row);
        if (!restedPlayerIds.has(combatant.baseId)) continue;
        updateEncounterActor(
          db,
          {
            ...combatant,
            ...buildEncounterActorLive(combatant, { usedReaction: false, usedLegendaryActions: 0, usedSpellSlots: {} }),
            updatedAt: t,
          },
          t,
        );
      }
      for (const [playerId, { previous, next }] of endedConcentration) {
        sweepPlayerConcentration(db, updates.broadcast, playerId, previous, next, t);
      }
    })();

    updates.flush();

    const updatedEncounterIds = [...new Set(combatantRows.filter((row) => restedPlayerIds.has(String(row.base_id))).map((row) => row.encounter_id as string))];

    // A character that also plays in another campaign rested there too.
    const restedCampaignIds = new Set([campaignId]);
    for (const characterId of restedCharacterIds) {
      for (const player of getAssignedPlayers(db, characterId)) {
        if (player.campaign_id === campaignId) continue;
        restedCampaignIds.add(player.campaign_id);
        broadcastPlayerCombatantChanges(db, ctx.broadcast, player.player_id);
      }
    }
    for (const id of restedCampaignIds) {
      ctx.broadcast("players:delta", { campaignId: id, action: "refresh", longRestCharacterIds: [...restedCharacterIds] });
    }
    for (const encounterId of updatedEncounterIds) {
      ctx.broadcast("encounter:combatantsDelta", { encounterId, action: "refresh" });
    }

    res.json({ ok: true, playersUpdated: restedPlayerIds.size, encountersUpdated: updatedEncounterIds.length });
  });

  // Touch — update updatedAt to track last-accessed ordering.

  // MARK: - POST /api/campaigns/:campaignId/touch
  app.post("/api/campaigns/:campaignId/touch", memberOrAdmin(db), (req, res) => {
    const campaignId = requireParam(req, res, "campaignId");
    if (!campaignId) return;
    if (!requireCampaignExists(db, campaignId, res)) return;
    db.prepare("UPDATE campaigns SET updated_at = ? WHERE id = ?").run(now(), campaignId);
    ctx.broadcast("campaigns:changed", { campaignId });
    res.json({ ok: true });
  });

  // Upload campaign banner image — resized to a thumbnail (max 400px, WebP).

  // MARK: - POST /api/campaigns/:campaignId/image
  app.post("/api/campaigns/:campaignId/image", dmOrAdmin(db), ctx.imageUpload.single("image"), async (req, res) => {
    const campaignId = requireParam(req, res, "campaignId");
    if (!campaignId) return;
    if (!requireCampaignExists(db, campaignId, res)) return;
    const prepared = await prepareUploadedImage(req.file);
    if (!prepared.ok) return res.status(400).json({ ok: false, message: prepared.message });
    if (!recheckRequestAccess(db, req, res, dmOrAdmin(db))) return;
    if (!requireCampaignExists(db, campaignId, res)) return;
    const thumbnail = prepared.image;

    const imagesDir = ctx.path.join(ctx.paths.dataDir, "campaign-images");

    const filename = `${campaignId}.webp`;
    installPreparedImage(ctx, imagesDir, campaignId, thumbnail);

    const imageUrl = `/campaign-images/${filename}`;
    const t = now();
    db.prepare("UPDATE campaigns SET image_url = ?, image_updated_at = ?, updated_at = ? WHERE id = ?").run(imageUrl, t, t, campaignId);
    ctx.broadcast("campaigns:changed", { campaignId });
    res.json({ ok: true, imageUrl: absolutizePublicUrlForRequest(req, imageUrl) });
  });

  // Shared notes for every owner live in routes/sharedNotes.ts.

  // Remove campaign banner image.

  // MARK: - DELETE /api/campaigns/:campaignId/image
  app.delete("/api/campaigns/:campaignId/image", dmOrAdmin(db), (req, res) => {
    const campaignId = requireParam(req, res, "campaignId");
    if (!campaignId) return;
    if (!requireCampaignExists(db, campaignId, res)) return;

    const imagesDir = ctx.path.join(ctx.paths.dataDir, "campaign-images");
    deleteImageFiles(ctx, imagesDir, campaignId);

    const t = now();
    db.prepare("UPDATE campaigns SET image_url = NULL, image_updated_at = ?, updated_at = ? WHERE id = ?").run(t, t, campaignId);
    ctx.broadcast("campaigns:changed", { campaignId });
    res.json({ ok: true });
  });
}
