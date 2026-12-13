import type { LevelUpClassDetail, LevelUpResolvedSpellChoiceEntry } from "./LevelUpTypes";
import { featureMatchesSubclass } from "@/views/character-creator/utils/CharacterCreatorClassCoreUtils";

export function getSpellChoiceReplacements({ replacementFeatures, autolevels, nextClassLevel, subclass }: {
  replacementFeatures: Array<{ name: string; replacesSpellChoices?: string[] }>;
  autolevels: LevelUpClassDetail["autolevels"];
  nextClassLevel: number;
  subclass: string;
}): LevelUpResolvedSpellChoiceEntry[] {
  const requested = new Map(replacementFeatures.flatMap((feature) =>
    (feature.replacesSpellChoices ?? []).map((id) => [id, feature.name] as const),
  ));
  return autolevels.flatMap((row) => {
    if (row.level == null || row.level >= nextClassLevel) return [];
    return row.features.filter((feature) => featureMatchesSubclass(feature, subclass)).flatMap((feature) =>
      (feature.choices ?? []).flatMap((choice) => {
        if (choice.kind !== "spell") return [];
        const replacementSource = requested.get(choice.id);
        if (!replacementSource) return [];
        requested.delete(choice.id);
        return [{
          key: `classfeature:${choice.id}`,
          title: `${feature.name} (${replacementSource})`,
          note: "Optional: change this spell, or leave it as-is.",
          sourceLabel: feature.name,
          count: choice.count ?? 1,
          level: choice.level ?? null,
          maxLevel: choice.maxLevel ?? null,
          listNames: choice.lists ?? [],
          schools: choice.school ? [choice.school] : undefined,
        }];
      }),
    );
  });
}
