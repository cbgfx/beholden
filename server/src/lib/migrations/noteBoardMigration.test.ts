import assert from "node:assert/strict";
import test from "node:test";
import Database from "better-sqlite3";
import { ensureNoteBoardColumns } from "./noteBoardMigration.js";

test("older databases gain the board fields once, with every existing note open and in no column", () => {
  const db = new Database(":memory:");
  db.exec("CREATE TABLE board_columns (id TEXT PRIMARY KEY); CREATE TABLE notes (id TEXT PRIMARY KEY, title TEXT); INSERT INTO notes VALUES ('n1', 'Old'); INSERT INTO board_columns VALUES ('c1')");
  ensureNoteBoardColumns(db);
  ensureNoteBoardColumns(db);
  assert.deepEqual(db.prepare("SELECT * FROM notes").get(), { id: "n1", title: "Old", done: 0, board_column_id: null });
  assert.deepEqual(db.prepare("SELECT * FROM board_columns").get(), { id: "c1", hidden: 0 });
});
