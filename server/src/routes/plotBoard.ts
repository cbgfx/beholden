import { CAMPAIGN_NOTE_ORDER, readBoardColumns, readCampaignNotes } from "./campaignNotes.js";
import { z } from "zod";
import type { Express } from "express";
import type { ServerContext } from "../server/context.js";
import { parseBody } from "../lib/validate.js";
import { requireParam } from "../lib/routeHelpers.js";
import { rowToNote, nextSortFor, NOTE_COLS } from "../lib/db.js";
import { toNoteDto } from "../lib/apiCollections.js";
import { dmOrAdmin } from "../middleware/campaignAuth.js";

/**
 * Several new cards or columns at once: all are added, or none. The browser makes up the ids, so
 * sending the same list again after a lost reply adds nothing twice.
 */
const AddBody = z.object({
  entries: z.array(z.object({ id: z.string().regex(/^[\w-]{16,64}$/), name: z.string().trim().min(1).max(200) })).min(1).max(500),
});
const AddCardsBody = AddBody.extend({ columnId: z.string().min(1).nullable() });
const ColumnUpdateBody = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  /** Keeps the column's notes off the campaign page. */
  hidden: z.boolean().optional(),
});
const ReorderBody = z.object({ ids: z.array(z.string().min(1)).max(1000) });
const MoveBody = z.object({
  /** The column the card goes to, or null for the first one, "Campaign Notes". */
  columnId: z.string().min(1).nullable(),
  /** The card it should land in front of. Null, or a card no longer there, means the end. */
  beforeId: z.string().min(1).nullable().default(null),
});

/**
 * The plot board: the campaign's own notes, sorted into columns the DM names.
 *
 * The board has nothing to do with adventures. Their notes are not on it, and its columns are its
 * own. A note in no column is shown in the first one, so every campaign note is always on the board.
 */
export function registerPlotBoardRoutes(app: Express, ctx: ServerContext) {
  const { db } = ctx;
  const { now } = ctx.helpers;
  // Columns and cards are read together, so one signal covers a change to either.
  const boardChanged = (campaignId: string) =>
    ctx.broadcast("notes:delta", { campaignId, adventureId: null, action: "refresh" });
  const columnIn = (columnId: string, campaignId: string) =>
    db.prepare("SELECT id, name FROM board_columns WHERE id = ? AND campaign_id = ?").get(columnId, campaignId);

  // MARK: - GET /api/campaigns/:campaignId/board
  app.get("/api/campaigns/:campaignId/board", dmOrAdmin(db), (req, res) => {
    const campaignId = requireParam(req, res, "campaignId");
    if (!campaignId) return;
    res.json({ columns: readBoardColumns(db, campaignId), notes: readCampaignNotes(db, campaignId).map(toNoteDto) });
  });

  // MARK: - GET /api/campaigns/:campaignId/board/columns
  app.get("/api/campaigns/:campaignId/board/columns", dmOrAdmin(db), (req, res) => {
    const campaignId = requireParam(req, res, "campaignId");
    if (!campaignId) return;
    res.json(readBoardColumns(db, campaignId));
  });

  // MARK: - POST /api/campaigns/:campaignId/board/columns
  app.post("/api/campaigns/:campaignId/board/columns", dmOrAdmin(db), (req, res) => {
    const campaignId = requireParam(req, res, "campaignId");
    if (!campaignId) return;
    const { entries } = parseBody(AddBody, req);
    const insert = db.prepare(`
      INSERT INTO board_columns (id, campaign_id, name, sort, created_at)
      VALUES (?, ?, ?, (SELECT COALESCE(MAX(sort), 0) + 1 FROM board_columns WHERE campaign_id = ?), ?)
      ON CONFLICT(id) DO NOTHING
    `);
    db.transaction(() => {
      for (const { id, name } of entries) insert.run(id, campaignId, name, campaignId, now());
    })();
    boardChanged(campaignId);
    res.json({ ok: true });
  });

  // MARK: - POST /api/campaigns/:campaignId/board/cards
  app.post("/api/campaigns/:campaignId/board/cards", dmOrAdmin(db), (req, res) => {
    const campaignId = requireParam(req, res, "campaignId");
    if (!campaignId) return;
    const { entries, columnId } = parseBody(AddCardsBody, req);
    if (columnId !== null && !columnIn(columnId, campaignId))
      return res.status(400).json({ ok: false, message: "That column is not on this board." });
    const insert = db.prepare(`
      INSERT INTO notes (id, campaign_id, adventure_id, title, text, board_column_id, sort, created_at, updated_at)
      VALUES (?, ?, NULL, ?, '', ?, ?, ?, ?)
      ON CONFLICT(id) DO NOTHING
    `);
    const t = now();
    db.transaction(() => {
      for (const { id, name } of entries) insert.run(id, campaignId, name, columnId, nextSortFor(db, "notes", "campaign_id", campaignId), t, t);
    })();
    boardChanged(campaignId);
    res.json({ ok: true });
  });

  // MARK: - POST /api/campaigns/:campaignId/board/columns/reorder
  app.post("/api/campaigns/:campaignId/board/columns/reorder", dmOrAdmin(db), (req, res) => {
    const campaignId = requireParam(req, res, "campaignId");
    if (!campaignId) return;
    const { ids } = parseBody(ReorderBody, req);
    const existing = db.prepare("SELECT id FROM board_columns WHERE campaign_id = ?").pluck().all(campaignId) as string[];
    if (ids.length !== existing.length || new Set([...ids, ...existing]).size !== existing.length)
      return res.status(400).json({ ok: false, message: "The columns have changed. Try again." });
    db.transaction(() => {
      const setSort = db.prepare("UPDATE board_columns SET sort = ? WHERE id = ?");
      ids.forEach((id, index) => setSort.run(index + 1, id));
    })();
    boardChanged(campaignId);
    res.json({ ok: true });
  });

  // MARK: - PUT /api/campaigns/:campaignId/board/columns/:columnId
  app.put("/api/campaigns/:campaignId/board/columns/:columnId", dmOrAdmin(db), (req, res) => {
    const campaignId = requireParam(req, res, "campaignId");
    const columnId = requireParam(req, res, "columnId");
    if (!campaignId || !columnId) return;
    const { name, hidden } = parseBody(ColumnUpdateBody, req);
    if (!columnIn(columnId, campaignId)) return res.status(404).json({ ok: false, message: "Column not found" });
    db.prepare("UPDATE board_columns SET name = COALESCE(?, name), hidden = COALESCE(?, hidden) WHERE id = ?")
      .run(name ?? null, hidden === undefined ? null : Number(hidden), columnId);
    boardChanged(campaignId);
    res.json({ ok: true });
  });

  // MARK: - DELETE /api/campaigns/:campaignId/board/columns/:columnId
  // The notes in the column are deleted with it.
  app.delete("/api/campaigns/:campaignId/board/columns/:columnId", dmOrAdmin(db), (req, res) => {
    const campaignId = requireParam(req, res, "campaignId");
    const columnId = requireParam(req, res, "columnId");
    if (!campaignId || !columnId) return;
    if (!columnIn(columnId, campaignId)) return res.status(404).json({ ok: false, message: "Column not found" });
    db.transaction(() => {
      db.prepare("DELETE FROM notes WHERE board_column_id = ?").run(columnId);
      db.prepare("DELETE FROM board_columns WHERE id = ?").run(columnId);
    })();
    boardChanged(campaignId);
    res.json({ ok: true });
  });

  // MARK: - POST /api/notes/:noteId/move
  app.post("/api/notes/:noteId/move", dmOrAdmin(db), (req, res) => {
    const noteId = requireParam(req, res, "noteId");
    if (!noteId) return;
    const row = db.prepare(`SELECT ${NOTE_COLS} FROM notes WHERE id = ?`).get(noteId) as Record<string, unknown> | undefined;
    if (!row) return res.status(404).json({ ok: false, message: "Note not found" });
    const { campaignId, adventureId } = rowToNote(row);
    if (adventureId) return res.status(400).json({ ok: false, message: "Adventure notes are not on the board." });
    const { columnId, beforeId } = parseBody(MoveBody, req);
    if (columnId !== null && !columnIn(columnId, campaignId))
      return res.status(400).json({ ok: false, message: "That column is not on this board." });

    db.transaction(() => {
      // All the campaign's notes share one order, the one the campaign page lists them in. A column
      // shows its own cards in that same order.
      const ids = db
        .prepare(`SELECT id FROM notes WHERE campaign_id = ? AND adventure_id IS NULL AND id <> ? ${CAMPAIGN_NOTE_ORDER}`)
        .pluck()
        .all(campaignId, noteId) as string[];
      const before = beforeId === null ? -1 : ids.indexOf(beforeId);
      ids.splice(before < 0 ? ids.length : before, 0, noteId);
      db.prepare("UPDATE notes SET board_column_id = ? WHERE id = ?").run(columnId, noteId);
      const setSort = db.prepare("UPDATE notes SET sort = ? WHERE id = ?");
      ids.forEach((id, index) => setSort.run(index + 1, id));
    })();
    boardChanged(campaignId);
    res.json({ ok: true });
  });
}
