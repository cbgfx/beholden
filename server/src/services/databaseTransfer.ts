// server/src/services/databaseTransfer.ts
// Whole-database import: replaces every row in the live database with the
// contents of an uploaded SQLite file, in place, without closing or
// restarting the live connection.

import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { ServerContext } from "../server/context.js";
import { openDb } from "../lib/db.js";
import { inventoryValidationProblem } from "./inventoryValidation.js";
import { spellStateValidationProblem } from "./spellStateValidation.js";
import { characterBuildProblem, projectCharacterBuild } from "@beholden/shared/domain/characterBuild";

export type DatabaseImportResult = {
  backupPath: string;
  tablesReplaced: number;
  rowsImported: number;
};

function httpError(status: number, message: string): Error {
  return Object.assign(new Error(message), { status });
}

function listUserTables(db: ServerContext["db"]): string[] {
  return (db.prepare(`
    SELECT name FROM sqlite_master
    WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
    ORDER BY name
  `).all() as Array<{ name: string }>).map((row) => row.name);
}

/**
 * `ALTER TABLE ADD COLUMN` always appends physically, so two databases that
 * reached the same schema through different migration histories (e.g. a
 * long-lived live db vs. a freshly-created export) commonly have identical
 * columns in different physical order. `INSERT INTO t SELECT * FROM other.t`
 * matches columns positionally, not by name — silently shuffling values
 * (or violating a NOT NULL constraint, if unlucky) instead of erroring.
 * Naming the columns explicitly makes the copy immune to that ordering.
 */
function tableColumns(db: ServerContext["db"], table: string): string[] {
  return (db.pragma(`table_info('${table}')`) as Array<{ name: string }>).map((col) => col.name);
}

/**
 * Validates an uploaded SQLite file by opening it standalone and running it
 * through the exact same migration pipeline the live database went through
 * (`openDb` is idempotent) — this upgrades older exports to the current
 * schema before anything touches the live database. Rejects the file if it
 * fails an integrity check or has no admin user (a strong signal it is not
 * actually a Beholden export, which would otherwise lock every admin out).
 */
function validateAndPrepareUpload(uploadedFilePath: string): void {
  let staged: ReturnType<typeof openDb>;
  try {
    staged = openDb(uploadedFilePath);
  } catch (cause) {
    throw httpError(400, `Uploaded file is not a readable SQLite database: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
  try {
    const integrity = staged.pragma("integrity_check", { simple: true }) as string;
    if (integrity !== "ok") {
      throw httpError(400, `Uploaded database failed an integrity check: ${integrity}`);
    }
    if ((staged.pragma("foreign_key_check") as unknown[]).length) {
      throw httpError(400, "Uploaded database contains broken foreign-key relationships.");
    }
    const adminCount = staged.prepare("SELECT COUNT(*) AS n FROM users WHERE is_admin = 1").get() as { n: number };
    if (!adminCount || adminCount.n < 1) {
      throw httpError(400, "Uploaded database has no admin user — refusing to import.");
    }
    const characterRows = staged.prepare("SELECT id, character_data_json AS json FROM user_characters").all() as Array<{ id: string; json: string | null }>;
    for (const row of characterRows) {
      let characterData: Record<string, unknown> | null = null;
      try {
        const parsed = JSON.parse(row.json ?? "null") as unknown;
        if (parsed !== null && (typeof parsed !== "object" || Array.isArray(parsed))) throw new Error("not an object");
        characterData = parsed as Record<string, unknown> | null;
      } catch {
        throw httpError(400, `Character ${row.id} has malformed character data.`);
      }
      const inventoryError = inventoryValidationProblem(characterData);
      if (inventoryError) throw httpError(400, `Character ${row.id}: ${inventoryError.message}`);
      if (characterData?.characterBuild) {
        const problem = characterBuildProblem(characterData.characterBuild);
        if (problem) throw httpError(400, `Character ${row.id}: ${problem}`);
      }
      const spellStateError = spellStateValidationProblem(projectCharacterBuild(characterData ?? {}));
      if (spellStateError) throw httpError(400, `Character ${row.id}: ${spellStateError.message}`);
    }
    staged.pragma("wal_checkpoint(TRUNCATE)");
  } finally {
    staged.close();
  }
  for (const suffix of ["-wal", "-shm"]) {
    const sidecar = `${uploadedFilePath}${suffix}`;
    if (fs.existsSync(sidecar)) fs.unlinkSync(sidecar);
  }
}

/**
 * Replaces every row of every table in the live database with the rows from
 * `uploadedFilePath`, inside one transaction. A pre-import snapshot of the
 * live database is written first as a safety net.
 */
export function importDatabaseFile(ctx: ServerContext, uploadedFilePath: string, images?: { apply: () => void; rollback: () => void }, currentSessionId?: string): DatabaseImportResult {
  const { db } = ctx;
  const session = currentSessionId ? db.prepare("SELECT * FROM auth_sessions WHERE id = ? AND revoked_at IS NULL AND expires_at > ?")
    .get(currentSessionId, Date.now()) as Record<string, unknown> | undefined : undefined;
  const account = session ? db.prepare("SELECT id, username, passhash FROM users WHERE id = ? AND is_admin = 1")
    .get(session.user_id) as { id: string; username: string; passhash: string } | undefined : undefined;

  validateAndPrepareUpload(uploadedFilePath);

  const backupDir = path.join(ctx.paths.dataDir, "backups");
  fs.mkdirSync(backupDir, { recursive: true });
  const backupPath = path.join(backupDir, `beholden-pre-import-${ctx.helpers.now()}-${randomUUID()}.db`);
  db.exec(`VACUUM INTO '${backupPath.replace(/'/g, "''")}'`);

  const tables = listUserTables(db);
  let rowsImported = 0;

  db.exec(`ATTACH DATABASE '${uploadedFilePath.replace(/'/g, "''")}' AS imported`);
  // FK enforcement can only be toggled outside a transaction, and a
  // table-by-table DELETE+INSERT replace does not respect dependency order —
  // disable it for the duration of the swap. Restored in `finally` so a
  // failed import never leaves the live connection with FKs off.
  db.pragma("foreign_keys = OFF");
  try {
    const runImport = db.transaction(() => {
      for (const table of tables) {
        const columns = tableColumns(db, table).map((name) => `"${name}"`).join(", ");
        db.prepare(`DELETE FROM main.${table}`).run();
        const info = db.prepare(`INSERT INTO main.${table} (${columns}) SELECT ${columns} FROM imported.${table}`).run();
        rowsImported += info.changes;
      }
      // Session proofs belong to the running installation, not the backup. Never revive
      // old exported sessions; retain only the caller, if their restored identity is unchanged.
      db.prepare("DELETE FROM auth_sessions").run();
      if (session && account && db.prepare("SELECT 1 FROM users WHERE id = ? AND username = ? AND passhash = ? AND is_admin = 1")
        .get(account.id, account.username, account.passhash)) {
        const columns = tableColumns(db, "auth_sessions");
        db.prepare(`INSERT INTO auth_sessions (${columns.map(name => `"${name}"`).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`)
          .run(...columns.map(name => session[name]));
      }
      if ((db.pragma("main.foreign_key_check") as unknown[]).length) {
        throw httpError(400, "Restored database contains broken foreign-key relationships.");
      }
      images?.apply();
    });
    try { runImport(); }
    catch (cause) {
      images?.rollback();
      throw cause;
    }
  } finally {
    db.pragma("foreign_keys = ON");
    db.exec("DETACH DATABASE imported");
  }
  db.pragma("optimize");

  return { backupPath, tablesReplaced: tables.length, rowsImported };
}
