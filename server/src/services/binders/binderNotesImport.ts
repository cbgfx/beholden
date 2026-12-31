import type { ServerContext } from "../../server/context.js";
import type { Db } from "../../lib/db.js";
import { parseBinderDocument } from "./nativeBinder.js";
import { syncMentionField } from "./lore.js";

/** Every table with written notes, and the columns that hold them. Only these names reach SQL. */
const NOTE_FIELDS = {
  mortals: ["description", "dm_notes"],
  deities: ["description", "dm_notes"],
  binder_organizations: ["description", "dm_notes"],
  binder_items: ["description", "dm_notes"],
  binder_races: ["description"],
  binder_positions: ["description"],
  binder_domains: ["description"],
  binder_continents: ["description"],
  binder_countries: ["description"],
  binder_locations: ["description"],
  binder_points_of_interest: ["description"],
  binder_events: ["description"],
} as const;

type NoteChange = {
  table: keyof typeof NOTE_FIELDS;
  field: "description" | "dm_notes";
  id: string;
  name: string;
  text: string | null;
  /** The record was changed in Beholden after the file was exported. */
  editedSince: boolean;
};

/** The Binder this file was exported from, if it is still here. Record IDs are unique across
 * Binders and are never reused, so a file from an older export is recognised too. */
export function findExportedBinder(db: Db, raw: unknown, canEdit: (binderId: string) => boolean) {
  const doc = parseBinderDocument(raw);
  const find = db.prepare("SELECT binder_id FROM binder_records WHERE id=?").pluck();
  const matches = new Map<string, number>();
  for (const record of doc.records) {
    const binderId = find.get(String(record.id)) as string | undefined;
    if (binderId) matches.set(binderId, (matches.get(binderId) ?? 0) + 1);
  }
  const binderId = [...matches].sort((a, b) => b[1] - a[1]).map(([id]) => id).find(canEdit);
  if (!binderId) return null;
  const name = db.prepare("SELECT name FROM binders WHERE id=?").pluck().get(binderId) as string;
  return { binderId, name };
}

/** Which notes in the Binder differ from the file. Reads only. */
export function planBinderNotes(db: Db, raw: unknown, binderId: string): NoteChange[] {
  const doc = parseBinderDocument(raw);
  const names = new Map((db.prepare("SELECT id,name FROM binder_records WHERE binder_id=?").all(binderId) as
    Array<{ id: string; name: string }>).map((row) => [row.id, row.name]));

  /** Point links at this Binder. A link to a record that is gone keeps only its words. */
  const localLinks = (text: string) => text.replace(
    /\[([^\]]*)\]\(\/binder\/[^/]+\/([^/]+)\/([^/?#)]+)([^)]*)\)/g,
    (_whole, label: string, section: string, target: string, rest: string) => {
      let id: string | null = null;
      try { id = decodeURIComponent(target); } catch { /* malformed link: keep the words */ }
      return id !== null && names.has(id) ? `[${label}](/binder/${binderId}/${section}/${target}${rest})` : label;
    },
  );

  const changes: NoteChange[] = [];
  for (const [table, fields] of Object.entries(NOTE_FIELDS) as Array<[keyof typeof NOTE_FIELDS, readonly NoteChange["field"][]]>) {
    const read = db.prepare(`SELECT * FROM ${table} WHERE id=?`);
    // Older mortals keep their notes in "backstory" until the next save.
    const written = (row: Record<string, unknown>, field: string) =>
      (row[field] ?? (table === "mortals" && field === "description" ? row.backstory : null) ?? null) as string | null;
    for (const row of doc.data[table] ?? []) {
      const id = String(row.id);
      const saved = names.has(id) ? read.get(id) as Record<string, unknown> | undefined : undefined;
      if (!saved) continue;
      for (const field of fields) {
        // A file that says nothing about a field is not asking for it to be emptied.
        if (!(field in row)) continue;
        const incoming = written(row, field);
        const text = incoming ? localLinks(String(incoming)) : null;
        if (text === (written(saved, field) || null)) continue;
        changes.push({
          table, field, id, text, name: names.get(id)!,
          editedSince: Number(saved.updated_at) > Number(row.updated_at ?? 0),
        });
      }
    }
  }
  return changes;
}

/** "update" leaves records alone that were edited since the export; "replace" takes every note
 * from the file. Nothing but notes and their mentions is written, and no record is added or removed. */
export function importBinderNotes(ctx: ServerContext, raw: unknown, binderId: string, mode: "update" | "replace") {
  const { db } = ctx;
  return db.transaction(() => {
    const plan = planBinderNotes(db, raw, binderId);
    const changes = mode === "replace" ? plan : plan.filter((change) => !change.editedSince);
    const now = ctx.helpers.now();
    for (const { table, field, id, text } of changes) {
      const backstory = table === "mortals" && field === "description" ? ",backstory=NULL" : "";
      db.prepare(`UPDATE ${table} SET ${field}=?,updated_at=?${backstory} WHERE id=?`).run(text, now, id);
      db.prepare("UPDATE binder_records SET updated_at=? WHERE id=?").run(now, id);
      syncMentionField(ctx, binderId, id, field, text);
    }
    if (changes.length) db.prepare("UPDATE binders SET updated_at=? WHERE id=?").run(now, binderId);
    return { updated: changes.length, kept: plan.length - changes.length };
  })();
}
