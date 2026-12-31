import { z } from "zod";
import type { Express } from "express";
import type { ServerContext } from "../server/context.js";
import type { StoredEncounterActor } from "../server/userData.js";
import { parseBody } from "../lib/validate.js";
import { requireParam } from "../lib/routeHelpers.js";
import { rowToEncounter, nextSortFor, ENCOUNTER_COLS } from "../lib/db.js";
import { dmOrAdmin, memberOrAdmin } from "../middleware/campaignAuth.js";
import { DEFAULT_OVERRIDES, DEFAULT_DEATH_SAVES } from "../lib/defaults.js";
import { ensureCombat, insertCombatant, loadCombatants, buildEncounterActorLive } from "../services/combat.js";
import { creatureHpOnSheet } from "../services/creatureCombatants.js";
import { endConditionsFromEncounters } from "../services/combat.removal.js";
import { atomic, commitAware } from "../server/atomicRoute.js";

const EncounterCreateBody = z.object({
  name: z.string().trim().optional(),
});

const EncounterUpdateBody = z.object({
  name: z.string().trim().optional(),
  status: z.string().optional(),
  combat: z.object({
    round: z.number().int().min(1).optional(),
    activeCombatantId: z.string().nullable().optional(),
  }).optional(),
});

export function registerEncounterRoutes(app: Express, context: ServerContext) {
  const ctx = commitAware(context);
  const { db } = ctx;
  const { uid, now } = ctx.helpers;
  const emitEncounterChange = (args: {
    campaignId: string;
    adventureId: string;
    action: "upsert" | "delete" | "refresh";
    encounterId?: string;
  }) => {
    ctx.broadcast("encounters:delta", {
      campaignId: args.campaignId,
      adventureId: args.adventureId,
      action: args.action,
      ...(args.encounterId ? { encounterId: args.encounterId } : {}),
    });
  };

  // An encounter's loot is also listed on its adventure, so copying or deleting the encounter
  // changes that list. Screens showing it are told to read it again.
  const emitEncounterLootChange = (args: { campaignId: string; adventureId: string; encounterId: string }) =>
    ctx.broadcast("treasure:delta", { ...args, action: "refresh" });
  const hasLoot = (encounterId: string) => Boolean(db.prepare("SELECT 1 FROM treasure WHERE encounter_id = ?").get(encounterId));

  // MARK: - GET /api/encounters/:encounterId
  app.get("/api/encounters/:encounterId", memberOrAdmin(db), (req, res) => {
    const encounterId = requireParam(req, res, "encounterId");
    if (!encounterId) return;
    const row = db
      .prepare(`SELECT ${ENCOUNTER_COLS} FROM encounters WHERE id = ?`)
      .get(encounterId) as Record<string, unknown> | undefined;
    if (!row) return res.status(404).json({ ok: false, message: "Encounter not found" });
    res.json(rowToEncounter(row));
  });

  // MARK: - GET /api/adventures/:adventureId/encounters
  app.get("/api/adventures/:adventureId/encounters", memberOrAdmin(db), (req, res) => {
    const adventureId = requireParam(req, res, "adventureId");
    if (!adventureId) return;
    const rows = db
      .prepare(
        `SELECT ${ENCOUNTER_COLS} FROM encounters WHERE adventure_id = ? ORDER BY COALESCE(sort, 9999) ASC, updated_at DESC`
      )
      .all(adventureId) as Record<string, unknown>[];
    res.json(rows.map(rowToEncounter));
  });

  // MARK: - GET /api/adventures/:adventureId/encounters/combatantsSummary
  // Which monsters are in each encounter, including ones the party has not reached yet. Same
  // reasoning as the roster itself: it is the DM's side of the screen, and only the DM app asks.

  // MARK: - GET /api/adventures/:adventureId/encounters/combatantsSummary
  app.get("/api/adventures/:adventureId/encounters/combatantsSummary", dmOrAdmin(db), (req, res) => {
    const adventureId = requireParam(req, res, "adventureId");
    if (!adventureId) return;

    const idsRaw = String(req.query.ids ?? "").trim();
    const encounterIds = idsRaw
      ? Array.from(new Set(idsRaw.split(",").map((id) => id.trim()).filter(Boolean)))
      : [];

    const params: unknown[] = [adventureId];
    const parts: string[] = [
      `SELECT c.encounter_id, c.base_type, c.base_id, c.snapshot_json
       FROM combatants c
       JOIN encounters e ON e.id = c.encounter_id
       WHERE e.adventure_id = ?
         AND c.base_type IN ('player', 'monster', 'inpc')`,
    ];
    if (encounterIds.length > 0) {
      parts.push(`AND c.encounter_id IN (${encounterIds.map(() => "?").join(",")})`);
      params.push(...encounterIds);
    }
    parts.push("ORDER BY c.encounter_id ASC, COALESCE(c.sort, 9999) ASC, c.created_at ASC");

    const rows = db.prepare(parts.join("\n")).all(...params) as Array<{
      encounter_id: string;
      base_type: "player" | "monster" | "inpc";
      base_id: string;
      snapshot_json: string;
    }>;

    const summaryRows = rows.map((row) => {
      let friendly = false;
      let baseRuleset: "5e" | "5.5e" | undefined;
      try {
        const parsed = JSON.parse(row.snapshot_json ?? "{}") as { friendly?: unknown; baseRuleset?: unknown };
        friendly = parsed?.friendly === true || parsed?.friendly === 1;
        if (parsed?.baseRuleset === "5e" || parsed?.baseRuleset === "5.5e") baseRuleset = parsed.baseRuleset;
      } catch {
        friendly = false;
      }
      return {
        encounterId: row.encounter_id,
        baseType: row.base_type,
        baseId: row.base_id,
        ...(baseRuleset ? { baseRuleset } : {}),
        friendly,
      };
    });

    res.json({ rows: summaryRows });
  });

  // MARK: - POST /api/adventures/:adventureId/encounters
  app.post("/api/adventures/:adventureId/encounters", dmOrAdmin(db), atomic(db, (req, res) => {
    const adventureId = requireParam(req, res, "adventureId");
    if (!adventureId) return;
    const advRow = db
      .prepare("SELECT campaign_id FROM adventures WHERE id = ?")
      .get(adventureId) as { campaign_id: string } | undefined;
    if (!advRow)
      return res.status(404).json({ ok: false, message: "Adventure not found" });

    const body = parseBody(EncounterCreateBody, req);
    const name = body.name || "New Encounter";
    const id = uid();
    const t = now();
    const sort = nextSortFor(db, "encounters", "adventure_id", adventureId);
    db.prepare(
      "INSERT INTO encounters (id, campaign_id, adventure_id, name, status, sort, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
    ).run(id, advRow.campaign_id, adventureId, name, "Open", sort, t, t);
    ensureCombat(db, id);
    emitEncounterChange({
      campaignId: advRow.campaign_id,
      adventureId,
      action: "upsert",
      encounterId: id,
    });
    const row = db
      .prepare(`SELECT ${ENCOUNTER_COLS} FROM encounters WHERE id = ?`)
      .get(id) as Record<string, unknown>;
    res.json(rowToEncounter(row));
  }));

  // MARK: - PUT /api/encounters/:encounterId
  app.put("/api/encounters/:encounterId", dmOrAdmin(db), (req, res) => {
    const encounterId = requireParam(req, res, "encounterId");
    if (!encounterId) return;
    const encRow = db
      .prepare(`SELECT ${ENCOUNTER_COLS} FROM encounters WHERE id = ?`)
      .get(encounterId) as Record<string, unknown> | undefined;
    if (!encRow)
      return res.status(404).json({ ok: false, message: "Encounter not found" });

    const e = rowToEncounter(encRow);
    const body = parseBody(EncounterUpdateBody, req);
    const t = now();

    const name = body.name !== undefined ? (body.name || e.name) : e.name;
    const status = e.status === "Complete" && body.status === "In Progress"
      ? e.status : body.status !== undefined ? body.status : e.status;
    // Resetting a fight is how the DM app makes it runnable again: hit points restored, round back
    // to one, status set to Open. That makes it payable again too. The test is whether the request
    // asks for Open, not whether the status changes - a fight that was never marked Complete still
    // resets, and a rename (which sends no status at all) never clears anything.
    const reset = body.status === "Open";
    const xpAwardedAt = reset ? null : (encRow.xp_awarded_at as number | null) ?? null;

    // combat field stores round/activeCombatantId on the encounter row
    let combatRound: number | null = (encRow.combat_round as number | null) ?? null;
    let combatActiveCombatantId: string | null =
      (encRow.combat_active_combatant_id as string | null) ?? null;
    if (body.combat != null) {
      if (body.combat.round != null) combatRound = body.combat.round;
      if (body.combat.activeCombatantId !== undefined)
        combatActiveCombatantId = body.combat.activeCombatantId ?? null;
    }
    if (body.combat?.activeCombatantId
      && !db.prepare("SELECT 1 FROM combatants WHERE id = ? AND encounter_id = ?").get(body.combat.activeCombatantId, encounterId)) {
      return res.status(400).json({ ok: false, message: "That combatant is not in this encounter." });
    }

    if (status === "Complete") {
      combatRound = 1;
      combatActiveCombatantId = null;
    }

    db.prepare(
      "UPDATE encounters SET name=?, status=?, combat_round=?, combat_active_combatant_id=?, xp_awarded_at=?, updated_at=? WHERE id=?"
    ).run(name, status, combatRound, combatActiveCombatantId, xpAwardedAt, t, encounterId);
    if (body.combat || status === "Complete") ctx.broadcast("encounter:combatStateChanged", { encounterId });

    emitEncounterChange({
      campaignId: e.campaignId,
      adventureId: e.adventureId,
      action: "upsert",
      encounterId,
    });
    const updated = db
      .prepare(`SELECT ${ENCOUNTER_COLS} FROM encounters WHERE id = ?`)
      .get(encounterId) as Record<string, unknown>;
    res.json(rowToEncounter(updated));
  });

  // MARK: - DELETE /api/encounters/:encounterId
  app.delete("/api/encounters/:encounterId", dmOrAdmin(db), (req, res) => {
    const encounterId = requireParam(req, res, "encounterId");
    if (!encounterId) return;
    const encRow = db
      .prepare("SELECT campaign_id, adventure_id FROM encounters WHERE id = ?")
      .get(encounterId) as { campaign_id: string; adventure_id: string } | undefined;
    if (!encRow)
      return res.status(404).json({ ok: false, message: "Encounter not found" });
    const hadLoot = hasLoot(encounterId);
    // FK CASCADE: encounter → combatants, treasure
    const announceEndedConditions = db.transaction(() => {
      const announce = endConditionsFromEncounters(db, ctx.broadcast, [encounterId], now());
      db.prepare("DELETE FROM encounters WHERE id = ?").run(encounterId);
      return announce;
    })();
    announceEndedConditions();
    if (hadLoot) emitEncounterLootChange({ campaignId: encRow.campaign_id, adventureId: encRow.adventure_id, encounterId });
    emitEncounterChange({
      campaignId: encRow.campaign_id,
      adventureId: encRow.adventure_id,
      action: "delete",
      encounterId,
    });
    res.json({ ok: true });
  });

  // Duplicate an encounter — copies the roster with fresh HP/initiative/conditions.

  // MARK: - POST /api/encounters/:encounterId/duplicate
  app.post("/api/encounters/:encounterId/duplicate", dmOrAdmin(db), (req, res) => {
    const encounterId = requireParam(req, res, "encounterId");
    if (!encounterId) return;
    const encRow = db
      .prepare(`SELECT ${ENCOUNTER_COLS} FROM encounters WHERE id = ?`)
      .get(encounterId) as Record<string, unknown> | undefined;
    if (!encRow)
      return res.status(404).json({ ok: false, message: "Encounter not found" });
    const enc = rowToEncounter(encRow);

    const t = now();
    const newId = uid();
    const sort = nextSortFor(db, "encounters", "adventure_id", enc.adventureId);

    const origCombatants = loadCombatants(db, encounterId);
    // A monster is copied fresh, but an important NPC or a player's own creature is the same one in
    // both fights, so it comes along with the wounds it has now.
    const inpcHp = db.prepare("SELECT hp_current FROM inpcs WHERE id = ?").pluck();
    const copiedHp = (c: StoredEncounterActor) =>
      (c.baseType === "inpc" ? inpcHp.get(c.baseId) as number | undefined : creatureHpOnSheet(db, c)) ?? c.hpMax;

    db.transaction(() => {
      db.prepare(
        "INSERT INTO encounters (id, campaign_id, adventure_id, name, status, sort, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
      ).run(
        newId,
        enc.campaignId,
        enc.adventureId,
        `${enc.name} (copy)`,
        "Open",
        sort,
        t,
        t
      );

      ensureCombat(db, newId);

      for (const c of origCombatants) {
        const fresh: StoredEncounterActor = {
          ...c,
          id: uid(),
          encounterId: newId,
          ...buildEncounterActorLive(c, {
            initiative: null,
            hpCurrent: copiedHp(c),
            overrides: { ...DEFAULT_OVERRIDES },
            conditions: [],
            deathSaves: { ...DEFAULT_DEATH_SAVES },
            usedReaction: false,
            usedLegendaryActions: 0,
            usedLegendaryResistances: 0,
            usedSpellSlots: {},
          }),
          // Nobody has fought this copy yet, whatever happened to the original.
          engagedWithPlayers: false,
          createdAt: t,
          updatedAt: t,
        };
        insertCombatant(db, fresh);
      }

      // Loot belongs to the encounter, so the copy gets its own.
      const lootIds = db.prepare("SELECT id FROM treasure WHERE encounter_id = ?").pluck().all(encounterId) as string[];
      const copyLoot = db.prepare(`
        INSERT INTO treasure (id, campaign_id, adventure_id, encounter_id, source, item_id, name, rarity, type, type_key, attunement, magic, text, qty, sort, created_at, updated_at)
        SELECT ?, campaign_id, adventure_id, ?, source, item_id, name, rarity, type, type_key, attunement, magic, text, qty, sort, ?, ?
        FROM treasure WHERE id = ?
      `);
      for (const lootId of lootIds) copyLoot.run(uid(), newId, t, t, lootId);
    })();

    emitEncounterChange({
      campaignId: enc.campaignId,
      adventureId: enc.adventureId,
      action: "upsert",
      encounterId: newId,
    });
    if (hasLoot(newId)) emitEncounterLootChange({ campaignId: enc.campaignId, adventureId: enc.adventureId, encounterId: newId });
    const newRow = db
      .prepare(`SELECT ${ENCOUNTER_COLS} FROM encounters WHERE id = ?`)
      .get(newId) as Record<string, unknown>;
    res.json(rowToEncounter(newRow));
  });
}
