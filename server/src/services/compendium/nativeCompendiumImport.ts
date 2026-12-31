import { monsterTypeKey } from "../../lib/monsterType.js";
import type Database from "better-sqlite3";
import { normalizeKey } from "../../lib/text.js";
import { crRatingToNumber } from "@beholden/shared/domain/monsters";
import { computeContentHashSync } from "@beholden/shared/domain/compendium/computeContentHashSync";
import { nativeEntryKey, type NativeCompendiumCategory } from "@beholden/shared/domain/compendium/nativeCompendiumKey";
import { record, type JsonRecord } from "../../lib/jsonRecord.js";
import { projectGrandSpell } from "./grandCompendium.js";
import { assertNativeCompendiumGuardrails } from "./nativeCompendiumGuardrails.js";
import { existingNativeContent, sameNativeEntry } from "./nativeCompendiumManifest.js";
import { parseNativeCompendiumBatch, parseNativeCompendiumDocument } from "./nativeCompendiumParsing.js";
import { retireReplacedEntries, withoutReplacedEntries } from "./replacedEntries.js";
import { steelDefenderEntry } from "./steelDefender.js";
import {
  bool, canonicalNameKey, idOrGenerated, integer, makeId, optionalNumber, optionalText,
  requiredText, stringList, type NativeCompendiumBatch, type NativeCompendiumDocument,
  type NativeCompendiumDocumentImportResult, type NativeCompendiumImportResult,
  BEHOLDEN_COMPENDIUM_FORMAT, BEHOLDEN_COMPENDIUM_SCHEMA,
} from "./nativeCompendiumShared.js";

type BlobCategory = Exclude<NativeCompendiumCategory, "decks" | "bastions">;
type ImportContext = { entry: JsonRecord; index: number; name: string; id: string; ruleset: string };
type BlobImportConfig = {
  sql: string;
  label: string;
  idPrefix: string;
  values: (context: ImportContext) => unknown[];
  beforeWrite?: (db: Database.Database, context: ImportContext) => void;
};

const ruleset = (entry: JsonRecord, label: string, index: number) => requiredText(entry.ruleset, `${label} ${index + 1} ruleset`);
const blobTail = (entry: JsonRecord) => [JSON.stringify(entry), computeContentHashSync(entry)];
const blobRow = (context: ImportContext, projections: unknown[] = []) => [
  context.id,
  context.ruleset,
  context.name,
  canonicalNameKey(context.entry, context.name),
  ...projections,
  ...blobTail(context.entry),
];

const BLOB_IMPORT_CONFIG: Record<BlobCategory, BlobImportConfig> = {
  monsters: {
    sql: "INSERT OR REPLACE INTO compendium_monsters (id, ruleset, name, name_key, cr, cr_numeric, type_key, type_full, size, environment, data_json, content_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    label: "Monster", idPrefix: "m_",
    values: (context) => {
      const { entry } = context;
      const classification = record(entry.classification);
      const challenge = record(entry.challenge);
      const cr = optionalText(challenge.rating);
      return blobRow(context, [cr, crRatingToNumber(cr), monsterTypeKey(classification.type) || null, optionalText(classification.description), optionalText(classification.size), stringList(classification.environment).join(", ") || null]);
    },
  },
  items: {
    sql: "INSERT OR REPLACE INTO compendium_items (id, ruleset, name, name_key, rarity, type, type_key, attunement, magic, data_json, content_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    label: "Item", idPrefix: "i_",
    values: (context) => blobRow(context, [optionalText(context.entry.rarity)?.toLowerCase() ?? null, optionalText(context.entry.type), normalizeKey(context.entry.type), context.entry.attunement === true || typeof context.entry.attunement === "string" ? 1 : 0, context.entry.magical === true ? 1 : 0]),
  },
  spells: {
    sql: "INSERT OR REPLACE INTO compendium_spells (id, ruleset, name, name_key, level, school, ritual, concentration, components, classes, data_json, content_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    label: "Spell", idPrefix: "s_",
    values: (context) => {
      const { entry } = context;
      const screen = projectGrandSpell(entry);
      return blobRow(context, [optionalNumber(entry.level), optionalText(entry.school), bool(entry.ritual) ? 1 : 0, bool(screen.concentration) ? 1 : 0, optionalText(screen.components), optionalText(screen.classes)]);
    },
  },
  classTalents: {
    sql: "INSERT OR REPLACE INTO compendium_class_talents (id, ruleset, name, name_key, kind, data_json, content_hash) VALUES (?, ?, ?, ?, ?, ?, ?)",
    label: "Class talent", idPrefix: "ct_",
    beforeWrite: (db, { id, ruleset: entryRuleset }) => {
      db.prepare("DELETE FROM compendium_spells WHERE id = ? AND ruleset = ?").run(id, entryRuleset);
    },
    values: (context) => blobRow(context, [requiredText(context.entry.kind, `Class talent ${context.index + 1} kind`)]),
  },
  classes: {
    sql: "INSERT OR REPLACE INTO compendium_classes (id, ruleset, name, name_key, hd, data_json, content_hash) VALUES (?, ?, ?, ?, ?, ?, ?)",
    label: "Class", idPrefix: "c_",
    values: (context) => blobRow(context, [optionalNumber(context.entry.hitDie)]),
  },
  species: {
    sql: "INSERT OR REPLACE INTO compendium_races (id, ruleset, name, name_key, size, speed, data_json, content_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    label: "Species", idPrefix: "r_",
    values: (context) => blobRow(context, [optionalText(context.entry.size), optionalNumber(context.entry.speed)]),
  },
  backgrounds: {
    sql: "INSERT OR REPLACE INTO compendium_backgrounds (id, ruleset, name, name_key, data_json, content_hash) VALUES (?, ?, ?, ?, ?, ?)",
    label: "Background", idPrefix: "bg_",
    values: (context) => blobRow(context),
  },
  feats: {
    sql: "INSERT OR REPLACE INTO compendium_feats (id, ruleset, name, name_key, data_json, content_hash) VALUES (?, ?, ?, ?, ?, ?)",
    label: "Feat", idPrefix: "f_",
    values: (context) => blobRow(context),
  },
};

function isUnchanged(existing: Map<string, string | null>, category: NativeCompendiumCategory, entry: JsonRecord, id: string): boolean {
  const key = nativeEntryKey(category, { id, ruleset: entry.ruleset ? String(entry.ruleset) : undefined });
  const stored = existing.get(key);
  return sameNativeEntry(stored, entry);
}

function importBlobCategory(db: Database.Database, batch: NativeCompendiumBatch, category: BlobCategory): number {
  const config = BLOB_IMPORT_CONFIG[category];
  const existing = existingNativeContent(db, category);
  const statement = db.prepare(config.sql);
  let skipped = 0;
  batch.entries.forEach((entry, index) => {
    const name = requiredText(entry.name, `${config.label} ${index + 1} name`);
    const id = idOrGenerated(entry, config.idPrefix, name);
    const context = { entry, index, name, id, ruleset: ruleset(entry, config.label, index) };
    if (isUnchanged(existing, category, entry, id)) { skipped++; return; }
    config.beforeWrite?.(db, context);
    statement.run(...config.values(context));
  });
  return skipped;
}

function importDecks(db: Database.Database, entries: JsonRecord[]): number {
  const statement = db.prepare("INSERT OR REPLACE INTO compendium_deck_cards (id, ruleset, deck_name, deck_key, card_name, card_key, card_text, sort_index) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
  const existing = existingNativeContent(db, "decks");
  let skipped = 0;
  entries.forEach((entry, index) => {
    const deckName = requiredText(entry.deckName ?? entry.deck_name, `Deck card ${index + 1} deckName`);
    const cardName = requiredText(entry.cardName ?? entry.card_name ?? entry.name, `Deck card ${index + 1} cardName`);
    const deckKey = optionalText(entry.deckKey ?? entry.deck_key) ?? makeId("", deckName).replace(/_/gu, "-");
    const cardKey = optionalText(entry.cardKey ?? entry.card_key) ?? makeId("", cardName).replace(/_/gu, "-");
    const id = optionalText(entry.id) ?? `deck:${deckKey}:${cardKey}`;
    const entryRuleset = ruleset(entry, "Deck card", index);
    if (sameNativeEntry(existing.get(nativeEntryKey("decks", { id, ruleset: entryRuleset })), entry)) { skipped++; return; }
    statement.run(id, entryRuleset, deckName, deckKey, cardName, cardKey, optionalText(entry.text ?? entry.cardText ?? entry.card_text), integer(entry.sort ?? entry.sortIndex ?? entry.sort_index, index));
  });
  return skipped;
}

function importBastions(db: Database.Database, entries: JsonRecord[]): number {
  const statements = {
    // Spaces keep the whole entry too, so build and upgrade costs survive without their own columns.
    space: db.prepare("INSERT OR REPLACE INTO compendium_bastion_spaces (id, ruleset, name, name_key, squares, label, sort_index, data_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"),
    order: db.prepare("INSERT OR REPLACE INTO compendium_bastion_orders (id, ruleset, order_name, order_key, sort_index, data_json) VALUES (?, ?, ?, ?, ?, ?)"),
    rules: db.prepare("INSERT OR REPLACE INTO compendium_bastion_rules (id, ruleset, name, data_json) VALUES (?, ?, ?, ?)"),
    facility: db.prepare("INSERT OR REPLACE INTO compendium_bastion_facilities (id, ruleset, name, name_key, facility_type, minimum_level, prerequisite, orders_json, space, hirelings, allow_multiple, description, data_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"),
  };
  const existing = existingNativeContent(db, "bastions");
  let skipped = 0;
  entries.forEach((entry, index) => {
    const kind = requiredText(entry.kind, `Bastion entry ${index + 1} kind`);
    const name = requiredText(entry.name, `Bastion entry ${index + 1} name`);
    const nameKey = canonicalNameKey(entry, name);
    const entryRuleset = ruleset(entry, "Bastion entry", index);
    const prefix = kind === "space" ? "bastion-space:" : kind === "rules" ? "bastion-rules:" : kind === "order" ? "bastion-order:" : "bastion-facility:";
    const id = idOrGenerated(entry, prefix, name);
    if (sameNativeEntry(existing.get(nativeEntryKey("bastions", { id, ruleset: entryRuleset })), entry)) { skipped++; return; }
    if (kind === "space") statements.space.run(id, entryRuleset, name, nameKey, optionalNumber(entry.squares), optionalText(entry.label), integer(entry.sort ?? entry.sortIndex, index), JSON.stringify(entry));
    else if (kind === "rules") statements.rules.run(id, entryRuleset, name, JSON.stringify(entry));
    else if (kind === "order") statements.order.run(id, entryRuleset, name, nameKey, integer(entry.sort ?? entry.sortIndex, index), JSON.stringify(entry));
    else if (kind === "facility") {
      const orders = Array.isArray(entry.orders) ? entry.orders.map(String).filter(Boolean) : [];
      statements.facility.run(id, entryRuleset, name, nameKey, optionalText(entry.facilityType ?? entry.type) ?? "special", integer(entry.minimumLevel, 0), optionalText(entry.prerequisite), JSON.stringify(orders), optionalText(entry.space), optionalNumber(entry.hirelings), bool(entry.allowMultiple) ? 1 : 0, optionalText(entry.description), JSON.stringify(entry));
    } else throw new Error(`Unknown bastion entry kind "${kind}" at entry ${index + 1}.`);
  });
  return skipped;
}

function countNativeCategory(db: Database.Database, category: NativeCompendiumCategory): number {
  if (category === "bastions") return ["compendium_bastion_rules", "compendium_bastion_spaces", "compendium_bastion_orders", "compendium_bastion_facilities"].reduce((sum, table) => sum + (db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n, 0);
  const table: Record<Exclude<NativeCompendiumCategory, "bastions">, string> = { monsters: "compendium_monsters", items: "compendium_items", spells: "compendium_spells", classTalents: "compendium_class_talents", classes: "compendium_classes", species: "compendium_races", backgrounds: "compendium_backgrounds", feats: "compendium_feats", decks: "compendium_deck_cards" };
  return (db.prepare(`SELECT count(*) AS n FROM ${table[category]}`).get() as { n: number }).n;
}

function importParsedNativeCompendiumBatch(db: Database.Database, received: NativeCompendiumBatch): NativeCompendiumImportResult {
  const batch = { ...received, entries: withoutReplacedEntries(db, received.category, received.entries) };
  let skipped = 0;
  db.transaction(() => {
    if (batch.category === "decks") skipped = importDecks(db, batch.entries);
    else if (batch.category === "bastions") skipped = importBastions(db, batch.entries);
    else skipped = importBlobCategory(db, batch, batch.category);
    if (batch.category === "classes" && batch.entries.some(entry => entry.id === "c_artificer")) ensureSteelDefenders(db);
    if (batch.category === "spells" || batch.category === "items") retireReplacedEntries(db);
  })();
  return { category: batch.category, imported: batch.entries.length - skipped, total: countNativeCategory(db, batch.category) };
}

export function ensureSteelDefenders(db: Database.Database): void {
  const findClass = db.prepare("SELECT data_json FROM compendium_classes WHERE id = 'c_artificer' AND ruleset = ?");
  const findDefender = db.prepare("SELECT 1 FROM compendium_monsters WHERE id = 'm_steel_defender' AND ruleset = ?");
  const entries = (["5e", "5.5e"] as const).flatMap(ruleset => {
    if (findDefender.get(ruleset)) return [];
    const row = findClass.get(ruleset) as { data_json: string } | undefined;
    const options = row ? record(record(record(JSON.parse(row.data_json)).subclasses).options) : {};
    return Object.hasOwn(options, "sc_artificer_battle_smith") ? [steelDefenderEntry(ruleset)] : [];
  });
  if (entries.length) importNativeCompendiumBatch(db, {
    format: BEHOLDEN_COMPENDIUM_FORMAT, schema: BEHOLDEN_COMPENDIUM_SCHEMA, category: "monsters", entries,
  });
}

// MARK: - Import Native Compendium Batch
export function importNativeCompendiumBatch(db: Database.Database, input: NativeCompendiumBatch | unknown): NativeCompendiumImportResult {
  return importParsedNativeCompendiumBatch(db, parseNativeCompendiumBatch(input));
}

// MARK: - Import Validated Native Compendium Batches
export function importValidatedNativeCompendiumBatches(db: Database.Database, batches: NativeCompendiumBatch[]): NativeCompendiumDocumentImportResult {
  const results = db.transaction(() => batches.map((batch) => importParsedNativeCompendiumBatch(db, batch)).map((result) => ({ ...result, total: countNativeCategory(db, result.category) })))();
  return { imported: results.reduce((sum, result) => sum + result.imported, 0), total: results.reduce((sum, result) => sum + result.total, 0), batches: results };
}

// MARK: - Import Native Compendium Document
export function importNativeCompendiumDocument(db: Database.Database, input: NativeCompendiumDocument | unknown): NativeCompendiumDocumentImportResult {
  const batches = parseNativeCompendiumDocument(input);
  assertNativeCompendiumGuardrails(db, batches);
  return importValidatedNativeCompendiumBatches(db, batches);
}
