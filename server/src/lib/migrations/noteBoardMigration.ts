// Adds what the plot board needs to databases made before it: `notes.done`, and the board column a
// note sits in. Existing notes start as not done and in no column. The `board_columns` table itself
// is created with the rest of the schema, but its first version could not be hidden.

import type Database from "better-sqlite3";

export function ensureNoteBoardColumns(db: Database.Database): void {
  const existing = new Set((db.prepare("PRAGMA table_info(notes)").all() as Array<{ name: string }>).map((column) => column.name));
  const columnFields = db.prepare("PRAGMA table_info(board_columns)").all() as Array<{ name: string }>;
  if (!columnFields.some((column) => column.name === "hidden"))
    db.exec("ALTER TABLE board_columns ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0 CHECK(hidden IN (0, 1))");
  if (!existing.has("done")) db.exec("ALTER TABLE notes ADD COLUMN done INTEGER NOT NULL DEFAULT 0 CHECK(done IN (0, 1))");
  if (!existing.has("board_column_id"))
    db.exec("ALTER TABLE notes ADD COLUMN board_column_id TEXT REFERENCES board_columns(id) ON DELETE SET NULL");
}
