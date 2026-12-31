import type Database from "better-sqlite3";

const WHERE = {
  campaign: "t.campaign_id = ? AND t.adventure_id IS NULL",
  adventure: "t.adventure_id = ?",
  encounter: "t.encounter_id = ?",
};

/** The short treasure rows that lists show: no text, and the item's own details where it is in the compendium. */
export function readTreasureList(db: Database.Database, scope: keyof typeof WHERE, scopeId: string) {
  const rows = db.prepare(`
    SELECT
      t.id, t.campaign_id, t.adventure_id, t.encounter_id, t.item_id,
      CASE
        WHEN TRIM(COALESCE(t.name, '')) = '' OR t.name = 'New Item'
          THEN COALESCE(NULLIF(TRIM(ci.name), ''), t.name)
        ELSE t.name
      END AS resolved_name,
      COALESCE(ci.rarity, t.rarity) AS resolved_rarity,
      COALESCE(ci.type, t.type) AS resolved_type,
      CASE WHEN ci.id IS NULL THEN t.attunement ELSE ci.attunement END AS resolved_attunement,
      CASE WHEN ci.id IS NULL THEN t.magic ELSE ci.magic END AS resolved_magic,
      t.qty, t.sort, t.updated_at
    FROM treasure t
    LEFT JOIN compendium_items ci ON ci.id = t.item_id AND ci.ruleset = (SELECT ruleset FROM campaigns WHERE id = t.campaign_id)
    WHERE ${WHERE[scope]}
    ORDER BY COALESCE(t.sort, 9999) ASC, t.updated_at DESC
  `).all(scopeId) as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    id: row.id,
    campaignId: row.campaign_id,
    adventureId: row.adventure_id,
    encounterId: row.encounter_id,
    itemId: row.item_id,
    name: row.resolved_name,
    qty: row.qty,
    rarity: row.resolved_rarity,
    type: row.resolved_type,
    attunement: Boolean(row.resolved_attunement),
    magic: Boolean(row.resolved_magic),
    sort: row.sort,
    updatedAt: row.updated_at,
  }));
}
