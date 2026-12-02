import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import Database from "better-sqlite3";
import { unzipSync, zipSync } from "fflate";
import { rowToCharacterSheet } from "../lib/dbConverters.js";
import { convertBetaCharacterBuild } from "../services/convertBetaCharacterBuild.js";

const args = process.argv.slice(2);
const arg = (name: string) => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1]; };
if (!arg("--input")) throw new Error("Usage: node --import tsx server/src/scripts/convertBetaServerBackup.ts --input <backup.zip> [--output <converted.zip>] [--choices <choices.json>]");
const base = process.env.INIT_CWD ?? process.cwd();
const input = path.resolve(base, arg("--input")!);
const output = path.resolve(base, arg("--output") ?? input.replace(/\.zip$/i, "-converted.zip"));
if (input.toLowerCase() === output.toLowerCase() || fs.existsSync(output)) throw new Error("Output must be a new file. Existing files are never overwritten.");
const overrides = arg("--choices") ? JSON.parse(fs.readFileSync(path.resolve(base, arg("--choices")!), "utf8")) : {};
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const original = fs.readFileSync(input), originalHash = hash(original);
const files = unzipSync(original);
const dbNames = Object.keys(files).filter(name => /\.(db|sqlite|sqlite3)$/i.test(name));
if (dbNames.length !== 1 || Object.keys(files).some(name => /-(wal|shm)$/.test(name))) throw new Error("Expected one checkpointed database with no WAL/SHM sidecars.");
const directory = fs.mkdtempSync(path.join(os.tmpdir(), "beholden-server-conversion-"));
const staged = path.join(directory, "staged.db");
fs.writeFileSync(staged, files[dbNames[0]!]!);
const db = new Database(staged, { fileMustExist: true });
const report: Array<Record<string, unknown>> = [];
let failed = false;
try {
  if (db.pragma("integrity_check", { simple: true }) !== "ok" || (db.pragma("foreign_key_check") as unknown[]).length) throw new Error("Input database failed integrity checks.");
  const rows = db.prepare("SELECT * FROM user_characters ORDER BY name").all() as Record<string, unknown>[];
  const updates: Array<{ id: unknown; json: string }> = [];
  for (const row of rows) {
    const ch = rowToCharacterSheet(row);
    const choices = overrides[ch.id] ?? overrides[ch.name] ?? {};
    // Explicit offline choices replace obsolete selections before preservation checks.
    const prepared = { ...ch, characterData: { ...ch.characterData, ...choices } };
    const result = convertBetaCharacterBuild(db, prepared);
    report.push({ id: ch.id, name: ch.name, ...result.ok ? { ok: true, warnings: result.warnings } : { ok: false, issues: result.issues } });
    if (!result.ok) { failed = true; continue; }
    updates.push({ id: row.id, json: JSON.stringify(result.character.characterData) });
  }
  if (!rows.length) throw new Error("No characters found in backup.");
  if (!failed) {
    db.transaction(() => { for (const update of updates) db.prepare("UPDATE user_characters SET character_data_json=? WHERE id=?").run(update.json, update.id); })();
    // Validate persisted documents, not just in-memory conversion results.
    for (const row of db.prepare("SELECT * FROM user_characters").all() as Record<string, unknown>[]) {
      const result = convertBetaCharacterBuild(db, rowToCharacterSheet(row));
      if (!result.ok) throw new Error(`Persisted character ${String(row.name)}: ${result.issues.join("; ")}`);
    }
    if (db.pragma("integrity_check", { simple: true }) !== "ok" || (db.pragma("foreign_key_check") as unknown[]).length) throw new Error("Converted database failed integrity checks.");
    db.pragma("wal_checkpoint(TRUNCATE)");
  }
} finally { db.close(); }
if (hash(fs.readFileSync(input)) !== originalHash) throw new Error("Original archive changed.");
if (failed) { console.log(JSON.stringify({ written: false, characters: report }, null, 2)); process.exitCode = 2; }
else {
  files[dbNames[0]!] = fs.readFileSync(staged);
  const packed = zipSync(files);
  const verified = unzipSync(packed);
  for (const name of Object.keys(files)) if (hash(files[name]!) !== hash(verified[name]!)) throw new Error(`Archive verification failed: ${name}`);
  fs.writeFileSync(output, packed, { flag: "wx" });
  console.log(JSON.stringify({ written: true, output, originalHash, archiveEntries: Object.keys(files).length, characters: report }, null, 2));
}
// Only files created by this invocation are removed.
for (const suffix of ["", "-wal", "-shm"]) if (fs.existsSync(staged + suffix)) fs.unlinkSync(staged + suffix);
fs.rmdirSync(directory);

