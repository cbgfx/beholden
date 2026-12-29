import type { Express, Request, Response } from "express";
import type { StoredEncounterActor } from "../../server/userData.js";
import type { ServerContext } from "../../server/context.js";
import { requireParam } from "../../lib/routeHelpers.js";
import { dmOrAdmin, memberOrAdmin } from "../../middleware/campaignAuth.js";
import { ENCOUNTER_ACTOR_COLS, rowToEncounterActor } from "../../lib/db.js";
import { toEncounterActorDto } from "../../lib/apiActors.js";
import {
  hydratePlayerCombatant,
  syncCombatantToPlayer,
  updateEncounterActor,
} from "../../services/combat.js";
import { followOwnerInitiative } from "../../services/creatureCombatants.js";
import { atomic, commitAware } from "../../server/atomicRoute.js";

export function fulfillInitiativePrompt(
  ctx: ServerContext,
  actor: StoredEncounterActor,
  campaignId: string | null,
) {
  if (actor.baseType !== "player" || actor.initiative == null) return;

  ctx.db.prepare("DELETE FROM initiative_prompts WHERE combatant_id = ?").run(actor.id);
  if (!campaignId) return;

  const character = ctx.db
    .prepare("SELECT character_id FROM player_rows WHERE id = ?")
    .get(actor.baseId) as { character_id: string } | undefined;
  if (!character?.character_id) return;

  ctx.broadcast("initiative:fulfilled", {
    campaignId,
    encounterId: actor.encounterId,
    combatantId: actor.id,
    characterId: character.character_id,
  });
}

// Shared HP arithmetic for the combat-status endpoint: resolves current/max HP (max HP plus
// any bonus) and returns null when either value is missing or the result isn't a usable number,
// so callers can skip the combatant instead of showing garbage health text.
function resolveHpBucket(
  hpCurrent: number | null,
  hpMax: number | null,
  hpMaxBonus: number | null,
): { current: number; maximum: number } | null {
  if (hpCurrent == null || hpMax == null) return null;
  const current = Number(hpCurrent);
  const maximum = Number(hpMax) + Number(hpMaxBonus ?? 0);
  if (!Number.isFinite(current) || !Number.isFinite(maximum) || maximum <= 0) return null;
  return { current, maximum };
}

// A player only submits initiative/reaction updates for their own combatant, unless they're an
// admin. Shared by the initiative and reaction routes below, which enforce the same rule.
function requireOwnsPlayerCombatant(
  db: ServerContext["db"],
  req: Request,
  res: Response,
  existing: { baseId: string },
): boolean {
  if (req.user!.isAdmin) return true;
  const owned = db.prepare(`
    SELECT 1
    FROM player_rows p
    LEFT JOIN user_characters uc ON uc.id = p.character_id
    WHERE p.id = ? AND (p.user_id = ? OR uc.user_id = ?)
  `).get(existing.baseId, req.user!.userId, req.user!.userId);
  if (!owned) {
    res.status(403).json({ ok: false, message: "You do not own this combatant" });
    return false;
  }
  return true;
}

export function registerCombatInitiativeRoutes(app: Express, context: ServerContext) {
  const ctx = commitAware(context);
  const { db } = ctx;
  const { now } = ctx.helpers;

  // MARK: - GET /api/me/characters/:characterId/initiative-prompt
  app.get("/api/me/characters/:characterId/initiative-prompt", (req, res) => {
    const characterId = requireParam(req, res, "characterId");
    if (!characterId) return;

    const owned = db
      .prepare("SELECT 1 FROM user_characters WHERE id = ? AND user_id = ?")
      .get(characterId, req.user!.userId);
    if (!owned && !req.user!.isAdmin) {
      return res.status(404).json({ ok: false, message: "Character not found" });
    }

    const prompt = db.prepare(`
      SELECT ip.encounter_id AS encounterId, ip.combatant_id AS combatantId
      FROM initiative_prompts ip
      JOIN combatants c ON c.id = ip.combatant_id AND c.encounter_id = ip.encounter_id
      WHERE ip.character_id = ?
        AND json_extract(c.live_json, '$.initiative') IS NULL
      ORDER BY ip.created_at, ip.combatant_id
      LIMIT 1
    `).get(characterId) as { encounterId: string; combatantId: string } | undefined;

    res.json({ prompt: prompt ?? null });
  });

  // MARK: - DELETE /api/me/characters/:characterId/initiative-prompt
  app.delete("/api/me/characters/:characterId/initiative-prompt", (req, res) => {
    const characterId = requireParam(req, res, "characterId");
    if (!characterId) return;

    const owned = db
      .prepare("SELECT 1 FROM user_characters WHERE id = ? AND user_id = ?")
      .get(characterId, req.user!.userId);
    if (!owned && !req.user!.isAdmin) {
      return res.status(404).json({ ok: false, message: "Character not found" });
    }

    const rawCombatantId = (req.body as { combatantId?: unknown }).combatantId;
    if (typeof rawCombatantId !== "string" || !rawCombatantId) {
      return res.status(400).json({ ok: false, message: "combatantId is required" });
    }

    db.prepare(
      "DELETE FROM initiative_prompts WHERE combatant_id = ? AND character_id = ?",
    ).run(rawCombatantId, characterId);

    res.json({ ok: true });
  });

  // MARK: - GET /api/me/characters/:characterId/combat-status
  app.get("/api/me/characters/:characterId/combat-status", (req, res) => {
    const characterId = requireParam(req, res, "characterId");
    if (!characterId) return;

    const owned = db
      .prepare("SELECT 1 FROM user_characters WHERE id = ? AND user_id = ?")
      .get(characterId, req.user!.userId);
    if (!owned && !req.user!.isAdmin) {
      return res.status(404).json({ ok: false, message: "Character not found" });
    }

    const row = db.prepare(`
      SELECT c.id AS combatantId, c.encounter_id AS encounterId, c.live_json AS liveJson,
        e.combat_active_combatant_id AS activeCombatantId
      FROM player_rows p
      JOIN combatants c ON c.base_type = 'player' AND c.base_id = p.id
      JOIN encounters e ON e.id = c.encounter_id
      WHERE p.character_id = ?
        AND json_extract(c.live_json, '$.initiative') IS NOT NULL
        AND COALESCE(e.status, 'Open') != 'Complete'
      ORDER BY c.updated_at DESC
      LIMIT 1
    `).get(characterId) as { combatantId: string; encounterId: string; liveJson: string; activeCombatantId: string | null } | undefined;

    if (!row) return res.json({ combat: null });

    let usedReaction = false;
    try {
      const live = JSON.parse(row.liveJson ?? "{}") as { usedReaction?: unknown };
      usedReaction = live.usedReaction === true;
    } catch {
      // default false
    }

    const engagedRows = db.prepare(`
      SELECT
        c.id,
        json_extract(c.snapshot_json, '$.label') AS label,
        json_extract(c.live_json, '$.hpCurrent') AS hpCurrent,
        json_extract(c.snapshot_json, '$.hpMax') AS hpMax,
        COALESCE(json_extract(c.live_json, '$.overrides.hpMaxBonus'), 0) AS hpMaxBonus,
        json_extract(c.live_json, '$.conditions') AS conditionsJson
      FROM combatants c
      WHERE c.encounter_id = ?
        AND COALESCE(json_extract(c.snapshot_json, '$.friendly'), 0) = 0
        AND json_extract(c.live_json, '$.engagedWithPlayers') = 1
      ORDER BY COALESCE(c.sort, 9999), c.created_at
    `).all(row.encounterId) as Array<{
      id: string;
      label: string | null;
      hpCurrent: number | null;
      hpMax: number | null;
      hpMaxBonus: number | null;
      conditionsJson: string | null;
    }>;

    const engagedEnemies = engagedRows.flatMap((enemy) => {
      const bucket = resolveHpBucket(enemy.hpCurrent, enemy.hpMax, enemy.hpMaxBonus);
      if (!bucket) return [];
      const { current, maximum } = bucket;
      const health = current <= 0 ? "Down" : current * 2 <= maximum ? "Bloodied" : "Damaged";
      let conditions: Array<{ key: string; hexAbility?: string }> = [];
      try {
        const parsed = enemy.conditionsJson ? JSON.parse(enemy.conditionsJson) : [];
        if (Array.isArray(parsed)) {
          conditions = parsed
            .map((c) => {
              const key = String(c?.key ?? "");
              if (!key) return null;
              const hexAbility = typeof c?.hexAbility === "string" ? c.hexAbility : undefined;
              return hexAbility ? { key, hexAbility } : { key };
            })
            .filter((c): c is { key: string; hexAbility?: string } => c !== null);
        }
      } catch {
        // no conditions
      }
      return [{ id: enemy.id, name: enemy.label || "Enemy", health, conditions }];
    });

    const allyRows = db.prepare(`
      SELECT
        c.id,
        c.base_type AS baseType,
        json_extract(c.snapshot_json, '$.label') AS label,
        CASE WHEN c.base_type = 'player' THEN COALESCE(p.hp_current, json_extract(c.live_json, '$.hpCurrent')) ELSE json_extract(c.live_json, '$.hpCurrent') END AS hpCurrent,
        CASE WHEN c.base_type = 'player' THEN COALESCE(p.hp_max, json_extract(c.snapshot_json, '$.hpMax')) ELSE json_extract(c.snapshot_json, '$.hpMax') END AS hpMax,
        CASE WHEN c.base_type = 'player'
          THEN COALESCE(json_extract(p.live_json, '$.overrides.hpMaxBonus'), 0)
          ELSE COALESCE(json_extract(c.live_json, '$.overrides.hpMaxBonus'), 0)
        END AS hpMaxBonus
      FROM combatants c
      LEFT JOIN player_rows p ON c.base_type = 'player' AND p.id = c.base_id
      WHERE c.encounter_id = ?
        AND c.id != ?
        AND COALESCE(json_extract(c.snapshot_json, '$.friendly'), 0) = 1
      ORDER BY COALESCE(c.sort, 9999), c.created_at
    `).all(row.encounterId, row.combatantId) as Array<{
      id: string;
      baseType: string;
      label: string | null;
      hpCurrent: number | null;
      hpMax: number | null;
      hpMaxBonus: number | null;
    }>;

    const allies = allyRows.flatMap((ally) => {
      const bucket = resolveHpBucket(ally.hpCurrent, ally.hpMax, ally.hpMaxBonus);
      if (!bucket) return [];
      const { current, maximum } = bucket;
      const health = current <= 0 ? "Down" : current * 2 <= maximum ? "Bloody" : current < maximum ? "Damaged" : "Healthy";
      const hpPercent = ally.baseType === "player"
        ? Math.max(0, Math.min(100, Math.round((current / maximum) * 100)))
        : undefined;
      return [{ id: ally.id, name: ally.label || "Ally", health, ...(hpPercent == null ? {} : { hpPercent }) }];
    });

    res.json({
      combat: {
        encounterId: row.encounterId,
        combatantId: row.combatantId,
        activeCombatantId: row.activeCombatantId,
        usedReaction,
        engagedEnemies,
        allies,
      },
    });
  });

  app.post(
    "/api/encounters/:encounterId/prompt-initiative",
    dmOrAdmin(db),
    (req, res) => {
      const encounterId = requireParam(req, res, "encounterId");
      if (!encounterId) return;

      const encounter = db
        .prepare("SELECT campaign_id FROM encounters WHERE id = ?")
        .get(encounterId) as { campaign_id: string } | undefined;
      if (!encounter) return res.status(404).json({ ok: false, message: "Encounter not found" });

      const rows = db.prepare(`
        SELECT c.id AS combatant_id, p.character_id
        FROM combatants c
        JOIN player_rows p ON c.base_type = 'player' AND p.id = c.base_id
        WHERE c.encounter_id = ? AND json_extract(c.live_json, '$.initiative') IS NULL
      `).all(encounterId) as Array<{ combatant_id: string; character_id: string }>;

      const prompts = rows
        .filter((row) => row.character_id)
        .map((row) => ({
          characterId: String(row.character_id),
          combatantId: String(row.combatant_id),
        }));
      if (prompts.length === 0) return res.json({ ok: true, prompted: 0 });

      const createdAt = now();
      db.transaction(() => {
        const savePrompt = db.prepare(`
          INSERT INTO initiative_prompts
            (combatant_id, encounter_id, campaign_id, character_id, created_at)
          VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(combatant_id) DO UPDATE SET
            encounter_id = excluded.encounter_id,
            campaign_id = excluded.campaign_id,
            character_id = excluded.character_id,
            created_at = excluded.created_at
        `);
        for (const prompt of prompts) {
          savePrompt.run(
            prompt.combatantId,
            encounterId,
            encounter.campaign_id,
            prompt.characterId,
            createdAt,
          );
        }
      })();

      ctx.broadcast("initiative:prompt", {
        campaignId: encounter.campaign_id,
        encounterId,
        prompts,
      });

      res.json({ ok: true, prompted: prompts.length });
    },
  );

  app.post(
    "/api/encounters/:encounterId/combatants/:combatantId/initiative",
    memberOrAdmin(db),
    atomic(db, (req, res) => {
      const encounterId = requireParam(req, res, "encounterId");
      if (!encounterId) return;
      const combatantId = requireParam(req, res, "combatantId");
      if (!combatantId) return;

      const rawInitiative = (req.body as { initiative?: unknown }).initiative;
      const initiative =
        typeof rawInitiative === "number" && Number.isFinite(rawInitiative)
          ? Math.round(rawInitiative)
          : null;
      if (initiative === null) {
        return res.status(400).json({ ok: false, message: "initiative must be a finite number" });
      }

      const existingRow = db
        .prepare(`SELECT ${ENCOUNTER_ACTOR_COLS} FROM combatants WHERE id = ? AND encounter_id = ?`)
        .get(combatantId, encounterId) as Record<string, unknown> | undefined;
      if (!existingRow) return res.status(404).json({ ok: false, message: "Not found" });

      const existing = hydratePlayerCombatant(db, rowToEncounterActor(existingRow));
      if (existing.baseType !== "player") {
        return res.status(403).json({ ok: false, message: "Not a player combatant" });
      }

      if (!requireOwnsPlayerCombatant(db, req, res, existing)) return;

      const updatedAt = now();
      const next: StoredEncounterActor = { ...existing, initiative, updatedAt };
      updateEncounterActor(db, next, updatedAt);
      const synced = syncCombatantToPlayer(db, next, updatedAt);

      ctx.broadcast("encounter:combatantsDelta", {
        encounterId,
        action: "upsert",
        combatantId: next.id,
        combatant: toEncounterActorDto(next),
      });
      followOwnerInitiative(db, ctx.broadcast, next, existing.initiative, updatedAt);
      fulfillInitiativePrompt(ctx, next, synced?.campaignId ?? null);

      res.json({ ok: true });
    }),
  );

  app.post(
    "/api/encounters/:encounterId/combatants/:combatantId/reaction",
    memberOrAdmin(db),
    (req, res) => {
      const encounterId = requireParam(req, res, "encounterId");
      if (!encounterId) return;
      const combatantId = requireParam(req, res, "combatantId");
      if (!combatantId) return;

      const rawUsedReaction = (req.body as { usedReaction?: unknown }).usedReaction;
      if (typeof rawUsedReaction !== "boolean") {
        return res.status(400).json({ ok: false, message: "usedReaction must be a boolean" });
      }

      const existingRow = db
        .prepare(`SELECT ${ENCOUNTER_ACTOR_COLS} FROM combatants WHERE id = ? AND encounter_id = ?`)
        .get(combatantId, encounterId) as Record<string, unknown> | undefined;
      if (!existingRow) return res.status(404).json({ ok: false, message: "Not found" });

      const existing = hydratePlayerCombatant(db, rowToEncounterActor(existingRow));
      if (existing.baseType !== "player") {
        return res.status(403).json({ ok: false, message: "Not a player combatant" });
      }

      if (!requireOwnsPlayerCombatant(db, req, res, existing)) return;

      const updatedAt = now();
      const next: StoredEncounterActor = { ...existing, usedReaction: rawUsedReaction, updatedAt };
      updateEncounterActor(db, next, updatedAt);

      ctx.broadcast("encounter:combatantsDelta", {
        encounterId,
        action: "upsert",
        combatantId: next.id,
        combatant: toEncounterActorDto(next),
      });

      res.json({ ok: true });
    },
  );
}
