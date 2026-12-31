import type { Express } from "express";
import type Database from "better-sqlite3";
import { z } from "zod";
import { dmOrAdmin } from "../middleware/campaignAuth.js";
import { parseBody } from "../lib/validate.js";
import type { ServerContext } from "../server/context.js";
import { beforeCommit } from "../server/atomicRoute.js";

type Row = Record<string, string | number | null>;
type Change = { table: string; key: string; id: string | number; before: Row | null; after: Row | null };
const tables = ["combatants", "players", "user_characters", "inpcs", "binder_npcs", "mortals"] as const;
// Taken before and after each tracked change. Measured in December 2026 on a real campaign with
// 210 KB of character sheets: about 3 ms for the pair, so nothing cleverer is needed.
function snapshot(db: Database.Database, encounterId: string): Map<string, { table: string; key: string; row: Row }> {
  const result = new Map<string, { table: string; key: string; row: Row }>();
  for (const table of ["encounters", ...tables]) {
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table)) continue;
    const key = table === "binder_npcs" ? "mortal_id" : "id";
    // Limit snapshots to this campaign and any NPCs shared with it. Linked player state lives
    // on the character sheet, so it must be captured alongside the encounter-owned rows.
    const campaign = "(SELECT campaign_id FROM encounters WHERE id=?)";
    const linkedNpcs = `SELECT binder_mortal_id FROM inpcs WHERE campaign_id=${campaign} AND binder_mortal_id IS NOT NULL`;
    const scope = table === "encounters" ? "id=?"
      : table === "combatants" ? `encounter_id IN (SELECT id FROM encounters WHERE campaign_id=${campaign}) OR (base_type='inpc' AND base_id IN (SELECT id FROM inpcs WHERE binder_mortal_id IN (${linkedNpcs})))`
      : table === "players" ? `campaign_id=${campaign}`
      : table === "user_characters" ? `id IN (SELECT character_id FROM players WHERE campaign_id=${campaign})`
      : table === "inpcs" ? `campaign_id=${campaign} OR binder_mortal_id IN (${linkedNpcs})`
      : table === "binder_npcs" ? `mortal_id IN (${linkedNpcs})`
      : `id IN (${linkedNpcs}) OR id IN (SELECT mortal_id FROM binder_player_characters WHERE character_id IN (SELECT character_id FROM players WHERE campaign_id=${campaign}))`;
    const rows = db.prepare(`SELECT * FROM ${table} WHERE ${scope}`).all(...Array.from({ length: scope.split("?").length - 1 }, () => encounterId));
    for (const row of rows as Row[]) result.set(`${table}:${row[key]}`, { table, key, row });
  }
  return result;
}
function changesBetween(before: ReturnType<typeof snapshot>, after: ReturnType<typeof snapshot>): Change[] {
  const changes: Change[] = [];
  for (const id of new Set([...before.keys(), ...after.keys()])) {
    const prior = before.get(id), next = after.get(id), meta = next ?? prior!;
    let oldRow = prior?.row ?? null, newRow = next?.row ?? null;
    if (oldRow && newRow) {
      const fields = Object.keys(oldRow).filter(key => key !== "updated_at" && oldRow![key] !== newRow![key]);
      if (!fields.length) continue;
      oldRow = Object.fromEntries(fields.map(key => [key, oldRow![key] ?? null]));
      newRow = Object.fromEntries(fields.map(key => [key, newRow![key] ?? null]));
    }
    changes.push({ table: meta.table, key: meta.key, id: meta.row[meta.key]!, before: oldRow, after: newRow });
  }
  return changes;
}
function matches(db: Database.Database, changes: Change[]): boolean {
  return changes.every(change => {
    const current = db.prepare(`SELECT * FROM ${change.table} WHERE ${change.key}=?`).get(change.id) as Row | undefined;
    if (!change.after) return !current;
    return current && Object.entries(change.after).every(([key, value]) => key === "updated_at" || current[key] === value);
  });
}
function read(db: Database.Database, encounterId: string) {
  return db.prepare("SELECT version,label,changes_json FROM combat_undo WHERE encounter_id=?").get(encounterId) as { version: string; label: string; changes_json: string } | undefined;
}
export function registerCombatUndo(app: Express, ctx: ServerContext) {
  const { db } = ctx;
  app.get("/api/encounters/:encounterId/undo", dmOrAdmin(db), (req, res) => {
    const row = read(db, String(req.params.encounterId));
    const encounter = db.prepare("SELECT status FROM encounters WHERE id=?").get(String(req.params.encounterId)) as { status: string } | undefined;
    res.json(row ? { version: row.version, label: row.label, canUndo: encounter?.status !== "Complete" && matches(db, JSON.parse(row.changes_json)) } : { canUndo: false });
  });
  app.post("/api/encounters/:encounterId/undo", dmOrAdmin(db), (req, res) => {
    const encounterId = String(req.params.encounterId);
    const { version } = parseBody(z.object({ version: z.string() }).strict(), req);
    const restored = db.transaction(() => {
      const row = read(db, encounterId);
      const encounter = db.prepare("SELECT status FROM encounters WHERE id=?").get(encounterId) as { status: string } | undefined;
      if (!row || row.version !== version || encounter?.status === "Complete") return false;
      const changes = JSON.parse(row.changes_json) as Change[];
      if (!matches(db, changes)) return false;
      for (const change of [...changes].reverse()) {
        if (!change.before) db.prepare(`DELETE FROM ${change.table} WHERE ${change.key}=?`).run(change.id);
        else if (!change.after) {
          const keys = Object.keys(change.before);
          db.prepare(`INSERT INTO ${change.table} (${keys.join(",")}) VALUES (${keys.map(() => "?").join(",")})`).run(...keys.map(key => change.before![key]));
        } else {
          const keys = Object.keys(change.before);
          db.prepare(`UPDATE ${change.table} SET ${keys.map(key => `${key}=?`).join(",")}, updated_at=? WHERE ${change.key}=?`).run(...keys.map(key => change.before![key]), ctx.helpers.now(), change.id);
        }
      }
      db.prepare("DELETE FROM combat_undo WHERE encounter_id=?").run(encounterId);
      return changes;
    })();
    if (!restored) return res.status(409).json({ ok: false, message: "Combat changed after this action. Refresh before trying to undo." });
    const affectedEncounters = new Set([encounterId]);
    const affectedCampaigns = new Set<string>();
    for (const change of restored) {
      if (change.table === "combatants") {
        const row = db.prepare("SELECT encounter_id FROM combatants WHERE id=?").get(change.id) as { encounter_id: string } | undefined;
        const id = row?.encounter_id ?? change.before?.encounter_id ?? change.after?.encounter_id;
        if (typeof id === "string") affectedEncounters.add(id);
      }
      if (change.table === "user_characters") {
        for (const row of db.prepare("SELECT campaign_id FROM players WHERE character_id=?").all(change.id) as { campaign_id: string }[]) affectedCampaigns.add(row.campaign_id);
      }
    }
    // An NPC shared through a Binder changes in every campaign that uses it.
    for (const change of restored) {
      if (change.table !== "inpcs" && change.table !== "binder_npcs") continue;
      const column = change.table === "inpcs" ? "id" : "binder_mortal_id";
      for (const id of db.prepare(`SELECT campaign_id FROM inpcs WHERE ${column}=?`).pluck().all(change.id) as string[]) affectedCampaigns.add(id);
    }
    for (const id of affectedEncounters) {
      const row = db.prepare("SELECT campaign_id,adventure_id FROM encounters WHERE id=?").get(id) as { campaign_id: string; adventure_id: string } | undefined;
      if (row) {
        affectedCampaigns.add(row.campaign_id);
        ctx.broadcast("encounters:delta", { campaignId: row.campaign_id, adventureId: row.adventure_id, action: "upsert", encounterId: id });
      }
      ctx.broadcast("encounter:combatantsDelta", { encounterId: id, action: "refresh" });
      ctx.broadcast("encounter:combatStateChanged", { encounterId: id });
    }
    for (const id of affectedCampaigns) {
      ctx.broadcast("players:delta", { campaignId: id, action: "refresh" });
      ctx.broadcast("inpcs:delta", { campaignId: id, action: "refresh" });
    }
    res.json({ ok: true });
  });
  app.use("/api/encounters/:encounterId", (req, res, next) => {
    const tracked = (req.method === "PUT" && (req.path === "/combatState" || /^\/combatants\/[^/]+$/.test(req.path)))
      || (req.method === "DELETE" && /^\/combatants\/[^/]+$/.test(req.path))
      || (req.method === "POST" && (/^\/combatants\/add/.test(req.path) || req.path === "/combatants/bulkHp" || req.path === "/reset"));
    if (!tracked) return next();
    dmOrAdmin(db)(req, res, () => {
      const encounterId = String(req.params.encounterId);
      const label = req.path === "/reset" ? "Reset fight" : req.path === "/combatState" ? "Turn change" : req.method === "DELETE" ? "Remove combatant" : req.path === "/combatants/bulkHp" ? "Bulk hit point change" : req.method === "POST" ? "Add combatants" : req.body?.hpDelta ? "Hit point change" : "Combatant change";
      const before = snapshot(db, encounterId);
      // Saved in the same transaction as the change, so the two can never disagree. Every tracked
      // route is atomic (server/atomicRoute.ts), which is what runs this.
      beforeCommit(res, () => {
        const changes = changesBetween(before, snapshot(db, encounterId));
        if (!changes.length) return;
        db.prepare("INSERT OR REPLACE INTO combat_undo(encounter_id,version,label,changes_json) VALUES (?,?,?,?)")
          .run(encounterId, ctx.helpers.uid(), label, JSON.stringify(changes));
      });
      next();
    });
  });
}
