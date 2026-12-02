import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { unzipSync, zipSync } from "fflate";
import { convertBetaCharacterBuild } from "../services/convertBetaCharacterBuild.js";

const args = process.argv.slice(2);
const argument = (name: string) => { const index = args.indexOf(name); return index < 0 ? undefined : args[index + 1]; };
const input = argument("--input"), output = argument("--output"), database = argument("--compendium-db");
if (!input || !output || !database || args.includes("--help")) {
  console.log("Usage: npm run characters:convert-beta -- --input <export.json|exports.zip> --output <new-file> --compendium-db <database-copy> [--choices <overrides.json>]");
  process.exit(args.includes("--help") ? 0 : 1);
}
const invocationDirectory = process.env.INIT_CWD ?? process.cwd();
const inputPath = path.resolve(invocationDirectory, input), outputPath = path.resolve(invocationDirectory, output), dbPath = path.resolve(invocationDirectory, database);
if (new Set([inputPath.toLowerCase(), outputPath.toLowerCase(), dbPath.toLowerCase()]).size !== 3) throw new Error("Input, output and database must be different files.");
if (fs.existsSync(outputPath)) throw new Error("Output already exists. Choose a new filename; originals are never overwritten.");
const overrides = argument("--choices") ? JSON.parse(fs.readFileSync(path.resolve(invocationDirectory, argument("--choices")!), "utf8")) as Record<string, any> : {};
// Opening this copy never invokes openDb or its startup migrations.
const db = new Database(dbPath, { readonly: true, fileMustExist: true });
const report: Array<{ file: string; name: string; ok: boolean; issues?: string[]; warnings?: string[] }> = [];
let failed = false;
try {
  const isZip = inputPath.toLowerCase().endsWith(".zip");
  const files: Record<string, Uint8Array> = isZip ? unzipSync(fs.readFileSync(inputPath)) : { [path.basename(inputPath)]: fs.readFileSync(inputPath) };
  for (const [name, bytes] of Object.entries(files)) {
    if (!name.toLowerCase().endsWith(".json")) continue;
    let document: Record<string, any>;
    try { document = JSON.parse(Buffer.from(bytes).toString("utf8")); } catch { continue; }
    const character = document.character ?? ("characterData" in document ? document : null);
    if (!character) continue;
    const converted = convertBetaCharacterBuild(db, character, overrides[name] ?? overrides[character.name] ?? {});
    report.push({ file: name, name: character.name ?? "Unnamed", ...converted.ok ? { ok: true, warnings: converted.warnings } : { ok: false, issues: converted.issues } });
    if (!converted.ok) { failed = true; continue; }
    files[name] = Buffer.from(JSON.stringify(document.character ? { ...document, character: converted.character } : converted.character, null, 2));
  }
  if (!report.length) throw new Error("No character exports found in the input.");
  if (failed) {
    console.log(JSON.stringify({ written: false, characters: report }, null, 2));
    process.exitCode = 2;
  } else {
    fs.writeFileSync(outputPath, isZip ? zipSync(files) : files[path.basename(inputPath)]!, { flag: "wx" });
    console.log(JSON.stringify({ written: true, output: outputPath, characters: report }, null, 2));
  }
} finally { db.close(); }
