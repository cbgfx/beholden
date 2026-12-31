import { z } from "zod";
import type { Express } from "express";
import type { ServerContext } from "../server/context.js";
import { requireParam } from "../lib/routeHelpers.js";
import { storedNoteTitle } from "../lib/db.js";
import { dmOrAdmin } from "../middleware/campaignAuth.js";
import { readBoardColumns, readCampaignNotes } from "./campaignNotes.js";

// MARK: - Board file
// Documented for people and AIs in docs/guides/ai-content.md; its examples are tested against this.
// Unknown fields are refused, not ignored, so a misspelled "cards" says so instead of losing them.
const Id = z.string().trim().min(1).max(200);
const Card = z.object({
  /** Given by an export. It says which card on the board this is, however much of it was rewritten. */
  id: Id.optional(),
  title: z.string().trim().max(500).optional(),
  text: z.string().max(200_000).optional(),
  done: z.boolean().optional(),
}).strict().refine((card) => card.id || card.title || card.text?.trim(), "A card needs a title or text.");
const Cards = z.array(Card).max(5_000).default([]);

const BoardFile = z.object({
  format: z.literal("beholden.board"),
  version: z.literal(1),
  board: z.object({
    /** Cards in no column: the first one on the board, "Campaign Notes". */
    cards: Cards,
    columns: z.array(z.object({
      id: Id.optional(),
      name: z.string().trim().min(1).max(200),
      hidden: z.boolean().optional(),
      cards: Cards,
    }).strict()).max(500).default([]),
  }).strict(),
}).strict().superRefine(({ board }, ctx) => {
  const lists = { column: board.columns, card: [board.cards, ...board.columns.map((column) => column.cards)].flat() };
  for (const [kind, entries] of Object.entries(lists)) {
    const seen = new Set<string>();
    for (const { id } of entries) {
      if (id && seen.has(id)) ctx.addIssue({ code: "custom", path: ["board"], message: `Two ${kind}s have the id "${id}".` });
      if (id) seen.add(id);
    }
  }
});

/** Says what is wrong with a file in words that can be handed back to whoever, or whatever, wrote it. */
function problemWith(body: unknown): string | null {
  const file = body as { format?: unknown; version?: unknown } | null;
  if (typeof file !== "object" || file === null || file.format !== "beholden.board") return "This is not a plot board file.";
  if (file.version !== 1) return "This plot board file is from a version of Beholden that is not supported.";
  const parsed = BoardFile.safeParse(body);
  const issue = parsed.success ? undefined : parsed.error.issues[0];
  return issue ? `Problem in the board file at ${issue.path.join(".")}: ${issue.message}` : null;
}

/**
 * Fits the entries of a file into the order on the board. Entries that are already in the file's
 * order stay put, others go right after the one the file has before them, and entries the file does
 * not mention keep their place. Without anything to go by, new ones go to the end.
 */
export function mergeOrder(current: string[], file: string[], isNew: (id: string) => boolean): string[] {
  const order = current.filter((id) => !isNew(id));
  // Usually the file is in the board's own order already, and then there is nothing to move.
  const position = new Map(order.map((id, index) => [id, index]));
  if (file.every((id, index) => position.has(id) && (index === 0 || position.get(id)! > position.get(file[index - 1]!)!))) return order;
  file.forEach((id, index) => {
    const previous = file[index - 1];
    const at = order.indexOf(id);
    if (previous !== undefined) {
      if (at > order.indexOf(previous)) return;
      if (at >= 0) order.splice(at, 1);
      order.splice(order.indexOf(previous) + 1, 0, id);
    } else if (at < 0) {
      const next = file.map((entry) => order.indexOf(entry)).find((position) => position >= 0);
      order.splice(next ?? order.length, 0, id);
    }
  });
  return order;
}

export function registerPlotBoardFileRoutes(app: Express, ctx: ServerContext) {
  const { db } = ctx;
  const { uid, now } = ctx.helpers;

  const readCards = (campaignId: string) =>
    readCampaignNotes(db, campaignId)
      // The stored title, not one worked out from the text, which would become permanent on import.
      .map((note) => ({ id: note.id, columnId: note.boardColumnId, title: storedNoteTitle(note), text: note.text, done: note.done }));

  // MARK: - GET /api/campaigns/:campaignId/board/export
  app.get("/api/campaigns/:campaignId/board/export", dmOrAdmin(db), (req, res) => {
    const campaignId = requireParam(req, res, "campaignId");
    if (!campaignId) return;
    const all = readCards(campaignId);
    const cardsIn = (columnId: string | null) =>
      all.filter((card) => card.columnId === columnId).map(({ id, title, text, done }) => ({ id, title, text, done }));
    res.json({
      format: "beholden.board",
      version: 1,
      board: {
        cards: cardsIn(null),
        columns: readBoardColumns(db, campaignId).map(({ id, name, hidden }) => ({ id, name, hidden, cards: cardsIn(id) })),
      },
    });
  });

  // MARK: - POST /api/campaigns/:campaignId/board/import
  // An entry whose id is on this board is updated, and the file wins. Anything else is added, unless
  // the same thing is already there. What the file leaves out stays as it is; nothing is deleted.
  app.post("/api/campaigns/:campaignId/board/import", dmOrAdmin(db), (req, res) => {
    const campaignId = requireParam(req, res, "campaignId");
    if (!campaignId) return;
    const problem = problemWith(req.body);
    if (problem) return res.status(400).json({ ok: false, message: problem });
    const { board } = BoardFile.parse(req.body);

    const result = { columns: 0, cards: 0, updated: 0, unchanged: 0 };
    db.transaction(() => {
      const t = now();

      // Ids from another campaign mean nothing here, and are never stored: an id someone made up
      // could otherwise come back later and overwrite an unrelated card.
      const oldColumns = readBoardColumns(db, campaignId);
      const columnById = new Map(oldColumns.map((column) => [column.id, column]));
      const claimedColumns = new Set(board.columns.map((column) => column.id));
      const nameKey = (name: string) => name.trim().toLocaleLowerCase();
      const byName = oldColumns.filter((column) => !claimedColumns.has(column.id)).map((column) => ({ key: nameKey(column.name), id: column.id }));
      const insertColumn = db.prepare("INSERT INTO board_columns (id, campaign_id, name, hidden, sort, created_at) VALUES (?, ?, ?, ?, 0, ?)");
      const updateColumn = db.prepare("UPDATE board_columns SET name = ?, hidden = ? WHERE id = ?");

      const placeColumn = (column: (typeof board.columns)[number]): string => {
        const old = column.id ? columnById.get(column.id) : undefined;
        if (old) {
          const hidden = column.hidden ?? old.hidden;
          if (column.name !== old.name || hidden !== old.hidden) {
            updateColumn.run(column.name, hidden ? 1 : 0, old.id);
            result.updated += 1;
          }
          return old.id;
        }
        const key = nameKey(column.name);
        const match = byName.findIndex((entry) => entry.key === key);
        const id = match >= 0 ? byName[match]!.id : uid();
        if (match < 0) {
          insertColumn.run(id, campaignId, column.name, column.hidden ? 1 : 0, t);
          result.columns += 1;
        }
        // Columns with ids are different columns even when they share a name; those without are one.
        if (column.id && match >= 0) byName.splice(match, 1);
        if (!column.id && match < 0) byName.push({ key, id });
        return id;
      };

      const oldCards = readCards(campaignId);
      const cardById = new Map(oldCards.map((card) => [card.id, card]));
      const columnOfCard = new Map(oldCards.map((card) => [card.id, card.columnId]));
      const claimedCards = new Set([board.cards, ...board.columns.map((column) => column.cards)].flat().map((card) => card.id));
      const cardKey = (columnId: string | null, title: string, text: string) => JSON.stringify([columnId, title, text]);
      const byContent = new Map(oldCards.filter((card) => !claimedCards.has(card.id)).map((card) => [cardKey(card.columnId, card.title, card.text), card.id]));
      const insertCard = db.prepare(`
        INSERT INTO notes (id, campaign_id, adventure_id, title, text, done, board_column_id, sort, created_at, updated_at)
        VALUES (?, ?, NULL, ?, ?, ?, ?, 0, ?, ?)
      `);
      const updateCard = db.prepare("UPDATE notes SET title = ?, text = ?, done = ?, board_column_id = ?, updated_at = ? WHERE id = ?");

      const placeCard = (columnId: string | null, card: z.infer<typeof Card>): string | null => {
        const old = card.id ? cardById.get(card.id) : undefined;
        if (old) {
          // Only what the file says is changed, so a card listed by its id alone keeps its text.
          const title = card.title === undefined ? old.title : card.title || "Note";
          const text = card.text ?? old.text;
          const done = card.done ?? old.done;
          if (title === old.title && text === old.text && done === old.done && columnId === old.columnId) result.unchanged += 1;
          else {
            updateCard.run(title, text, done ? 1 : 0, columnId, t, old.id);
            result.updated += 1;
          }
          return old.id;
        }
        const text = card.text ?? "";
        // An id from elsewhere with nothing to show for it: there is no card to make.
        if (!card.title && !text.trim()) return null;
        const title = card.title || "Note"; // what a note without a title of its own is stored as
        const key = cardKey(columnId, title, text);
        const same = byContent.get(key);
        if (same) { result.unchanged += 1; return same; }
        const id = uid();
        insertCard.run(id, campaignId, title, text, card.done ? 1 : 0, columnId, t, t);
        byContent.set(key, id);
        result.cards += 1;
        return id;
      };

      // All the campaign's notes share one order; each column shows its own cards in that order.
      let cardOrder = oldCards.map((card) => card.id);
      const addCards = (columnId: string | null, cards: z.infer<typeof Cards>) => {
        const placed = new Set(cards.map((card) => placeCard(columnId, card)).filter((id): id is string => id !== null));
        cardOrder = mergeOrder(cardOrder, [...placed], (id) => placed.has(id) && columnOfCard.get(id) !== columnId);
      };
      addCards(null, board.cards);
      const placedColumns = board.columns.map((column) => {
        const id = placeColumn(column);
        addCards(id, column.cards);
        return id;
      });

      const columnOrder = mergeOrder(oldColumns.map((column) => column.id), [...new Set(placedColumns)], (id) => !columnById.has(id));
      const setColumnSort = db.prepare("UPDATE board_columns SET sort = ? WHERE id = ? AND sort IS NOT ?");
      columnOrder.forEach((id, index) => setColumnSort.run(index + 1, id, index + 1));
      const setCardSort = db.prepare("UPDATE notes SET sort = ? WHERE id = ? AND sort IS NOT ?");
      cardOrder.forEach((id, index) => setCardSort.run(index + 1, id, index + 1));
    })();

    ctx.broadcast("notes:delta", { campaignId, adventureId: null, action: "refresh" });
    res.json(result);
  });
}
