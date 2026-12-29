// server/src/services/creatureCombatants.ts
//
// A player's own creature (Steel Defender, familiar...) standing in a fight.
//
// In the fight it is an ordinary monster combatant, so its stat block, conditions and turn work as
// any monster's do. What makes it the player's is `companion`: which player, and which creature on
// their sheet. Its hit points belong to both places, so whichever side changes them tells the other:
// - the DM damages it: `syncCombatantToCreature` writes the sheet;
// - the player heals it, or it levels up with its owner: `pushCreaturesToCombat` writes the fights.
// Everything else that happens to it (conditions, temporary hit points, initiative) is the fight's.

import type Database from "better-sqlite3";
import { ENCOUNTER_ACTOR_COLS, rowToEncounterActor } from "../lib/db.js";
import { toEncounterActorDto } from "../lib/apiActors.js";
import { DEFAULT_OVERRIDES } from "../lib/defaults.js";
import { readSheetCreatures, type SheetCreature } from "../lib/sheetCreatures.js";
import type { BroadcastFn } from "../server/events.js";
import type { StoredEncounterActor } from "../server/userData.js";
import { getAssignedPlayers } from "./characters.js";
import { sweepDependentConditions, updateEncounterActor } from "./combat.js";
import { applyCombatantTransition, detectEndedConcentration } from "./combatTransitions.js";

type Ruleset = "5e" | "5.5e";

/** The stat block a creature was picked from: its name, and its actions' names by id. */
function readStatBlock(db: Database.Database, creature: SheetCreature, ruleset: Ruleset) {
  const row = db.prepare("SELECT ruleset, name, data_json FROM compendium_monsters WHERE id = ? ORDER BY ruleset = ? DESC LIMIT 1")
    .get(creature.monsterId, creature.monsterRuleset ?? ruleset) as { ruleset: Ruleset; name: string; data_json: string } | undefined;
  if (!row) return null;
  let actions: Array<{ id?: unknown; name?: unknown }> = [];
  try {
    const data = JSON.parse(row.data_json) as { actions?: unknown; action?: unknown };
    const list = data.actions ?? data.action;
    if (Array.isArray(list)) actions = list;
  } catch { /* an unreadable stat block still has its name */ }
  return { ruleset: row.ruleset, name: row.name, actions };
}

/** The attack worked out on the sheet, in the form a combatant stores: by the action's name. */
function attackOverridesFor(creature: SheetCreature, statBlock: ReturnType<typeof readStatBlock>) {
  const attack = creature.attack;
  const name = attack && statBlock?.actions.find((action) => action?.id === attack.actionId)?.name;
  if (!attack || typeof name !== "string" || !name) return null;
  return { [name]: { toHit: attack.toHit, damage: attack.damage, damageType: attack.damageType } };
}

const isPolymorphed = (actor: StoredEncounterActor) => actor.conditions.some((condition) => condition.key === "polymorphed");

function creaturesOf(db: Database.Database, characterId: string): SheetCreature[] {
  const row = db.prepare("SELECT CASE WHEN json_valid(character_data_json) THEN json_extract(character_data_json, '$.creatures') END AS list FROM user_characters WHERE id = ?")
    .get(characterId) as { list: string | null } | undefined;
  return row?.list ? readSheetCreatures(JSON.parse(row.list)) : [];
}

/** The sheet a combatant's creature is on, and the creature as it stands there. */
function creatureOnSheet(db: Database.Database, combatant: StoredEncounterActor): { characterId: string; creature: SheetCreature } | null {
  if (!combatant.companion) return null;
  const characterId = db.prepare("SELECT character_id FROM player_rows WHERE id = ?").pluck().get(combatant.companion.playerId) as string | null | undefined;
  if (!characterId) return null;
  const creature = creaturesOf(db, characterId).find((entry) => entry.id === combatant.companion!.creatureId);
  return creature ? { characterId, creature } : null;
}

/** The hit points the player's sheet has for this combatant, or null when it is not a player's creature. */
export function creatureHpOnSheet(db: Database.Database, combatant: StoredEncounterActor): number | null {
  return creatureOnSheet(db, combatant)?.creature.hpCurrent ?? null;
}

/** A creature from a player's sheet, ready to stand in an encounter. Null when the sheet has no such creature. */
export function buildCreatureCombatant(
  db: Database.Database,
  args: { id: string; encounterId: string; playerId: string; characterId: string; creatureId: string; ruleset: Ruleset; t: number },
): StoredEncounterActor | null {
  const creature = creaturesOf(db, args.characterId).find((entry) => entry.id === args.creatureId);
  if (!creature) return null;
  const statBlock = readStatBlock(db, creature, args.ruleset);
  // A Steel Defender shares its owner's place in the order, also when they have rolled already.
  const ownerInitiative = creature.actsAfterOwner
    ? db.prepare("SELECT json_extract(live_json, '$.initiative') FROM combatants WHERE encounter_id = ? AND base_type = 'player' AND base_id = ?")
        .pluck().get(args.encounterId, args.playerId) as number | null | undefined
    : null;
  return {
    id: args.id,
    encounterId: args.encounterId,
    baseType: "monster",
    baseId: creature.monsterId,
    baseRuleset: statBlock?.ruleset ?? creature.monsterRuleset ?? args.ruleset,
    companion: { playerId: args.playerId, creatureId: creature.id, ...(creature.actsAfterOwner ? { actsAfterOwner: true } : {}) },
    name: statBlock?.name ?? creature.name,
    label: creature.name,
    initiative: ownerInitiative ?? null,
    friendly: creature.friendly,
    color: creature.friendly ? "lightgreen" : "red",
    overrides: { ...DEFAULT_OVERRIDES },
    hpCurrent: creature.hpCurrent,
    hpMax: creature.hpMax,
    hpDetails: creature.hpDetails,
    ac: creature.ac,
    acDetails: creature.acDetails,
    attackOverrides: attackOverridesFor(creature, statBlock),
    conditions: [],
    createdAt: args.t,
    updatedAt: args.t,
  };
}

function saveAndAnnounce(db: Database.Database, broadcast: BroadcastFn, next: StoredEncounterActor, t: number) {
  updateEncounterActor(db, next, t);
  broadcast("encounter:combatantsDelta", {
    encounterId: next.encounterId, action: "upsert", combatantId: next.id, combatant: toEncounterActorDto(next),
  });
}

/**
 * The fight changed a creature's hit points: write them to its owner's sheet, and to any other
 * encounter the same creature stands in. A transformed creature's hit points belong to the form it
 * has taken, so the sheet waits until it is itself again.
 */
export function syncCombatantToCreature(db: Database.Database, broadcast: BroadcastFn, combatant: StoredEncounterActor, t: number): void {
  if (!combatant.companion || combatant.hpCurrent == null || isPolymorphed(combatant)) return;
  const found = creatureOnSheet(db, combatant);
  if (!found) return;
  const { characterId, creature } = found;
  // Extra maximum hit points (Aid) exist only in the fight; the sheet stops at the creature's own.
  const hpCurrent = Math.max(0, Math.min(creature.hpMax, Math.round(combatant.hpCurrent)));
  if (hpCurrent === creature.hpCurrent) return;

  // Only this one number is written, so nothing else the player has on the sheet can be lost.
  db.prepare(`
    UPDATE user_characters SET
      character_data_json = json_set(character_data_json,
        (SELECT fullkey || '.hpCurrent' FROM json_each(character_data_json, '$.creatures') WHERE json_extract(value, '$.id') = ? LIMIT 1), ?),
      updated_at = ?
    WHERE id = ?
  `).run(creature.id, hpCurrent, t, characterId);

  for (const player of getAssignedPlayers(db, characterId)) {
    broadcast("players:delta", { campaignId: player.campaign_id, action: "upsert", playerId: player.player_id, characterId });
  }
  pushCreaturesToCombat(db, broadcast, characterId, [creature], [{ ...creature, hpCurrent }], t, combatant.id);
}

/**
 * A sheet's creatures changed: carry over what changed to every encounter they stand in. Only the
 * differences are carried, so a maximum the DM set for one fight outlives the player opening the sheet.
 */
export function pushCreaturesToCombat(
  db: Database.Database,
  broadcast: BroadcastFn,
  characterId: string,
  before: SheetCreature[],
  after: SheetCreature[],
  t: number,
  exceptCombatantId?: string,
): void {
  for (const creature of after) {
    const old = before.find((entry) => entry.id === creature.id);
    if (!old || JSON.stringify(old) === JSON.stringify(creature)) continue;
    const rows = db.prepare(`
      SELECT ${ENCOUNTER_ACTOR_COLS} FROM combatants
      WHERE json_extract(snapshot_json, '$.companion.creatureId') = ?
        AND json_extract(snapshot_json, '$.companion.playerId') IN (SELECT id FROM player_rows WHERE character_id = ?)
    `).all(creature.id, characterId) as Record<string, unknown>[];
    const attackChanged = JSON.stringify(old.attack) !== JSON.stringify(creature.attack);
    for (const row of rows) {
      const actor = rowToEncounterActor(row);
      if (actor.id === exceptCombatantId) continue;
      const merged: StoredEncounterActor = {
        ...actor,
        // A label the DM gave it for this fight stays.
        label: actor.label === old.name ? creature.name : actor.label,
        hpMax: old.hpMax === creature.hpMax ? actor.hpMax : creature.hpMax,
        hpCurrent: old.hpCurrent === creature.hpCurrent || isPolymorphed(actor) ? actor.hpCurrent : creature.hpCurrent,
        ac: old.ac === creature.ac ? actor.ac : creature.ac,
        attackOverrides: attackChanged
          ? attackOverridesFor(creature, readStatBlock(db, creature, actor.baseRuleset ?? "5.5e")) ?? actor.attackOverrides
          : actor.attackOverrides,
        updatedAt: t,
      };
      const next = applyCombatantTransition(merged, actor);
      saveAndAnnounce(db, broadcast, next, t);
      const ended = detectEndedConcentration(next.id, actor.conditions, next.conditions);
      if (ended) sweepDependentConditions(db, broadcast, next.encounterId, ended, t, next.id);
    }
  }
}

/**
 * An owner's initiative was set: the creatures that act right after them move along. One the DM has
 * given an initiative of its own keeps it.
 */
export function followOwnerInitiative(
  db: Database.Database,
  broadcast: BroadcastFn,
  owner: StoredEncounterActor,
  previousInitiative: number | null,
  t: number,
): void {
  if (owner.baseType !== "player" || owner.initiative === previousInitiative) return;
  const rows = db.prepare(`
    SELECT ${ENCOUNTER_ACTOR_COLS} FROM combatants
    WHERE encounter_id = ? AND json_extract(snapshot_json, '$.companion.playerId') = ?
      AND json_extract(snapshot_json, '$.companion.actsAfterOwner') = 1
  `).all(owner.encounterId, owner.baseId) as Record<string, unknown>[];
  for (const actor of rows.map(rowToEncounterActor)) {
    if (actor.initiative !== null && actor.initiative !== previousInitiative) continue;
    saveAndAnnounce(db, broadcast, { ...actor, initiative: owner.initiative, updatedAt: t }, t);
  }
}
