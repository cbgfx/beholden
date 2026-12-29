import { normalizeResourceKey } from "@/views/character/CharacterSheetUtils";
import type { GrantedSpellCast, ResourceCounter } from "@/views/character/CharacterSheetTypes";
import { featureMatchesSubclass } from "@/views/character-creator/utils/CharacterCreatorClassCoreUtils";
import type { ClassRestDetail } from "./CharacterViewTypes";

function normalizeSubclassLookupName(name: string | null | undefined): string {
  return String(name ?? "").trim().toLowerCase();
}

function shouldDisplayClassCounterResource(name: string | null | undefined): boolean {
  const normalized = String(name ?? "").trim();
  if (!normalized) return false;
  if (/^(spells prepared|plans known|known forms)$/i.test(normalized)) return false;
  return true;
}


/** The rows of a class's resource table that this character has reached and that belong to it. */
function reachedCounters(classDetail: ClassRestDetail | null, level: number, selectedSubclass?: string | null) {
  return (Array.isArray(classDetail?.autolevels) ? classDetail.autolevels : [])
    .filter((autolevel) => autolevel.level <= level)
    .flatMap((autolevel) => autolevel.counters ?? [])
    .filter((counter) => {
      const counterSubclass = String(counter.subclass ?? "").trim();
      return !counterSubclass || normalizeSubclassLookupName(counterSubclass) === normalizeSubclassLookupName(selectedSubclass);
    });
}

/** Resources that no longer run out at this level (5e Rage and Wild Shape at 20): nothing to track. */
export function collectUnlimitedResources(classDetail: ClassRestDetail | null, level: number, selectedSubclass?: string | null) {
  return reachedCounters(classDetail, level, selectedSubclass).filter((counter) => counter.value === "unlimited");
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeDieFormula(raw: string): string {
  return raw.trim().toLowerCase().replace(/^1(?=d\d+$)/, "");
}

function parseDieSizeFromTable(text: string, level: number): string | undefined {
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const header = lines[i];
    if (!header.includes("|")) continue;
    const cols = header.split("|").map((cell) => cell.trim());
    const levelCol = cols.findIndex((cell) => /\blevel\b/i.test(cell));
    const dieCol = cols.findIndex((cell) => /\bdie(?:\s+size)?\b/i.test(cell));
    if (levelCol < 0 || dieCol < 0) continue;

    let bestLevel = -1;
    let bestDie: string | undefined;
    for (let j = i + 1; j < lines.length; j++) {
      const row = lines[j].trim();
      if (!row || !row.includes("|")) break;
      const cells = row.split("|").map((cell) => cell.trim());
      if (cells.every((cell) => /^[-:]+$/.test(cell))) continue;
      const rowLevel = Number.parseInt(cells[levelCol] ?? "", 10);
      const dieMatch = (cells[dieCol] ?? "").match(/^(?:1)?d(\d+)$/i);
      if (!Number.isFinite(rowLevel) || !dieMatch) continue;
      if (rowLevel <= level && rowLevel >= bestLevel) {
        bestLevel = rowLevel;
        bestDie = normalizeDieFormula(dieMatch[0]);
      }
    }
    if (bestDie) return bestDie;
  }
  return undefined;
}

function resolveClassCounterDisplayRoll(
  classDetail: ClassRestDetail,
  level: number,
  selectedSubclass: string | null | undefined,
  counterName: string,
): string | undefined {
  if (!/\b(?:die|dice)\b/i.test(counterName)) return undefined;
  const stem = counterName.replace(/\b(?:dice|die)\b/i, "(?:die|dice)");
  const namePattern = new RegExp(stem.replace(/\s+/g, "\\s+"), "i");
  const autolevels = (Array.isArray(classDetail.autolevels) ? classDetail.autolevels : [])
    .filter((al) => al.level <= level)
    .sort((a, b) => a.level - b.level);

  let proseDie: string | undefined;
  const prosePattern = new RegExp(
    `(?:${escapeRegExp(counterName).replace(/\b(?:dice|die)\b/gi, "(?:die|dice)")})[^.\\n]{0,80}?(?:\\b(?:are|is|becomes?|turns?\\s+into)\\s+(?:a\\s+)?)\\b(1?d\\d+)s?\\b`,
    "i",
  );

  for (const al of autolevels) {
    for (const feature of al.features ?? []) {
      if (!featureMatchesSubclass(feature, selectedSubclass)) continue;
      const text = String(feature.text ?? "");
      if (!text || (!namePattern.test(feature.name ?? "") && !namePattern.test(text))) continue;
      const tableDie = parseDieSizeFromTable(text, level);
      if (tableDie) return tableDie;
      const proseMatch = text.match(prosePattern);
      if (proseMatch?.[1]) {
        proseDie = normalizeDieFormula(proseMatch[1]);
      }
    }
  }
  return proseDie;
}

export function collectClassResources(classDetail: ClassRestDetail | null, level: number, selectedSubclass?: string | null, classSourceId?: string): ResourceCounter[] {
  if (!classDetail) return [];
  const latest = new Map<string, ResourceCounter>();
  for (const counter of reachedCounters(classDetail, level, selectedSubclass)) {
    const max = Math.max(0, Math.floor(Number(counter.value) || 0));
    const name = String(counter.name ?? "").trim();
    const key = classSourceId ? `class:${classSourceId}:${normalizeResourceKey(name)}` : normalizeResourceKey(name);
    if (counter.value === "unlimited") {
      latest.delete(key);
      continue;
    }
    if (!name || max <= 0 || !shouldDisplayClassCounterResource(name)) continue;
    const displayRoll = counter.displayRoll ?? resolveClassCounterDisplayRoll(classDetail, level, selectedSubclass, name);
    latest.set(key, {
      key,
      name,
      ...(displayRoll ? { displayRoll } : {}),
      ...(counter.sharedPool ? { sharedPool: counter.sharedPool } : {}),
      ...(counter.spendCondition ? { spendCondition: counter.spendCondition } : {}),
      current: max,
      max,
      reset: String(counter.reset ?? "L").trim().toUpperCase() || "L",
      restoreAmount: counter.restoreAmount ?? "all",
    });
  }
  return Array.from(latest.values());
}

const ITEM_RESOURCE_SUFFIX = /\s+(charges|uses|use)$/i;

/** Item charges (Staff of Defense, a wand's uses, etc.) are tracked on the inventory item itself
 * (`item.charges`/`chargesMax`) and surfaced only via the Item Spells panel's charge dots — they
 * are never a class-style Resource. Older saves could persist a synthesized "<Item> Charges"
 * resource for the same item; matching by name (with or without that suffix) catches those stale
 * entries even though nothing derives a resource for them anymore. */
function isInventoryItemResourceName(name: string, itemNames: ReadonlySet<string>): boolean {
  if (itemNames.size === 0) return false;
  const normalized = normalizeResourceKey(name);
  if (itemNames.has(normalized)) return true;
  const withoutSuffix = name.replace(ITEM_RESOURCE_SUFFIX, "").trim();
  return withoutSuffix !== name && itemNames.has(normalizeResourceKey(withoutSuffix));
}

/** Drops a trailing "(Light Domain)"/"(Cleric)"-style qualifier. Compendium resource labels are
 * sometimes shortened to drop a redundant class/subclass qualifier (e.g. "Warding Flare (Light
 * Domain)" -> "Warding Flare") without the resource itself changing — the same "qualifier doesn't
 * change identity" reasoning `coalesceSharedClassResources` already applies across classes. */
function stripTrailingQualifier(name: string): string {
  return name.replace(/\s*\([^()]*\)\s*$/, "").trim();
}

export function mergeResourceState(
  saved: ResourceCounter[] | undefined,
  derived: ResourceCounter[],
  itemNames: ReadonlySet<string> = new Set(),
  /** Normalized names of resources that became unlimited: their saved counters are dropped. */
  unlimitedNames: ReadonlySet<string> = new Set(),
): ResourceCounter[] {
  const savedList = Array.isArray(saved) ? saved : [];
  const savedByKey = new Map(savedList.map((resource) => [resource.key || normalizeResourceKey(resource.name), resource]));
  // A resource's key can change underneath a saved character — a class/feat migrating from a
  // counter table to a structured effect, or a compendium id getting canonicalized, both change
  // the derived key without changing what the resource actually is. Name is the fallback match so
  // a stale-keyed saved entry still carries its current/max forward instead of showing twice.
  const savedByName = new Map(savedList.map((resource) => [normalizeResourceKey(resource.name), resource]));
  // Last resort: the key AND the label both changed together (a qualifier was dropped from the
  // label, which also changed its auto-derived key) — match with the qualifier stripped from both
  // sides so that case still carries the saved current/max forward instead of showing twice.
  const savedByStrippedName = new Map(
    savedList.map((resource) => [normalizeResourceKey(stripTrailingQualifier(resource.name)), resource])
  );
  const merged = derived.map((resource) => {
    const existing = savedByKey.get(resource.key)
      ?? savedByName.get(normalizeResourceKey(resource.name))
      ?? savedByStrippedName.get(normalizeResourceKey(stripTrailingQualifier(resource.name)));
    return {
      ...resource,
      // How much a Short Rest gives back is a rule, not player state, so the compendium wins over
      // whatever an older save recorded.
      restoreAmount: resource.restoreAmount ?? existing?.restoreAmount,
      current: Math.max(0, Math.min(resource.max, Math.floor(Number(existing?.current ?? resource.current) || 0))),
    };
  });
  const derivedKeys = new Set(merged.map((resource) => resource.key));
  const derivedNames = new Set(merged.map((resource) => normalizeResourceKey(resource.name)));
  const derivedStrippedNames = new Set(merged.map((resource) => normalizeResourceKey(stripTrailingQualifier(resource.name))));
  const extras = savedList.filter((resource) => {
    if (derivedKeys.has(resource.key || normalizeResourceKey(resource.name))) return false;
    if (derivedNames.has(normalizeResourceKey(resource.name))) return false;
    if (unlimitedNames.has(normalizeResourceKey(resource.name))) return false;
    if (derivedStrippedNames.has(normalizeResourceKey(stripTrailingQualifier(resource.name)))) return false;
    if (/\(Level \d+:/i.test(resource.name ?? "")) return false;
    if (isInventoryItemResourceName(resource.name ?? "", itemNames)) return false;
    return true;
  });
  return [...merged, ...extras];
}

export function coalesceSharedClassResources(resources: ResourceCounter[]): ResourceCounter[] {
  const pools = new Map<string, ResourceCounter[]>();
  for (const resource of resources) {
    if (!resource.sharedPool) continue;
    const pool = pools.get(resource.sharedPool) ?? [];
    pool.push(resource);
    pools.set(resource.sharedPool, pool);
  }
  return [
    ...resources.filter((resource) => !resource.sharedPool || pools.get(resource.sharedPool)?.length === 1),
    ...Array.from(pools.entries()).flatMap(([key, pool]) => {
      if (pool.length < 2) return [];
      const strongest = pool.reduce((best, resource) => resource.max > best.max ? resource : best);
      return [{ ...strongest, key: `class:shared:${key}`, current: strongest.max }];
    }),
  ];
}

export function isSpellLinkedResource(args: {
  resource: ResourceCounter;
  grantedSpells: GrantedSpellCast[];
  spellLinkedResourceKeys: Set<string>;
}): boolean {
  if (args.spellLinkedResourceKeys.has(args.resource.key)) return true;
  const resourceName = normalizeResourceKey(args.resource.name);
  return args.grantedSpells.some((spell) =>
    spell.resourceKey === args.resource.key
    || resourceName === normalizeResourceKey(`${spell.spellName} (${spell.sourceName})`)
  );
}

// Shared with the DM's party-wide Full Rest, which applies the same rules on the server.
export { shouldResetOnRest } from "@beholden/shared/domain/longRest";
