// server/src/services/combat.reset.ts
//
// Reset Fight: put an encounter back to how it was before anyone rolled initiative.
//
// The DM app used to do this itself, one request per combatant, and could only send the few fields
// that request accepts. Temporary HP, spent spell slots, legendary resistances and the "has fought
// the party" mark all survived, a polymorphed monster came back at whatever HP it had when it was
// transformed, and losing the connection half way left half a fight reset. It is one transaction now.

import type Database from "better-sqlite3";
import { resolvePolymorphRevert } from "@beholden/shared/domain/actors";
import { deferBroadcasts } from "../server/deferredBroadcast.js";
import type { BroadcastFn } from "../server/events.js";
import type { StoredEncounterActor, StoredOverrides } from "../server/userData.js";
import { DEFAULT_DEATH_SAVES, DEFAULT_OVERRIDES } from "../lib/defaults.js";
import { detectEndedConcentration } from "./combatTransitions.js";
import { creatureHpOnSheet } from "./creatureCombatants.js";
import {
  hydratePlayerCombatant,
  loadCombatants,
  sweepDependentConditions,
  syncCombatantToInpc,
  updateEncounterActor,
} from "./combat.js";

/** A monster or iNPC as it stood before the fight: its own body, full HP, nothing spent. */
function freshForFight(actor: StoredEncounterActor, sheetHp: number | null, t: number): StoredEncounterActor {
  // Taking the form off first matters: its HP and AC bonuses belong to the form, not the monster.
  // Ending a polymorph during a fight still returns the HP from before it; only a reset heals.
  const natural = (resolvePolymorphRevert(actor)?.overrides ?? actor.overrides ?? DEFAULT_OVERRIDES) as StoredOverrides;
  const hpMaxBonus = Number(natural.hpMaxBonus) || 0;
  return {
    ...actor,
    initiative: null,
    // The DM's own AC and max HP adjustments are part of how the monster was set up, so they stay.
    overrides: { ...natural, tempHp: 0 },
    // A player's own creature keeps its wounds, as its owner does: they are on the player's sheet.
    hpCurrent: sheetHp ?? (actor.hpMax == null ? actor.hpCurrent : Math.max(1, actor.hpMax + hpMaxBonus)),
    conditions: [],
    deathSaves: { ...DEFAULT_DEATH_SAVES },
    usedReaction: false,
    usedLegendaryActions: 0,
    usedLegendaryResistances: 0,
    usedSpellSlots: {},
    engagedWithPlayers: false,
    updatedAt: t,
  };
}

export function resetFight(db: Database.Database, broadcast: BroadcastFn, encounterId: string, t: number): boolean {
  const encounter = db.prepare("SELECT campaign_id, adventure_id FROM encounters WHERE id = ?")
    .get(encounterId) as { campaign_id: string; adventure_id: string } | undefined;
  if (!encounter) return false;

  const updates = deferBroadcasts(broadcast);
  db.transaction(() => {
    for (const stored of loadCombatants(db, encounterId)) {
      const actor = hydratePlayerCombatant(db, stored);
      // Players keep their HP, conditions and everything spent: those belong to the character and
      // outlive the fight. They, and world entries, only leave the initiative order.
      if (actor.baseType === "player" || actor.baseType === "world") {
        updateEncounterActor(db, { ...actor, initiative: null, updatedAt: t }, t);
        continue;
      }

      const next = freshForFight(actor, creatureHpOnSheet(db, actor), t);
      updateEncounterActor(db, next, t);
      const syncedInpc = syncCombatantToInpc(db, next, t);
      for (const campaignId of syncedInpc?.campaignIds ?? []) {
        updates.broadcast("inpcs:delta", { campaignId, action: "refresh" });
      }
      for (const otherId of syncedInpc?.encounterIds ?? []) {
        if (otherId !== encounterId) updates.broadcast("encounter:combatantsDelta", { encounterId: otherId, action: "refresh" });
      }

      // A monster that was concentrating on something stops, so its effect leaves the players too.
      const ended = detectEndedConcentration(actor.id, actor.conditions, next.conditions);
      if (ended) sweepDependentConditions(db, updates.broadcast, encounterId, ended, t, actor.id);
    }

    // Open again, from the top of round one, and able to award its XP again.
    db.prepare(`
      UPDATE encounters
      SET status = 'Open', combat_round = 1, combat_active_combatant_id = NULL, xp_awarded_at = NULL, updated_at = ?
      WHERE id = ?
    `).run(t, encounterId);
  })();
  updates.flush();

  broadcast("encounter:combatantsDelta", { encounterId, action: "refresh" });
  broadcast("encounter:combatStateChanged", { encounterId });
  broadcast("encounters:delta", {
    campaignId: encounter.campaign_id, adventureId: encounter.adventure_id, action: "upsert", encounterId,
  });
  return true;
}
