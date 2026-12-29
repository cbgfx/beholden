import type { Express, Request, Response } from "express";
import type { ServerContext } from "../../server/context.js";
import type { StoredEncounterActor } from "../../server/userData.js";
import { requireParam } from "../../lib/routeHelpers.js";
import { parseBody } from "../../lib/validate.js";
import { dmOrAdmin } from "../../middleware/campaignAuth.js";
import { rowToCampaignCharacter, CAMPAIGN_CHARACTER_COLS, getCampaignCharacterRow } from "../../lib/db.js";
import { ensureCombat, insertCombatant, createPlayerCombatant } from "../../services/combat.js";
import { buildCreatureCombatant } from "../../services/creatureCombatants.js";
import { addMonsterCombatants } from "../../services/combat.addMonster.js";
import { DEFAULT_OVERRIDES } from "../../lib/defaults.js";
import { toEncounterActorDto } from "../../lib/apiActors.js";
import { AddCreatureBody, AddInpcBody, AddMonsterBody, AddPlayerBody, AddWorldActionBody } from "./helpers.js";
import { atomic, commitAware } from "../../server/atomicRoute.js";

export function registerCombatAddCombatantRoutes(app: Express, context: ServerContext) {
  const ctx = commitAware(context);
  const { db } = ctx;
  const { now, uid } = ctx.helpers;

  // Every add-combatant route begins by resolving the `:encounterId` param to a
  // real encounter (404 otherwise). The join also hands back the campaign id and
  // ruleset that individual routes need, so there is one shape and one query
  // instead of five slightly different preambles.
  function resolveEncounterForAdd(
    req: Request,
    res: Response,
  ): { encounterId: string; campaignId: string; ruleset: "5e" | "5.5e" } | null {
    const encounterId = requireParam(req, res, "encounterId");
    if (!encounterId) return null;
    const row = db
      .prepare(
        "SELECT e.id AS encounterId, e.campaign_id AS campaignId, c.ruleset " +
        "FROM encounters e JOIN campaigns c ON c.id = e.campaign_id WHERE e.id = ?",
      )
      .get(encounterId) as { encounterId: string; campaignId: string; ruleset: "5e" | "5.5e" } | undefined;
    if (!row) {
      res.status(404).json({ ok: false, message: "Encounter not found" });
      return null;
    }
    return row;
  }

  // The single-combatant add routes all announce the new row the same way.
  const broadcastCombatantUpsert = (encounterId: string, combatant: StoredEncounterActor) =>
    ctx.broadcast("encounter:combatantsDelta", {
      encounterId,
      action: "upsert",
      combatantId: combatant.id,
      combatant: toEncounterActorDto(combatant),
    });

  // MARK: - POST /api/encounters/:encounterId/combatants/addPlayers
  app.post("/api/encounters/:encounterId/combatants/addPlayers", dmOrAdmin(db), atomic(db, (req, res) => {
    const enc = resolveEncounterForAdd(req, res);
    if (!enc) return;
    const { encounterId } = enc;

    ensureCombat(db, encounterId);

    const players = (
      db.prepare(`
        SELECT ${CAMPAIGN_CHARACTER_COLS}
        FROM player_rows
        WHERE campaign_id = ? AND is_dead=0 AND COALESCE(death_saves_fail,0)<3
          AND id NOT IN (
            SELECT base_id FROM combatants
            WHERE encounter_id = ? AND base_type = 'player'
          )
      `).all(enc.campaignId, encounterId) as Record<string, unknown>[]
    ).map(rowToCampaignCharacter);

    const t = now();
    let added = 0;
    db.transaction(() => {
      for (const p of players) {
        insertCombatant(db, createPlayerCombatant({ encounterId, player: p, t }));
        added++;
      }
    })();

    ctx.broadcast("encounter:combatantsDelta", { encounterId, action: "refresh" });
    res.json({ ok: true, added });
  }));

  // ── Add single player ─────────────────────────────────────────────────────

  // MARK: - POST /api/encounters/:encounterId/combatants/addPlayer
  app.post("/api/encounters/:encounterId/combatants/addPlayer", dmOrAdmin(db), atomic(db, (req, res) => {
    const enc = resolveEncounterForAdd(req, res);
    if (!enc) return;
    const { encounterId } = enc;

    const { playerId } = parseBody(AddPlayerBody, req);
    const pRow = getCampaignCharacterRow(db, playerId);
    if (!pRow)
      return res.status(404).json({ ok: false, message: "Player not found" });
    const p = rowToCampaignCharacter(pRow);
    if (p.campaignId !== enc.campaignId)
      return res.status(400).json({ ok: false, message: "Player not in campaign" });

    if (p.isDead || (p.deathSaves?.fail ?? 0) >= 3) return res.status(409).json({ ok: false, message: "Dead characters cannot be added to combat." });

    ensureCombat(db, encounterId);

    const already = db
      .prepare(
        "SELECT id FROM combatants WHERE encounter_id=? AND base_type='player' AND base_id=?"
      )
      .get(encounterId, playerId);
    if (already) return res.json({ ok: true, added: 0, already: true });

    const t = now();
    const created = createPlayerCombatant({ encounterId, player: p, t });
    insertCombatant(db, created);
    broadcastCombatantUpsert(encounterId, created);
    res.json({ ok: true, added: 1 });
  }));

  // ── Add a player's creature ───────────────────────────────────────────────

  // MARK: - POST /api/encounters/:encounterId/combatants/addCreature
  // A creature from a player's sheet (Steel Defender, familiar...), with the numbers it has there.
  app.post("/api/encounters/:encounterId/combatants/addCreature", dmOrAdmin(db), atomic(db, (req, res) => {
    const enc = resolveEncounterForAdd(req, res);
    if (!enc) return;
    const { encounterId } = enc;

    const { playerId, creatureId } = parseBody(AddCreatureBody, req);
    const player = db.prepare("SELECT campaign_id AS campaignId, character_id AS characterId FROM player_rows WHERE id = ?")
      .get(playerId) as { campaignId: string; characterId: string | null } | undefined;
    if (!player) return res.status(404).json({ ok: false, message: "Player not found" });
    if (player.campaignId !== enc.campaignId) return res.status(400).json({ ok: false, message: "Player not in campaign" });

    // There is only one of it, so it stands in a fight once.
    const already = db.prepare(`
      SELECT 1 FROM combatants WHERE encounter_id = ?
        AND json_extract(snapshot_json, '$.companion.playerId') = ? AND json_extract(snapshot_json, '$.companion.creatureId') = ?
    `).get(encounterId, playerId, creatureId);
    if (already) return res.json({ ok: true, added: 0, already: true });

    const created = player.characterId
      ? buildCreatureCombatant(db, { id: uid(), encounterId, playerId, characterId: player.characterId, creatureId, ruleset: enc.ruleset, t: now() })
      : null;
    if (!created) return res.status(404).json({ ok: false, message: "That creature is not on the character sheet" });

    ensureCombat(db, encounterId);
    insertCombatant(db, created);
    broadcastCombatantUpsert(encounterId, created);
    res.json({ ok: true, added: 1 });
  }));

  // ── Add monster ───────────────────────────────────────────────────────────

  // MARK: - POST /api/encounters/:encounterId/combatants/addMonster
  app.post("/api/encounters/:encounterId/combatants/addMonster", dmOrAdmin(db), atomic(db, (req, res) => {
    const enc = resolveEncounterForAdd(req, res);
    if (!enc) return;
    const { encounterId } = enc;

    const body = parseBody(AddMonsterBody, req);
    let ruleset = body.ruleset ?? enc.ruleset;
    let monRow = db
      .prepare("SELECT ruleset, name, data_json FROM compendium_monsters WHERE id = ? AND ruleset = ?")
      .get(body.monsterId, ruleset) as { ruleset: "5e" | "5.5e"; name: string; data_json: string } | undefined;

    // Monster availability is independent of the campaign ruleset. Older clients did not send
    // the edition badge with add requests, so if the ID does not exist in the campaign edition,
    // accept the sole matching stat block from the other edition. Explicit client rulesets remain
    // authoritative, and ambiguous IDs must still be disambiguated by the badge.
    if (!monRow && body.ruleset == null) {
      const matches = db
        .prepare("SELECT ruleset, name, data_json FROM compendium_monsters WHERE id = ?")
        .all(body.monsterId) as Array<{ ruleset: "5e" | "5.5e"; name: string; data_json: string }>;
      if (matches.length === 1) {
        const soleMatch = matches[0]!;
        monRow = soleMatch;
        ruleset = soleMatch.ruleset;
      } else if (matches.length > 1) {
        return res.status(409).json({ ok: false, message: "Monster exists in multiple rulesets; select an edition badge." });
      }
    }
    if (!monRow)
      return res.status(404).json({ ok: false, message: "Monster not found in compendium" });

    const created = addMonsterCombatants(db, encounterId, uid, now(), {
      monsterId: body.monsterId,
      ruleset,
      monsterName: monRow.name,
      monsterBlob: JSON.parse(monRow.data_json),
      qty: body.qty ?? 1,
      friendly: body.friendly ?? false,
      labelBase: body.labelBase?.trim() ?? "",
      acOverride: body.ac != null && Number.isFinite(body.ac) ? body.ac : null,
      acDetails: body.acDetails ?? null,
      hpMaxOverride: body.hpMax != null && Number.isFinite(body.hpMax) ? body.hpMax : null,
      hpDetails: body.hpDetails ?? null,
      attackOverrides: body.attackOverrides ?? null,
    });

    for (const combatant of created) broadcastCombatantUpsert(encounterId, combatant);
    res.json({ ok: true, created });
  }));

  // World actions are turn-order entries for hazards, lairs, weather, and other
  // encounter events. They deliberately have no creature statistics.

  // MARK: - POST /api/encounters/:encounterId/combatants/addWorldAction
  app.post("/api/encounters/:encounterId/combatants/addWorldAction", dmOrAdmin(db), atomic(db, (req, res) => {
    const enc = resolveEncounterForAdd(req, res);
    if (!enc) return;
    const { encounterId } = enc;

    const body = parseBody(AddWorldActionBody, req);
    const t = now();
    const created: StoredEncounterActor = {
      id: uid(),
      encounterId,
      baseType: "world",
      baseId: uid(),
      name: body.name,
      label: body.name,
      ...(body.description ? { description: body.description } : {}),
      initiative: null,
      friendly: true,
      color: "#f59e0b",
      overrides: { ...DEFAULT_OVERRIDES },
      hpCurrent: null,
      hpMax: null,
      hpDetails: null,
      ac: null,
      acDetails: null,
      attackOverrides: null,
      conditions: [],
      createdAt: t,
      updatedAt: t,
    };
    ensureCombat(db, encounterId);
    insertCombatant(db, created);
    broadcastCombatantUpsert(encounterId, created);
    res.json({ ok: true, created: toEncounterActorDto(created) });
  }));

  // ── Add iNPC ──────────────────────────────────────────────────────────────

  // MARK: - POST /api/encounters/:encounterId/combatants/addInpc
  app.post("/api/encounters/:encounterId/combatants/addInpc", dmOrAdmin(db), atomic(db, (req, res) => {
    const enc = resolveEncounterForAdd(req, res);
    if (!enc) return;
    const { encounterId, campaignId } = enc;

    const { inpcId } = parseBody(AddInpcBody, req);
    const iRow = db
      .prepare(`
        SELECT i.id, i.name, i.label, i.friendly, i.hp_max, i.hp_current,
               i.hp_details, i.ac, i.ac_details, npc.attack_overrides_json
        FROM inpcs i
        LEFT JOIN binder_npcs npc ON npc.mortal_id = i.binder_mortal_id
        WHERE i.id = ? AND i.campaign_id = ?
      `).get(inpcId, campaignId) as Record<string, unknown> | undefined;
    if (!iRow)
      return res.status(404).json({ ok: false, message: "iNPC not found" });

    const friendly = Boolean(iRow.friendly);
    const t = now();

    ensureCombat(db, encounterId);

    const c: StoredEncounterActor = {
      id: uid(),
      encounterId,
      baseType: "inpc",
      baseId: inpcId,
      name: iRow.name as string,
      label: (iRow.label as string | null) || (iRow.name as string),
      initiative: null,
      friendly,
      color: friendly ? "lightgreen" : "red",
      overrides: { ...DEFAULT_OVERRIDES },
      hpCurrent: Number(iRow.hp_current ?? iRow.hp_max ?? 1),
      hpMax: Number(iRow.hp_max ?? 1),
      hpDetails: (iRow.hp_details as string | null) ?? null,
      ac: Number(iRow.ac ?? 10),
      acDetails: (iRow.ac_details as string | null) ?? null,
      attackOverrides: typeof iRow.attack_overrides_json === "string"
        ? JSON.parse(iRow.attack_overrides_json)
        : null,
      conditions: [],
      createdAt: t,
      updatedAt: t,
    };
    insertCombatant(db, c);

    broadcastCombatantUpsert(encounterId, c);
    res.json({ ok: true, created: c });
  }));
}
