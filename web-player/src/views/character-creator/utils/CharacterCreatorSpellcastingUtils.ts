import {
  featureMatchesSubclass,
  featuresUpToLevelForSubclass,
  getMergedAutolevels,
  getSlotsAtLevel,
  isSubclassChoiceFeature,
  normalizeSubclassName,
  type CreatorClassDetailLike,
  type CreatorFeatureLike,
} from "./CharacterCreatorClassCoreUtils";

export interface SlotLevelTriggeredSpellChoiceDef {
  key: string;
  title: string;
  sourceLabel: string;
  triggerLevel: number;
  count: number;
  maxLevel: number | null;
  listNames: string[];
  schools?: string[];
  note?: string | null;
}

/** Spell names added to a class's spell list by a subclass's "Expanded Spell List"-style feature
 * (e.g. Warlock patrons), gated by each spell's own `requiredLevel` (the class level at which the
 * character has spell slots of that spell's level). These aren't free grants -- they widen the
 * pool a player can pick from when learning/preparing spells normally, so callers should merge
 * the names into the same spell-search results used for the base class list, not display them
 * as a separate grant. */
export function getExpandedSpellListNames(cls: CreatorClassDetailLike, level: number, selectedSubclass?: string | null): string[] {
  const names = new Set<string>();
  for (const feature of featuresUpToLevelForSubclass(cls, level, selectedSubclass)) {
    for (const effect of feature.effects ?? []) {
      const e = effect as { type?: unknown; mode?: unknown; spellName?: unknown; requiredLevel?: unknown };
      if (e.type !== "spell_grant" || e.mode !== "expanded_list" || typeof e.spellName !== "string") continue;
      const requiredLevel = typeof e.requiredLevel === "number" ? e.requiredLevel : null;
      if (requiredLevel != null && requiredLevel > level) continue;
      names.add(e.spellName);
    }
  }
  return Array.from(names);
}

export function tableValueAtLevel(table: [number, number][], level: number): number {
  let result = 0;
  for (const [lvl, val] of table) {
    if (lvl <= level) result = val;
  }
  return result;
}

function getSubclassSpellcasting(cls: CreatorClassDetailLike, selectedSubclass?: string | null) {
  const normalized = normalizeSubclassName(selectedSubclass);
  if (!normalized) return null;
  for (const [id, detail] of Object.entries(cls.subclassDetails ?? {})) {
    const name = typeof detail === "string" ? detail : detail.name;
    if (normalizeSubclassName(id) !== normalized && normalizeSubclassName(name) !== normalized) continue;
    return typeof detail === "string" ? null : (detail.spellcasting ?? null);
  }
  return null;
}

function subclassProgressionAtLevel(cls: CreatorClassDetailLike, level: number, selectedSubclass?: string | null) {
  return [...(getSubclassSpellcasting(cls, selectedSubclass)?.progression ?? [])]
    .filter((row) => row.level <= level)
    .sort((a, b) => b.level - a.level);
}

function latestProgressionValue<T>(
  rows: Array<{ level: number; cantrips?: number; prepared?: number; slots?: number[] }>,
  select: (row: { level: number; cantrips?: number; prepared?: number; slots?: number[] }) => T | undefined,
): T | undefined {
  for (const row of rows) {
    const value = select(row);
    if (value !== undefined) return value;
  }
  return undefined;
}

export function getSpellcastingClassName(cls: CreatorClassDetailLike | null, _level: number, selectedSubclass?: string | null): string | null {
  if (!cls) return null;
  const subclassSpellcasting = getSubclassSpellcasting(cls, selectedSubclass);
  if (subclassSpellcasting) return cls.spellLists?.[subclassSpellcasting.list] ?? subclassSpellcasting.list;
  return cls.spellcastingList ? (cls.spellLists?.[cls.spellcastingList] ?? cls.spellcastingList) : null;
}

/** What to ask the spell search for: the class's own list, and those a feature adds (Magical Secrets). */
export function getLeveledSpellAccess(cls: CreatorClassDetailLike, level: number, selectedSubclass?: string | null): string {
  const name = getSpellcastingClassName(cls, level, selectedSubclass) ?? cls.name ?? "";
  const own = Object.entries(cls.spellLists ?? {}).find(([, label]) => label === name)?.[0] ?? name;
  const extra = cls.expandedLists && level >= cls.expandedLists.fromLevel ? cls.expandedLists.lists : [];
  return [own, ...extra].join(",");
}

/** Cantrips that may be swapped on gaining a class level; a subclass can bring its own rule. */
export function getLevelUpCantripReplacements(cls: CreatorClassDetailLike | null, level: number, selectedSubclass?: string | null): number {
  if (!cls) return 0;
  const rule = getSubclassSpellcasting(cls, selectedSubclass)?.cantripReplacement ?? cls.cantripReplacement;
  return rule && rule.on !== "long_rest" && level >= rule.fromLevel ? rule.count : 0;
}

export function getCantripCount(cls: CreatorClassDetailLike, level: number, selectedSubclass?: string | null): number {
  const slotCount = getSlotsAtLevel(cls, level)?.[0] ?? 0;
  if (slotCount > 0) return slotCount;
  const structured = latestProgressionValue(subclassProgressionAtLevel(cls, level, selectedSubclass), (row) => row.cantrips);
  if (structured !== undefined) return structured;
  return 0;
}

export function getSpellSlotsAtLevel(cls: CreatorClassDetailLike, level: number, selectedSubclass?: string | null): number[] | null {
  const classSlots = getSlotsAtLevel(cls, level);
  if (classSlots) return classSlots;
  const slots = latestProgressionValue(subclassProgressionAtLevel(cls, level, selectedSubclass), (row) => row.slots);
  if (!slots) return null;
  return [getCantripCount(cls, level, selectedSubclass), ...slots];
}

export function getMaxSlotLevel(cls: CreatorClassDetailLike, level: number, selectedSubclass?: string | null): number {
  const slots = getSpellSlotsAtLevel(cls, level, selectedSubclass);
  if (slots) {
    for (let i = slots.length - 1; i >= 1; i--) {
      if (slots[i] > 0) return i;
    }
  }
  return 0;
}

/** Spells a feature lets the character pick that are already included in the class table's number
 *  (the 2014 Bard's Magical Secrets). They leave fewer to choose from the class's own list. */
function getFeatureSpellsWithinCount(cls: CreatorClassDetailLike, level: number, selectedSubclass?: string | null): number {
  return cls.autolevels.filter((row) => (row.level ?? 0) <= level)
    .flatMap((row) => row.features ?? []).filter((feature) => !feature.optional && featureMatchesSubclass(feature, selectedSubclass))
    .flatMap((feature) => feature.choices ?? [])
    .reduce((sum, choice) => sum + (choice.kind === "spell" && choice.includedInKnown ? choice.count ?? 1 : 0), 0);
}

/** How many leveled spells the class's own picker offers in total. */
export function getPreparedSpellCount(cls: CreatorClassDetailLike, level: number, selectedSubclass?: string | null, spellcastingAbilityScore?: number | null): number {
  const structured = latestProgressionValue(subclassProgressionAtLevel(cls, level, selectedSubclass), (row) => row.prepared);
  if (structured !== undefined) return structured;
  const classProgression = [...cls.autolevels]
    .filter((row) => row.level <= level && row.spellsPrepared != null)
    .sort((a, b) => b.level - a.level)[0]?.spellsPrepared;
  if (classProgression != null) return Math.max(0, classProgression - getFeatureSpellsWithinCount(cls, level, selectedSubclass));
  if (cls.preparedSpellFormula) {
    const divisor = cls.preparedSpellFormula.classLevelDivisor ?? 1;
    const quotient = level / divisor;
    const classContribution = cls.preparedSpellFormula.rounding === "up" ? Math.ceil(quotient) : Math.floor(quotient);
    const abilityModifier = Math.floor(((spellcastingAbilityScore ?? 10) - 10) / 2);
    return Math.max(cls.preparedSpellFormula.minimum ?? 1, classContribution + abilityModifier);
  }
  for (const autolevel of getMergedAutolevels(cls)) {
    if (autolevel.level == null || autolevel.level > level) continue;
    for (const counter of autolevel.counters ?? []) {
      const counterSubclass = String(counter?.subclass ?? "").trim();
      if (counterSubclass && normalizeSubclassName(counterSubclass) !== normalizeSubclassName(selectedSubclass)) continue;
      if (!/^spells prepared$/i.test(String(counter?.name ?? "").trim())) continue;
      const value = Math.floor(Number(counter?.value ?? 0) || 0);
      if (value > 0) return value;
    }
  }
  return 0;
}

export function isSpellcaster(cls: CreatorClassDetailLike, level: number, selectedSubclass?: string | null): boolean {
  return getCantripCount(cls, level, selectedSubclass) > 0 || getMaxSlotLevel(cls, level, selectedSubclass) > 0 || getPreparedSpellCount(cls, level, selectedSubclass) > 0;
}

export function usesFlexiblePreparedSpells(cls: CreatorClassDetailLike | null): boolean {
  return Boolean(cls?.preparedSpellChanges);
}

/**
 * True when the creator asks for the spells in the spellbook (Wizard). Preparing is then done on the
 * sheet, from what is in the book. A class without those picks still chooses its prepared spells here.
 */
export function fillsSpellbookAtCreation(cls: CreatorClassDetailLike & { prepareFromSpellbook?: boolean } | null, level: number): boolean {
  if (!cls?.prepareFromSpellbook || !usesFlexiblePreparedSpells(cls)) return false;
  return cls.autolevels.some((row) => (row.level ?? 0) <= level && (row.features ?? []).some((feature) =>
    (feature.choices ?? []).some((choice) => choice.kind === "spell" && choice.mode === "spellbook")));
}

export function getClassFeatureTable(cls: CreatorClassDetailLike, keyword: string, level: number, selectedSubclass?: string | null): [number, number][] {
  for (const al of getMergedAutolevels(cls)) {
    if (al.level == null || al.level > level) continue;
    for (const feature of al.features ?? []) {
      if (!featureMatchesSubclass(feature, selectedSubclass) || isSubclassChoiceFeature(feature)) continue;
      if (feature.talent && new RegExp(feature.talent.kind, "i").test(keyword)) {
        return Object.entries(feature.talent.known).map(([requiredLevel, count]) => [Number(requiredLevel), Number(count)] as [number, number]).sort((a, b) => a[0] - b[0]);
      }
    }
  }
  return [];
}

function normalizeChoiceDefKey(value: string): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function parseSlotLevelTriggeredChoice(
  feature: CreatorFeatureLike & { level: number },
  maxSpellLevel: number,
  triggerLevel: number,
): SlotLevelTriggeredSpellChoiceDef | null {
  const choice = feature.choices?.find((entry) => entry.kind === "spell" && entry.perNewSlotLevel === true);
  if (!choice || choice.kind !== "spell") return null;
  // The choice's own count is what the feature gives on the level it is gained ("choose two").
  // From then on every new spell-slot level adds one spell, so that first level adds nothing here.
  if (triggerLevel <= feature.level) return null;

  return {
    key: `slotgrowth:${feature.level}:${triggerLevel}:${maxSpellLevel}:${normalizeChoiceDefKey(feature.name)}`,
    title: feature.name,
    sourceLabel: feature.name,
    triggerLevel,
    count: 1,
    // Any level the class has slots for, not only the newest one.
    maxLevel: maxSpellLevel > 0 ? maxSpellLevel : null,
    listNames: choice.lists,
    schools: choice.school ? [choice.school] : undefined,
    note: maxSpellLevel > 0
      ? `At or below level ${maxSpellLevel}. Granted when you gain access to a new spell-slot level.`
      : "Granted when you gain access to a new spell-slot level.",
  };
}

export function getSlotLevelTriggeredSpellChoices(
  cls: CreatorClassDetailLike | null,
  previousLevel: number,
  nextLevel: number,
  selectedSubclass?: string | null,
): SlotLevelTriggeredSpellChoiceDef[] {
  if (!cls || nextLevel <= previousLevel) return [];
  const previousMaxSlotLevel = getMaxSlotLevel(cls, previousLevel, selectedSubclass);
  const nextMaxSlotLevel = getMaxSlotLevel(cls, nextLevel, selectedSubclass);
  if (nextMaxSlotLevel <= previousMaxSlotLevel) return [];

  const seen = new Set<string>();
  const result: SlotLevelTriggeredSpellChoiceDef[] = [];
  for (const feature of featuresUpToLevelForSubclass(cls, nextLevel, selectedSubclass)) {
    const parsed = parseSlotLevelTriggeredChoice(feature, nextMaxSlotLevel, nextLevel);
    if (!parsed || seen.has(parsed.key)) continue;
    seen.add(parsed.key);
    result.push(parsed);
  }
  return result;
}

export function getSlotLevelTriggeredSpellChoicesUpToLevel(
  cls: CreatorClassDetailLike | null,
  level: number,
  selectedSubclass?: string | null,
): SlotLevelTriggeredSpellChoiceDef[] {
  if (!cls || level <= 0) return [];
  const seen = new Set<string>();
  const result: SlotLevelTriggeredSpellChoiceDef[] = [];
  for (let currentLevel = 1; currentLevel <= level; currentLevel += 1) {
    const choices = getSlotLevelTriggeredSpellChoices(
      cls,
      Math.max(0, currentLevel - 1),
      currentLevel,
      selectedSubclass,
    );
    for (const choice of choices) {
      if (seen.has(choice.key)) continue;
      seen.add(choice.key);
      result.push(choice);
    }
  }
  return result;
}
