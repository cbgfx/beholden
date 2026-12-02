import { requireAnyDm } from "../../middleware/auth.js";
import { saveGrandEntry } from "../../services/compendium/grandEditor.js";
import { binderBacklinks } from "../../services/binders/backlinks.js";
import type { Express } from "express";
import { z } from "zod";
import type { ServerContext } from "../../server/context.js";
import { binderEditorOrAdmin, binderReaderOrAdmin } from "../../middleware/binderAuth.js";
import { requireParam } from "../../lib/routeHelpers.js";
import { parseBody } from "../../lib/validate.js";
import { EntityNameSchema } from "../../lib/schemas.js";
import { requireBinderRecord, syncMentionField, type BinderRecordRow } from "../../services/binders/lore.js";
import { ITEM_SELECT, replaceEventAssociations, replaceEventTags, toEventDto } from "../../services/binders/loreProjection.js";

const optionalText = (max = 200_000) => z.string().max(max).nullable().optional().transform((value) => {
  if (value == null) return value;
  return value.trim() || null;
});
const nullableId = z.string().trim().min(1).nullable().optional();
const association = z.object({
  id: z.string().trim().min(1),
  role: optionalText(100),
  description: optionalText(2_000),
}).strict();

const CompendiumDraft = z.object({
  mode: z.enum(["create", "update"]),
  entry: z.record(z.string(), z.unknown()),
}).strict();

const ItemBody = z.object({
  name: EntityNameSchema,
  description: optionalText(),
  dmNotes: optionalText(),
  compendiumItemId: nullableId,
  compendiumItemRuleset: z.enum(["5e", "5.5e"]).nullable().optional(),
  compendiumDraft: CompendiumDraft.optional(),
  holderMortalId: nullableId,
  locationRecordId: nullableId,
}).strict();
const ItemPatch = ItemBody.partial().refine((body) => Object.keys(body).length > 0);

const EventBody = z.object({
  title: z.string().trim().min(1).max(200),
  description: optionalText(),
  dateText: optionalText(100),
  dateSort: z.number().int().nullable().optional(),
  endDateText: optionalText(100),
  endDateSort: z.number().int().nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(80)).max(50).optional(),
  records: z.array(association).max(500).optional(),
  campaigns: z.array(association).max(100).optional(),
}).strict();
const EventPatch = EventBody.partial().refine((body) => Object.keys(body).length > 0);

const RelationshipBody = z.object({
  sourceRecordId: z.string().trim().min(1),
  targetRecordId: z.string().trim().min(1),
  category: z.enum([
    "family", "friend", "enemy", "rival", "ally", "mentor", "student",
    "spouse", "parent", "child", "sibling", "other",
  ]),
  sourceLabel: optionalText(100),
  targetLabel: optionalText(100),
  isSymmetric: z.boolean().optional(),
  startDateText: optionalText(100),
  startDateSort: z.number().int().nullable().optional(),
  endDateText: optionalText(100),
  endDateSort: z.number().int().nullable().optional(),
  notes: optionalText(10_000),
}).strict();
const MentionSyncBody = z.object({
  sourceRecordId: z.string().trim().min(1),
  sourceField: z.string().trim().min(1).max(100),
  text: z.string().max(200_000).nullable(),
}).strict();
const RecordExistsBody = z.object({
  ids: z.array(z.string().trim().min(1)).max(200),
}).strict();

function routeFor(type: string, binderId: string, id: string) {
  const section: Record<string, string> = {
    mortal: "mortals", deity: "deities", race: "races", position: "positions",
    domain: "domains", organization: "organizations", continent: "continents",
    country: "countries", location: "locations", poi: "points-of-interest",
    item: "items", event: "events",
  };
  return `/binder/${binderId}/${section[type] ?? type}/${id}`;
}

export function registerBinderLoreRoutes(app: Express, ctx: ServerContext) {
  const reader = binderReaderOrAdmin(ctx.db);
  const owner = binderEditorOrAdmin(ctx.db);
  const compendiumAccess: import("express").RequestHandler = (req, res, next) => {
    if (req.body?.compendiumDraft !== undefined) return requireAnyDm(ctx.db)(req, res, next);
    next();
  };
  const saveCompendiumDraft = (body: z.infer<typeof ItemPatch>, linkedId: unknown, linkedRuleset: unknown) => {
    if (!body.compendiumDraft) return { id: linkedId, ruleset: linkedRuleset };
    const { mode, entry } = body.compendiumDraft;
    if (mode === "update" && (!linkedId || entry.ruleset !== linkedRuleset)) {
      throw Object.assign(new Error("The linked item and its ruleset must match the compendium update."), { status: 400 });
    }
    const id = mode === "create" ? `i_homebrew_${ctx.helpers.uid()}` : String(linkedId);
    const saved = saveGrandEntry(ctx.db, "items", entry, id);
    return { id, ruleset: saved.ruleset };
  };


  // MARK: - GET /api/binders/:binderId/records
  app.get("/api/binders/:binderId/records", reader, (req, res) => {
    const binderId = requireParam(req, res, "binderId");
    if (!binderId) return;
    const query = typeof req.query.q === "string" ? ctx.helpers.normalizeKey(req.query.q) : "";
    const types = typeof req.query.types === "string"
      ? req.query.types.split(",").map((value) => value.trim()).filter(Boolean)
      : [];
    const rows = ctx.db.prepare(`
      SELECT br.id, br.binder_id, br.record_type, br.name,
             COALESCE(o.icon, p.icon, poi.icon) AS icon
      FROM binder_records br
      LEFT JOIN binder_organizations o ON o.id = br.id AND br.record_type = 'organization'
      LEFT JOIN binder_positions p ON p.id = br.id AND br.record_type = 'position'
      LEFT JOIN binder_points_of_interest poi ON poi.id = br.id AND br.record_type = 'poi'
      WHERE br.binder_id = ?
        AND (? = '' OR br.name_key LIKE ?
          OR EXISTS (SELECT 1 FROM binder_record_aliases a WHERE a.record_id=br.id AND a.alias_key LIKE ?)
          OR EXISTS (SELECT 1 FROM binder_relationships rel WHERE rel.binder_id=br.binder_id
            AND (rel.source_record_id=br.id OR rel.target_record_id=br.id)
            AND (LOWER(COALESCE(rel.source_label,'')) LIKE ? OR LOWER(COALESCE(rel.target_label,'')) LIKE ?))
          OR EXISTS (SELECT 1 FROM binder_event_tag_links etl JOIN binder_event_tags et ON et.id=etl.tag_id
            WHERE etl.event_id=br.id AND et.name_key LIKE ?)
        )
      -- This endpoint supplies the client-side mention picker as well as
      -- ordinary record selectors. A 500-row cap silently hid later names in
      -- established Binders (for example, Varyan in a 749-record Binder).
      ORDER BY br.name_key, br.id LIMIT 5000
    `).all(binderId, query, `%${query}%`, `%${query}%`, `%${query}%`, `%${query}%`, `%${query}%`) as BinderRecordRow[];
    res.json(rows.filter((row) => !types.length || types.includes(row.record_type)).map((row) => ({
      id: row.id, binderId: row.binder_id, type: row.record_type, name: row.name,
      icon: row.icon ?? null,
      route: routeFor(row.record_type, binderId, row.id),
    })));
  });

  // MARK: - POST /api/binders/:binderId/records/exists
  app.post("/api/binders/:binderId/records/exists", reader, (req, res) => {
    const binderId = requireParam(req, res, "binderId");
    if (!binderId) return;
    const body = parseBody(RecordExistsBody, req);
    if (!body.ids.length) return res.json({ existingIds: [] });
    const placeholders = body.ids.map(() => "?").join(",");
    const rows = ctx.db.prepare(
      `SELECT id FROM binder_records WHERE binder_id = ? AND id IN (${placeholders})`,
    ).all(binderId, ...body.ids) as Array<{ id: string }>;
    res.json({ existingIds: rows.map((row) => row.id) });
  });

  // MARK: - GET /api/binders/:binderId/records/:recordId/related
  app.get("/api/binders/:binderId/records/:recordId/related", reader, (req, res) => {
    const binderId = requireParam(req, res, "binderId");
    const recordId = requireParam(req, res, "recordId");
    if (!binderId || !recordId) return;
    const source = ctx.db.prepare("SELECT id FROM binder_records WHERE id=? AND binder_id=?").get(recordId, binderId);
    if (!source) return res.status(404).json({ ok: false, message: "Binder record not found" });

    type RelatedRow = { id: string; name: string; type: string; relationship: string };
    const rows = ctx.db.prepare(`
      SELECT br.id,br.name,br.record_type type,'Residents' relationship FROM mortals m JOIN binder_records br ON br.id=m.id WHERE m.residence_record_id=?
      UNION ALL SELECT br.id,br.name,br.record_type,'Headquarters' FROM binder_organizations o JOIN binder_records br ON br.id=o.id WHERE o.headquarters_record_id=?
      UNION ALL SELECT br.id,br.name,br.record_type,'Located Items' FROM binder_items i JOIN binder_records br ON br.id=i.id WHERE i.location_record_id=?
      UNION ALL SELECT br.id,br.name,br.record_type,'Held Items' FROM binder_items i JOIN binder_records br ON br.id=i.id WHERE i.holder_mortal_id=?
      UNION ALL SELECT br.id,br.name,br.record_type,'Countries' FROM binder_countries c JOIN binder_records br ON br.id=c.id WHERE c.continent_id=?
      UNION ALL SELECT br.id,br.name,br.record_type,'Locations' FROM binder_locations l JOIN binder_records br ON br.id=l.id WHERE l.country_id=? OR l.continent_id=?
      UNION ALL SELECT br.id,br.name,br.record_type,'Points of Interest' FROM binder_points_of_interest p JOIN binder_records br ON br.id=p.id WHERE p.location_id=? OR p.country_id=? OR p.parent_poi_id=?
      UNION ALL SELECT br.id,br.name,br.record_type,'Events' FROM binder_event_records er JOIN binder_records br ON br.id=er.event_id WHERE er.record_id=?
      UNION ALL SELECT br.id,br.name,br.record_type,'Mortals' FROM mortals m JOIN binder_records br ON br.id=m.id WHERE m.race_id=?
      UNION ALL SELECT br.id,br.name,br.record_type,'Members' FROM organization_memberships om JOIN binder_records br ON br.id=om.mortal_id WHERE om.organization_id=?
      UNION ALL SELECT br.id,br.name,br.record_type,'Position Holders' FROM mortals m JOIN binder_records br ON br.id=m.id WHERE m.position_id=?
      UNION ALL SELECT br.id,br.name,br.record_type,'Domains' FROM deity_domains dd JOIN binder_records br ON br.id=dd.domain_id WHERE dd.deity_id=?
      UNION ALL SELECT br.id,br.name,br.record_type,'Deities' FROM deity_domains dd JOIN binder_records br ON br.id=dd.deity_id WHERE dd.domain_id=?
      UNION ALL SELECT br.id,br.name,br.record_type,'Led Organizations' FROM binder_organizations o JOIN binder_records br ON br.id=o.id WHERE o.leader_mortal_id=?
      UNION ALL
        SELECT br.id,br.name,br.record_type,COALESCE(r.source_label,r.category,'Related')
        FROM binder_relationships r JOIN binder_records br ON br.id=r.target_record_id
        WHERE r.binder_id=? AND r.source_record_id=?
      UNION ALL
        SELECT br.id,br.name,br.record_type,COALESCE(r.target_label,r.category,'Related')
        FROM binder_relationships r JOIN binder_records br ON br.id=r.source_record_id
        WHERE r.binder_id=? AND r.target_record_id=?
    `).all(
      recordId, recordId, recordId, recordId, recordId,
      recordId, recordId,
      recordId, recordId, recordId,
      recordId, recordId, recordId, recordId, recordId, recordId, recordId,
      binderId, recordId, binderId, recordId,
    ) as RelatedRow[];

    const seen = new Set<string>();
    res.json(rows
      .filter((row) => {
        const key = `${row.relationship}:${row.id}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort((a, b) => a.relationship.localeCompare(b.relationship) || a.name.localeCompare(b.name))
      .map((row) => ({ ...row, route: routeFor(row.type, binderId, row.id) })));
  });

  // MARK: - GET /api/binders/:binderId/records/:recordId/backlinks
  app.get("/api/binders/:binderId/records/:recordId/backlinks", reader, (req, res) => {
    const binderId = requireParam(req, res, "binderId");
    const recordId = requireParam(req, res, "recordId");
    if (!binderId || !recordId) return;
    const target = ctx.db.prepare("SELECT id FROM binder_records WHERE binder_id=? AND id=?").get(binderId, recordId);
    if (!target) return res.status(404).json({ ok: false, message: "Binder record not found" });
    res.json(binderBacklinks(ctx.db, binderId, recordId, routeFor, req.user!));
  });

  // MARK: - PUT /api/binders/:binderId/mentions
  app.put("/api/binders/:binderId/mentions", owner, (req, res) => {
    const binderId = requireParam(req, res, "binderId"); if (!binderId) return;
    const body = parseBody(MentionSyncBody, req);
    requireBinderRecord(ctx.db, binderId, body.sourceRecordId);
    ctx.db.transaction(() => syncMentionField(ctx, binderId, body.sourceRecordId, body.sourceField, body.text))();
    res.json({ ok: true });
  });

  // MARK: - GET /api/binders/:binderId/items
  app.get("/api/binders/:binderId/items", reader, (req, res) => {
    const binderId = requireParam(req, res, "binderId"); if (!binderId) return;
    res.json(ctx.db.prepare(`${ITEM_SELECT} WHERE br.binder_id = ? ORDER BY br.name_key`).all(binderId));
  });

  // MARK: - POST /api/binders/:binderId/items
  app.post("/api/binders/:binderId/items", owner, compendiumAccess, (req, res) => {
    const binderId = requireParam(req, res, "binderId"); if (!binderId) return;
    const body = parseBody(ItemBody, req);
    requireBinderRecord(ctx.db, binderId, body.holderMortalId, ["mortal"]);
    requireBinderRecord(ctx.db, binderId, body.locationRecordId, ["continent", "country", "location", "poi"]);
    if (body.compendiumItemId && (!body.compendiumItemRuleset || !ctx.db.prepare("SELECT 1 FROM compendium_items WHERE id = ? AND ruleset = ?").get(body.compendiumItemId, body.compendiumItemRuleset))) {
      return res.status(400).json({ ok: false, message: "Compendium Item does not exist" });
    }
    const id = ctx.helpers.uid(); const t = ctx.helpers.now();
    ctx.db.transaction(() => {
      const link = saveCompendiumDraft(body, body.compendiumItemId ?? null, body.compendiumItemRuleset ?? null);
      ctx.db.prepare("INSERT INTO binder_records (id,binder_id,record_type,name,name_key,visibility,created_at,updated_at) VALUES (?,?,?,?,?,'dm',?,?)")
        .run(id, binderId, "item", body.name, ctx.helpers.normalizeKey(body.name), t, t);
      ctx.db.prepare("INSERT INTO binder_items (id,description,dm_notes,compendium_item_id,compendium_item_ruleset,holder_mortal_id,location_record_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)")
        .run(id, body.description ?? null, body.dmNotes ?? null, link.id, link.id ? link.ruleset : null, body.holderMortalId ?? null, body.locationRecordId ?? null, t, t);
      syncMentionField(ctx, binderId, id, "description", body.description);
      syncMentionField(ctx, binderId, id, "dm_notes", body.dmNotes);
    })();
    const savedItem = ctx.db.prepare(`${ITEM_SELECT} WHERE br.id = ?`).get(id) as { compendium_item_id: string };
    if (body.compendiumDraft) ctx.broadcast("compendium:changed", body.compendiumDraft.mode === "create"
      ? { itemCreated: savedItem.compendium_item_id } : { itemUpdated: savedItem.compendium_item_id });
    res.status(201).json(savedItem);
  });

  // MARK: - PATCH /api/binders/:binderId/items/:recordId
  app.patch("/api/binders/:binderId/items/:recordId", owner, compendiumAccess, (req, res) => {
    const binderId = requireParam(req, res, "binderId"); const id = requireParam(req, res, "recordId");
    if (!binderId || !id) return;
    const body = parseBody(ItemPatch, req);
    const old = ctx.db.prepare(`${ITEM_SELECT} WHERE br.id = ? AND br.binder_id = ?`).get(id, binderId) as Record<string, unknown> | undefined;
    if (!old) return res.status(404).json({ ok: false, message: "Item not found" });
    requireBinderRecord(ctx.db, binderId, body.holderMortalId, ["mortal"]);
    requireBinderRecord(ctx.db, binderId, body.locationRecordId, ["continent", "country", "location", "poi"]);
    const nextCompendiumItemId = body.compendiumItemId !== undefined ? body.compendiumItemId : old.compendium_item_id;
    const nextCompendiumItemRuleset = body.compendiumItemRuleset !== undefined ? body.compendiumItemRuleset : old.compendium_item_ruleset;
    if (nextCompendiumItemId && (!nextCompendiumItemRuleset || !ctx.db.prepare("SELECT 1 FROM compendium_items WHERE id = ? AND ruleset = ?").get(nextCompendiumItemId, nextCompendiumItemRuleset))) {
      return res.status(400).json({ ok: false, message: "Compendium Item does not exist" });
    }
    const t = ctx.helpers.now();
    ctx.db.transaction(() => {
      const link = saveCompendiumDraft(body, nextCompendiumItemId, nextCompendiumItemRuleset);
      const name = body.name ?? String(old.name);
      ctx.db.prepare("UPDATE binder_records SET name=?,name_key=?,updated_at=? WHERE id=?")
        .run(name, ctx.helpers.normalizeKey(name), t, id);
      ctx.db.prepare(`UPDATE binder_items SET description=?,dm_notes=?,compendium_item_id=?,compendium_item_ruleset=?,holder_mortal_id=?,location_record_id=?,updated_at=? WHERE id=?`)
        .run(body.description !== undefined ? body.description : old.description, body.dmNotes !== undefined ? body.dmNotes : old.dm_notes,
          link.id, link.id ? link.ruleset : null,
          body.holderMortalId !== undefined ? body.holderMortalId : old.holder_mortal_id,
          body.locationRecordId !== undefined ? body.locationRecordId : old.location_record_id, t, id);
      syncMentionField(ctx, binderId, id, "description", body.description !== undefined ? body.description : old.description as string | null);
      syncMentionField(ctx, binderId, id, "dm_notes", body.dmNotes !== undefined ? body.dmNotes : old.dm_notes as string | null);
    })();
    const savedItem = ctx.db.prepare(`${ITEM_SELECT} WHERE br.id = ?`).get(id) as { compendium_item_id: string };
    if (body.compendiumDraft) ctx.broadcast("compendium:changed", body.compendiumDraft.mode === "create"
      ? { itemCreated: savedItem.compendium_item_id } : { itemUpdated: savedItem.compendium_item_id });
    res.json(savedItem);
  });

  // MARK: - DELETE /api/binders/:binderId/items/:recordId
  app.delete("/api/binders/:binderId/items/:recordId", owner, (req, res) => {
    const binderId = requireParam(req, res, "binderId"); const id = requireParam(req, res, "recordId");
    if (!binderId || !id) return;
    const result = ctx.db.prepare("DELETE FROM binder_records WHERE id=? AND binder_id=? AND record_type='item'").run(id, binderId);
    if (!result.changes) return res.status(404).json({ ok: false, message: "Item not found" });
    res.json({ ok: true });
  });

  // MARK: - GET /api/binders/:binderId/events
  app.get("/api/binders/:binderId/events", reader, (req, res) => {
    const binderId = requireParam(req, res, "binderId"); if (!binderId) return;
    const rows = ctx.db.prepare(`
      SELECT br.id, br.name AS title, be.description, be.date_text AS dateText, be.date_sort AS dateSort,
             be.end_date_text AS endDateText, be.end_date_sort AS endDateSort, br.created_at AS createdAt, br.updated_at AS updatedAt
      FROM binder_events be JOIN binder_records br ON br.id=be.id
      WHERE br.binder_id=? ORDER BY COALESCE(be.date_sort, 9223372036854775807), br.name_key
    `).all(binderId) as Array<Record<string, unknown>>;
    res.json(rows.map((row) => toEventDto(ctx.db, row)));
  });

  // MARK: - POST /api/binders/:binderId/events
  app.post("/api/binders/:binderId/events", owner, (req, res) => {
    const binderId = requireParam(req, res, "binderId"); if (!binderId) return;
    const body = parseBody(EventBody, req); const id = ctx.helpers.uid(); const t = ctx.helpers.now();
    ctx.db.transaction(() => {
      ctx.db.prepare("INSERT INTO binder_records (id,binder_id,record_type,name,name_key,visibility,created_at,updated_at) VALUES (?,?,?,?,?,'dm',?,?)")
        .run(id, binderId, "event", body.title, ctx.helpers.normalizeKey(body.title), t, t);
      ctx.db.prepare("INSERT INTO binder_events (id,description,date_text,date_sort,end_date_text,end_date_sort,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)")
        .run(id, body.description ?? null, body.dateText ?? null, body.dateSort ?? null, body.endDateText ?? null, body.endDateSort ?? null, t, t);
      replaceEventAssociations(ctx, binderId, id, body.records, body.campaigns);
      replaceEventTags(ctx, binderId, id, body.tags);
      syncMentionField(ctx, binderId, id, "description", body.description);
    })();
    const row = ctx.db.prepare("SELECT br.id,br.name AS title,be.description,be.date_text AS dateText,be.date_sort AS dateSort,be.end_date_text AS endDateText,be.end_date_sort AS endDateSort FROM binder_events be JOIN binder_records br ON br.id=be.id WHERE br.id=?").get(id) as Record<string, unknown>;
    res.status(201).json(toEventDto(ctx.db, row));
  });

  // MARK: - PATCH /api/binders/:binderId/events/:recordId
  app.patch("/api/binders/:binderId/events/:recordId", owner, (req, res) => {
    const binderId = requireParam(req, res, "binderId"); const id = requireParam(req, res, "recordId"); if (!binderId || !id) return;
    const body = parseBody(EventPatch, req);
    const old = ctx.db.prepare("SELECT br.name,be.* FROM binder_events be JOIN binder_records br ON br.id=be.id WHERE br.id=? AND br.binder_id=?").get(id, binderId) as Record<string, unknown> | undefined;
    if (!old) return res.status(404).json({ ok: false, message: "Event not found" });
    const t = ctx.helpers.now();
    ctx.db.transaction(() => {
      const title = body.title ?? String(old.name);
      ctx.db.prepare("UPDATE binder_records SET name=?,name_key=?,updated_at=? WHERE id=?").run(title, ctx.helpers.normalizeKey(title), t, id);
      ctx.db.prepare("UPDATE binder_events SET description=?,date_text=?,date_sort=?,end_date_text=?,end_date_sort=?,updated_at=? WHERE id=?")
        .run(body.description !== undefined ? body.description : old.description, body.dateText !== undefined ? body.dateText : old.date_text,
          body.dateSort !== undefined ? body.dateSort : old.date_sort, body.endDateText !== undefined ? body.endDateText : old.end_date_text,
          body.endDateSort !== undefined ? body.endDateSort : old.end_date_sort, t, id);
      replaceEventAssociations(ctx, binderId, id, body.records, body.campaigns);
      replaceEventTags(ctx, binderId, id, body.tags);
      syncMentionField(ctx, binderId, id, "description", body.description !== undefined ? body.description : old.description as string | null);
    })();
    const row = ctx.db.prepare("SELECT br.id,br.name AS title,be.description,be.date_text AS dateText,be.date_sort AS dateSort,be.end_date_text AS endDateText,be.end_date_sort AS endDateSort FROM binder_events be JOIN binder_records br ON br.id=be.id WHERE br.id=?").get(id) as Record<string, unknown>;
    res.json(toEventDto(ctx.db, row));
  });

  // MARK: - DELETE /api/binders/:binderId/events/:recordId
  app.delete("/api/binders/:binderId/events/:recordId", owner, (req, res) => {
    const binderId = requireParam(req, res, "binderId"); const id = requireParam(req, res, "recordId"); if (!binderId || !id) return;
    const result = ctx.db.prepare("DELETE FROM binder_records WHERE id=? AND binder_id=? AND record_type='event'").run(id, binderId);
    if (!result.changes) return res.status(404).json({ ok: false, message: "Event not found" });
    res.json({ ok: true });
  });

  // MARK: - GET /api/binders/:binderId/relationships
  app.get("/api/binders/:binderId/relationships", reader, (req, res) => {
    const binderId = requireParam(req, res, "binderId"); if (!binderId) return;
    const recordId = typeof req.query.recordId === "string" ? req.query.recordId : null;
    res.json(ctx.db.prepare(`
      SELECT r.id,r.source_record_id AS sourceRecordId,s.name AS sourceName,s.record_type AS sourceType,
             r.target_record_id AS targetRecordId,t.name AS targetName,t.record_type AS targetType,
             r.category,r.source_label AS sourceLabel,r.target_label AS targetLabel,
             r.is_symmetric AS isSymmetric,r.start_date_text AS startDateText,r.start_date_sort AS startDateSort,
             r.end_date_text AS endDateText,r.end_date_sort AS endDateSort,r.notes
      FROM binder_relationships r
      JOIN binder_records s ON s.id=r.source_record_id JOIN binder_records t ON t.id=r.target_record_id
      WHERE r.binder_id=? AND (? IS NULL OR r.source_record_id=? OR r.target_record_id=?)
      ORDER BY r.updated_at DESC
    `).all(binderId, recordId, recordId, recordId));
  });

  // MARK: - POST /api/binders/:binderId/relationships
  app.post("/api/binders/:binderId/relationships", owner, (req, res) => {
    const binderId = requireParam(req, res, "binderId"); if (!binderId) return;
    const body = parseBody(RelationshipBody, req);
    requireBinderRecord(ctx.db, binderId, body.sourceRecordId);
    requireBinderRecord(ctx.db, binderId, body.targetRecordId);
    if (body.sourceRecordId === body.targetRecordId) return res.status(400).json({ ok: false, message: "A record cannot relate to itself" });
    let source = body.sourceRecordId; let target = body.targetRecordId;
    const symmetric = body.isSymmetric ?? ["family", "friend", "enemy", "rival", "ally", "spouse", "sibling"].includes(body.category);
    if (symmetric && source > target) [source, target] = [target, source];
    const id = ctx.helpers.uid(); const t = ctx.helpers.now();
    ctx.db.prepare(`INSERT INTO binder_relationships
      (id,binder_id,source_record_id,target_record_id,category,source_label,target_label,is_symmetric,start_date_text,start_date_sort,end_date_text,end_date_sort,notes,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id,binderId,source,target,body.category,body.sourceLabel ?? null,body.targetLabel ?? null,symmetric ? 1 : 0,
        body.startDateText ?? null,body.startDateSort ?? null,body.endDateText ?? null,body.endDateSort ?? null,body.notes ?? null,t,t);
    res.status(201).json({ id });
  });

  // MARK: - DELETE /api/binders/:binderId/relationships/:relationshipId
  app.delete("/api/binders/:binderId/relationships/:relationshipId", owner, (req, res) => {
    const binderId = requireParam(req, res, "binderId"); const id = requireParam(req, res, "relationshipId"); if (!binderId || !id) return;
    const result = ctx.db.prepare("DELETE FROM binder_relationships WHERE id=? AND binder_id=?").run(id,binderId);
    if (!result.changes) return res.status(404).json({ ok:false,message:"Relationship not found" });
    res.json({ ok:true });
  });
}
