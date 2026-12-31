import { z } from "zod";
import type { Express } from "express";
import type { ServerContext } from "../server/context.js";
import { currencyCodeForName } from "@beholden/shared/domain/items";
import type { StoredEncounterActor, StoredConditionInstance } from "../server/userData.js";
import { parseBody } from "../lib/validate.js";
import { requireParam } from "../lib/routeHelpers.js";
import { dmOrAdmin, memberOrAdmin } from "../middleware/campaignAuth.js";
import {
  rowToAdventure,
  rowToEncounter,
  rowToNote,
  storedNoteTitle,
  rowToTreasure,
  rowToEncounterActor,
  nextSortFor,
  ADVENTURE_COLS,
  ENCOUNTER_COLS,
  NOTE_COLS,
  TREASURE_COLS,
  ENCOUNTER_ACTOR_COLS,
} from "../lib/db.js";
import { ensureCombat, insertCombatant } from "../services/combat.js";
import { endConditionsFromEncounters } from "../services/combat.removal.js";
import {
  ConditionInstanceSchema,
  AttackOverrideSchema,
  OverridesSchema,
} from "../lib/schemas.js";
import { DEFAULT_OVERRIDES, DEFAULT_DEATH_SAVES } from "../lib/defaults.js";
import {
  exportNativeCompendiumBatch,
  importValidatedNativeCompendiumBatches,
  parseNativeCompendiumBatch,
  type NativeCompendiumBatch,
} from "../services/compendium/nativeCompendium.js";
import { assertNativeCompendiumGuardrails } from "../services/compendium/nativeCompendiumGuardrails.js";
import { onlyMissingAdventureEntries } from "../services/adventureMonsterImport.js";
import { collectGrandMonsterSpellIds } from "../services/compendium/grandCompendium.js";
import { adventureMonsterKey, planAdventureMonsterImports, type MonsterRuleset } from "../services/adventureMonsterImport.js";
import { parseMonsterStats } from "../services/combat.addMonster.js";

const AdventureCreateBody = z.object({
  name: z.string().trim().min(1).max(200).optional(),
});

const AdventureUpdateBody = z.object({
  name: z.string().trim().min(1).max(200).optional(),
});

// ── Import schemas ──────────────────────────────────────────────────────────

const CombatantImport = z.object({
  ref: z.string().trim().min(1).max(160).optional(),
  baseType: z.enum(["player", "monster", "inpc", "world"]).default("monster"),
  baseId: z.string().max(200).default(""),
  baseRuleset: z.enum(["5e", "5.5e"]).optional(),
  name: z.string().max(200),
  label: z.string().max(200),
  initiative: z.number().nullable().default(null),
  friendly: z.boolean().default(false),
  color: z.string().max(32).default("#888888"),
  hpMax: z.number().nullable().default(null),
  hpCurrent: z.number().nullable().default(null),
  hpDetails: z.string().nullable().default(null),
  ac: z.number().nullable().default(null),
  acDetails: z.string().nullable().default(null),
  attackOverrides: AttackOverrideSchema.default(null),
  description: z.string().max(200_000).optional(),
  conditions: z.array(ConditionInstanceSchema).max(100).default([]),
  overrides: OverridesSchema.default({
    tempHp: DEFAULT_OVERRIDES.tempHp,
    acBonus: DEFAULT_OVERRIDES.acBonus,
    hpMaxBonus: DEFAULT_OVERRIDES.hpMaxBonus,
    inspiration: DEFAULT_OVERRIDES.inspiration ?? false,
  }),
  sort: z.number().optional(),
}).superRefine((combatant, ctx) => {
  if (combatant.baseType === "world") return;
  if (combatant.baseType !== "monster" && !combatant.baseId.trim()) {
    ctx.addIssue({ code: "custom", path: ["baseId"], message: `${combatant.baseType} combatants require a destination-campaign baseId.` });
  }
  if (combatant.baseType === "monster") {
    const trackerOnly = !combatant.baseId.trim();
    if (trackerOnly && (combatant.hpMax === null || combatant.hpMax < 1)) {
      ctx.addIssue({ code: "custom", path: ["hpMax"], message: "Monster combatants require a positive hpMax." });
    }
    if (trackerOnly && (combatant.hpCurrent === null || combatant.hpCurrent < 0)) {
      ctx.addIssue({ code: "custom", path: ["hpCurrent"], message: "Monster combatants require a nonnegative hpCurrent." });
    }
    if (combatant.hpMax !== null && combatant.hpCurrent !== null && combatant.hpCurrent > combatant.hpMax) {
      ctx.addIssue({ code: "custom", path: ["hpCurrent"], message: "Monster hpCurrent cannot exceed hpMax." });
    }
    if (trackerOnly && (combatant.ac === null || combatant.ac < 1)) {
      ctx.addIssue({ code: "custom", path: ["ac"], message: "Monster combatants require a positive AC." });
    }
  }
});

const EncounterImport = z.object({
  name: z.string().trim().min(1).max(200),
  status: z.string().max(64).default("Open"),
  sort: z.number().optional(),
  combatants: z.array(CombatantImport).max(2_000).default([]),
});

const NoteImport = z.object({
  title: z.string().max(500),
  text: z.string().max(200_000),
  sort: z.number().optional(),
});

const isCurrencyType = (value: string | null | undefined) => value?.trim().toLowerCase() === "currency";

/** Coins are recognised by name when awarded, so any other "currency" would never reach a purse. */
const notACoinMessage = (name: string) =>
  `Treasure “${name}” is marked as Currency but is not a coin. Use one entry per denomination, named exactly `
  + `“Platinum Piece (PP)”, “Gold Piece (GP)”, “Electrum Piece (EP)”, “Silver Piece (SP)” or “Copper Piece (CP)”, `
  + "with the number of coins in qty. Gems, art and other valuables use type “Other”.";

const TreasureImport = z.object({
  source: z.enum(["compendium", "custom"]).default("custom"),
  itemId: z.string().max(200).nullable().default(null),
  name: z.string().max(500).default("New Item"),
  rarity: z.string().max(100).nullable().default(null),
  type: z.string().max(200).nullable().default(null),
  type_key: z.string().max(200).nullable().default(null),
  attunement: z.boolean().default(false),
  magic: z.boolean().default(false),
  text: z.string().max(200_000).default(""),
  qty: z.number().int().min(1).default(1),
  sort: z.number().optional(),
  /** Position of the owning encounter in `encounters`; null for loot of the adventure itself. */
  encounterIndex: z.number().int().min(0).nullable().default(null),
});

export const AdventureImportBody = z.object({
  format: z.literal("beholden.adventure").optional(),
  version: z.union([z.literal(1), z.literal(2)]),
  compendium: z.array(z.unknown()).max(20).default([]),
  adventure: z.object({
    name: z.string().trim().min(1).max(200),
    status: z.string().max(64).default("active"),
    notes: z.array(NoteImport).max(10_000).default([]),
    encounters: z.array(EncounterImport).max(10_000).default([]),
    treasure: z.array(TreasureImport).max(10_000).default([]),
  }).superRefine((adventure, ctx) => {
    adventure.encounters.forEach((encounter, index) => {
      const seen = new Set<string>();
      encounter.combatants.forEach(({ ref }, actorIndex) => {
        if (!ref) return;
        if (seen.has(ref)) ctx.addIssue({ code: "custom", path: ["encounters", index, "combatants", actorIndex, "ref"], message: "Combatant references must be unique within each encounter." });
        seen.add(ref);
      });
    });
    adventure.treasure.forEach((entry, index) => {
      // Custom treasure only: compendium catalogs also file gems and art objects under Currency.
      if (entry.source === "custom" && (isCurrencyType(entry.type) || isCurrencyType(entry.type_key)) && !currencyCodeForName(entry.name)) {
        ctx.addIssue({ code: "custom", path: ["treasure", index, "name"], message: notACoinMessage(entry.name) });
      }
      if (entry.encounterIndex !== null && entry.encounterIndex >= adventure.encounters.length) {
        ctx.addIssue({ code: "custom", path: ["treasure", index, "encounterIndex"], message: `Treasure “${entry.name}” belongs to an encounter that is not in the file.` });
      }
    });
  }),
});

// ───────────────────────────────────────────────────────────────────────────

export function registerAdventureRoutes(app: Express, ctx: ServerContext) {
  const { db } = ctx;
  const { uid, now } = ctx.helpers;
  const emitAdventureChange = (args: {
    campaignId: string;
    action: "upsert" | "delete" | "refresh";
    adventureId?: string;
  }) => {
    ctx.broadcast("adventures:delta", {
      campaignId: args.campaignId,
      action: args.action,
      ...(args.adventureId ? { adventureId: args.adventureId } : {}),
    });
  };

  // MARK: - GET /api/campaigns/:campaignId/adventures
  app.get("/api/campaigns/:campaignId/adventures", memberOrAdmin(db), (req, res) => {
    const campaignId = requireParam(req, res, "campaignId");
    if (!campaignId) return;
    const rows = db
      .prepare(
        `SELECT ${ADVENTURE_COLS} FROM adventures WHERE campaign_id = ? ORDER BY COALESCE(sort, 9999) ASC, updated_at DESC`
      )
      .all(campaignId) as Record<string, unknown>[];
    res.json(rows.map(rowToAdventure));
  });

  // MARK: - GET /api/adventures/:adventureId
  app.get("/api/adventures/:adventureId", memberOrAdmin(db), (req, res) => {
    const adventureId = requireParam(req, res, "adventureId");
    if (!adventureId) return;
    const row = db
      .prepare(`SELECT ${ADVENTURE_COLS} FROM adventures WHERE id = ?`)
      .get(adventureId) as Record<string, unknown> | undefined;
    if (!row) return res.status(404).json({ ok: false, message: "Adventure not found" });
    res.json(rowToAdventure(row));
  });

  // MARK: - POST /api/campaigns/:campaignId/adventures
  app.post("/api/campaigns/:campaignId/adventures", dmOrAdmin(db), (req, res) => {
    const campaignId = requireParam(req, res, "campaignId");
    if (!campaignId) return;
    const body = parseBody(AdventureCreateBody, req);
    const name = body.name || "New Adventure";
    const id = uid();
    const t = now();
    const sort = nextSortFor(db, "adventures", "campaign_id", campaignId);
    db.prepare(
      "INSERT INTO adventures (id, campaign_id, name, status, sort, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).run(id, campaignId, name, "active", sort, t, t);
    emitAdventureChange({ campaignId, action: "upsert", adventureId: id });
    const row = db
      .prepare(`SELECT ${ADVENTURE_COLS} FROM adventures WHERE id = ?`)
      .get(id) as Record<string, unknown>;
    res.json(rowToAdventure(row));
  });

  // ── Export adventure ──────────────────────────────────────────────────────

  // MARK: - GET /api/adventures/:adventureId/export
  app.get("/api/adventures/:adventureId/export", dmOrAdmin(db), (req, res) => {
    const adventureId = requireParam(req, res, "adventureId");
    if (!adventureId) return;
    const advRow = db
      .prepare(`SELECT ${ADVENTURE_COLS} FROM adventures WHERE id = ?`)
      .get(adventureId) as Record<string, unknown> | undefined;
    if (!advRow)
      return res.status(404).json({ ok: false, message: "Adventure not found" });
    const adv = rowToAdventure(advRow);
    const exportCampaign = db.prepare("SELECT ruleset FROM campaigns WHERE id = ?")
      .get(adv.campaignId) as { ruleset: MonsterRuleset };

    const noteRows = db
      .prepare(
        `SELECT ${NOTE_COLS} FROM notes WHERE adventure_id = ? ORDER BY COALESCE(sort, 9999) ASC, updated_at DESC`
      )
      .all(adventureId) as Record<string, unknown>[];
    const notes = noteRows.map((n) => {
      const note = rowToNote(n);
      return {
        // The stored title, not the one worked out from the text - exporting the derived one would
        // give the note a permanent title the moment it was imported somewhere else.
        title: storedNoteTitle(note),
        text: note.text,
        sort: note.sort,
      };
    });

    const encRows = db
      .prepare(
        `SELECT ${ENCOUNTER_COLS} FROM encounters WHERE adventure_id = ? ORDER BY COALESCE(sort, 9999) ASC, updated_at DESC`
      )
      .all(adventureId) as Record<string, unknown>[];
    // Ids are not exported, so loot names its encounter by its position in the exported list.
    const encounterIndexById = new Map(encRows.map((row, index) => [String(row.id), index]));

    const treasureRows = db
      .prepare(
        `SELECT ${TREASURE_COLS} FROM treasure WHERE adventure_id = ? ORDER BY COALESCE(sort, 9999) ASC, updated_at DESC`
      )
      .all(adventureId) as Record<string, unknown>[];
    const treasure = treasureRows.map((entryRow) => {
      const entry = rowToTreasure(entryRow);
      // Earlier imports accepted any custom treasure as Currency. The import now refuses that, so
      // relabel those entries here to keep every exported adventure importable.
      const mislabelled = entry.source === "custom"
        && (isCurrencyType(entry.type) || isCurrencyType(entry.type_key))
        && !currencyCodeForName(entry.name);
      return {
        source: entry.source,
        itemId: entry.itemId,
        name: entry.name,
        rarity: entry.rarity,
        type: mislabelled ? "Other" : entry.type,
        type_key: mislabelled ? "other" : entry.type_key,
        attunement: entry.attunement,
        magic: entry.magic,
        text: entry.text,
        qty: entry.qty,
        sort: entry.sort,
        encounterIndex: entry.encounterId ? encounterIndexById.get(entry.encounterId) ?? null : null,
      };
    });

    // Fetch all combatants for all encounters in one query, group by encounter.
    const allCombatantRows = db
      .prepare(
        `SELECT ${ENCOUNTER_ACTOR_COLS}
         FROM combatants
         WHERE encounter_id IN (SELECT id FROM encounters WHERE adventure_id = ?)
         ORDER BY encounter_id, COALESCE(sort, 9999), created_at`
      )
      .all(adventureId) as Record<string, unknown>[];
    const combatantsByEnc = new Map<string, Record<string, unknown>[]>();
    for (const row of allCombatantRows) {
      const encId = row.encounter_id as string;
      if (!combatantsByEnc.has(encId)) combatantsByEnc.set(encId, []);
      combatantsByEnc.get(encId)!.push(row);
    }

    const referencedMonsterIds = new Set<string>();
    const referencedMonsterKeys = new Set<string>();
    const encounters = encRows.map((encRow) => {
      const enc = rowToEncounter(encRow);
      const combatants = (combatantsByEnc.get(enc.id) ?? []).map((c) => {
        const combatant = rowToEncounterActor(c);
        if (combatant.baseType === "monster" && combatant.baseId) {
          referencedMonsterIds.add(combatant.baseId);
          referencedMonsterKeys.add(adventureMonsterKey(
            combatant.baseId,
            combatant.baseRuleset === "5e" || combatant.baseRuleset === "5.5e"
              ? combatant.baseRuleset
              : exportCampaign.ruleset,
          ));
        }
        return {
          ref: combatant.id,
          baseType: combatant.baseType,
          baseId: combatant.baseId,
          ...(combatant.baseRuleset ? { baseRuleset: combatant.baseRuleset } : {}),
          name: combatant.name,
          label: combatant.label,
          initiative: combatant.initiative,
          friendly: combatant.friendly,
          color: combatant.color,
          hpMax: combatant.hpMax,
          hpCurrent: combatant.hpCurrent,
          hpDetails: combatant.hpDetails,
          ac: combatant.ac,
          acDetails: combatant.acDetails,
          attackOverrides: combatant.attackOverrides ?? null,
          description: combatant.description,
          conditions: combatant.conditions ?? [],
          overrides: combatant.overrides ?? DEFAULT_OVERRIDES,
          sort: combatant.sort,
        };
      });
      return { name: enc.name, status: enc.status, sort: enc.sort, combatants };
    });

    const exportedMonsterBatch = exportNativeCompendiumBatch(db, "monsters", referencedMonsterIds);
    const monsterBatch: NativeCompendiumBatch = {
      ...exportedMonsterBatch,
      entries: exportedMonsterBatch.entries.filter((entry) =>
        referencedMonsterKeys.has(adventureMonsterKey(
          String(entry.id ?? ""),
          entry.ruleset === "5e" ? "5e" : "5.5e",
        )),
      ),
    };
    const referencedSpellIds = collectGrandMonsterSpellIds(monsterBatch.entries);
    const referencedItemIds = new Set(
      treasure
        .filter((entry) => entry.source === "compendium" && entry.itemId)
        .map((entry) => String(entry.itemId)),
    );
    const compendium: NativeCompendiumBatch[] = [];
    if (monsterBatch.entries.length > 0) compendium.push(monsterBatch);
    if (referencedSpellIds.size > 0) {
      const spellBatch = exportNativeCompendiumBatch(db, "spells", referencedSpellIds);
      if (spellBatch.entries.length > 0) compendium.push(spellBatch);
    }
    if (referencedItemIds.size > 0) {
      const itemBatch = exportNativeCompendiumBatch(db, "items", referencedItemIds);
      if (itemBatch.entries.length > 0) compendium.push(itemBatch);
    }

    res.json({
      format: "beholden.adventure",
      version: 2,
      schema: "grand",
      compendium,
      adventure: { name: adv.name, status: adv.status, notes, encounters, treasure },
    });
  });

  // ── Import adventure ──────────────────────────────────────────────────────

  // MARK: - POST /api/campaigns/:campaignId/adventures/import
  app.post("/api/campaigns/:campaignId/adventures/import", dmOrAdmin(db), (req, res) => {
    const campaignId = requireParam(req, res, "campaignId");
    if (!campaignId) return;

    const parsed = AdventureImportBody.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ ok: false, message: parsed.error.issues[0]?.message ?? "Invalid adventure file." });
    }

    const { adventure: imp } = parsed.data;
    const t = now();

    // Name collision check
    const existingNames = (
      db
        .prepare("SELECT name FROM adventures WHERE campaign_id = ?")
        .all(campaignId) as { name: string }[]
    ).map((r) => r.name);
    const existingNameKeys = new Set(existingNames.map((name) => name.trim().toLocaleLowerCase()));
    let adventureName = imp.name;
    if (existingNameKeys.has(adventureName.toLocaleLowerCase())) {
      let suffix = 1;
      do {
        adventureName = suffix === 1 ? `${imp.name} (Imported)` : `${imp.name} (Imported ${suffix})`;
        suffix += 1;
      } while (existingNameKeys.has(adventureName.toLocaleLowerCase()));
    }

    const advId = uid();
    const sort = nextSortFor(db, "adventures", "campaign_id", campaignId);
    const campaign = db.prepare("SELECT ruleset FROM campaigns WHERE id = ?").get(campaignId) as { ruleset: MonsterRuleset } | undefined;
    if (!campaign) return res.status(404).json({ ok: false, message: "Campaign not found." });
    const campaignRuleset: MonsterRuleset = campaign.ruleset === "5e" ? "5e" : "5.5e";
    const existingMonsters = db.prepare("SELECT id, ruleset, name_key FROM compendium_monsters").all() as Array<{ id: string; ruleset: MonsterRuleset; name_key: string }>;
    const importPlan = planAdventureMonsterImports(parsed.data.compendium, existingMonsters);
    let newEntries: NativeCompendiumBatch[];
    try {
      const batches = importPlan.compendium.map((batch) => parseNativeCompendiumBatch(batch));
      newEntries = req.user?.isAdmin ? batches : onlyMissingAdventureEntries(db, batches);
      if (newEntries.length) assertNativeCompendiumGuardrails(db, newEntries);
    } catch (error) {
      return res.status(400).json({ ok: false, message: error instanceof Error ? error.message : "Adventure import failed." });
    }
    const importedMonsters = parsed.data.compendium.flatMap((batch) => {
      if (!batch || typeof batch !== "object" || Array.isArray(batch)) return [];
      const row = batch as { category?: unknown; entries?: unknown };
      if (row.category !== "monsters" || !Array.isArray(row.entries)) return [];
      return row.entries.flatMap((entry) => entry && typeof entry === "object" && !Array.isArray(entry) && typeof (entry as { id?: unknown }).id === "string"
        ? [{ id: (entry as { id: string }).id, ruleset: ((entry as { ruleset?: unknown }).ruleset === "5e" ? "5e" : "5.5e") as MonsterRuleset }]
        : []);
    });
    const allMonsters = [...existingMonsters, ...importedMonsters];
    const availableMonsterKeys = new Set(allMonsters.map((monster) => adventureMonsterKey(monster.id, monster.ruleset)));
    const rulesetsByMonsterId = new Map<string, Set<MonsterRuleset>>();
    for (const monster of allMonsters) {
      const set = rulesetsByMonsterId.get(monster.id) ?? new Set<MonsterRuleset>();
      set.add(monster.ruleset);
      rulesetsByMonsterId.set(monster.id, set);
    }
    const resolveRuleset = (combatant: z.infer<typeof CombatantImport>): MonsterRuleset => {
      if (combatant.baseRuleset) return combatant.baseRuleset;
      const candidates = rulesetsByMonsterId.get(combatant.baseId);
      if (candidates?.has(campaignRuleset)) return campaignRuleset;
      if (candidates?.size === 1) return [...candidates][0]!;
      return campaignRuleset;
    };
    const importedItemIds = new Set(parsed.data.compendium.flatMap((batch) => {
      if (!batch || typeof batch !== "object" || Array.isArray(batch)) return [];
      const row = batch as { category?: unknown; entries?: unknown };
      if (row.category !== "items" || !Array.isArray(row.entries)) return [];
      return row.entries.flatMap((entry) => entry && typeof entry === "object" && !Array.isArray(entry)
        && typeof (entry as { id?: unknown }).id === "string"
        ? [(entry as { id: string }).id]
        : []);
    }));
    const existingItem = db.prepare("SELECT 1 FROM compendium_items WHERE id = ? LIMIT 1");
    for (const entry of imp.treasure) {
      if (entry.source !== "compendium") continue;
      if (!entry.itemId || (!importedItemIds.has(entry.itemId) && !existingItem.get(entry.itemId))) {
        return res.status(400).json({ ok: false, message: `Compendium treasure \u201c${entry.name}\u201d references an unknown item.` });
      }
    }
    const playerInCampaign = db.prepare("SELECT 1 FROM players WHERE id = ? AND campaign_id = ?");
    const inpcInCampaign = db.prepare("SELECT 1 FROM inpcs WHERE id = ? AND campaign_id = ?");
    // Players and important NPCs belong to the campaign the file came from. Any that this campaign
    // does not have are left off the roster and reported, rather than blocking the adventure.
    const skippedCombatants = new Set<string>();
    for (const encounter of imp.encounters) {
      encounter.combatants = encounter.combatants.filter((combatant) => {
        const missing = (combatant.baseType === "player" && !playerInCampaign.get(combatant.baseId, campaignId))
          || (combatant.baseType === "inpc" && !inpcInCampaign.get(combatant.baseId, campaignId));
        if (missing) skippedCombatants.add(combatant.label || combatant.name);
        return !missing;
      });
      for (const combatant of encounter.combatants) {
        if (combatant.baseType !== "monster" || !combatant.baseId) continue;
        const resolvedRuleset = resolveRuleset(combatant);
        const resolvedId = importPlan.monsterIdMap.get(adventureMonsterKey(combatant.baseId, resolvedRuleset)) ?? combatant.baseId;
        if (!availableMonsterKeys.has(adventureMonsterKey(resolvedId, resolvedRuleset))) {
          return res.status(400).json({ ok: false, message: `Monster combatant “${combatant.label}” references unknown Compendium ID “${combatant.baseId}”.` });
        }
      }
    }

    try {
      db.transaction(() => {
      importValidatedNativeCompendiumBatches(db, newEntries);

      db.prepare(
        "INSERT INTO adventures (id, campaign_id, name, status, sort, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
      ).run(advId, campaignId, adventureName, imp.status, sort, t, t);

      for (const [i, n] of imp.notes.entries()) {
        db.prepare(
          "INSERT INTO notes (id, campaign_id, adventure_id, title, text, sort, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
        ).run(uid(), campaignId, advId, n.title, n.text, n.sort ?? i + 1, t, t);
      }

      const encounterIds: string[] = [];
      for (const [i, enc] of imp.encounters.entries()) {
        const encId = uid();
        encounterIds.push(encId);
        db.prepare(
          "INSERT INTO encounters (id, campaign_id, adventure_id, name, status, sort, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
        ).run(encId, campaignId, advId, enc.name, enc.status, enc.sort ?? i + 1, t, t);

        ensureCombat(db, encId);

        const combatantIds = enc.combatants.map(() => uid());
        const idsByRef = new Map(enc.combatants.flatMap((actor, index) => actor.ref ? [[actor.ref, combatantIds[index]!]] as const : []));
        for (const [ci, c] of enc.combatants.entries()) {
          const resolvedRuleset = c.baseType === "monster" ? resolveRuleset(c) : undefined;
          const resolvedBaseId = c.baseType === "world"
            ? c.baseId || uid()
            : c.baseType === "monster"
              ? importPlan.monsterIdMap.get(adventureMonsterKey(c.baseId, resolvedRuleset!)) ?? c.baseId
              : c.baseId;
          let hpMax = c.hpMax;
          let hpCurrent = c.hpCurrent;
          let hpDetails = c.hpDetails;
          let ac = c.ac;
          let acDetails = c.acDetails;
          if (c.baseType === "monster" && resolvedBaseId) {
            const monsterRow = db.prepare("SELECT data_json FROM compendium_monsters WHERE id = ? AND ruleset = ?")
              .get(resolvedBaseId, resolvedRuleset) as { data_json: string } | undefined;
            if (!monsterRow) throw new Error(`Linked monster “${resolvedBaseId}” (${resolvedRuleset}) was not found after import.`);
            const defaults = parseMonsterStats(JSON.parse(monsterRow.data_json));
            hpMax ??= defaults.defaultHp;
            hpCurrent ??= hpMax;
            hpDetails ??= defaults.defaultHpDetails;
            ac ??= defaults.defaultAc;
            acDetails ??= defaults.defaultAcDetails;
            if (hpMax === null || hpMax < 1 || ac === null || ac < 1) {
              throw new Error(`Linked monster “${resolvedBaseId}” (${resolvedRuleset}) has no usable HP or AC in the Compendium.`);
            }
          }
          const combatant: StoredEncounterActor = {
            id: combatantIds[ci]!,
            encounterId: encId,
            baseType: c.baseType,
            ...(resolvedRuleset ? { baseRuleset: resolvedRuleset } : {}),
            baseId: resolvedBaseId,
            name: c.name,
            label: c.label,
            initiative: c.initiative,
            friendly: c.friendly,
            color: c.color,
            hpMax,
            hpCurrent,
            hpDetails,
            ac,
            acDetails,
            attackOverrides: c.attackOverrides ?? null,
            ...(c.description !== undefined ? { description: c.description } : {}),
            conditions: c.conditions.flatMap((condition) => {
              if (!condition.casterId) return [condition];
              const casterId = idsByRef.get(condition.casterId);
              return casterId ? [{ ...condition, casterId }] : [];
            }) as StoredConditionInstance[],
            overrides: c.overrides,
            sort: c.sort ?? ci + 1,
            deathSaves: { ...DEFAULT_DEATH_SAVES },
            usedReaction: false,
            usedLegendaryActions: 0,
            usedSpellSlots: {},
            createdAt: t,
            updatedAt: t,
          };
          insertCombatant(db, combatant);
        }
      }

      for (const [i, entry] of imp.treasure.entries()) {
        db.prepare(
          "INSERT INTO treasure (id, campaign_id, adventure_id, encounter_id, source, item_id, name, rarity, type, type_key, attunement, magic, text, qty, sort, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        ).run(
          uid(),
          campaignId,
          advId,
          entry.encounterIndex === null ? null : encounterIds[entry.encounterIndex],
          entry.source,
          entry.itemId,
          entry.name,
          entry.rarity,
          entry.type,
          entry.type_key,
          entry.attunement ? 1 : 0,
          entry.magic ? 1 : 0,
          entry.text,
          entry.qty,
          entry.sort ?? i + 1,
          t,
          t
        );
      }
      })();
    } catch (error) {
      return res.status(400).json({ ok: false, message: error instanceof Error ? error.message : "Adventure import failed." });
    }

    if (newEntries.length > 0) {
      ctx.broadcast("compendium:changed", {
        imported: newEntries.reduce((total, batch) => total + batch.entries.length, 0),
        total: newEntries.length,
      });
    }
    emitAdventureChange({ campaignId, action: "upsert", adventureId: advId });
    const advRow = db
      .prepare(`SELECT ${ADVENTURE_COLS} FROM adventures WHERE id = ?`)
      .get(advId) as Record<string, unknown>;
    res.json({ ...rowToAdventure(advRow), skippedCombatants: [...skippedCombatants] });
  });

  // ── CRUD ──────────────────────────────────────────────────────────────────

  // MARK: - PUT /api/adventures/:adventureId
  app.put("/api/adventures/:adventureId", dmOrAdmin(db), (req, res) => {
    const adventureId = requireParam(req, res, "adventureId");
    if (!adventureId) return;
    const advRow = db
      .prepare(`SELECT ${ADVENTURE_COLS} FROM adventures WHERE id = ?`)
      .get(adventureId) as Record<string, unknown> | undefined;
    if (!advRow)
      return res.status(404).json({ ok: false, message: "Adventure not found" });
    const a = rowToAdventure(advRow);
    const body = parseBody(AdventureUpdateBody, req);
    const name = body.name || a.name;
    const t = now();
    db.prepare("UPDATE adventures SET name = ?, updated_at = ? WHERE id = ?").run(
      name,
      t,
      adventureId
    );
    emitAdventureChange({ campaignId: a.campaignId, action: "upsert", adventureId });
    res.json({ ...a, name, updatedAt: t });
  });

  // MARK: - DELETE /api/adventures/:adventureId
  app.delete("/api/adventures/:adventureId", dmOrAdmin(db), (req, res) => {
    const adventureId = requireParam(req, res, "adventureId");
    if (!adventureId) return;
    const advRow = db
      .prepare("SELECT campaign_id FROM adventures WHERE id = ?")
      .get(adventureId) as { campaign_id: string } | undefined;
    if (!advRow)
      return res.status(404).json({ ok: false, message: "Adventure not found" });
    // FK CASCADE handles encounters, combatants, notes, and treasure.
    const announceEndedConditions = db.transaction(() => {
      const encounterIds = db.prepare("SELECT id FROM encounters WHERE adventure_id = ?").pluck().all(adventureId) as string[];
      const announce = endConditionsFromEncounters(db, ctx.broadcast, encounterIds, now());
      db.prepare("DELETE FROM adventures WHERE id = ?").run(adventureId);
      return announce;
    })();
    announceEndedConditions();
    emitAdventureChange({
      campaignId: advRow.campaign_id,
      action: "delete",
      adventureId,
    });
    res.json({ ok: true });
  });
}
