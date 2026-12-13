import { normalizeLanguageName } from "@/views/character/CharacterSheetUtils";
import { featureMatchesSubclass } from "@/views/character-creator/utils/CharacterCreatorClassCoreUtils";

export interface ClassLanguages {
  fixed: string[];
  source: string;
}

interface ClassLanguageFeature {
  optional?: boolean;
  name: string;
  subclass?: string | null;
  effects?: unknown[];
}

interface ClassLanguageAutolevel {
  level: number | null;
  features: ClassLanguageFeature[];
}

interface ClassLanguageDetailLike {
  name: string;
  autolevels: ClassLanguageAutolevel[];
}

interface RaceLanguageDetailLike {
  /** Present only when the species already grants its own language choice (e.g. Warforged) —
   * read from the compendium's structured `choices.languageChoice`, never inferred from a trait
   * named "Language(s)" or its prose. */
  languageChoice?: { count: number; from: string[] | null } | null;
  coreLanguageChoice?: { fixed: string[]; count: number; from: string[] };
}

/**
 * Languages a class always grants. Languages the player chooses are picked under the class feature
 * that offers them, like any other feature choice.
 */
export function getClassLanguages(
  classDetail: ClassLanguageDetailLike | null,
  level: number,
  selectedSubclass?: string | null,
): ClassLanguages | null {
  if (!classDetail) return null;
  const fixed = new Set<string>();
  let source = classDetail.name;
  for (const autolevel of classDetail.autolevels) {
    if (autolevel.level == null || autolevel.level > level) continue;
    for (const feature of autolevel.features) {
      if (feature.optional) continue;
      if (!featureMatchesSubclass({ name: feature.name, subclass: feature.subclass }, selectedSubclass)) continue;
      for (const rawEffect of feature.effects ?? []) {
        const effect = rawEffect as Record<string, unknown>;
        if (effect.type !== "proficiency_grant" || effect.category !== "language" || !Array.isArray(effect.grants)) continue;
        effect.grants.forEach((language) => fixed.add(String(language)));
        source = String(feature.name ?? source);
      }
    }
  }
  if (fixed.size === 0) return null;
  return { fixed: [...fixed], source };
}

export function getCoreLanguageChoice(raceDetail: RaceLanguageDetailLike | null) {
  if (raceDetail?.languageChoice || !raceDetail?.coreLanguageChoice) return null;
  const { fixed, count, from } = raceDetail.coreLanguageChoice;
  return { fixed, choose: count, from: from.map(normalizeLanguageName), source: "Core Rules" };
}
