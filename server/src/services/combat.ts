// server/src/services/combat.ts
import type Database from "better-sqlite3";
import type { z } from "zod";
import { now, uid } from "../lib/runtime.js";
import { rowToEncounterActor, rowToCampaignCharacter, ENCOUNTER_ACTOR_COLS, getCampaignCharacterRow } from "../lib/db.js";
import type {
  StoredEncounterActor,
  StoredCampaignCharacter,
  StoredEncounterActorLiveState,
  StoredEncounterActorSnapshot,
  StoredConditionInstance,
  StoredOverrides,
} from "../server/userData.js";
import { DEFAULT_OVERRIDES, DEFAULT_DEATH_SAVES } from "../lib/defaults.js";
import { writePlayerLiveState } from "./characters.js";
import { followOwnerInitiative, syncCombatantToCreature } from "./creatureCombatants.js";
import {
  removeConditionsOwnedBy,
  applyCombatantTransition,
  detectEndedConcentration,
  shouldBreakConcentration,
  type EndedConcentration,
} from "./combatTransitions.js";
import { toEncounterActorDto } from "../lib/apiActors.js";
import type { BroadcastFn } from "../server/events.js";
import type { CombatantUpdateBody } from "../routes/combat/helpers.js";
import { effectiveMaxHp, getPolymorphCondition, resolveActorDamage, resolveActorHealing, resolvePolymorphRevert } from "@beholden/shared/domain/actors";
import { concentrationSaveDc } from "@beholden/shared/domain/conditions";

type CombatantUpdateBodyType = z.infer<typeof CombatantUpdateBody>;

// A condition placed on an enemy is itself evidence a player has engaged it (Hunter's Mark,
// Poisoned, Prone, Restrained, ...) — except "invisible", which is the opposite of visibility, and
// "concentration", which just tracks the enemy's own spellcasting and says nothing about the
// players' awareness of it.
const NON_ENGAGING_CONDITION_KEYS = new Set(["invisible", "concentration"]);

/**
 * What a combatant stores of its own description. A player combatant's name, HP maximum and AC are
 * the character's, read through by hydratePlayerCombatant, so only what the fight owns is kept:
 * the label the DM gave it here, its side and colour.
 */
function serializeEncounterActorSnapshotFor(baseType: StoredEncounterActor["baseType"], snapshot: StoredEncounterActorSnapshot): string {
  if (baseType !== "player") return serializeEncounterActorSnapshot(snapshot);
  const { name: _name, hpMax: _hpMax, ac: _ac, hpDetails: _hpDetails, acDetails: _acDetails, ...fightOwned } = snapshot;
  return serializeEncounterActorSnapshot(fightOwned as StoredEncounterActorSnapshot);
}

function serializeEncounterActorSnapshot(snapshot: StoredEncounterActorSnapshot): string {
  return JSON.stringify(snapshot);
}

/**
 * The live state a combatant stores. A player combatant's HP, conditions, bonuses and death saves
 * are the player's own, kept in the player's one home (the linked sheet, or a hand-made player's
 * row) and read through by hydratePlayerCombatant, so the combatant stores only what belongs to
 * the fight: initiative, reaction used, and the like.
 */
function serializeEncounterActorLive(baseType: StoredEncounterActor["baseType"], live: StoredEncounterActorLiveState): string {
  if (baseType !== "player") return JSON.stringify(live);
  const { hpCurrent: _hp, overrides: _overrides, conditions: _conditions, deathSaves: _deathSaves, ...fightOnly } = live;
  return JSON.stringify(fightOnly);
}

function buildEncounterActorSnapshot(
  actor: Pick<
    StoredEncounterActor,
    "baseRuleset" | "companion" | "name" | "label" | "friendly" | "color" | "hpMax" | "hpDetails" | "ac" | "acDetails" | "attackOverrides" | "description"
  >,
  patch: Partial<StoredEncounterActorSnapshot> = {},
): StoredEncounterActorSnapshot {
  return {
    ...(patch.baseRuleset ?? actor.baseRuleset ? { baseRuleset: patch.baseRuleset ?? actor.baseRuleset } : {}),
    ...(actor.companion ? { companion: actor.companion } : {}),
    name: patch.name ?? actor.name,
    label: patch.label ?? actor.label,
    friendly: patch.friendly ?? actor.friendly,
    color: patch.color ?? actor.color,
    hpMax: patch.hpMax ?? actor.hpMax,
    hpDetails: patch.hpDetails !== undefined ? patch.hpDetails : actor.hpDetails,
    ac: patch.ac ?? actor.ac,
    acDetails: patch.acDetails !== undefined ? patch.acDetails : actor.acDetails,
    attackOverrides: patch.attackOverrides !== undefined ? patch.attackOverrides : actor.attackOverrides,
    ...(patch.description ?? actor.description
      ? { description: patch.description ?? actor.description }
      : {}),
  };
}

// MARK: - Build Encounter Actor Live
export function buildEncounterActorLive(
  actor: Pick<
    StoredEncounterActor,
    | "initiative"
    | "hpCurrent"
    | "overrides"
    | "conditions"
    | "deathSaves"
    | "usedReaction"
    | "usedLegendaryActions"
    | "usedLegendaryResistances"
    | "usedSpellSlots"
    | "engagedWithPlayers"
  >,
  patch: Partial<StoredEncounterActorLiveState> = {},
): StoredEncounterActorLiveState {
  const deathSaves = patch.deathSaves ?? actor.deathSaves;
  return {
    initiative: patch.initiative !== undefined ? patch.initiative : actor.initiative,
    hpCurrent: patch.hpCurrent !== undefined ? patch.hpCurrent : actor.hpCurrent,
    overrides: patch.overrides ?? actor.overrides ?? DEFAULT_OVERRIDES,
    conditions: patch.conditions ?? actor.conditions ?? [],
    ...(deathSaves ? { deathSaves } : {}),
    usedReaction: patch.usedReaction ?? actor.usedReaction ?? false,
    usedLegendaryActions: patch.usedLegendaryActions ?? actor.usedLegendaryActions ?? 0,
    usedLegendaryResistances:
      patch.usedLegendaryResistances ?? actor.usedLegendaryResistances ?? 0,
    ...(patch.usedSpellSlots ?? actor.usedSpellSlots
      ? { usedSpellSlots: patch.usedSpellSlots ?? actor.usedSpellSlots ?? {} }
      : {}),
    ...(patch.engagedWithPlayers ?? actor.engagedWithPlayers
      ? { engagedWithPlayers: true }
      : {}),
  };
}

// MARK: - Update Encounter Actor
export function updateEncounterActor(
  db: Database.Database,
  actor: StoredEncounterActor,
  updatedAt: number,
): void {
  db.prepare(`
    UPDATE combatants SET
      snapshot_json=?, live_json=?, updated_at=?
    WHERE id=? AND encounter_id=?
  `).run(
    serializeEncounterActorSnapshotFor(actor.baseType, buildEncounterActorSnapshot(actor)),
    serializeEncounterActorLive(actor.baseType, buildEncounterActorLive(actor)),
    updatedAt,
    actor.id,
    actor.encounterId,
  );
}

/** Initializes combat state on the encounter row if not already set. */

// MARK: - Ensure Combat
export function ensureCombat(db: Database.Database, encounterId: string): void {
  db.prepare(
    `UPDATE encounters SET combat_round = COALESCE(combat_round, 1), updated_at = ? WHERE id = ?`
  ).run(now(), encounterId);
}

// MARK: - Next Label Number
export function nextLabelNumber(db: Database.Database, encounterId: string, baseName: string): number {
  ensureCombat(db, encounterId);
  const row = db.prepare(
    `SELECT COALESCE(MAX(CAST(SUBSTR(json_extract(snapshot_json, '$.label'), LENGTH(?)+2) AS INTEGER)), 0) + 1 AS n
     FROM combatants
     WHERE encounter_id = ? AND json_extract(snapshot_json, '$.label') LIKE ? || ' %'`
  ).get(baseName, encounterId, baseName) as { n: number };
  return row.n;
}

// MARK: - Create Player Combatant
export function createPlayerCombatant({
  encounterId,
  player,
  t = now(),
}: {
  encounterId: string;
  player: StoredCampaignCharacter;
  t?: number;
}): StoredEncounterActor {
  return {
    id: uid(),
    encounterId,
    baseType: "player",
    baseId: player.id,
    name: player.characterName,
    label: player.characterName,
    initiative: null,
    friendly: true,
    color: "green",
    overrides: player.overrides ?? { ...DEFAULT_OVERRIDES },
    hpCurrent: player.hpCurrent,
    isDead: player.isDead === true,
    hpMax: player.hpMax,
    hpDetails: null,
    ac: player.ac,
    acDetails: null,
    attackOverrides: null,
    conditions: Array.isArray(player.conditions) ? player.conditions : [],
    deathSaves: player.deathSaves ?? { ...DEFAULT_DEATH_SAVES },
    createdAt: t,
    updatedAt: t,
  };
}

/** Insert a StoredEncounterActor into the combatants table. */

// MARK: - Insert Combatant
export function insertCombatant(db: Database.Database, c: StoredEncounterActor): void {
  db.prepare(
    `INSERT INTO combatants
       (id, encounter_id, base_type, base_id, snapshot_json, live_json, sort, created_at, updated_at)
     VALUES
       (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    c.id, c.encounterId, c.baseType, c.baseId,
    serializeEncounterActorSnapshotFor(c.baseType, buildEncounterActorSnapshot(c)),
    serializeEncounterActorLive(c.baseType, buildEncounterActorLive(c)),
    c.sort ?? null,
    c.createdAt,
    c.updatedAt,
  );
}

// MARK: - Sync Combatant To Player
/**
 * Writes a DM's combat change to a player combatant - HP, conditions, bonuses, death saves - to
 * that player's one home: the linked character sheet, or a hand-made player's row (see
 * writePlayerLiveState). The combatant itself keeps only what belongs to the fight; every read
 * of the player, in or out of combat, then sees the change. Returns the player's campaignId, or
 * null if the combatant is not a player or the player no longer exists.
 */
export function syncCombatantToPlayer(
  db: Database.Database,
  combatant: StoredEncounterActor,
  t: number
): { campaignId: string; characterId: string | null } | null {
  if (combatant.baseType !== "player") return null;
  const pRow = getCampaignCharacterRow(db, combatant.baseId);
  if (!pRow) return null;
  const player = rowToCampaignCharacter(pRow);
  const deathSaves = combatant.deathSaves ?? player.deathSaves;
  writePlayerLiveState(db, combatant.baseId, {
    hpCurrent: combatant.hpCurrent ?? player.hpCurrent,
    conditions: combatant.conditions ?? [],
    overrides: combatant.overrides ?? DEFAULT_OVERRIDES,
    ...(deathSaves ? { deathSaves } : {}),
  }, t);
  return { campaignId: player.campaignId, characterId: player.characterId ?? null };
}

/**
 * What `json_set(live_json, '$.hpCurrent', …)` should store for a combatant whose NPC's hit points
 * changed: the new value (one `?`), except while it is polymorphed. Its hit points then belong to
 * the form it has taken, and the NPC's own come back when the form ends.
 */
export const COMBATANT_HP_CURRENT_SQL = `CASE
  WHEN EXISTS (SELECT 1 FROM json_each(live_json, '$.conditions') WHERE json_extract(value, '$.key') = 'polymorphed')
  THEN json_extract(live_json, '$.hpCurrent') ELSE ? END`;

/** The hit points of the NPC itself. In another form, those it had when it took that form. */
function ownHpCurrent(combatant: StoredEncounterActor): number | null {
  const form = getPolymorphCondition(combatant.conditions);
  return form ? form.originalHpCurrent ?? null : combatant.hpCurrent;
}

export type BinderNpcSyncResult = {
  mortalId: string | null;
  campaignIds: string[];
  encounterIds: string[];
};

// MARK: - Sync Combatant To Binder Npc
/**
 * Binder-backed iNPCs are projections of one canonical NPC, like campaign
 * Player rows are projections of a character sheet. Persist shared mechanics
 * and HP once, then repair every linked campaign and encounter projection.
 */
export function syncCombatantToBinderNpc(
  db: Database.Database,
  combatant: StoredEncounterActor,
  t: number,
): BinderNpcSyncResult | null {
  if (combatant.baseType !== "inpc") return null;
  const link = db.prepare(`
    SELECT i.binder_mortal_id
    FROM inpcs i JOIN binder_npcs npc ON npc.mortal_id = i.binder_mortal_id
    WHERE i.id = ? AND i.binder_mortal_id IS NOT NULL
  `).get(combatant.baseId) as { binder_mortal_id: string } | undefined;
  if (!link) return null;
  const ownHp = ownHpCurrent(combatant);

  const attackOverridesJson = combatant.attackOverrides == null
    ? null
    : JSON.stringify(combatant.attackOverrides);
  db.prepare(`
    UPDATE binder_npcs SET
      hp_max = ?, hp_current = COALESCE(?, hp_current), hp_details = ?, ac = ?, ac_details = ?,
      attack_overrides_json = ?, updated_at = ?
    WHERE mortal_id = ?
  `).run(
    combatant.hpMax, ownHp, combatant.hpDetails,
    combatant.ac, combatant.acDetails, attackOverridesJson, t, link.binder_mortal_id,
  );
  db.prepare(`
    UPDATE inpcs SET
      hp_max = ?, hp_current = COALESCE(?, hp_current), hp_details = ?, ac = ?, ac_details = ?, updated_at = ?
    WHERE binder_mortal_id = ?
  `).run(
    combatant.hpMax, ownHp, combatant.hpDetails,
    combatant.ac, combatant.acDetails, t, link.binder_mortal_id,
  );
  db.prepare(`
    UPDATE combatants SET
      snapshot_json = json_set(
        snapshot_json,
        '$.hpMax', ?, '$.hpDetails', ?, '$.ac', ?, '$.acDetails', ?,
        '$.attackOverrides', json(?)
      ),
      live_json = json_set(live_json, '$.hpCurrent', ${COMBATANT_HP_CURRENT_SQL}),
      updated_at = ?
    WHERE base_type = 'inpc'
      AND base_id IN (SELECT id FROM inpcs WHERE binder_mortal_id = ?)
  `).run(
    combatant.hpMax, combatant.hpDetails, combatant.ac, combatant.acDetails,
    JSON.stringify(combatant.attackOverrides ?? null), ownHp ?? combatant.hpCurrent, t, link.binder_mortal_id,
  );
  const campaignIds = (db.prepare(
    "SELECT DISTINCT campaign_id FROM inpcs WHERE binder_mortal_id = ?",
  ).all(link.binder_mortal_id) as Array<{ campaign_id: string }>).map((row) => row.campaign_id);
  const encounterIds = (db.prepare(`
    SELECT DISTINCT c.encounter_id
    FROM combatants c JOIN inpcs i ON c.base_type = 'inpc' AND c.base_id = i.id
    WHERE i.binder_mortal_id = ?
  `).all(link.binder_mortal_id) as Array<{ encounter_id: string }>).map((row) => row.encounter_id);
  return { mortalId: link.binder_mortal_id, campaignIds, encounterIds };
}

/** Persist combat state for every INPC. Binder projections use their shared Mortal;
 * standalone rows use the INPC itself as the canonical record. */
export function syncCombatantToInpc(
  db: Database.Database,
  combatant: StoredEncounterActor,
  t: number,
): BinderNpcSyncResult | null {
  if (combatant.baseType !== "inpc") return null;
  const binderResult = syncCombatantToBinderNpc(db, combatant, t);
  if (binderResult) return binderResult;
  const row = db.prepare("SELECT campaign_id FROM inpcs WHERE id = ?").get(combatant.baseId) as { campaign_id: string } | undefined;
  if (!row) return null;
  const ownHp = ownHpCurrent(combatant);
  db.prepare("UPDATE inpcs SET hp_max=?, hp_current=COALESCE(?, hp_current), hp_details=?, ac=?, ac_details=?, updated_at=? WHERE id=?")
    .run(combatant.hpMax, ownHp, combatant.hpDetails, combatant.ac, combatant.acDetails, t, combatant.baseId);
  db.prepare(`
    UPDATE combatants SET
      snapshot_json=json_set(snapshot_json, '$.hpMax', ?, '$.hpDetails', ?, '$.ac', ?, '$.acDetails', ?),
      live_json=json_set(live_json, '$.hpCurrent', ${COMBATANT_HP_CURRENT_SQL}), updated_at=?
    WHERE base_type='inpc' AND base_id=? AND id<>?
  `).run(combatant.hpMax, combatant.hpDetails, combatant.ac, combatant.acDetails, ownHp ?? combatant.hpCurrent, t, combatant.baseId, combatant.id);
  const encounterIds = (db.prepare("SELECT DISTINCT encounter_id FROM combatants WHERE base_type='inpc' AND base_id=?")
    .all(combatant.baseId) as Array<{ encounter_id: string }>).map((entry) => entry.encounter_id);
  return { mortalId: null, campaignIds: [row.campaign_id], encounterIds };
}

// MARK: - Hydrate Player Combatant
/**
 * For player combatants, rehydrate mutable persistent fields from the canonical
 * players row so encounter-scoped updates never push stale snapshot values back.
 */
export function hydratePlayerCombatant(
  db: Database.Database,
  combatant: StoredEncounterActor
): StoredEncounterActor {
  if (combatant.baseType === "inpc") {
    const npc = db.prepare(`
      SELECT br.name, npc.hp_max, npc.hp_current, npc.hp_details, npc.ac,
             npc.ac_details, npc.attack_overrides_json
      FROM inpcs i
      JOIN binder_npcs npc ON npc.mortal_id = i.binder_mortal_id
      JOIN binder_records br ON br.id = npc.mortal_id
      WHERE i.id = ? AND i.binder_mortal_id IS NOT NULL
    `).get(combatant.baseId) as {
      name: string; hp_max: number | null; hp_current: number | null;
      hp_details: string | null; ac: number | null; ac_details: string | null;
      attack_overrides_json: string | null;
    } | undefined;
    if (!npc) return combatant;
    let attackOverrides = combatant.attackOverrides;
    if (npc.attack_overrides_json) {
      try { attackOverrides = JSON.parse(npc.attack_overrides_json); } catch { /* retain projection */ }
    } else if (npc.attack_overrides_json === null) {
      attackOverrides = null;
    }
    return {
      ...combatant,
      name: npc.name,
      hpMax: npc.hp_max ?? combatant.hpMax,
      // In another form its hit points are the form's, and only the fight knows those.
      hpCurrent: getPolymorphCondition(combatant.conditions) ? combatant.hpCurrent : npc.hp_current ?? combatant.hpCurrent,
      hpDetails: npc.hp_details,
      ac: npc.ac ?? combatant.ac,
      acDetails: npc.ac_details,
      attackOverrides,
    };
  }
  if (combatant.baseType !== "player") return combatant;
  const pRow = getCampaignCharacterRow(db, combatant.baseId);
  if (!pRow) return combatant;
  const player = rowToCampaignCharacter(pRow);
  return {
    ...combatant,
    name: player.characterName,
    label: combatant.label || player.characterName,
    hpCurrent: player.hpCurrent,
    isDead: player.isDead === true,
    hpMax: player.hpMax,
    ac: player.ac,
    conditions: player.conditions ?? [],
    overrides: player.overrides ?? combatant.overrides,
    ...((player.deathSaves ?? combatant.deathSaves) !== undefined
      ? { deathSaves: player.deathSaves ?? combatant.deathSaves }
      : {}),
  };
}

/** Load all combatants for an encounter, sorted by position. */

// MARK: - Load Combatants
export function loadCombatants(db: Database.Database, encounterId: string): StoredEncounterActor[] {
  const rows = db.prepare(
    `SELECT ${ENCOUNTER_ACTOR_COLS} FROM combatants WHERE encounter_id = ? ORDER BY COALESCE(sort, 9999), created_at`
  ).all(encounterId) as Record<string, unknown>[];
  return rows.map(rowToEncounterActor);
}

// MARK: - Sweep Dependent Conditions
/**
 * When a caster's concentration ends, strips any conditions it was sustaining (per
 * removeConditionsOwnedBy's ownership rules) from every other combatant in the encounter,
 * persisting and broadcasting each changed row exactly like a normal combatant patch. Used by both
 * the DM combatant PUT route and the player-originated conditions PATCH route so ending
 * concentration has the same cross-combatant effect regardless of who triggered it.
 */
export function sweepDependentConditions(
  db: Database.Database,
  broadcast: BroadcastFn,
  encounterId: string,
  ended: EndedConcentration,
  t: number,
  excludeCombatantId?: string,
): void {
  for (const combatant of loadCombatants(db, encounterId)) {
    if (combatant.id === excludeCombatantId) continue;
    const hydrated = hydratePlayerCombatant(db, combatant);
    const conditions = removeConditionsOwnedBy(hydrated.conditions, ended);
    if (conditions.length === hydrated.conditions.length) continue;

    const next: StoredEncounterActor = { ...hydrated, conditions, updatedAt: t };
    updateEncounterActor(db, next, t);
    const synced = syncCombatantToPlayer(db, next, t);
    if (synced) {
      broadcast("players:delta", {
        campaignId: synced.campaignId,
        action: next.baseType === "player" ? "upsert" : "refresh",
        ...(next.baseType === "player" ? { playerId: next.baseId } : {}),
      });
    }
    broadcast("encounter:combatantsDelta", {
      encounterId,
      action: "upsert",
      combatantId: next.id,
      combatant: toEncounterActorDto(next),
    });
  }
}

export function sweepPlayerConcentration(
  db: Database.Database,
  broadcast: BroadcastFn,
  playerId: string,
  previousConditions: StoredConditionInstance[],
  conditions: StoredConditionInstance[],
  t: number,
): void {
  if (!previousConditions.some((condition) => condition.key === "concentration")) return;
  const combatants = db.prepare("SELECT id, encounter_id FROM combatants WHERE base_type = 'player' AND base_id = ?")
    .all(playerId) as Array<{ id: string; encounter_id: string }>;
  for (const combatant of combatants) {
    const ended = detectEndedConcentration(combatant.id, previousConditions, conditions);
    if (ended) sweepDependentConditions(db, broadcast, combatant.encounter_id, ended, t, combatant.id);
  }
}

// MARK: - Update Combatant
/**
 * Applies a full combatant PATCH: authoritative HP-delta resolution, field merge, transition
 * rules, player/binder-NPC sync, concentration-break/notify, and the Hex/Hunter's Mark caster
 * spell-name tracking on the linked character sheet. Returns null if the combatant doesn't exist.
 *
 * Deliberately excludes `fulfillInitiativePrompt` (route-level: it needs the full ServerContext,
 * which nothing else in this file takes) — the route calls that itself using this function's
 * returned `next`/`synced`.
 */
export function updateCombatant(
  db: Database.Database,
  broadcast: BroadcastFn,
  encounterId: string,
  combatantId: string,
  body: CombatantUpdateBodyType,
  t: number,
): { next: StoredEncounterActor; synced: ReturnType<typeof syncCombatantToPlayer> } | null {
  const existingRow = db
    .prepare(`SELECT ${ENCOUNTER_ACTOR_COLS} FROM combatants WHERE id = ? AND encounter_id = ?`)
    .get(combatantId, encounterId) as Record<string, unknown> | undefined;
  if (!existingRow) return null;

  const existing = hydratePlayerCombatant(db, rowToEncounterActor(existingRow));

  // Resolve damage/heal against `existing`, which was just re-read (and, for player-type
  // combatants, re-hydrated from the live `players` row) in this request — never against
  // whatever the client had cached when it computed its own preview. This is what keeps a
  // concurrent change (e.g. the player granting themselves temp HP) from being silently
  // overwritten by a damage request that was resolved against stale data.
  const resolvedHpDelta = body.hpDelta
    ? (body.hpDelta.kind === "heal"
        ? resolveActorHealing(existing, body.hpDelta.amount)
        : resolveActorDamage(existing, body.hpDelta.amount))
    : null;

  const deathSaves = body.deathSaves
    ? {
        success: Math.max(0, Math.floor(body.deathSaves.success)),
        fail: Math.max(0, Math.floor(body.deathSaves.fail)),
      }
    : existing.deathSaves;

  const manuallyRemovedPolymorph = !resolvedHpDelta
    && body.conditions !== undefined
    && existing.conditions.some((condition) => condition.key === "polymorphed")
    && !body.conditions.some((condition) => condition.key === "polymorphed");
  const polymorphRevert = manuallyRemovedPolymorph ? resolvePolymorphRevert(existing) : null;
  const requestedHp = resolvedHpDelta?.hpCurrent ?? polymorphRevert?.originalHpCurrent ?? body.hpCurrent ?? existing.hpCurrent;
  const requestedConditions = (resolvedHpDelta?.conditions ?? body.conditions ?? existing.conditions ?? []) as StoredConditionInstance[];
  const losesConcentration = shouldBreakConcentration({ hpCurrent: requestedHp, conditions: requestedConditions });

  const merged: StoredEncounterActor = {
    ...existing,
    label: body.label ?? existing.label,
    ...(body.description !== undefined
      ? { description: body.description.trim() }
      : existing.description !== undefined
        ? { description: existing.description }
        : {}),
    initiative: body.initiative !== undefined ? body.initiative : (existing.initiative ?? null),
    friendly: body.friendly ?? existing.friendly,
    color: body.color ?? existing.color,
    hpCurrent: requestedHp,
    hpMax: body.hpMax ?? existing.hpMax,
    hpDetails: body.hpDetails !== undefined ? body.hpDetails : existing.hpDetails,
    ac: body.ac ?? existing.ac,
    acDetails: body.acDetails !== undefined ? body.acDetails : existing.acDetails,
    attackOverrides: body.attackOverrides !== undefined ? (body.attackOverrides as unknown | null) : existing.attackOverrides,
    overrides: (resolvedHpDelta?.overrides ?? polymorphRevert?.overrides ?? body.overrides ?? existing.overrides) as StoredOverrides,
    conditions: requestedConditions,
    ...(deathSaves !== undefined ? { deathSaves } : {}),
    usedReaction: body.usedReaction ?? existing.usedReaction ?? false,
    usedLegendaryActions: body.usedLegendaryActions ?? existing.usedLegendaryActions ?? 0,
    usedLegendaryResistances: body.usedLegendaryResistances ?? existing.usedLegendaryResistances ?? 0,
    usedSpellSlots: body.usedSpellSlots ?? existing.usedSpellSlots ?? {},
    engagedWithPlayers: existing.engagedWithPlayers === true || (
      existing.friendly === false && (
        body.hpDelta?.kind === "damage" ||
        (requestedHp !== null && existing.hpCurrent !== null && requestedHp < existing.hpCurrent) ||
        requestedConditions.some((condition) => !NON_ENGAGING_CONDITION_KEYS.has(condition.key))
      )
    ),
    updatedAt: t,
  };
  // Losing a hit point bonus, or a lower maximum, takes the hit points above it along.
  // (Ending a form puts back the hit points from before it, as they were.)
  const touchesHp = !polymorphRevert && (resolvedHpDelta || body.hpCurrent !== undefined || body.hpMax !== undefined || body.overrides !== undefined);
  if (touchesHp && merged.hpCurrent != null && merged.hpMax != null) {
    merged.hpCurrent = Math.min(merged.hpCurrent, effectiveMaxHp(merged.hpMax, merged.overrides));
  }
  const next = applyCombatantTransition(merged, existing);
  const damageTaken = body.hpDelta?.kind === "damage" ? body.hpDelta.amount
    : !resolvedHpDelta && body.hpCurrent !== undefined && existing.hpCurrent !== null && requestedHp !== null
      ? Math.max(0, existing.hpCurrent - requestedHp) : 0;

  updateEncounterActor(db, next, t);

  // Sync player record for player-type combatants
  const synced = syncCombatantToPlayer(db, next, t);
  const syncedBinderNpc = syncCombatantToInpc(db, next, t);
  if (next.hpCurrent !== existing.hpCurrent) syncCombatantToCreature(db, broadcast, next, t);
  followOwnerInitiative(db, broadcast, next, existing.initiative, t);
  if (synced) {
    if (losesConcentration && synced.characterId) {
      db.prepare(`
        UPDATE user_characters
        SET character_data_json = json_set(COALESCE(character_data_json, '{}'), '$.concentrationSpell', NULL), updated_at = ?
        WHERE id = ?
      `).run(t, synced.characterId);
    }
    broadcast("players:delta", {
      campaignId: synced.campaignId,
      action: next.baseType === "player" ? "upsert" : "refresh",
      ...(next.baseType === "player" ? { playerId: next.baseId } : {}),
    });
    // Notify a concentrating player that they need to make a CON save
    if (
      synced.characterId &&
      damageTaken > 0 &&
      existing.conditions.some((c) => c.key === "concentration") &&
      // Dropping to 0 HP has already ended it, so there is nothing left to save for.
      next.conditions.some((c) => c.key === "concentration")
    ) {
      broadcast("concentration:check", {
        campaignId: synced.campaignId,
        encounterId,
        characterId: synced.characterId,
        characterName: existing.label || existing.name,
        dc: concentrationSaveDc(damageTaken),
      });
    }
  }
  if (syncedBinderNpc) {
    for (const campaignId of syncedBinderNpc.campaignIds) {
      broadcast("inpcs:delta", { campaignId, action: "refresh" });
    }
    for (const syncedEncounterId of syncedBinderNpc.encounterIds) {
      if (syncedEncounterId === encounterId) continue;
      broadcast("encounter:combatantsDelta", { encounterId: syncedEncounterId, action: "refresh" });
    }
  }

  broadcast("encounter:combatantsDelta", {
    encounterId,
    action: "upsert",
    combatantId: next.id,
    combatant: toEncounterActorDto(next),
  });

  const ended = detectEndedConcentration(next.id, existing.conditions, next.conditions);
  if (ended) sweepDependentConditions(db, broadcast, encounterId, ended, t, next.id);

  // Applying a concentration-dependent effect records the spell on a linked player caster.
  // This keeps the player sheet and combat HUD label aligned with the authoritative ownership.
  for (const condition of next.conditions) {
    if (!condition.casterId) continue;
    const wasPresent = existing.conditions.some((previous) =>
      previous.key === condition.key
      && previous.casterId === condition.casterId
      && previous.hexAbility === condition.hexAbility
    );
    if (wasPresent) continue;
    const casterPlayer = db.prepare(`
      SELECT p.character_id, p.campaign_id
      FROM combatants c
      JOIN player_rows p ON p.id = c.base_id
      WHERE c.id = ? AND c.encounter_id = ? AND c.base_type = 'player'
      LIMIT 1
    `).get(condition.casterId, encounterId) as { character_id: string | null; campaign_id: string } | undefined;
    if (!casterPlayer?.character_id) continue;
    const spellMatches = db.prepare(`
      SELECT s.name
      FROM compendium_spells s
      JOIN user_characters ch ON ch.ruleset = s.ruleset
      WHERE ch.id = ? AND json_extract(s.data_json, '$.concentrationCondition') = ?
      LIMIT 2
    `).all(casterPlayer.character_id, condition.key) as { name: string }[];
    const [spell] = spellMatches;
    if (!spell || spellMatches.length !== 1) continue;

    db.prepare(`
      UPDATE user_characters
      SET character_data_json = json_set(COALESCE(character_data_json, '{}'), '$.concentrationSpell', ?), updated_at = ?
      WHERE id = ?
    `).run(spell.name, t, casterPlayer.character_id);
    broadcast("players:delta", {
      campaignId: casterPlayer.campaign_id,
      action: "refresh",
      characterId: casterPlayer.character_id,
    });
  }

  return { next, synced };
}
