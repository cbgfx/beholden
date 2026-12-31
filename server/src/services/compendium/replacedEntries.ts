import type Database from "better-sqlite3";
import { computeContentHashSync } from "@beholden/shared/domain/compendium/computeContentHashSync";
import { record, type JsonRecord } from "../../lib/jsonRecord.js";
import type { NativeCompendiumCategory } from "@beholden/shared/domain/compendium/nativeCompendiumKey";

/**
 * Entries that exist twice under different names. The free rules Beholden ships with had to leave
 * out names Wizards of the Coast owns ("Acid Arrow"); the 2024 books use them ("Melf's Acid Arrow").
 * Once the book's entry is imported it takes the place of the free one, everywhere that one is used.
 *
 * Checked by hand against both texts. Only add a pair that is truly the same spell or item: the
 * Sphere of Annihilation, for one, is in both under its own name and needs nothing here.
 */
const REPLACED = {
  spells: {
    s_acid_arrow: "s_melfs_acid_arrow",
    s_arcane_hand: "s_bigbys_hand",
    s_arcane_sword: "s_mordenkainens_sword",
    s_arcanist_s_magic_aura: "s_nystuls_magic_aura",
    s_black_tentacles: "s_evards_black_tentacles",
    s_faithful_hound: "s_mordenkainens_faithful_hound",
    s_floating_disk: "s_tensers_floating_disk",
    s_freezing_sphere: "s_otilukes_freezing_sphere",
    s_hideous_laughter: "s_tashas_hideous_laughter",
    s_instant_summons: "s_drawmijs_instant_summons",
    s_irresistible_dance: "s_ottos_irresistible_dance",
    s_magnificent_mansion: "s_mordenkainens_magnificent_mansion",
    s_private_sanctum: "s_mordenkainens_private_sanctum",
    s_secret_chest: "s_leomunds_secret_chest",
    s_telepathic_bond: "s_rarys_telepathic_bond",
    s_tiny_hut: "s_leomunds_tiny_hut",
  },
  items: {
    i_apparatus_of_the_crab: "i_apparatus_of_kwalish",
    i_crawler_mucus: "i_carrion_crawler_mucus",
    i_efficient_quiver: "i_quiver_of_ehlonna",
    i_feather_token_anchor: "i_quaals_feather_token_anchor",
    i_feather_token_bird: "i_quaals_feather_token_bird",
    i_feather_token_fan: "i_quaals_feather_token_fan",
    i_feather_token_swan_boat: "i_quaals_feather_token_swan_boat",
    i_feather_token_tree: "i_quaals_feather_token_tree",
    i_feather_token_whip: "i_quaals_feather_token_whip",
    i_handy_haversack: "i_hewards_handy_haversack",
    i_instant_fortress: "i_daerns_instant_fortress",
    i_iron_bands: "i_iron_bands_of_bilarro",
    i_marvelous_pigments: "i_nolzurs_marvelous_pigments",
    i_mysterious_deck: "i_deck_of_many_things",
    // A spelling mistake in the free rules file, corrected there since.
    i_elixer_of_health: "i_elixir_of_health",
  },
} as const;

const TABLES = { spells: "compendium_spells", items: "compendium_items" } as const;
type ReplacedCategory = keyof typeof TABLES;
const CATEGORIES = Object.keys(TABLES) as ReplacedCategory[];
const RULESET = "5.5e";
const ELIXIR = { from: "i_elixer_of_health", id: "i_elixir_of_health", name: "Elixir of Health", nameKey: "elixir of health" };

type Replacement = { id: string; oldName: string; name: string };
type Replacements = Map<string, Replacement>;

/** Rewrites one JSON value. Returns the same object when nothing in it changed. */
function rewrite(value: unknown, replacements: Replacements, byOldName: Replacements, field = ""): unknown {
  if (typeof value === "string") {
    // Concentration is remembered by the spell's name alone.
    return replacements.get(value)?.id ?? (field === "concentrationSpell" ? byOldName.get(value)?.name : undefined) ?? value;
  }
  if (Array.isArray(value)) {
    const next = value.map((entry) => rewrite(entry, replacements, byOldName, field));
    return next.some((entry, index) => entry !== value[index]) ? next : value;
  }
  if (!value || typeof value !== "object") return value;
  const source = value as JsonRecord;
  let changed = false;
  const next: JsonRecord = {};
  for (const [key, entry] of Object.entries(source)) {
    const nextKey = replacements.get(key)?.id ?? key;
    next[nextKey] = rewrite(entry, replacements, byOldName, key);
    if (nextKey !== key || next[nextKey] !== entry) changed = true;
  }
  // A name written next to the ID goes along with it, but not one the user made up. A known spell on a
  // character may also have been written down by its name only.
  const named = Object.values(source).map((entry) => typeof entry === "string" ? replacements.get(entry) : undefined).find(Boolean)
    ?? (field === "spells" && !source.id ? byOldName.get(String(source.name)) : undefined);
  if (named && source.name === named.oldName) { next.name = named.name; changed = true; }
  return changed ? next : value;
}

const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;

/** Rewrites every place in the database that names a replaced entry, whatever table it is in. */
function rewriteReferences(db: Database.Database, replacements: Replacements): void {
  const byOldName: Replacements = new Map([...replacements.values()].map((entry) => [entry.oldName, entry]));
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").pluck().all() as string[];
  for (const table of tables) {
    const columns = (db.pragma(`table_info(${quoted(table)})`) as Array<{ name: string; type: string }>).filter(({ type }) => type.toUpperCase() === "TEXT").map(({ name }) => name);
    const hashed = columns.includes("content_hash");
    for (const column of columns) {
      if (/(?:item|spell)_id$/u.test(column)) {
        // Both halves of the key have to stay valid; 5e has entries of its own.
        const update = db.prepare(`UPDATE ${quoted(table)} SET ${quoted(column)} = ? WHERE ${quoted(column)} = ?`);
        for (const [oldId, { id }] of replacements) update.run(id, oldId);
        continue;
      }
      if (column === "id" || column === "ruleset" || column === "content_hash") continue;
      const wanted = [...replacements.keys()].map((id) => JSON.stringify(id))
        .concat(/character|sheet/u.test(table) ? [...byOldName.keys()].map((name) => JSON.stringify(name)) : []);
      const rows = db.prepare(`SELECT rowid AS row, ${quoted(column)} AS json FROM ${quoted(table)} WHERE ${wanted.map(() => `instr(${quoted(column)}, ?)`).join(" OR ")}`)
        .all(...wanted) as Array<{ row: number; json: string }>;
      for (const { row, json } of rows) {
        let stored: unknown;
        // Prose that happens to quote an ID is not a reference.
        try { stored = JSON.parse(json); } catch { continue; }
        const next = rewrite(stored, replacements, byOldName);
        if (next === stored) continue;
        db.prepare(`UPDATE ${quoted(table)} SET ${quoted(column)} = ? WHERE rowid = ?`).run(JSON.stringify(next), row);
        if (hashed && column === "data_json") db.prepare(`UPDATE ${quoted(table)} SET content_hash = ? WHERE rowid = ?`).run(computeContentHashSync(next), row);
      }
    }
  }
}

/**
 * Lets every imported book entry take over from its free twin: whatever used the twin now uses the
 * book's entry, and the twin is gone from the pickers. Does nothing when no pair is complete, so it
 * is safe to call after each import.
 */
export function retireReplacedEntries(db: Database.Database): boolean {
  db.transaction(() => {
    const replacements: Replacements = new Map();
    const name = (table: string, id: string) =>
      db.prepare(`SELECT name FROM ${table} WHERE id = ? AND ruleset = ?`).pluck().get(id, RULESET) as string | undefined;

    // The misspelled elixir has nothing to wait for: without a book entry it becomes that entry.
    const misspelled = db.prepare("SELECT data_json FROM compendium_items WHERE id = ? AND ruleset = ?").pluck().get(ELIXIR.from, RULESET) as string | undefined;
    if (misspelled && name("compendium_items", ELIXIR.id) === undefined) {
      const entry = correctedElixir(JSON.parse(misspelled) as JsonRecord);
      db.prepare(`INSERT INTO compendium_items (id, ruleset, name, name_key, rarity, type, type_key, attunement, magic, data_json, content_hash)
        SELECT ?, ruleset, ?, ?, rarity, type, type_key, attunement, magic, ?, ? FROM compendium_items WHERE id = ? AND ruleset = ?`)
        .run(ELIXIR.id, String(entry.name), ELIXIR.nameKey, JSON.stringify(entry), computeContentHashSync(entry), ELIXIR.from, RULESET);
    }

    for (const category of CATEGORIES) {
      for (const [oldId, id] of Object.entries(REPLACED[category])) {
        const oldName = name(TABLES[category], oldId);
        const newName = oldName === undefined ? undefined : name(TABLES[category], id);
        if (oldName !== undefined && newName !== undefined) replacements.set(oldId, { id, oldName, name: newName });
      }
    }
    if (!replacements.size) return;
    rewriteReferences(db, replacements);
    for (const table of Object.values(TABLES)) {
      const remove = db.prepare(`DELETE FROM ${table} WHERE id = ? AND ruleset = ?`);
      for (const oldId of replacements.keys()) remove.run(oldId, RULESET);
    }
  })();
  return true;
}

function correctedElixir(entry: JsonRecord): JsonRecord {
  return { ...entry, id: ELIXIR.id, ...(entry.name === "Elixer of Health" ? { name: ELIXIR.name } : {}) };
}

/** The old IDs whose book entry is installed, with what to use instead. */
function installedReplacements(db: Database.Database): Replacements {
  const found: Replacements = new Map();
  for (const category of CATEGORIES) {
    for (const [oldId, id] of Object.entries(REPLACED[category])) {
      const name = db.prepare(`SELECT name FROM ${TABLES[category]} WHERE id = ? AND ruleset = ?`).pluck().get(id, RULESET) as string | undefined;
      if (name !== undefined) found.set(oldId, { id, oldName: "", name });
    }
  }
  return found;
}

/**
 * The entries of an import, without free twins that have already been replaced, and with references
 * to those pointing at the book's entry. Otherwise "add missing free rules" would bring them back.
 */
export function withoutReplacedEntries(db: Database.Database, category: NativeCompendiumCategory, entries: JsonRecord[]): JsonRecord[] {
  const replacements = installedReplacements(db);
  const corrected = category === "items" ? entries.map((entry) => (entry.id === ELIXIR.from ? correctedElixir(entry) : entry)) : entries;
  if (!replacements.size) return corrected;
  return corrected
    .filter((entry) => !(entry.ruleset === RULESET && replacements.has(String(entry.id)) && category in TABLES))
    .map((entry) => (entry.ruleset === RULESET ? record(rewrite(entry, replacements, new Map())) : entry));
}

/** Old IDs an imported entry may still refer to: their book entry is installed or comes along. */
export function acceptReplacedIds(category: ReplacedCategory, known: Set<string>): void {
  for (const [oldId, id] of Object.entries(REPLACED[category])) if (known.has(`${RULESET}:${id}`)) known.add(`${RULESET}:${oldId}`);
}
