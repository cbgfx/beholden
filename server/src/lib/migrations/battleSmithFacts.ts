import type { Db } from "../db.js";
import { computeContentHashSync } from "@beholden/shared/domain/compendium/computeContentHashSync";
import { restoreBattleSmithFacts } from "../../services/compendium/classCompaction.js";

type JsonRecord = Record<string, any>;

export function migrateBattleSmithFacts(db: Db): boolean {
  const rows = db.prepare("SELECT rowid, data_json FROM compendium_classes WHERE id = ? AND ruleset IN ('5e', '5.5e')")
    .all("c_artificer") as { rowid: number; data_json: string }[];
  const update = db.prepare("UPDATE compendium_classes SET data_json = ?, content_hash = ? WHERE rowid = ?");
  for (const row of rows) {
    let entry: JsonRecord;
    try { entry = JSON.parse(row.data_json); } catch { return false; }
    const next = restoreBattleSmithFacts(entry);
    if (JSON.stringify(next) !== JSON.stringify(entry)) {
      update.run(JSON.stringify(next), computeContentHashSync(next), row.rowid);
    }
  }
  return true;
}
