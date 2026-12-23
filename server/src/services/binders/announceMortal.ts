// Tells the campaigns and fights that use a Binder Mortal that it changed.
//
// The Binder has no live updates of its own, but a Mortal is not only shown there: an NPC is
// projected onto campaigns' important NPCs and into encounters, and a player character's name, age
// and portrait come from the same place as its sheet's. Those screens have to read it again.

import type { Db } from "../../lib/db.js";
import type { BroadcastFn } from "../../server/events.js";
import { broadcastPlayerCombatantChanges, getAssignedPlayers } from "../characters.js";

export type MortalUses = { campaignIds: string[]; encounterIds: string[]; characterId: string | null };

/** Where a Mortal is in use. For a delete, read this first: deleting it removes the links. */
export function mortalUses(db: Db, mortalId: string): MortalUses {
  return {
    campaignIds: db.prepare("SELECT DISTINCT campaign_id FROM inpcs WHERE binder_mortal_id = ?").pluck().all(mortalId) as string[],
    encounterIds: db.prepare(`
      SELECT DISTINCT c.encounter_id
      FROM combatants c JOIN inpcs i ON c.base_type = 'inpc' AND c.base_id = i.id
      WHERE i.binder_mortal_id = ?
    `).pluck().all(mortalId) as string[],
    characterId: (db.prepare("SELECT character_id FROM binder_player_characters WHERE mortal_id = ?")
      .pluck().get(mortalId) as string | null | undefined) ?? null,
  };
}

export function announceMortalChange(db: Db, broadcast: BroadcastFn, uses: MortalUses): void {
  for (const campaignId of uses.campaignIds) broadcast("inpcs:delta", { campaignId, action: "refresh" });
  for (const encounterId of uses.encounterIds) broadcast("encounter:combatantsDelta", { encounterId, action: "refresh" });
  if (!uses.characterId) return;
  for (const { player_id, campaign_id } of getAssignedPlayers(db, uses.characterId)) {
    broadcast("players:delta", { campaignId: campaign_id, action: "upsert", playerId: player_id, characterId: uses.characterId });
    broadcastPlayerCombatantChanges(db, broadcast, player_id);
  }
}
