import type { ServerContext } from "../server/context.js";
import { NOTE_COLS, rowToNote } from "../lib/db.js";

export const CAMPAIGN_NOTE_ORDER = "ORDER BY COALESCE(sort, 9999) ASC, updated_at DESC";

export function readBoardColumns(db: ServerContext["db"], campaignId: string) {
  const rows = db
    .prepare("SELECT id, name, hidden FROM board_columns WHERE campaign_id = ? ORDER BY sort, created_at")
    .all(campaignId) as Array<{ id: string; name: string; hidden: number }>;
  return rows.map((column) => ({ ...column, hidden: column.hidden === 1 }));
}

export function readCampaignNotes(db: ServerContext["db"], campaignId: string) {
  const rows = db
    .prepare(`SELECT ${NOTE_COLS} FROM notes WHERE campaign_id = ? AND adventure_id IS NULL ${CAMPAIGN_NOTE_ORDER}`)
    .all(campaignId) as Record<string, unknown>[];
  return rows.map(rowToNote);
}
