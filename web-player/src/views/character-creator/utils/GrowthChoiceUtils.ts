import type { AbilKey } from "@/views/character/CharacterSheetTypes";
import type { SharedResolvedSpellChoiceEntry } from "@/views/character-creator/utils/SpellChoiceUtils";
import { featureMatchesSubclass, getFeatureSubclassName } from "@/views/character-creator/utils/CharacterCreatorUtils";

interface GrowthFeatureLike {
  id?: string;
  name: string;
  optional?: boolean;
  subclass?: string | null;
  talent?: { kind: "invocation" | "maneuver" | "metamagic" | "infusion"; known: Record<string, number>; replace?: true; ability?: string[] } | null;
}
interface GrowthClassDetailLike { autolevels: Array<{ level: number | null; features?: GrowthFeatureLike[] }> }

interface GrowthChoiceAbilityDefinition { key: string; title: string; options: AbilKey[] }
export interface GrowthChoiceDefinition {
  key: string;
  sourceKey: string;
  category: "maneuver" | "metamagic" | "infusion" | "plan";
  title: string;
  sourceLabel: string;
  /** Level in the class that grants the choice; an option can require a higher one. */
  classLevel: number;
  totalCount: number;
  gainedAtLevel: number;
  replacementSupported: boolean;
  replacementLimit: number;
  spellChoice?: SharedResolvedSpellChoiceEntry | null;
  itemOptions?: Array<{ name: string; minLevel: number; category?: string | null; repeatableGroup?: string | null; rarity?: string | null }> | null;
  itemCategory?: string | null;
  abilityChoice?: GrowthChoiceAbilityDefinition | null;
  note?: string | null;
}

const TALENT_GROWTH_KIND: Record<"maneuver" | "metamagic" | "infusion", { category: "maneuver" | "metamagic" | "infusion"; title: string; sourceKeySuffix: string }> = {
  maneuver: { category: "maneuver", title: "Maneuvers", sourceKeySuffix: "maneuvers" },
  metamagic: { category: "metamagic", title: "Metamagic", sourceKeySuffix: "metamagic" },
  infusion: { category: "infusion", title: "Infusions", sourceKeySuffix: "infusions" },
};

function slugify(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

/** Class growth choices are projected from typed feature.talent facts only. */
export function getGrowthChoiceDefinitions(args: {
  classId: string;
  className?: string | null;
  classDetail: GrowthClassDetailLike | null;
  level: number;
  selectedSubclass?: string | null;
  maneuverReplacementLimit?: number;
  metamagicReplacementLimit?: number;
  infusionReplacementLimit?: number;
}): GrowthChoiceDefinition[] {
  const { classId, classDetail, level, selectedSubclass } = args;
  if (!classDetail || !classId) return [];
  const replacementLimitByKind: Record<"maneuver" | "metamagic" | "infusion", number> = {
    maneuver: args.maneuverReplacementLimit ?? 0,
    metamagic: args.metamagicReplacementLimit ?? 0,
    infusion: args.infusionReplacementLimit ?? 0,
  };
  const definitions: GrowthChoiceDefinition[] = [];
  for (const row of classDetail.autolevels) {
    if (row.level == null || row.level > level) continue;
    for (const feature of row.features ?? []) {
      if (!featureMatchesSubclass(feature, selectedSubclass) || feature.optional) continue;
      const talent = feature.talent;
      if (talent?.kind !== "maneuver" && talent?.kind !== "metamagic" && talent?.kind !== "infusion") continue;
      const kind = TALENT_GROWTH_KIND[talent.kind];
      const progression = Object.entries(talent.known)
        .map(([requiredLevel, count]) => [Number(requiredLevel), Number(count)] as const)
        .filter(([requiredLevel, count]) => Number.isInteger(requiredLevel) && Number.isInteger(count))
        .sort((a, b) => a[0] - b[0]);
      const totalCount = progression.filter(([requiredLevel]) => requiredLevel <= level).at(-1)?.[1] ?? 0;
      if (totalCount <= 0) continue;
      const previousCount = progression.filter(([requiredLevel]) => requiredLevel < level).at(-1)?.[1] ?? 0;
      // Named after what grants it: the subclass, or else the class. Never after the subclass the
      // character happens to have, because a Sorcerer learns Metamagic before choosing one and the
      // picks would be lost under the new name at level 3.
      const subclassKey = slugify(getFeatureSubclassName(feature) ?? args.className ?? "class");
      const sourceKey = `class:${slugify(classId)}:subclass:${subclassKey || "class"}:feature:${slugify(feature.name)}:${kind.sourceKeySuffix}`;
      definitions.push({
        key: sourceKey,
        sourceKey,
        category: kind.category,
        title: kind.title,
        sourceLabel: feature.name,
        classLevel: level,
        totalCount,
        gainedAtLevel: Math.max(0, totalCount - previousCount),
        replacementSupported: talent.replace === true,
        replacementLimit: Math.max(0, replacementLimitByKind[talent.kind]),
        spellChoice: {
          key: sourceKey,
          title: kind.title,
          sourceLabel: feature.name,
          count: totalCount,
          level: 0,
          note: `Choose ${kind.title.toLowerCase()} you know from this feature.`,
          linkedTo: null,
          listNames: [],
          talentKind: talent.kind,
        },
        abilityChoice: talent.ability?.length
          ? { key: `${sourceKey}:ability`, title: `${kind.title.replace(/s$/, "")} Save Ability`, options: talent.ability as AbilKey[] }
          : null,
      });
    }
  }
  return definitions;
}

/** Some infusions need a level in the class ("14th level Artificer"). */
export function growthOptionAllowed(definition: Pick<GrowthChoiceDefinition, "classLevel">, option: { prerequisite?: { level?: number } | null } | null | undefined): boolean {
  return (option?.prerequisite?.level ?? 0) <= definition.classLevel;
}

export function getGrowthChoiceSelectedIds(selections: Record<string, string[]> | null | undefined, definition: GrowthChoiceDefinition): string[] {
  return Array.isArray(selections?.[definition.key]) ? selections?.[definition.key] ?? [] : [];
}

export function getGrowthChoiceSelectedAbility(selections: Record<string, string[]> | null | undefined, definition: GrowthChoiceDefinition): AbilKey | null {
  if (!definition.abilityChoice) return null;
  return (selections?.[definition.abilityChoice.key]?.[0] as AbilKey | undefined) ?? null;
}

export function sanitizeGrowthChoiceSelections(args: {
  definitions: GrowthChoiceDefinition[];
  currentSelections: Record<string, string[]>;
  optionEntriesByKey: Record<string, Array<{ id: string; name: string; prerequisite?: { level?: number } | null }>>;
}): Record<string, string[]> {
  const next = { ...args.currentSelections };
  const validKeys = new Set<string>();
  for (const definition of args.definitions) {
    validKeys.add(definition.key);
    // Maneuver/metamagic/infusion/plan options load asynchronously (an API fetch or item
    // lookup) and start out absent from the map while in flight. Treating that absence the
    // same as "loaded, nothing matches" would prune a hydrated character's saved picks before
    // their real options ever arrive -- only reconcile once we actually have a (possibly
    // empty) options list for this definition.
    if (definition.key in args.optionEntriesByKey) {
      const options = args.optionEntriesByKey[definition.key] ?? [];
      // Lowering the level in the creator also drops what the lower level may not know.
      const validIds = new Set(options.filter((entry) => growthOptionAllowed(definition, entry)).map((entry) => String(entry.id)));
      const selected = (next[definition.key] ?? []).filter((value) => validIds.has(String(value))).slice(0, definition.totalCount);
      if (selected.length) next[definition.key] = selected; else delete next[definition.key];
    }
    if (definition.abilityChoice) {
      validKeys.add(definition.abilityChoice.key);
      const ability = (next[definition.abilityChoice.key] ?? []).filter((value) => definition.abilityChoice?.options.includes(value as AbilKey)).slice(0, 1);
      if (ability.length) next[definition.abilityChoice.key] = ability; else delete next[definition.abilityChoice.key];
    }
  }
  for (const key of Object.keys(next)) if (!validKeys.has(key) && (key.includes(":maneuvers") || key.includes(":metamagic") || key.includes(":infusions") || key.includes(":plans"))) delete next[key];
  return next;
}

export { buildGrowthChoiceItemOptions } from "./GrowthChoiceItemUtils";
