import { isDeepStrictEqual } from "node:util";
// Player self-service PATCH endpoints that update a single field of a character's live state.
// The sheet is its one home: campaigns and fights read it from there (lib/playerRowsView.ts), so
// these write the sheet only and then tell them to read again.

import type { Express } from "express";
import { z } from "zod";
import type { ServerContext } from "../../server/context.js";
import type { StoredConditionInstance } from "../../server/userData.js";
import { requireParam } from "../../lib/routeHelpers.js";
import { parseBody } from "../../lib/validate.js";
import { rowToCharacterSheet, CHARACTER_SHEET_COLS } from "../../lib/db.js";
import { requireAuth } from "../../middleware/auth.js";
import {
  getAssignedPlayers,
  broadcastPlayerCombatantChanges,
  sheetOwnLiveState,
  buildCharacterSheetState,
  mergeLiveStats,
  characterSheetDbColumns,
} from "../../services/characters.js";
import { concentrationSaveDc } from "@beholden/shared/domain/conditions";
import { effectiveMaxHp, resolveActorDamage, resolveActorHealing } from "@beholden/shared/domain/actors";
import { DEFAULT_OVERRIDES } from "../../lib/defaults.js";
import { ConditionInstanceSchema, sameConditions } from "../../lib/schemas.js";
import { resolveConditionTransition, shouldClearTrackedConcentration } from "../../services/combatTransitions.js";
import { sweepPlayerConcentration } from "../../services/combat.js";
import { OverridesBody, requireOwnedCharacter, makeEmitPlayerChange, spellStateRevOf } from "./helpers.js";
import { atomic, commitAware } from "../../server/atomicRoute.js";

const ResourceList = z.array(z.record(z.string(), z.unknown()));

const HpChangeBody = z.object({
  kind: z.enum(["damage", "heal"]),
  amount: z.number().int().min(1).max(1_000_000),
}).strict();

const ConditionsBody = z.object({
  conditions: z.array(ConditionInstanceSchema).max(100),
  previousConditions: z.array(ConditionInstanceSchema).max(100).optional(),
  resourceChange: z.object({ previous: ResourceList, next: ResourceList }).optional(),
});

// A bonus stacked on the character's score (Permanent Buffs), not the
// absolute score -- can legitimately be negative, so only finite/non-zero is
// filtered here, not an absolute 1-30 range (that clamp applies to the
// resulting score, computed client-side).
function normalizeAbilityScores(value: unknown): { str?: number; dex?: number; con?: number; int?: number; wis?: number; cha?: number } | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Record<string, unknown>;
  const next: { str?: number; dex?: number; con?: number; int?: number; wis?: number; cha?: number } = {};
  for (const key of ["str", "dex", "con", "int", "wis", "cha"] as const) {
    const parsed = Math.floor(Number(raw[key]));
    if (Number.isFinite(parsed) && parsed !== 0 && Math.abs(parsed) <= 30) next[key] = parsed;
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

export function registerCharacterFieldPatchRoutes(app: Express, context: ServerContext) {
  const ctx = commitAware(context);
  const { db } = ctx;
  const { now } = ctx.helpers;
  const emitPlayerChange = makeEmitPlayerChange(ctx);

  // The character's live state changed on its sheet: tell every campaign it plays in, and every
  // fight it stands in, to read it again. A notification only - there is nothing to copy.
  const announceLiveChange = (charId: string) => {
    for (const { player_id, campaign_id } of getAssignedPlayers(db, charId)) {
      emitPlayerChange({ campaignId: campaign_id, action: "upsert", playerId: player_id, characterId: charId });
      broadcastPlayerCombatantChanges(db, ctx.broadcast, player_id);
    }
  };

  // Player self-updates their linked campaign-character conditions.

  // MARK: - PATCH /api/me/characters/:id/conditions
  app.patch("/api/me/characters/:id/conditions", requireAuth, atomic(db, (req, res) => {
    const charId = requireParam(req, res, "id");
    if (!charId) return;
    if (!requireOwnedCharacter(db, charId, req.user!.userId, res)) return;

    const parsed = parseBody(ConditionsBody, req);
    let conditions: StoredConditionInstance[] = parsed.conditions.map((condition) => {
      const { casterId, hexAbility, concentrationId, ...rest } = condition;
      return {
        ...rest,
        key: condition.key,
        ...(casterId !== undefined ? { casterId } : {}),
        ...(hexAbility !== undefined ? { hexAbility } : {}),
        ...(concentrationId !== undefined ? { concentrationId } : {}),
      };
    });
    const result = db.transaction(() => {
      const charSheetRow = db
        .prepare(`SELECT ${CHARACTER_SHEET_COLS} FROM user_characters WHERE id = ? AND user_id = ?`)
        .get(charId, req.user!.userId) as Record<string, unknown> | undefined;
      if (!charSheetRow) return { error: { status: 404, message: "Not found" } } as const;
      const charSheet = rowToCharacterSheet(charSheetRow);
      // The sheet is the one home of the character's conditions, in or out of any campaign.
      const previousConditions = sheetOwnLiveState(charSheet).conditions;
      if (parsed.previousConditions && !sameConditions(previousConditions, parsed.previousConditions)) {
        return { error: { status: 409, code: "conditions-conflict", message: "Conditions changed elsewhere. Reload and try again." } } as const;
      }
      const resources = charSheet.characterData?.resources;
      if (parsed.resourceChange && !isDeepStrictEqual(Array.isArray(resources) ? resources : [], parsed.resourceChange.previous)) {
        return { error: { status: 409, code: "resources-conflict", message: "Resources changed elsewhere. Reload and try again." } } as const;
      }
      conditions = resolveConditionTransition({
        hpCurrent: charSheet.hpCurrent,
        conditions,
        stampMissingConcentration: true,
      });
      if (shouldClearTrackedConcentration(conditions)) {
        db.prepare(`
          UPDATE user_characters
          SET character_data_json = json_set(COALESCE(character_data_json, '{}'), '$.concentrationSpell', NULL)
          WHERE id = ?
        `).run(charId);
      }

      if (parsed.resourceChange) {
        db.prepare("UPDATE user_characters SET character_data_json = json_set(COALESCE(character_data_json, '{}'), '$.resources', json(?)) WHERE id = ?")
          .run(JSON.stringify(parsed.resourceChange.next), charId);
      }

      const t = now();
      // Written once, to the sheet. Every campaign and fight the character is in reads it from there
      // (lib/playerRowsView.ts); speed under a condition is worked out when read.
      db.prepare("UPDATE user_characters SET live_json = json_set(live_json, '$.conditions', json(?)), updated_at = ? WHERE id = ?")
        .run(JSON.stringify(conditions), t, charId);
      return { previousConditions, t } as const;
    }).immediate();
    if ("error" in result) {
      const { status, ...error } = result.error;
      return res.status(status).json({ ok: false, ...error });
    }
    const { previousConditions, t } = result;

    for (const { player_id, campaign_id } of getAssignedPlayers(db, charId)) {
      emitPlayerChange({ campaignId: campaign_id, action: "upsert", playerId: player_id, characterId: charId });
      broadcastPlayerCombatantChanges(db, ctx.broadcast, player_id);

      sweepPlayerConcentration(db, ctx.broadcast, player_id, previousConditions, conditions, t);
    }

    const updatedCharacterData = JSON.parse((db
      .prepare("SELECT character_data_json FROM user_characters WHERE id = ?")
      .pluck()
      .get(charId) as string | null) ?? "{}") as Record<string, unknown>;
    res.json({ ok: true, conditions, updatedAt: t, spellStateRev: spellStateRevOf(updatedCharacterData) });
  }));

  // Player takes damage or heals. The app sends the change, not the resulting total: the server
  // applies it to the HP it has stored, so a change the DM made a moment earlier is added to rather
  // than overwritten. Temporary HP, a broken polymorph and what the new HP does to conditions are
  // all settled here by the same shared rules combat uses, in one write.

  // MARK: - PATCH /api/me/characters/:id/hp
  app.patch("/api/me/characters/:id/hp", requireAuth, atomic(db, (req, res) => {
    const charId = requireParam(req, res, "id");
    if (!charId) return;
    if (!requireOwnedCharacter(db, charId, req.user!.userId, res)) return;
    const { kind, amount } = parseBody(HpChangeBody, req);

    const result = db.transaction(() => {
      const row = db.prepare(`SELECT ${CHARACTER_SHEET_COLS} FROM user_characters WHERE id = ?`).get(charId) as Record<string, unknown>;
      const sheet = rowToCharacterSheet(row);
      if (sheet.isDead) return null;
      // The maximum the player's app worked out (feats, items, exhaustion), as the campaign shows it.
      const hpMax = db.prepare("SELECT COALESCE(derived_hp_max, hp_max) FROM user_characters WHERE id = ?").pluck().get(charId) as number;
      const previousConditions = sheetOwnLiveState(sheet).conditions;
      const actor = {
        hpCurrent: Number(sheet.hpCurrent) || 0,
        hpMax,
        overrides: { ...DEFAULT_OVERRIDES, ...(sheet.live?.overrides ?? {}) },
        conditions: previousConditions,
      };
      const resolved = (kind === "heal" ? resolveActorHealing(actor, amount) : resolveActorDamage(actor, amount))!;
      const conditions = resolveConditionTransition({
        previousHpCurrent: actor.hpCurrent,
        hpCurrent: resolved.hpCurrent,
        conditions: (resolved.conditions ?? previousConditions) as StoredConditionInstance[],
      });
      const wasConcentrating = previousConditions.some((condition) => condition.key === "concentration");
      const stillConcentrating = conditions.some((condition) => condition.key === "concentration");
      const t = now();
      // Death saves need no write here: a trigger clears them whenever HP is above 0.
      db.prepare(`
        UPDATE user_characters
        SET hp_current = ?, live_json = json_set(live_json, '$.overrides', json(?), '$.conditions', json(?)), updated_at = ?
        WHERE id = ?
      `).run(resolved.hpCurrent, JSON.stringify(resolved.overrides), JSON.stringify(conditions), t, charId);
      if (!stillConcentrating && (wasConcentrating || resolved.hpCurrent <= 0)) {
        db.prepare("UPDATE user_characters SET character_data_json = json_set(COALESCE(character_data_json, '{}'), '$.concentrationSpell', NULL) WHERE id = ?")
          .run(charId);
      }
      return { previousConditions, conditions, t, stillConcentrating };
    }).immediate();
    if (!result) {
      return res.status(409).json({ ok: false, code: "character-dead", message: "This character is dead. Ask the DM to use Revive." });
    }

    announceLiveChange(charId);
    for (const { player_id } of getAssignedPlayers(db, charId)) {
      sweepPlayerConcentration(db, ctx.broadcast, player_id, result.previousConditions, result.conditions, result.t);
    }

    const updated = rowToCharacterSheet(db.prepare(`SELECT ${CHARACTER_SHEET_COLS} FROM user_characters WHERE id = ?`).get(charId) as Record<string, unknown>);
    const live = mergeLiveStats(db, updated, []);
    res.json({
      ok: true,
      hpCurrent: updated.hpCurrent,
      overrides: live.overrides,
      conditions: live.conditions,
      deathSaves: updated.deathSaves ?? { success: 0, fail: 0 },
      concentrationSpell: updated.characterData?.concentrationSpell ?? null,
      updatedAt: updated.updatedAt,
      spellStateRev: spellStateRevOf(updated.characterData),
      // Set when the character took damage and is still concentrating, so has a save to make.
      concentrationDc: kind === "damage" && result.stillConcentrating ? concentrationSaveDc(amount) : null,
    });
  }));

  // Player self-updates death saves on both the sheet and any linked campaign characters.

  // MARK: - PATCH /api/me/characters/:id/deathSaves
  app.patch("/api/me/characters/:id/deathSaves", requireAuth, (req, res) => {
    const charId = requireParam(req, res, "id");
    if (!charId) return;
    if (!requireOwnedCharacter(db, charId, req.user!.userId, res)) return;

    const { success = 0, fail = 0 } = (req.body ?? {}) as { success?: number; fail?: number };
    const deathSaves = {
      success: Math.min(3, Math.max(0, Math.floor(Number(success) || 0))),
      fail:    Math.min(3, Math.max(0, Math.floor(Number(fail)    || 0))),
    };
    const t = now();

    const currentRow = db
      .prepare(`SELECT ${CHARACTER_SHEET_COLS} FROM user_characters WHERE id = ? AND user_id = ?`)
      .get(charId, req.user!.userId) as Record<string, unknown>;
    const current = rowToCharacterSheet(currentRow);
    const sheetCols = characterSheetDbColumns({
      ...buildCharacterSheetState(current),
      deathSaves,
    });
    // Written once, to the sheet; campaigns and fights read it from there.
    db.prepare("UPDATE user_characters SET death_saves_success=?, death_saves_fail=?, updated_at=? WHERE id=?")
      .run(sheetCols.deathSavesSuccess, sheetCols.deathSavesFail, t, charId);
    announceLiveChange(charId);

    const actual = db.prepare("SELECT death_saves_success AS success,death_saves_fail AS fail FROM user_characters WHERE id=?").get(charId);
    res.json({ ok: true, deathSaves: actual });
  });

  // Player self-updates character sheet overrides.

  // MARK: - PATCH /api/me/characters/:id/overrides
  app.patch("/api/me/characters/:id/overrides", requireAuth, (req, res) => {
    const charId = requireParam(req, res, "id");
    if (!charId) return;
    const userId = req.user!.userId;
    const existing = db
      .prepare(`SELECT ${CHARACTER_SHEET_COLS} FROM user_characters WHERE id = ? AND user_id = ?`)
      .get(charId, userId) as Record<string, unknown> | undefined;
    if (!existing) return res.status(404).json({ ok: false, message: "Not found" });

    const ex = rowToCharacterSheet(existing);
    const parsed = parseBody(OverridesBody, req);
    const existingSheetOverrides = (ex.live?.overrides && typeof ex.live.overrides === "object")
      ? ex.live.overrides as unknown as Record<string, unknown>
      : undefined;
    const existingAbilityScores = normalizeAbilityScores(existingSheetOverrides?.abilityScores);
    const existingPermanent = existingSheetOverrides?.permanent && typeof existingSheetOverrides.permanent === "object"
      ? existingSheetOverrides.permanent as Record<string, boolean>
      : undefined;
    const abilityScores = parsed.abilityScores === undefined
      ? existingAbilityScores
      : normalizeAbilityScores(parsed.abilityScores);
    const overrides = {
      tempHp: Math.max(0, Math.floor(Number(parsed.tempHp) || 0)),
      acBonus: Math.floor(Number(parsed.acBonus) || 0),
      hpMaxBonus: Math.floor(Number(parsed.hpMaxBonus) || 0),
      ...(abilityScores ? { abilityScores } : {}),
      ...(parsed.permanent ?? existingPermanent ? { permanent: parsed.permanent ?? existingPermanent } : {}),
    };
    const t = now();

    // Written once, to the sheet's live state (keeping its inspiration); campaigns and fights read
    // it from there.
    const nextOverrides = { ...overrides, inspiration: existingSheetOverrides?.inspiration === true };
    // A bonus that ends takes the hit points above the new maximum along.
    const hpMax = db.prepare("SELECT COALESCE(derived_hp_max, hp_max) FROM user_characters WHERE id = ?").pluck().get(charId) as number;
    db.prepare("UPDATE user_characters SET hp_current = MIN(hp_current, ?), live_json = json_set(live_json, '$.overrides', json(?)), updated_at = ? WHERE id = ? AND user_id = ?")
      .run(effectiveMaxHp(hpMax, overrides), JSON.stringify(nextOverrides), t, charId, userId);
    announceLiveChange(charId);

    const hpCurrent = db.prepare("SELECT hp_current FROM user_characters WHERE id = ?").pluck().get(charId) as number;
    res.json({ ok: true, overrides, hpCurrent });
  });

  // Toggle inspiration on linked campaign characters.

  // MARK: - PATCH /api/me/characters/:id/inspiration
  app.patch("/api/me/characters/:id/inspiration", requireAuth, (req, res) => {
    const charId = requireParam(req, res, "id");
    if (!charId) return;
    if (!requireOwnedCharacter(db, charId, req.user!.userId, res)) return;

    const inspiration: boolean = typeof req.body?.inspiration === "boolean" ? req.body.inspiration : false;
    const t = now();
    // Written once, to the sheet; campaigns and fights read it from there.
    // json_set does not create a missing parent object, so the bonuses object is built if absent.
    db.prepare(`
      UPDATE user_characters
      SET live_json = json_set(live_json, '$.overrides',
            json_set(COALESCE(json_extract(live_json, '$.overrides'), json('{}')), '$.inspiration', json(?))),
          updated_at = ?
      WHERE id = ?
    `).run(JSON.stringify(inspiration), t, charId);
    announceLiveChange(charId);

    res.json({ ok: true, inspiration, updatedAt: t });
  });

  // Shared notes are handled in routes/sharedNotes.ts, alongside the DM's side of them.
}
