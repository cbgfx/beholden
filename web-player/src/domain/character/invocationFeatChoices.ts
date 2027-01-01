import { featCategoryMatches, selectableFeats, withoutTakenFeats } from "./featCatalog";

export type InvocationFeatChoiceEntry = {
  key: string;
  title: string;
  sourceLabel: string;
  count: number;
  options: Array<{ id: string; name: string }>;
  sourceKind?: "class-feature";
  classLevel?: number;
  readOnly?: boolean;
  replacement?: boolean;
};

type InvocationLike = {
  id: string;
  name: string;
  effects?: unknown[];
};

type FeatSummaryLike = {
  id: string;
  name: string;
  category?: string | null;
  repeatable?: boolean;
  noneOfFeats?: string[];
  aliasOf?: string | null;
};

/** Feats granted directly by a class feature, including a multiclass Fighter's first style. */
export function getClassFeatureFeatChoices(
  levels: Array<{ level: number; features: Array<{ id?: string; name: string; choices?: Array<{ kind: string; category?: string; replace?: boolean; count?: number }> }> }>,
  classEntryId: string, classLevel: number, feats: FeatSummaryLike[],
  ownedFeatIds: string[] = [], selectedOptions: Record<string, string[]> = {},
): InvocationFeatChoiceEntry[] {
  const categories: Record<string, string> = { F: "fighting_style", O: "origin", G: "general", E: "epic_boon" };
  const choices = levels.filter((level) => level.level <= classLevel).flatMap((level) => level.features.flatMap((feature) =>
    (feature.choices ?? []).flatMap((choice, index) => choice.kind === "feat" ? [{
      key: `classfeatgrant:${classEntryId}:${level.level}:${feature.id ?? feature.name}:${index}`,
      title: choice.category === "F" ? "Fighting Style" : "Class Feat",
      sourceLabel: feature.name, count: choice.count ?? 1, classLevel: level.level, sourceKind: "class-feature" as const,
      readOnly: level.level < classLevel && !choice.replace,
      replacement: level.level < classLevel && choice.replace === true,
      options: selectableFeats(feats, Object.values(selectedOptions).flat()).filter((feat) => featCategoryMatches(feat.category, categories[choice.category ?? ""] ?? choice.category)),
    }] : []),
  ));
  return choices.map((choice) => {
    const ownedElsewhere = new Set([...ownedFeatIds, ...Object.entries(selectedOptions)
      .filter(([key]) => key !== choice.key && (key.startsWith("classfeatgrant:") || key.startsWith("invocation:")))
      .flatMap(([, values]) => values)]);
    return { ...choice, options: choice.options.filter((feat) => feat.repeatable || !ownedElsewhere.has(feat.id)) };
  });
}

export function getInvocationFeatChoices(
  invocations: InvocationLike[],
  selectedInvocationIds: string[],
  feats: FeatSummaryLike[],
  /** Feats from the species, background, class or level-ups; not the ones these invocations grant. */
  takenElsewhere: Array<string | null | undefined> = [],
  selectedOptions: Record<string, string[]> = {},
): InvocationFeatChoiceEntry[] {
  const selectedCounts = new Map<string, number>();
  for (const id of selectedInvocationIds) selectedCounts.set(id, (selectedCounts.get(id) ?? 0) + 1);
  return invocations.flatMap((invocation) => {
    const copies = selectedCounts.get(invocation.id) ?? 0;
    if (copies === 0) return [];
    return (invocation.effects ?? []).flatMap((rawEffect) => {
      const effect = rawEffect as Record<string, unknown>;
      if (effect?.type !== "feat_choice" || effect.mode !== "learn") return [];
      const countRecord = effect.count as Record<string, unknown> | undefined;
      if (countRecord?.kind !== "fixed" || !Number.isInteger(countRecord.value) || Number(countRecord.value) < 1) return [];
      const choiceId = String(effect.choiceId ?? "").trim();
      if (!choiceId) return [];
      const key = `invocation:${choiceId}`;
      const picked = selectedOptions[key] ?? [];
      // With two copies of the invocation, the picks can't conflict with each other either.
      const taken = Number(countRecord.value) * copies > 1 ? [...takenElsewhere, ...picked] : takenElsewhere;
      const matchingFeats = withoutTakenFeats(selectableFeats(feats), taken, picked).filter((feat) => featCategoryMatches(feat.category, effect.category));
      return [{
        key,
        title: "Invocation Feat",
        sourceLabel: invocation.name.replace(/^Invocation:\s*/i, "").trim(),
        count: Number(countRecord.value) * copies,
        options: matchingFeats.sort((a, b) => a.name.localeCompare(b.name)),
      }];
    });
  });
}

export function selectedInvocationFeatIds(
  choices: InvocationFeatChoiceEntry[],
  selectedOptions: Record<string, string[]>,
): string[] {
  const allowed = new Map(choices.map((choice) => [choice.key, new Set(choice.options.map((option) => option.id))]));
  return Array.from(new Set(choices.flatMap((choice) =>
    (selectedOptions[choice.key] ?? []).filter((id) => allowed.get(choice.key)?.has(id)).slice(0, choice.count)
  )));
}

export function reconcileInvocationExtraFeatIds(
  existingExtraFeatIds: string[],
  formerlyInvocationOwnedIds: string[],
  selectedInvocationOwnedIds: string[],
): string[] {
  const formerlyOwned = new Set(formerlyInvocationOwnedIds);
  return Array.from(new Set([
    ...existingExtraFeatIds.filter((id) => !formerlyOwned.has(id)),
    ...selectedInvocationOwnedIds,
  ]));
}
