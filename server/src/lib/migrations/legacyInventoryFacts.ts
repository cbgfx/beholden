import type { Db } from "../db.js";
import { currencyCodeForName } from "@beholden/shared/domain/items";

/**
 * Coins used to be recognised by their name ("GP", "Gold Piece"); now they carry a `currencyCode`.
 * Adds the code to coins saved before that, in place, and reports whether anything changed. Used by
 * the database migration below and when a character file exported before the change is imported.
 */
export function tagLegacyCoins(inventory: unknown): boolean {
  if (!Array.isArray(inventory)) return false;
  let changed = false;
  for (const item of inventory) {
    if (!item || typeof item !== "object" || item.currencyCode != null || typeof item.name !== "string") continue;
    const code = currencyCodeForName(item.name);
    if (!code) continue;
    item.currencyCode = code;
    changed = true;
  }
  return changed;
}

export function migrateLegacyInventoryFacts(db: Db): boolean {
  const rows = db.prepare(
    "SELECT id, character_data_json FROM user_characters WHERE character_data_json IS NOT NULL",
  ).all() as { id: string; character_data_json: string }[];
  const update = db.prepare("UPDATE user_characters SET character_data_json = ? WHERE id = ?");
  let complete = true;
  for (const row of rows) {
    let data;
    try { data = JSON.parse(row.character_data_json); } catch { complete = false; continue; }
    if (!Array.isArray(data?.inventory)) continue;
    let changed = tagLegacyCoins(data.inventory);
    const referencedIds = new Set<string>();
    let emptyWaterskins = 0;
    for (const item of data.inventory) {
      if (!item || typeof item !== "object") continue;
      if (typeof item.containerId === "string" && item.containerId) referencedIds.add(item.containerId);
      else if (item.itemId === "i_waterskin" || (item.source === "compendium" && /^waterskin$/i.test(String(item.name ?? "").trim()))) {
        emptyWaterskins += 1;
      }
    }
    if (emptyWaterskins > 0 && Array.isArray(data.inventoryContainers)) {
      const candidates = data.inventoryContainers.filter((container: { id?: string; name?: string } | null) =>
        container?.id && container.id !== "backpack-default" && !referencedIds.has(container.id)
        && /^waterskin$/i.test(String(container.name ?? "").trim()),
      );
      if (candidates.length > 0 && candidates.length <= emptyWaterskins) {
        const removable = new Set(candidates);
        data.inventoryContainers = data.inventoryContainers.filter((container: unknown) => !removable.has(container));
        changed = true;
      }
    }
    if (changed) update.run(JSON.stringify(data), row.id);
  }
  return complete;
}
