import type Database from "better-sqlite3";
import { SHARED_CONDITION_DEFS } from "@beholden/shared/domain/conditions";
import type { NativeCompendiumBatch, NativeCompendiumCategory } from "./nativeCompendium.js";
import { acceptReplacedIds } from "./replacedEntries.js";

type JsonRecord = Record<string, unknown>;
// Exhaustion is tracked as a numeric level elsewhere (not a toggle condition instance), so it's
// intentionally absent from SHARED_CONDITION_DEFS — but it's still a valid defense-effect target.
const CONDITION_NAMES = new Set([...SHARED_CONDITION_DEFS.map((def) => def.name), "Exhaustion"]);
const DAMAGE_TYPES = new Set([
  "Acid", "Bludgeoning", "Cold", "Fire", "Force", "Lightning", "Necrotic",
  "Piercing", "Poison", "Psychic", "Radiant", "Slashing", "Thunder",
]);
const SKILLS = new Set([
  "acrobatics", "animal handling", "arcana", "athletics", "deception", "history", "insight", "intimidation",
  "investigation", "medicine", "nature", "perception", "performance", "persuasion", "religion", "sleight of hand",
  "stealth", "survival",
]);
const SPELL_SCHOOLS = new Set([
  "abjuration", "conjuration", "divination", "enchantment", "evocation", "illusion", "necromancy", "transmutation",
]);
const FAKE_FEAT_CHOICE_NAME = /feat of your choice|\sor a dark gift feat/iu;
const ABILITIES = new Set(["str", "dex", "con", "int", "wis", "cha", "strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"]);
const NAMED_PROGRESSIONS = new Set(["equal_to_speed"]);
const FEAT_CATEGORIES = new Set(["O", "E", "F"]);
const CORRUPTION = /(?:\uFFFD|&#[xX]?[0-9a-fA-F]+;|Ã.|â€|â€™|â€œ|â€|\b(?:sleight|proficiency|strength|dexterity|constitution|intelligence|wisdom|charisma)\s*[0O]\b)/u;

function normalized(value: unknown): string { return String(value ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); }
function rows(db: Database.Database, sql: string): Array<{ id: string; ruleset: string; name?: string }> { return db.prepare(sql).all() as Array<{ id: string; ruleset: string; name?: string }>; }
function identity(ruleset: unknown, id: unknown): string { return `${String(ruleset)}:${String(id)}`; }
/** Resolve within the owner's ruleset first. A catalog row that exists in only one ruleset is
 * shared fallback content; a colliding bare ID is never allowed to resolve across editions. */
function hasScopedOrUniqueReference(values: Set<string>, ruleset: string, id: string): boolean {
  if (values.has(identity(ruleset, id))) return true;
  const suffix = `:${id}`;
  let matches = 0;
  for (const value of values) {
    if (value.endsWith(suffix) && ++matches > 1) return false;
  }
  return matches === 1;
}

function scopedOrUniqueValue(values: Map<string, string>, ruleset: string, id: string): string | undefined {
  const exact = values.get(identity(ruleset, id));
  if (exact !== undefined) return exact;
  const suffix = `:${id}`;
  let match: string | undefined;
  let matches = 0;
  for (const [key, value] of values) {
    if (!key.endsWith(suffix)) continue;
    match = value;
    if (++matches > 1) return undefined;
  }
  return matches === 1 ? match : undefined;
}

export function assertNativeCompendiumGuardrails(db: Database.Database, batches: NativeCompendiumBatch[]): void {
  const ids = new Map<NativeCompendiumCategory, Set<string>>([
    ["monsters", new Set(rows(db, "SELECT id, ruleset FROM compendium_monsters").map((row) => identity(row.ruleset, row.id)))],
    ["items", new Set(rows(db, "SELECT id, ruleset FROM compendium_items").map((row) => identity(row.ruleset, row.id)))],
    ["spells", new Set(rows(db, "SELECT id, ruleset FROM compendium_spells").map((row) => identity(row.ruleset, row.id)))],
    ["classTalents", new Set(rows(db, "SELECT id, ruleset FROM compendium_class_talents").map((row) => identity(row.ruleset, row.id)))],
    ["classes", new Set(rows(db, "SELECT id, ruleset FROM compendium_classes").map((row) => identity(row.ruleset, row.id)))],
    ["species", new Set(rows(db, "SELECT id, ruleset FROM compendium_races").map((row) => identity(row.ruleset, row.id)))],
    ["backgrounds", new Set(rows(db, "SELECT id, ruleset FROM compendium_backgrounds").map((row) => identity(row.ruleset, row.id)))],
    ["feats", new Set(rows(db, "SELECT id, ruleset FROM compendium_feats").map((row) => identity(row.ruleset, row.id)))],
    ["decks", new Set(rows(db, "SELECT id, ruleset FROM compendium_deck_cards").map((row) => identity(row.ruleset, row.id)))],
    ["bastions", new Set([
      ...rows(db, "SELECT id, ruleset FROM compendium_bastion_rules").map((row) => identity(row.ruleset, row.id)),
      ...rows(db, "SELECT id, ruleset FROM compendium_bastion_spaces").map((row) => identity(row.ruleset, row.id)),
      ...rows(db, "SELECT id, ruleset FROM compendium_bastion_orders").map((row) => identity(row.ruleset, row.id)),
      ...rows(db, "SELECT id, ruleset FROM compendium_bastion_facilities").map((row) => identity(row.ruleset, row.id)),
    ])],
  ]);
  const spellNames = new Set(rows(db, "SELECT id, ruleset, name FROM compendium_spells").map((row) => identity(row.ruleset, normalized(row.name))));
  for (const batch of batches) for (const entry of batch.entries) {
    ids.get(batch.category)!.add(identity(entry.ruleset, entry.id));
    if (batch.category === "spells") spellNames.add(identity(entry.ruleset, normalized(entry.name)));
  }
  const spellIds = ids.get("spells")!;
  const itemIds = ids.get("items")!;
  acceptReplacedIds("spells", spellIds);
  acceptReplacedIds("items", itemIds);
  const featIds = ids.get("feats")!;
  const talentIds = ids.get("classTalents")!;
  const itemNamesById = new Map(rows(db, "SELECT id, ruleset, name FROM compendium_items").map((row) => [identity(row.ruleset, row.id), String(row.name ?? "")]));
  for (const batch of batches) if (batch.category === "items") for (const entry of batch.entries) {
    itemNamesById.set(identity(entry.ruleset, entry.id), String(entry.name ?? ""));
  }
  const spellAccessIds = new Set<string>();
  const spellListLabels = new Set<string>();
  function collectSpellLists(entry: JsonRecord, ruleset: unknown): void {
    if (!entry.spellLists || typeof entry.spellLists !== "object" || Array.isArray(entry.spellLists)) return;
    for (const [id, label] of Object.entries(entry.spellLists)) {
      spellAccessIds.add(identity(ruleset, id));
      spellListLabels.add(identity(ruleset, normalized(label)));
    }
    const mainList = (entry.spellcasting as JsonRecord | undefined)?.list;
    if (typeof mainList === "string" && Object.hasOwn(entry.spellLists, mainList)) {
      spellListLabels.add(identity(ruleset, normalized(entry.name)));
    }
  }
  for (const row of db.prepare("SELECT ruleset, data_json FROM compendium_classes").all() as Array<{ ruleset: string; data_json: string }>) {
    try {
      collectSpellLists(JSON.parse(row.data_json) as JsonRecord, row.ruleset);
    } catch { /* stored canonical validation reports malformed rows elsewhere */ }
  }
  for (const batch of batches) if (batch.category === "classes") for (const entry of batch.entries) {
    collectSpellLists(entry, entry.ruleset);
  }
  const issues: string[] = [];
  const requireSpell = (value: unknown, owner: string, path: string, ruleset: string) => {
    const reference = String(value ?? "").trim();
    if (!reference || hasScopedOrUniqueReference(spellIds, ruleset, reference) || hasScopedOrUniqueReference(spellNames, ruleset, normalized(reference))) return;
    issues.push(`${owner}.${path} references unknown spell ${JSON.stringify(reference)}`);
  };
  const requireItem = (value: unknown, owner: string, path: string, ruleset: string) => {
    const reference = String(value ?? "").trim();
    if (!reference || hasScopedOrUniqueReference(itemIds, ruleset, reference)) return;
    issues.push(`${owner}.${path} references unknown item id ${JSON.stringify(reference)}`);
  };
  const requireFeat = (value: unknown, owner: string, path: string, ruleset: string) => {
    const reference = String(value ?? "").trim();
    if (!reference || featIds.has(`${ruleset}:${reference}`)) return;
    issues.push(`${owner}.${path} references unknown feat id ${JSON.stringify(reference)}`);
  };
  const requireTalent = (value: unknown, owner: string, path: string, ruleset: string) => {
    const reference = String(value ?? "").trim();
    if (!reference || hasScopedOrUniqueReference(talentIds, ruleset, reference)) return;
    issues.push(`${owner}.${path} references unknown ClassTalent id ${JSON.stringify(reference)}`);
  };
  function walk(value: unknown, owner: string, ruleset: string, path: string[] = []): void {
    if (typeof value === "string") {
      if (CORRUPTION.test(value)) issues.push(`${owner}.${path.join(".")} contains corrupted mechanical text ${JSON.stringify(value)}`);
      return;
    }
    if (Array.isArray(value)) { value.forEach((entry, index) => walk(entry, owner, ruleset, [...path, String(index)])); return; }
    if (!value || typeof value !== "object") return;
    const record = value as JsonRecord;
    if (Array.isArray(record.rows) && path.at(-1) === "preparedSpellProgression") {
      for (const [rowIndex, row] of (record.rows as JsonRecord[]).entries()) for (const [spellIndex, spell] of (Array.isArray(row.spells) ? row.spells : []).entries()) {
        requireSpell(spell, owner, `${path.join(".")}.rows.${rowIndex}.spells.${spellIndex}`, ruleset);
      }
    }
    // The apps resolve these by key, so an unknown one would silently count as nothing.
    if (record.kind === "named_progression" && !NAMED_PROGRESSIONS.has(String(record.key))) {
      issues.push(`${owner}.${path.join(".")}.key is an unknown progression ${JSON.stringify(record.key)}; use one of ${[...NAMED_PROGRESSIONS].join(", ")}`);
    }
    if (record.kind === "item") {
      if (!record.itemId) issues.push(`${owner}.${path.join(".")} uses legacy name-only equipment; itemId is required`);
      else requireItem(record.itemId, owner, `${path.join(".")}.itemId`, ruleset);
    }
    if (record.kind === "itemChoice" && Array.isArray(record.itemIds)) record.itemIds.forEach((id, index) => requireItem(id, owner, `${path.join(".")}.itemIds.${index}`, ruleset));
    const bundle = record.bundle && typeof record.bundle === "object" && !Array.isArray(record.bundle)
      ? record.bundle as JsonRecord
      : null;
    if (bundle) {
      requireItem(bundle.container, owner, `${path.join(".")}.bundle.container`, ruleset);
      const bundledItems = bundle.items && typeof bundle.items === "object" && !Array.isArray(bundle.items)
        ? bundle.items as JsonRecord
        : null;
      if (bundledItems) Object.keys(bundledItems).forEach((id) => requireItem(id, owner, `${path.join(".")}.bundle.items.${id}`, ruleset));
    }
    if (record.type === "spell" && Array.isArray(record.options)) record.options.forEach((spell, index) => {
      const option = String(spell);
      if (option.startsWith("s_")) requireSpell(option, owner, `${path.join(".")}.options.${index}`, ruleset);
      else if (!hasScopedOrUniqueReference(spellAccessIds, ruleset, option) && !hasScopedOrUniqueReference(spellListLabels, ruleset, normalized(option)) && !SPELL_SCHOOLS.has(normalized(option))) issues.push(`${owner}.${path.join(".")}.options.${index} contains unknown spell filter ${JSON.stringify(option)}`);
    });
    if (record.grants && typeof record.grants === "object") {
      const grants = record.grants as JsonRecord;
      for (const key of ["spells", "cantrips"]) if (Array.isArray(grants[key])) grants[key].forEach((spell, index) => requireSpell(spell, owner, `${path.join(".")}.grants.${key}.${index}`, ruleset));
      if (Array.isArray(grants.savingThrows)) grants.savingThrows.forEach((ability, index) => {
        if (!ABILITIES.has(normalized(ability))) issues.push(`${owner}.${path.join(".")}.grants.savingThrows.${index} contains non-ability saving throw ${JSON.stringify(ability)}`);
      });
    }
    Object.entries(record).forEach(([key, entry]) => walk(entry, owner, ruleset, [...path, key]));
  }

  for (const batch of batches) for (const entry of batch.entries) {
    const owner = `${batch.category}[${String(entry.id)}]`;
    const ruleset = String(entry.ruleset);
    if (batch.category === "monsters" && Array.isArray(entry.spells)) for (const [index, raw] of (entry.spells as JsonRecord[]).entries()) {
      if (raw.id) requireSpell(raw.id, owner, `spells.${index}.id`, ruleset);
    }
    if (batch.category === "items" && entry.spells && typeof entry.spells === "object" && !Array.isArray(entry.spells)) {
      for (const spellId of Object.keys(entry.spells as JsonRecord)) requireSpell(spellId, owner, `spells.${spellId}`, ruleset);
    }
    if (batch.category === "items" && entry.spellTemplate) {
      const templates = Array.isArray(entry.spellTemplate) ? entry.spellTemplate : [entry.spellTemplate];
      for (const [templateIndex, rawTemplate] of templates.entries()) {
        const template = rawTemplate as JsonRecord;
        if (template.kind !== "random" || !template.outcomes || typeof template.outcomes !== "object") continue;
        for (const [range, rawOutcome] of Object.entries(template.outcomes as JsonRecord)) {
          const spellId = typeof rawOutcome === "string" ? rawOutcome : (rawOutcome as JsonRecord)?.id;
          requireSpell(spellId, owner, `spellTemplate.${templateIndex}.outcomes.${range}`, ruleset);
        }
      }
    }
    if (batch.category === "classes") {
      const skills = ((entry.proficiencies as JsonRecord | undefined)?.skills as JsonRecord | undefined)?.from;
      if (Array.isArray(skills)) for (const skill of skills) if (!SKILLS.has(normalized(skill))) issues.push(`${owner}.proficiencies.skills.from contains unknown skill ${JSON.stringify(skill)}`);
      const existing = db.prepare("SELECT data_json FROM compendium_classes WHERE id = ? AND ruleset = ?").get(String(entry.id), String(entry.ruleset)) as { data_json?: string } | undefined;
      if (existing?.data_json) {
        const stored = JSON.parse(existing.data_json) as JsonRecord;
        const existingLevels = Array.isArray(stored.levels) ? stored.levels.length : 0;
        const incomingLevels = Array.isArray(entry.levels) ? entry.levels.length : 0;
        if (existingLevels === 20 && incomingLevels < 20) {
          const incomingLevelNumbers = new Set(
            (entry.levels as JsonRecord[] | undefined ?? [])
              .map((level) => Number(level.level))
              .filter((level) => Number.isInteger(level) && level >= 1 && level <= 20),
          );
          const missingLevels = Array.from(
            { length: 20 },
            (_, index) => index + 1,
          ).filter((level) => !incomingLevelNumbers.has(level));
          const missingLabel = missingLevels.length > 0
            ? `; missing level${missingLevels.length === 1 ? "" : "s"} ${missingLevels.join(", ")}`
            : "";
          issues.push(`${owner}.levels is a partial replacement (${incomingLevels}/20 levels${missingLabel})`);
        }
      }
    }
    if (batch.category === "backgrounds") {
      const proficiencies = entry.proficiencies as JsonRecord | undefined;
      if (proficiencies?.feat) requireFeat(proficiencies.feat, owner, "proficiencies.feat", String(entry.ruleset));
      const featChoice = proficiencies?.featChoice as JsonRecord | undefined;
      if (featChoice && typeof featChoice === "object" && Array.isArray(featChoice.from)) {
        featChoice.from.forEach((featId, index) => requireFeat(featId, owner, `proficiencies.featChoice.from.${index}`, String(entry.ruleset)));
      }
      checkBackgroundEquipmentLabels(entry, owner, ruleset, itemNamesById, issues);
    }
    if (batch.category === "spells" && Array.isArray(entry.access)) {
      for (const accessId of entry.access) if (!hasScopedOrUniqueReference(spellAccessIds, ruleset, String(accessId))) {
        issues.push(`${owner}.access references unknown spell-list id ${JSON.stringify(accessId)}`);
      }
    }
    if (batch.category === "spells" && Array.isArray(entry.rolls)) {
      for (const [rollIndex, roll] of (entry.rolls as JsonRecord[]).entries()) {
        if (String(roll.formula ?? "").includes("%0")) issues.push(`${owner}.rolls.${rollIndex}.formula contains the broken %0 ability placeholder`);
      }
    }
    if (batch.category === "feats" && entry.aliasOf !== undefined) {
      requireFeat(entry.aliasOf, owner, "aliasOf", ruleset);
      if (entry.aliasOf === entry.id) issues.push(`${owner}.aliasOf points at itself`);
    }
    if (batch.category === "feats" && FAKE_FEAT_CHOICE_NAME.test(String(entry.name ?? ""))) issues.push(`${owner}.name is a choice sentence, not a catalog feat`);
    if (batch.category === "classTalents") {
      const prerequisite = entry.prerequisite as JsonRecord | undefined;
      if (prerequisite?.talent) requireTalent(prerequisite.talent, owner, "prerequisite.talent", ruleset);
      const choiceIds = new Set<string>();
      for (const [effectIndex, effect] of (Array.isArray(entry.effects) ? entry.effects as JsonRecord[] : []).entries()) {
        if (effect.type !== "spell_choice" && effect.type !== "feat_choice") continue;
        const choiceId = String(effect.choiceId ?? "").trim();
        if (!choiceId) issues.push(`${owner}.effects.${effectIndex}.choiceId is required for a persistent choice`);
        else if (choiceIds.has(choiceId)) issues.push(`${owner}.effects.${effectIndex}.choiceId duplicates ${JSON.stringify(choiceId)}`);
        else choiceIds.add(choiceId);
        if (effect.type !== "spell_choice") continue;
        for (const [listIndex, accessId] of (Array.isArray(effect.spellLists) ? effect.spellLists : []).entries()) {
          if (!hasScopedOrUniqueReference(spellAccessIds, ruleset, String(accessId))) issues.push(`${owner}.effects.${effectIndex}.spellLists.${listIndex} references unknown spell-list id ${JSON.stringify(accessId)}`);
        }
      }
    }
    if (batch.category === "feats") checkFeatIdentityAndChoices(entry, owner, featIds, issues);
    if (batch.category === "classes" || batch.category === "species" || batch.category === "feats" || batch.category === "backgrounds") {
      checkAutomaticResolutionIsComplete(entry, batch.category, owner, issues);
    }
    if (batch.category === "species") {
      checkSpeciesFactHomesAndReferences(entry, owner, issues);
    }
    walk(entry, owner, ruleset);
  }
  if (issues.length) throw new Error(`Compendium import guardrails failed:\n- ${issues.join("\n- ")}`);
}

/** A stored equipment `sourceLabel` exists only to differ from the catalog item name (display
 * ordering like "Traveler's Clothes", or flavor like "Book (prayers)"). A label equal to the
 * catalog name duplicates a fact whose home is the item record — the backgrounds API projects
 * the name at read time, so canonical storage must omit it. */
function checkBackgroundEquipmentLabels(
  entry: JsonRecord,
  owner: string,
  ruleset: string,
  itemNamesById: Map<string, string>,
  issues: string[],
): void {
  const options = (entry.equipment as JsonRecord | undefined)?.options;
  if (!Array.isArray(options)) return;
  for (const [optionIndex, option] of (options as JsonRecord[]).entries()) {
    if (!Array.isArray(option.entries)) continue;
    for (const [entryIndex, raw] of (option.entries as JsonRecord[]).entries()) {
      if (raw.kind !== "item" || typeof raw.sourceLabel !== "string" || !raw.itemId) continue;
      const catalog = scopedOrUniqueValue(itemNamesById, ruleset, String(raw.itemId));
      if (catalog && catalog.trim().toLowerCase() === raw.sourceLabel.trim().toLowerCase()) {
        issues.push(`${owner}.equipment.options.${optionIndex}.entries.${entryIndex}.sourceLabel duplicates the catalog name of ${String(raw.itemId)} — omit it; the API supplies the name at read time`);
      }
    }
  }
}

/** Feat identity and choices are persisted facts. Broken links must not survive an import. */
function checkFeatIdentityAndChoices(entry: JsonRecord, owner: string, featIds: Set<string>, issues: string[]): void {
  const prerequisite = entry.prerequisite && typeof entry.prerequisite === "object" && !Array.isArray(entry.prerequisite)
    ? entry.prerequisite as JsonRecord
    : {};
  const prerequisiteFeatIds = [
    prerequisite.feat,
    ...(Array.isArray(prerequisite.anyOfFeats) ? prerequisite.anyOfFeats : []),
    ...(Array.isArray(prerequisite.noneOfFeats) ? prerequisite.noneOfFeats : []),
    ...(Array.isArray(prerequisite.any)
      ? (prerequisite.any as JsonRecord[]).map((alternative) => alternative.feat)
      : []),
  ].filter((value) => value != null && String(value).trim() !== "").map(String);
  const ruleset = String(entry.ruleset);
  for (const featId of prerequisiteFeatIds) {
    if (!featIds.has(`${ruleset}:${featId}`)) issues.push(`${owner}.prerequisite references unknown feat id ${JSON.stringify(featId)}`);
  }
  if (entry.category !== undefined && !FEAT_CATEGORIES.has(String(entry.category))) {
    issues.push(`${owner}.category must be omitted for General or one of ${[...FEAT_CATEGORIES].join(", ")}`);
  }
  const mechanics = entry.mechanics && typeof entry.mechanics === "object" && !Array.isArray(entry.mechanics)
    ? entry.mechanics as JsonRecord
    : {};
  const choices = Array.isArray(mechanics.choices) ? mechanics.choices as JsonRecord[] : [];
  const ids = new Set<string>();
  for (const [index, choice] of choices.entries()) {
    const id = String(choice.id ?? "").trim();
    if (ids.has(id)) issues.push(`${owner}.mechanics.choices.${index}.id duplicates ${JSON.stringify(id)}`);
    ids.add(id);
  }
  for (const [index, choice] of choices.entries()) {
    for (const field of ["linkedTo", "dependsOnChoiceId"] as const) {
      const reference = String(choice[field] ?? "").trim();
      if (reference && !ids.has(reference)) {
        issues.push(`${owner}.mechanics.choices.${index}.${field} references unknown choice ${JSON.stringify(reference)}`);
      }
    }
    const replacement = String(choice.replacementFor ?? "").trim();
    if (replacement && replacement !== "known_cantrip" && !ids.has(replacement)) {
      issues.push(`${owner}.mechanics.choices.${index}.replacementFor references unknown choice or replacement target ${JSON.stringify(replacement)}`);
    }
  }
  const abilityChoice = String(mechanics.spellcastingAbilityFromChoiceId ?? "").trim();
  if (abilityChoice && !ids.has(abilityChoice)) {
    issues.push(`${owner}.mechanics.spellcastingAbilityFromChoiceId references unknown choice ${JSON.stringify(abilityChoice)}`);
  }
}

/**
 * `automatic` means the record completely describes its own mechanics — no missing schema coverage.
 * Scoped to classes/species/feats/backgrounds; items/spells/monsters have their own completeness rules.
 */
function checkAutomaticResolutionIsComplete(
  entry: JsonRecord,
  category: NativeCompendiumCategory,
  owner: string,
  issues: string[],
): void {
  const hasNonEmptyArray = (value: unknown): boolean => Array.isArray(value) && value.length > 0;

  const checkTrait = (trait: JsonRecord, path: string): void => {
    if (trait.resolution !== "automatic") return;
    const hasMechanics = hasNonEmptyArray(trait.effects) || hasNonEmptyArray(trait.scalingRolls) || hasNonEmptyArray(trait.preparedSpellProgression);
    if (!hasMechanics) issues.push(`${owner}.${path} is marked automatic but has no effects, scalingRolls, or preparedSpellProgression`);
  };

  const checkFeatMechanics = (feat: JsonRecord, path: string): void => {
    if (feat.resolution !== "automatic") return;
    const mechanics = (feat.mechanics && typeof feat.mechanics === "object" ? feat.mechanics as JsonRecord : {});
    const grants = (mechanics.grants && typeof mechanics.grants === "object" ? mechanics.grants as JsonRecord : {});
    const hasMechanics = [
      grants.effects, grants.bonuses, grants.spells, grants.cantrips, grants.skills, grants.tools,
      grants.languages, grants.armor, grants.weapons, grants.savingThrows, mechanics.uses, mechanics.preparedSpellProgression,
      mechanics.choices,
    ].some(hasNonEmptyArray) || (grants.abilityIncreases && typeof grants.abilityIncreases === "object" && Object.keys(grants.abilityIncreases).length > 0);
    if (!hasMechanics) issues.push(`${owner}.${path} is marked automatic but grants no structured mechanics`);
  };

  if (category === "species" && Array.isArray(entry.traits)) {
    checkSpeciesTraitResolutionIsComplete(entry, owner, issues);
  }
  if (category === "backgrounds" && Array.isArray(entry.traits)) {
    (entry.traits as JsonRecord[]).forEach((trait, index) => checkTrait(trait, `traits.${index}`));
  }
  if (category === "classes" && Array.isArray(entry.levels)) {
    checkClassFeatureResolutionIsComplete(entry, owner, issues);
  }
  if (category === "feats") {
    checkFeatMechanics(entry, "");
  }
}

/**
 * A class feature's `automatic` mechanics don't always live on the feature itself — the schema
 * spreads class-scoped structure across four homes: the feature's own `effects`/`scalingRolls`/
 * `preparedSpellProgression`/`choices`/`talent`; the enclosing `ClassLevelSchema`'s
 * `abilityScoreImprovement`/`spellSlots`/`cantripsKnown`/`spellsPrepared` (e.g. the "Ability Score
 * Improvement" and "Spellcasting"/"Pact Magic" header features); a class-wide `ClassSchema.choices`
 * group referenced by its ID (e.g. "Fighting Style", granted through named sub-feature
 * options rather than the header's own fields); or a `talent.known`/`choices[].known` cumulative
 * level-count map on a different feature in the same class (e.g. "Additional Invocation" at 5th
 * level is a reminder — the counts already live on 2nd-level "Eldritch Invocations").
 */
function checkClassFeatureResolutionIsComplete(entry: JsonRecord, owner: string, issues: string[]): void {
  const hasNonEmptyArray = (value: unknown): boolean => Array.isArray(value) && value.length > 0;
  const levels = entry.levels as JsonRecord[];

  const classChoiceGroupIds = new Set(
    (Array.isArray(entry.choices) ? entry.choices as JsonRecord[] : []).map((choice) => String(choice.id)),
  );

  const knownMapLevels = new Set<string>();
  for (const level of levels) for (const feature of (Array.isArray(level.features) ? level.features as JsonRecord[] : [])) {
    const talent = feature.talent && typeof feature.talent === "object" ? feature.talent as JsonRecord : null;
    if (talent?.known && typeof talent.known === "object") Object.keys(talent.known as JsonRecord).forEach((lvl) => knownMapLevels.add(lvl));
    for (const choice of (Array.isArray(feature.choices) ? feature.choices as JsonRecord[] : [])) {
      if (choice.known && typeof choice.known === "object") Object.keys(choice.known as JsonRecord).forEach((lvl) => knownMapLevels.add(lvl));
    }
  }

  for (const [levelIndex, level] of levels.entries()) {
    if (!Array.isArray(level.features)) continue;
    for (const [featureIndex, rawFeature] of (level.features as JsonRecord[]).entries()) {
      const feature = rawFeature as JsonRecord;
      if (feature.resolution !== "automatic") continue;
      const hasLevelProgression = feature.progressionRole === "ability_score_improvement"
        ? level.abilityScoreImprovement === true
        : feature.progressionRole === "spellcasting"
          ? Boolean(level.spellSlots) || level.cantripsKnown != null || level.spellsPrepared != null
          : false;
      const hasMechanics = hasNonEmptyArray(feature.effects)
        || hasNonEmptyArray(feature.scalingRolls)
        || hasNonEmptyArray(feature.attacks)
        || feature.bonusDamage != null
        || feature.companionScaling != null
        || hasNonEmptyArray(feature.preparedSpellProgression)
        || hasNonEmptyArray(feature.choices)
        || Boolean(feature.talent && typeof feature.talent === "object")
        || hasLevelProgression
        || classChoiceGroupIds.has(String(feature.choiceGroupId))
        || knownMapLevels.has(String(level.level));
      if (!hasMechanics) {
        issues.push(`${owner}.levels.${levelIndex}.features.${featureIndex} is marked automatic but has no effects, scalingRolls, attacks, bonusDamage, preparedSpellProgression, choices, talent, or class-level progression`);
      }
    }
  }
}

/**
 * A 2014 species' "Ability Score Increase" trait is a header: the fixed amounts live on the
 * species' own `abilityScoreIncrease`, and any player-chosen portion lives on
 * `choices.abilityScoreChoice` — both siblings of `traits`, not fields on the trait itself.
 */
function checkSpeciesTraitResolutionIsComplete(entry: JsonRecord, owner: string, issues: string[]): void {
  const hasNonEmptyArray = (value: unknown): boolean => Array.isArray(value) && value.length > 0;
  const choices = entry.choices && typeof entry.choices === "object" && !Array.isArray(entry.choices) ? entry.choices as JsonRecord : null;
  const hasAbilityScoreIncrease = Boolean(entry.abilityScoreIncrease && typeof entry.abilityScoreIncrease === "object")
    || Boolean(choices?.abilityScoreChoice && typeof choices.abilityScoreChoice === "object");

  for (const [index, rawTrait] of (entry.traits as JsonRecord[]).entries()) {
    const trait = rawTrait as JsonRecord;
    if (trait.resolution !== "automatic") continue;
    const hasMechanics = hasNonEmptyArray(trait.effects)
      || hasNonEmptyArray(trait.scalingRolls)
      || hasNonEmptyArray(trait.preparedSpellProgression)
      || (trait.progressionRole === "ability_score_increase" && hasAbilityScoreIncrease);
    if (!hasMechanics) {
      issues.push(`${owner}.traits.${index} is marked automatic but has no effects, scalingRolls, preparedSpellProgression, or species-level ability score increase`);
    }
  }
}

/**
 * Species-only: catches two failure modes the generic walk above doesn't.
 * 1. Duplicate fact homes — the legacy top-level `vision`/`resistances` fields
 *    restating a fact a trait's `senses`/`defense` effect already grants (one fact, one home).
 * 2. Broken references — a `defense` effect's `targets` naming a condition/damage type
 *    that doesn't exist, which would silently no-op for any consumer matching on it.
 */
function checkSpeciesFactHomesAndReferences(entry: JsonRecord, owner: string, issues: string[]): void {
  const traits = Array.isArray(entry.traits) ? entry.traits as JsonRecord[] : [];
  const traitEffects = traits.flatMap((trait) => Array.isArray(trait.effects) ? trait.effects as JsonRecord[] : []);

  if (Array.isArray(entry.vision) && entry.vision.length > 0) {
    const grantedKinds = new Set(
      traitEffects.filter((e) => e.type === "senses").flatMap((e) => Array.isArray(e.senses) ? (e.senses as JsonRecord[]).map((s) => s.kind) : []),
    );
    for (const vision of entry.vision as JsonRecord[]) {
      if (grantedKinds.has(vision.type)) issues.push(`${owner}.vision duplicates a "${String(vision.type)}" senses effect already granted by a trait — remove the top-level field`);
    }
  }
  if (Array.isArray(entry.resistances) && entry.resistances.length > 0) {
    const grantedTargets = new Set(
      traitEffects.filter((e) => e.type === "defense" && e.mode === "damage_resistance").flatMap((e) => Array.isArray(e.targets) ? e.targets as string[] : []),
    );
    for (const resistance of entry.resistances as string[]) {
      if (grantedTargets.has(resistance)) issues.push(`${owner}.resistances duplicates a "${resistance}" damage_resistance effect already granted by a trait — remove the top-level field`);
    }
  }

  for (const [traitIndex, trait] of traits.entries()) {
    const effects = Array.isArray(trait.effects) ? trait.effects as JsonRecord[] : [];
    for (const [effectIndex, effect] of effects.entries()) {
      if (effect.type !== "defense" || !Array.isArray(effect.targets)) continue;
      const mode = String(effect.mode ?? "");
      const isCondition = mode === "condition_advantage" || mode === "condition_immunity" || mode === "escape_check_advantage" || mode === "save_advantage" || mode === "save_disadvantage";
      const isDamage = mode === "damage_resistance" || mode === "damage_immunity";
      for (const [targetIndex, target] of (effect.targets as unknown[]).entries()) {
        const value = String(target);
        if (isCondition && !CONDITION_NAMES.has(value)) issues.push(`${owner}.traits.${traitIndex}.effects.${effectIndex}.targets.${targetIndex} references unknown condition ${JSON.stringify(value)}`);
        if (isDamage && !DAMAGE_TYPES.has(value)) issues.push(`${owner}.traits.${traitIndex}.effects.${effectIndex}.targets.${targetIndex} references unknown damage type ${JSON.stringify(value)}`);
      }
    }
  }
}
