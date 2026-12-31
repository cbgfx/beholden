import { classTalentsUrl } from "@/services/classTalents";
import { SCHOOLS_OF_MAGIC } from "@beholden/shared/domain/compendium/rulesReference";
export interface SharedSpellSummary {
  id: string;
  name: string;
  level?: number | null;
  text?: string | null;
  rolls?: Array<{ effect?: string | string[] | null }>;
  check?: string | null;
}

function spellLooksLikeDamageSpell(spell: SharedSpellSummary): boolean {
  return (spell.rolls ?? []).some((roll) => Array.isArray(roll.effect) || (roll.effect && roll.effect !== "healing" && roll.effect !== "temp_hp"));
}

function spellUsesAttackRoll(spell: SharedSpellSummary & { check?: string | null }): boolean {
  return spell.check === "attack";
}

export interface SharedSpellListChoiceEntry {
  key: string;
  count: number;
  options: string[];
  sourceLabel?: string | null;
}

export interface SharedResolvedSpellChoiceEntry {
  key: string;
  title: string;
  sourceLabel?: string | null;
  count: number;
  level: number | null;
  maxLevel?: number | null;
  note?: string | null;
  linkedTo?: string | null;
  dependsOnChoiceId?: string | null;
  dependencyKind?: "spell_list" | "ability_score" | "replacement" | null;
  replacementFor?: string | null;
  listNames: string[];
  schools?: string[];
  includeCantrips?: boolean;
  ritualOnly?: boolean;
  damageOnly?: boolean;
  attackOnly?: boolean;
  allowedSpellIds?: string[];
  /** Set when the choice picks ClassTalents rather than spells (maneuvers, metamagic,
   * invocations). Routes option loading to the talent catalog by this typed kind —
   * never inferred from list names, titles, or source-label prose. */
  talentKind?: "invocation" | "maneuver" | "metamagic" | "infusion";
}

export interface SharedSpellChoiceLike {
  id: string;
  count: number;
  countFrom?: "proficiency_bonus" | null;
  options: string[] | null;
  level?: number | null;
  /** Typed "at or below" level cap — mutually exclusive with `level`. */
  maxLevel?: number | null;
  /** Typed Ritual-tag requirement. */
  ritual?: true | null;
  schools?: string[] | null;
  linkedTo?: string | null;
  dependsOnChoiceId?: string | null;
  dependencyKind?: "spell_list" | "ability_score" | "replacement" | null;
  replacementFor?: string | null;
  note?: string | null;
}

const LEGACY_SCHOOL_NAMES = new Set(SCHOOLS_OF_MAGIC.map(({ name }) => name.toLowerCase()));

function normalizeSpellOptionKey(value: string | null | undefined): string {
  return String(value ?? "")
    .replace(/\s*\[[^\]]+\]\s*$/u, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

function choiceCountAtLevel(choice: { count: number; countFrom?: "proficiency_bonus" | null }, level: number): number {
  if (choice.countFrom === "proficiency_bonus") {
    return Math.max(1, Math.ceil(Math.max(1, level) / 4) + 1);
  }
  return Math.max(0, Number(choice.count ?? 0) || 0);
}

export function buildSpellListChoiceEntry(args: {
  key: string;
  choice: SharedSpellChoiceLike;
  level: number;
  sourceLabel?: string | null;
}): SharedSpellListChoiceEntry {
  const { key, choice, level, sourceLabel } = args;
  // Spell-list options are typed facts on the choice itself — a named feat variant
  // (e.g. Magic Initiate (Cleric)) constrains its own `options`, never its display label.
  return {
    key,
    count: choiceCountAtLevel(choice, level),
    options: choice.options ?? [],
    sourceLabel,
  };
}

export function buildResolvedSpellChoiceEntry(args: {
  key: string;
  choice: SharedSpellChoiceLike;
  level: number;
  sourceLabel?: string | null;
  chosenOptions: Record<string, string[]>;
  linkedChoiceKey?: string | null;
}): SharedResolvedSpellChoiceEntry {
  const { key, choice, level, sourceLabel, chosenOptions, linkedChoiceKey } = args;
  const directOptions = choice.options ?? [];
  const legacySchoolOptions = choice.schools?.length ? [] : directOptions.filter((name) => LEGACY_SCHOOL_NAMES.has(name.toLowerCase()));
  const schools = choice.schools?.length ? choice.schools : legacySchoolOptions;
  const effectiveLinkedChoiceKey = linkedChoiceKey ?? (choice.dependsOnChoiceId ? key.replace(`:${choice.id}`, `:${choice.dependsOnChoiceId}`) : null);
  const usesLinkedSpellList = effectiveLinkedChoiceKey && (!choice.dependencyKind || choice.dependencyKind === "spell_list");
  const listNames = usesLinkedSpellList
    ? (chosenOptions[effectiveLinkedChoiceKey] ?? [])
    : directOptions.filter((name) => !legacySchoolOptions.includes(name));

  return {
    key,
    title: choice.level === 0 ? "Cantrip Choice" : "Spell Choice",
    sourceLabel,
    count: choiceCountAtLevel(choice, level),
    level: choice.level ?? null,
    maxLevel: choice.maxLevel ?? null,
    note: choice.note,
    linkedTo: effectiveLinkedChoiceKey ?? null,
    dependsOnChoiceId: choice.dependsOnChoiceId ?? choice.linkedTo ?? null,
    dependencyKind: choice.dependencyKind ?? (effectiveLinkedChoiceKey ? "spell_list" : null),
    replacementFor: choice.replacementFor ?? null,
    listNames,
    schools: schools.length > 0 ? schools : undefined,
    // Typed facts only: `ritual` and `maxLevel` are stored on the choice, never sniffed from `note`.
    ritualOnly: choice.ritual === true,
  };
}

export async function loadSpellChoiceOptions(
  choices: SharedResolvedSpellChoiceEntry[],
  fetchSpells: (query: string) => Promise<SharedSpellSummary[]>,
  options?: { excludeSpecial?: boolean; forceIncludeText?: boolean; ruleset?: "5e" | "5.5e" | null },
): Promise<Record<string, SharedSpellSummary[]>> {
  const excludeSpecial = options?.excludeSpecial ?? true;
  const rulesetParam = options?.ruleset ? `&ruleset=${encodeURIComponent(options.ruleset)}` : "";
  let failedRequests = 0;
  const safeFetch = async (query: string) => {
    try {
      return await fetchSpells(query);
    } catch {
      failedRequests += 1;
      return [];
    }
  };
  const buildSearchQuery = (args: {
    classes?: string;
    level?: number;
    minLevel?: number;
    maxLevel?: number;
    schoolQuery: string;
    ritualQuery: string;
    limit: number;
    includeText: boolean;
  }): string => {
    const params: string[] = [];
    if (excludeSpecial) params.push("excludeSpecial=1");
    if (args.classes) params.push(`classes=${args.classes}`);
    if (typeof args.level === "number") params.push(`level=${args.level}`);
    if (typeof args.minLevel === "number") params.push(`minLevel=${args.minLevel}`);
    if (typeof args.maxLevel === "number") params.push(`maxLevel=${args.maxLevel}`);
    if (args.schoolQuery) params.push(args.schoolQuery.replace(/^&/, ""));
    if (args.ritualQuery) params.push(args.ritualQuery.replace(/^&/, ""));
    params.push(`limit=${args.limit}`);
    params.push("lite=1");
    params.push(args.includeText ? "includeText=1" : "compact=1");
    return `/api/spells/search?${params.join("&")}${rulesetParam}`;
  };

  const entries = await Promise.all(
    choices.map(async (choice) => {
      // ClassTalent choices (maneuvers/metamagic/invocations) carry a typed `talentKind`
      // and read the talent catalog directly — no spell-list plumbing, no name filtering.
      if (choice.talentKind) {
        const talents = await safeFetch(classTalentsUrl(choice.talentKind, options?.ruleset));
        return [choice.key, talents.slice().sort((a, b) => a.name.localeCompare(b.name))] as const;
      }
      const includeText = options?.forceIncludeText ?? false;
      const groups = await Promise.all(
        choice.listNames.map(async (listName) => {
          const encoded = encodeURIComponent(listName);
          const schoolQuery = choice.schools?.length ? `&school=${encodeURIComponent(choice.schools.join(","))}` : "";
          const ritualQuery = choice.ritualOnly ? "&ritual=1" : "";
          if (choice.level === 0) {
            return safeFetch(buildSearchQuery({
              classes: encoded,
              level: 0,
              schoolQuery,
              ritualQuery,
              limit: 140,
              includeText,
            }));
          }
          // A typed `maxLevel` means "at or below" — never sniffed from note prose.
          if (typeof choice.maxLevel === "number" && choice.maxLevel > 0 && choice.level !== 0) {
            // Fetch each level separately. A combined 1..N class-list search can exceed the
            // server result cap (the 2014 Wizard list does by level 5), silently dropping
            // alphabetically late options such as Wall of Force from Magical Secrets.
            const levels = Array.from({ length: choice.maxLevel }, (_, index) => index + 1);
            if (choice.includeCantrips) levels.unshift(0);
            const levelGroups = await Promise.all(levels.map((level) => safeFetch(buildSearchQuery({
              classes: encoded,
              level,
              schoolQuery,
              ritualQuery,
              limit: 220,
              includeText,
            }))));
            return levelGroups.flat();
          }
          if (typeof choice.level === "number") {
            return safeFetch(buildSearchQuery({
              classes: encoded,
              level: choice.level,
              schoolQuery,
              ritualQuery,
              limit: 220,
              includeText,
            }));
          }
          return safeFetch(buildSearchQuery({
            classes: encoded,
            schoolQuery,
            ritualQuery,
            limit: 220,
            includeText,
          }));
        })
      );

      if (groups.length === 0) {
        const schoolQuery = choice.schools?.length ? `&school=${encodeURIComponent(choice.schools.join(","))}` : "";
        const ritualQuery = choice.ritualOnly ? "&ritual=1" : "";
        const query = choice.level === 0
          ? buildSearchQuery({ level: 0, schoolQuery, ritualQuery, limit: 200, includeText })
          : typeof choice.maxLevel === "number" && choice.maxLevel > 0
            ? null
            : typeof choice.level === "number"
              ? buildSearchQuery({ level: choice.level, schoolQuery, ritualQuery, limit: 280, includeText })
              : buildSearchQuery({ schoolQuery, ritualQuery, limit: 280, includeText });
        if (query) {
          groups.push(await safeFetch(query));
        } else {
          const levels = Array.from({ length: choice.maxLevel! }, (_, index) => index + 1);
          groups.push(...await Promise.all(levels.map((level) => safeFetch(buildSearchQuery({
            level,
            schoolQuery,
            ritualQuery,
            limit: 220,
            includeText,
          })))));
        }
      }

      const byName = new Map<string, SharedSpellSummary>();
      for (const spell of groups.flat()) {
        if (!spell?.name) continue;
        byName.set(spell.name.toLowerCase(), spell);
      }
      let spellOptions = Array.from(byName.values()).filter(
        (spell) => !/^invocation:/i.test(String(spell.name ?? ""))
      );
      if (choice.allowedSpellIds?.length) {
        const allowed = new Set(choice.allowedSpellIds.map(String));
        spellOptions = spellOptions.filter((spell) => allowed.has(String(spell.id)));
      }
      if (choice.damageOnly) spellOptions = spellOptions.filter(spellLooksLikeDamageSpell);
      if (choice.attackOnly) spellOptions = spellOptions.filter(spellUsesAttackRoll);
      return [choice.key, spellOptions.sort((a, b) => a.name.localeCompare(b.name))] as const;
    })
  );

  if (failedRequests > 0) throw new Error("One or more spell-choice catalogs failed to load.");
  return Object.fromEntries(entries);
}

export function resolveSelectedSpellOptionEntries(
  selectedValues: string[],
  options: SharedSpellSummary[],
): SharedSpellSummary[] {
  const byId = new Map(options.map((spell) => [String(spell.id), spell]));
  const byName = new Map(options.map((spell) => [normalizeSpellOptionKey(spell.name), spell]));
  const resolved = new Map<string, SharedSpellSummary>();

  for (const value of selectedValues) {
    const direct = byId.get(String(value));
    if (direct) {
      resolved.set(String(direct.id), direct);
      continue;
    }
    const bySavedName = byName.get(normalizeSpellOptionKey(value));
    if (bySavedName) resolved.set(String(bySavedName.id), bySavedName);
  }

  return Array.from(resolved.values());
}

export function sanitizeSpellChoiceSelections(args: {
  currentSelections: Record<string, string[]>;
  spellListChoices: SharedSpellListChoiceEntry[];
  resolvedSpellChoices: SharedResolvedSpellChoiceEntry[];
  spellOptionsByKey: Record<string, SharedSpellSummary[]>;
}): Record<string, string[]> {
  const { currentSelections, spellListChoices, resolvedSpellChoices, spellOptionsByKey } = args;
  const nextSelections = { ...currentSelections };

  for (const choice of spellListChoices) {
    const current = nextSelections[choice.key] ?? [];
    const filtered = current.filter((value) => choice.options.includes(value)).slice(0, choice.count);
    // A single-option list auto-selects; anything else waits for the player. Options are
    // typed facts on the choice — never inferred from the feat's display label.
    const next =
      filtered.length > 0
        ? filtered
        : choice.count === 1 && choice.options.length === 1
          ? choice.options.slice(0, 1)
          : [];
    if (next.length === 0) delete nextSelections[choice.key];
    else nextSelections[choice.key] = next;
  }

  for (const choice of resolvedSpellChoices) {
    // Options load asynchronously (a spell-list search hitting the API) and start out absent
    // from the map while in flight. An absent key means "we don't know yet", not "nothing
    // matches" -- pruning against it here would treat a hydrated character's saved picks as
    // invalid before their real options ever arrive, permanently wiping them from the form.
    // Only reconcile once we have an actual (possibly empty) options list for this choice.
    const loadedOptions = spellOptionsByKey[choice.key];
    if (loadedOptions === undefined) continue;
    const current = nextSelections[choice.key] ?? [];
    const resolved = resolveSelectedSpellOptionEntries(current, loadedOptions);
    const filtered = resolved.map((spell) => String(spell.id)).slice(0, choice.count);
    if (filtered.length === 0) delete nextSelections[choice.key];
    else nextSelections[choice.key] = filtered;
  }

  return nextSelections;
}
