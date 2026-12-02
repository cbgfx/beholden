import type { Db } from "../db.js";
import { computeContentHashSync } from "@beholden/shared/domain/compendium/computeContentHashSync";
import { levelGrantsEpicBoon } from "../../services/compendium/classCompaction.js";

/**
 * One-time update of stored classes whose Epic Boon level doesn't grant a feat choice yet. Imports
 * make the same change (classCompaction.ts) and nothing else can save a class, so the old shape
 * can't come back.
 *
 * Returns false if a row has unreadable JSON, so the migration ledger does not record it as done.
 */
export function grantEpicBoonFeats(db: Db): boolean {
  let complete = true;
  const rows = db.prepare("SELECT rowid, data_json FROM compendium_classes WHERE data_json LIKE '%Epic Boon%'")
    .all() as Array<{ rowid: number; data_json: string }>;
  // Classes are keyed by id and ruleset together, so update by rowid rather than id.
  const update = db.prepare("UPDATE compendium_classes SET data_json = ?, content_hash = ? WHERE rowid = ?");
  for (const row of rows) {
    let entry: Record<string, unknown>;
    try {
      entry = JSON.parse(row.data_json) as Record<string, unknown>;
    } catch {
      complete = false;
      continue;
    }
    let changed = false;
    for (const level of Array.isArray(entry.levels) ? entry.levels as Array<Record<string, unknown>> : []) {
      if (level.abilityScoreImprovement === true || !levelGrantsEpicBoon(level)) continue;
      level.abilityScoreImprovement = true;
      changed = true;
    }
    if (changed) update.run(JSON.stringify(entry), computeContentHashSync(entry), row.rowid);
  }
  return complete;
}
