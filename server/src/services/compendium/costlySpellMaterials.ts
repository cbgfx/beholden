import type { Db } from "../../lib/db.js";
import { computeContentHashSync } from "@beholden/shared/domain/compendium/computeContentHashSync";
import { record } from "./grandCompendium.helpers.js";

/** Backfill existing catalogs once, before the new field is edited through the compendium. */
export function migrateCostlySpellMaterials(db: Db): boolean {
  const rows = db.prepare("SELECT rowid, data_json FROM compendium_spells").all() as {
    rowid: number;
    data_json: string;
  }[];
  const update = db.prepare("UPDATE compendium_spells SET data_json = ?, content_hash = ? WHERE rowid = ?");
  let complete = true;

  for (const row of rows) {
    let entry: Record<string, unknown>;
    try {
      entry = record(JSON.parse(row.data_json));
    } catch {
      complete = false;
      continue;
    }

    const components = record(record(entry.casting).components);
    if (components.costlyMaterial !== undefined || typeof components.material !== "string") continue;
    if (!/\d\+?\s*(?:[csegp]\.?p|(?:copper|silver|electrum|gold|platinum)\s+(?:pieces?|coins?))\b/i.test(components.material)) continue;
    components.costlyMaterial = true;
    update.run(JSON.stringify(entry), computeContentHashSync(entry), row.rowid);
  }
  return complete;
}
