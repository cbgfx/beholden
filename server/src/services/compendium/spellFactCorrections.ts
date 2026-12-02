import type { Db } from "../../lib/db.js";
import { computeContentHashSync } from "@beholden/shared/domain/compendium/computeContentHashSync";
export function correctSpellFacts<T extends Record<string, any>>(entry: T): T {
  // Canonical Eldritch Blast has a Force damage roll for each beam. Old imports omitted it.
  if (entry.id !== "s_eldritch_blast" || (Array.isArray(entry.rolls) && entry.rolls.length)) return entry;
  return { ...entry, rolls: [{ formula: "1d10", level: 0, effect: "force" }] };
}
export function migrateSpellFactCorrections(db: Db): boolean {
  for (const row of db.prepare("SELECT rowid,data_json FROM compendium_spells WHERE id='s_eldritch_blast'").all() as Array<{ rowid: number; data_json: string }>) {
    let entry: Record<string, any>; try { entry = JSON.parse(row.data_json); } catch { return false; }
    const next = correctSpellFacts(entry);
    if (next !== entry) db.prepare("UPDATE compendium_spells SET data_json=?,content_hash=? WHERE rowid=?").run(JSON.stringify(next), computeContentHashSync(next), row.rowid);
  }
  return true;
}
