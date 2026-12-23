import type { Db } from "./db.js";
import { hasDiceTerm } from "@beholden/shared/domain/dice";
import { initializeItemUsesMaximum, type RestItemUses } from "@beholden/shared/domain/longRest";

/**
 * Some items roll how many charges they have ("1d8+1"). Rolls that number for every item in the
 * list that does not have one yet, in place, and reports whether anything changed.
 *
 * Called wherever items are written to a character, so the roll happens once, when the item arrives.
 * Left to the player's app, it was rolled again each time the sheet opened. Items with a fixed
 * maximum are not touched: those follow the compendium.
 */
export function rollMissingItemCharges(db: Db, inventory: unknown, ruleset: string): boolean {
  if (!Array.isArray(inventory)) return false;
  let changed = false;
  for (const item of inventory as Array<Record<string, unknown> | null>) {
    if (!item || typeof item !== "object" || item.source === "custom") continue;
    if (item.chargesMax != null || typeof item.itemId !== "string") continue;
    const itemRuleset = typeof item.itemRuleset === "string" ? item.itemRuleset : ruleset;
    // "->" returns JSON text for either form: "1d6+1", or { max: "1d6+1", recover: ... }.
    const json = db.prepare("SELECT data_json -> '$.uses' FROM compendium_items WHERE id = ? AND ruleset = ?")
      .pluck().get(item.itemId, itemRuleset) as string | null | undefined;
    const uses = json ? JSON.parse(json) as RestItemUses | null : null;
    const formula = uses !== null && typeof uses === "object" ? uses.max : uses;
    if (typeof formula !== "string" || !hasDiceTerm(formula)) continue;
    const maximum = initializeItemUsesMaximum(uses);
    if (maximum === null) continue;
    item.chargesMax = maximum;
    item.charges = typeof item.charges === "number" ? Math.min(item.charges, maximum) : maximum;
    // Kept with the number, so the DM's Full Rest knows whether these charges come back.
    item.uses ??= uses;
    changed = true;
  }
  return changed;
}

/**
 * Gives items already on sheets their number. Runs on every start rather than once, because an item
 * can be on a sheet before the compendium entry it is rolled from has been imported.
 */
export function fillMissingItemCharges(db: Db): void {
  const rows = db.prepare("SELECT id, ruleset, character_data_json AS json FROM user_characters WHERE character_data_json IS NOT NULL")
    .all() as Array<{ id: string; ruleset: string; json: string }>;
  const update = db.prepare("UPDATE user_characters SET character_data_json = ? WHERE id = ?");
  db.transaction(() => {
    for (const row of rows) {
      let data: { inventory?: unknown } | null;
      try { data = JSON.parse(row.json); } catch { continue; } // Unreadable sheets are left as they are.
      if (rollMissingItemCharges(db, data?.inventory, row.ruleset)) update.run(JSON.stringify(data), row.id);
    }
  })();
}
