import type { CharacterClassEntry } from "./characterClasses";
import { reduceCharacterBuildLevel } from "./characterBuildReduction";
import { projectInvocationSelections } from "./invocationSelections";
import { removeClassProgressionOccurrences, type ProgressionReplacementEvent, type ProgressionSelectionOccurrence } from "./progressionOwnership";
import { removeHpProgressionClassLevel } from "./progressionHp";

type Tagged = { classEntryId?: string | null; sourceKey?: string | null; level?: number | null; [key: string]: unknown };

export function buildClassLevelReduction(args: {
  classEntryId: string;
  classes: CharacterClassEntry[];
  characterData: Record<string, any>;
  level: number;
  hpMax: number;
  hpCurrent: number;
  abilityScores?: Record<string, number | null | undefined>;
  invocationDetails?: Array<{ id: string; prerequisite?: { level?: number; talent?: string; pactBoon?: string } | null }>;
}): { level: number; hpMax: number; hpCurrent: number; className?: string; abilityScores: Record<string, number>; characterData: Record<string, unknown> } | { error: string } {
  if (args.characterData.characterBuild) return reduceCharacterBuildLevel(args);
  const selected = args.classes.find((entry) => entry.id === args.classEntryId);
  if (!selected) return { error: "The selected class no longer exists." };
  if (args.level <= 1) return { error: "A character must retain at least one level." };
  const targetClassLevel = selected.level - 1;
  // Undo replacements made at the removed level before revoking that level's grants.
  const swaps = Array.isArray(args.characterData.classChoiceReplacementHistory) ? args.characterData.classChoiceReplacementHistory : [];
  for (const swap of [...swaps].reverse()) {
    if (swap.classEntryId !== selected.id || swap.classLevel <= targetClassLevel) continue;
    if (swap.kind === "optional") {
      if (JSON.stringify(args.characterData.chosenFeatureChoices?.[swap.key] ?? []) !== JSON.stringify(swap.afterChoices)) continue;
      const entries = (args.characterData.progressionSelectionOccurrences ?? []).filter((entry: ProgressionSelectionOccurrence) => !(swap.added ?? []).some((added: ProgressionSelectionOccurrence) => added.occurrenceId === entry.occurrenceId));
      for (const entry of swap.removed ?? []) if (!entries.some((kept: ProgressionSelectionOccurrence) => kept.occurrenceId === entry.occurrenceId)) entries.push(entry);
      const replaceNames = (values: string[]) => [...new Set([...(values ?? []).filter((name) => !swap.after.includes(name)), ...swap.before])];
      const sources = { ...args.characterData.classFeatureChoiceSources };
      if (sources[swap.key]) sources[swap.key] = { ...sources[swap.key], selectionNames: swap.before };
      args = { ...args, characterData: { ...args.characterData, progressionSelectionOccurrences: entries,
        chosenFeatureChoices: { ...args.characterData.chosenFeatureChoices, [swap.key]: swap.beforeChoices },
        classFeatureChoiceSources: sources, chosenOptionals: replaceNames(args.characterData.chosenOptionals), selectedFeatureNames: replaceNames(args.characterData.selectedFeatureNames) } };
      continue;
    }
    if (JSON.stringify(args.characterData.chosenFeatOptions?.[swap.key] ?? []) !== JSON.stringify(swap.after)) continue;
    const options = { ...args.characterData.chosenFeatOptions, [swap.key]: swap.before };
    const entries = (args.characterData.progressionSelectionOccurrences ?? []).filter((entry: ProgressionSelectionOccurrence) => !(swap.added ?? []).some((added: ProgressionSelectionOccurrence) => added.occurrenceId === entry.occurrenceId));
    for (const entry of swap.removed ?? []) if (!entries.some((kept: ProgressionSelectionOccurrence) => kept.occurrenceId === entry.occurrenceId)) entries.push(entry);
    const granted = Object.entries(options).filter(([key]) => key.startsWith("classfeatgrant:")).flatMap(([, value]) => Array.isArray(value) ? value : []);
    const extras = (args.characterData.extraFeatIds ?? []).filter((id: string) => !swap.after.includes(id) || granted.includes(id) || entries.some((entry: ProgressionSelectionOccurrence) => entry.kind === "extra-feat" && entry.valueId === id));
    args = { ...args, characterData: { ...args.characterData, chosenFeatOptions: options, progressionSelectionOccurrences: entries, extraFeatIds: [...new Set([...extras, ...swap.before])] } };
  }
  args = { ...args, characterData: { ...args.characterData, classChoiceReplacementHistory: swaps.filter((swap: any) => swap.classEntryId !== selected.id || swap.classLevel <= targetClassLevel) } };

  const nextClasses = targetClassLevel === 0
    ? args.classes.filter((entry) => entry.id !== selected.id)
    : args.classes.map((entry) => entry.id === selected.id ? { ...entry, level: targetClassLevel } : entry);
  if (!nextClasses.length) return { error: "A character must retain at least one class." };
  const targetLevel = args.level - 1;
  const removedFeatEntries = (Array.isArray(args.characterData.chosenLevelUpFeats) ? args.characterData.chosenLevelUpFeats : [])
    .filter((entry: any) => entry.classEntryId === selected.id && Number(entry.classLevel ?? entry.level) > targetClassLevel);
  const constitutionDecrease = removedFeatEntries.reduce((sum: number, entry: any) => sum + Math.max(0, Number(entry.abilityBonuses?.con) || 0), 0);
  const allFeatEntries = Array.isArray(args.characterData.chosenLevelUpFeats) ? args.characterData.chosenLevelUpFeats : [];
  const rawHpEffects = Array.isArray(args.characterData.progressionHpEffects) ? args.characterData.progressionHpEffects : [];
  const hpEffects = rawHpEffects.length > 0 ? rawHpEffects : allFeatEntries.map((entry: any) => ({ sourceKey: entry.sourceFeatureId ?? entry.featId, multiplier: entry.hitPointMaxBonusPerLevel, classEntryId: entry.classEntryId, classLevel: entry.classLevel ?? entry.level }));
  const retainedHpEffects = hpEffects.filter((effect: any) => effect.classEntryId !== selected.id || Number(effect.classLevel) <= targetClassLevel);
  const featureHpBefore = hpEffects.reduce((sum: number, effect: any) => sum + Math.max(0, Number(effect.multiplier) || 0) * args.level, 0);
  const retainedFeatEntries = allFeatEntries.filter((entry: any) => entry.classEntryId !== selected.id || Number(entry.classLevel ?? entry.level) <= targetClassLevel);
  const featureHpAfter = retainedHpEffects.reduce((sum: number, effect: any) => sum + Math.max(0, Number(effect.multiplier) || 0) * targetLevel, 0);
  const removedFeatureHp = Math.max(0, featureHpBefore - featureHpAfter);
  const reversedHp = removeHpProgressionClassLevel(args.characterData.hpProgressionHistory, selected.id, selected.level, constitutionDecrease);
  if (!reversedHp) return { error: "This class level cannot be removed safely because its exact per-level HP record is missing." };
  const removedHp = args.hpMax - reversedHp.hpMax;
  let occurrences = removeClassProgressionOccurrences(
    Array.isArray(args.characterData.progressionSelectionOccurrences) ? args.characterData.progressionSelectionOccurrences : [],
    selected.id, targetClassLevel,
  );
  const invocationDetails = new Map((args.invocationDetails ?? []).map((detail) => [detail.id, detail]));
  // Unknown acquisition history is retained only while the invocation remains legal.
  let changed = true;
  while (changed) {
    const before = occurrences.length;
    const selectedIds = occurrences.filter((entry) => entry.kind === "invocation" && entry.classEntryId === selected.id).map((entry) => entry.valueId);
    occurrences = occurrences.filter((entry) => {
      if (entry.kind !== "invocation" || entry.classEntryId !== selected.id) return true;
      const prerequisite = invocationDetails.get(entry.valueId)?.prerequisite;
      return (prerequisite?.level ?? 0) <= targetClassLevel && (!prerequisite?.talent || selectedIds.includes(prerequisite.talent));
    });
    changed = occurrences.length !== before;
  }
  const removedOccurrenceIds = new Set((args.characterData.progressionSelectionOccurrences ?? [])
    .filter((entry: ProgressionSelectionOccurrence) => !occurrences.some((kept) => kept.occurrenceId === entry.occurrenceId))
    .map((entry: ProgressionSelectionOccurrence) => entry.occurrenceId));
  const keepTagged = (value: unknown) => (Array.isArray(value) ? value : []).filter((entry: Tagged) => {
    if (!entry || typeof entry !== "object") return true;
    const owned = entry.classEntryId === selected.id || entry.sourceKey === `class:${selected.id}`;
    return !owned || (targetClassLevel > 0 && (entry.level == null || Number(entry.level) <= targetClassLevel));
  });
  const proficiencies = { ...(args.characterData.proficiencies ?? {}) };
  for (const key of Object.keys(proficiencies)) if (key !== "invocations") proficiencies[key] = keepTagged(proficiencies[key]);
  const classSpellSelections = { ...(args.characterData.classSpellSelections ?? {}) };
  if (targetClassLevel === 0) delete classSpellSelections[selected.id];
  const chosenLevelUpFeats = retainedFeatEntries;
  const acquisitionLevels = { ...(args.characterData.acquisitionLevels ?? {}) };
  const replacementEvents = (Array.isArray(args.characterData.progressionReplacementEvents) ? args.characterData.progressionReplacementEvents : [])
    .filter((event: ProgressionReplacementEvent) => event.classEntryId !== selected.id || event.classLevel <= targetClassLevel)
    .filter((event: ProgressionReplacementEvent) => !removedOccurrenceIds.has(event.addedOccurrenceId));
  const selectedClassOccurrences = (kind: string) => occurrences.filter((entry) => entry.kind === kind && entry.classEntryId === selected.id).map((entry) => entry.valueId);
  // Untracked sheet/legacy choices have no class ownership to revoke. Remove
  // only grants whose occurrence was actually removed by this reduction.
  const retainedValues = (kind: string, values: unknown): string[] => {
    const kept = occurrences.filter((entry) => entry.kind === kind).map((entry) => entry.valueId);
    const removed = new Set((args.characterData.progressionSelectionOccurrences ?? [])
      .filter((entry: ProgressionSelectionOccurrence) => entry.kind === kind && removedOccurrenceIds.has(entry.occurrenceId))
      .map((entry: ProgressionSelectionOccurrence) => entry.valueId));
    return [...new Set([...(Array.isArray(values) ? values : []).filter((id) => !removed.has(id) || kept.includes(id)), ...kept])];
  };
  const abilityScores = { ...(args.abilityScores ?? {}) } as Record<string, number>;
  const removedClassFeatKeys = new Set(Object.entries(args.characterData.chosenClassFeatSources ?? {}).filter(([, value]) => {
    const source = value as { classEntryId?: string; classLevel?: number };
    return source.classEntryId === selected.id && Number(source.classLevel) > targetClassLevel;
  }).map(([key]) => key));
  for (const feat of removedFeatEntries) for (const [ability, bonus] of Object.entries(feat.abilityBonuses ?? {})) {
    abilityScores[ability] = Math.max(1, Number(abilityScores[ability] ?? 10) - Math.max(0, Number(bonus) || 0));
  }
  const nextData: Record<string, unknown> = {
    ...args.characterData, classes: nextClasses, hpProgressionHistory: reversedHp.history,
    classSpellSelections, chosenLevelUpFeats, acquisitionLevels, proficiencies,
    ...(args.characterData.chosenClassFeatIds ? { chosenClassFeatIds: Object.fromEntries(Object.entries(args.characterData.chosenClassFeatIds).filter(([key]) => !removedClassFeatKeys.has(key))) } : {}),
    ...(args.characterData.chosenClassFeatSources ? { chosenClassFeatSources: Object.fromEntries(Object.entries(args.characterData.chosenClassFeatSources).filter(([key]) => !removedClassFeatKeys.has(key))) } : {}),
    progressionSelectionOccurrences: occurrences, progressionReplacementEvents: replacementEvents,
    progressionHpEffects: retainedHpEffects,
    chosenFeatOptions: Object.fromEntries(Object.entries(args.characterData.chosenFeatOptions ?? {}).filter(([key]) => {
      if ([...removedClassFeatKeys].some((feature) => key.startsWith(`classfeat:${feature}:`))) return false;
      const prefix = `classfeatgrant:${selected.id}:`;
      return !key.startsWith(prefix) || Number(key.slice(prefix.length).split(":")[0]) <= targetClassLevel;
    })),
    chosenOptionals: retainedValues("optional", args.characterData.chosenOptionals),
    extraFeatIds: retainedValues("extra-feat", args.characterData.extraFeatIds),
  };
  const removedChoices = new Set(Object.entries(args.characterData.classFeatureChoiceSources ?? {}).filter(([, raw]) => {
    const source = raw as { classEntryId?: string; classLevel?: number };
    return source.classEntryId === selected.id && Number(source.classLevel) > targetClassLevel;
  }).map(([key]) => key));
  if (removedChoices.size) {
    const retainedNames = new Set<string>(Object.entries(args.characterData.classFeatureChoiceSources ?? {}).filter(([key]) => !removedChoices.has(key)).flatMap(([, source]) => (source as { selectionNames?: string[] }).selectionNames ?? []));
    const names = new Set<string>([...removedChoices].flatMap((key) => args.characterData.classFeatureChoiceSources[key]?.selectionNames ?? []));
    nextData.chosenOptionals = (nextData.chosenOptionals as string[]).filter((name) => !names.has(name) || retainedNames.has(name));
    nextData.selectedFeatureNames = (args.characterData.selectedFeatureNames ?? []).filter((name: string) => !names.has(name) || retainedNames.has(name));
    nextData.chosenFeatureChoices = Object.fromEntries(Object.entries(args.characterData.chosenFeatureChoices ?? {}).filter(([key]) => !removedChoices.has(key)));
    nextData.classFeatureChoiceSources = Object.fromEntries(Object.entries(args.characterData.classFeatureChoiceSources ?? {}).filter(([key]) => !removedChoices.has(key)));
  }
  for (const entry of args.characterData.progressionSelectionOccurrences ?? []) {
    const prefix = entry.kind === "optional" ? "optional:" : entry.kind === "extra-feat" ? "extraFeat:" : null;
    if (!prefix || !removedOccurrenceIds.has(entry.occurrenceId)) continue;
    if (!occurrences.some((kept) => kept.kind === entry.kind && kept.valueId === entry.valueId)) delete acquisitionLevels[prefix + entry.valueId];
  }
  const activeOptionalNames = new Set(nextData.chosenOptionals as string[]);
  for (const key of Object.keys(acquisitionLevels)) if (key.startsWith("optional:") && !activeOptionalNames.has(key.slice("optional:".length))) delete acquisitionLevels[key];
  for (const [key, raw] of Object.entries(nextData.classFeatureChoiceSources ?? {})) {
    const source = raw as { classEntryId?: string; classLevel?: number; category?: string; selectionNames?: string[] };
    if (removedChoices.has(key) || source.category !== "option") continue;
    for (const name of source.selectionNames ?? []) acquisitionLevels[`optional:${name}`] = source.classLevel;
  }
  if (targetClassLevel > 0 && (selectedClassOccurrences("invocation").length || (args.characterData.progressionSelectionOccurrences ?? []).some((entry: ProgressionSelectionOccurrence) => entry.kind === "invocation" && entry.classEntryId === selected.id))) {
    const selection = { ...(classSpellSelections[selected.id] ?? {}), chosenInvocations: selectedClassOccurrences("invocation") };
    classSpellSelections[selected.id] = selection;
  }
  // Include the removed owner's empty selection while revoking its projected powers.
  const projected = projectInvocationSelections<Record<string, any>>({ ...nextData, classes: args.classes,
    classSpellSelections: { ...classSpellSelections, ...(targetClassLevel === 0 ? { [selected.id]: { chosenInvocations: [] } } : {}) } });
  nextData.proficiencies = projected.proficiencies;
  return {
    level: targetLevel, hpMax: reversedHp.hpMax,
    hpCurrent: Math.max(0, Math.min(reversedHp.hpMax + featureHpAfter, args.hpCurrent - Math.max(0, removedHp) - removedFeatureHp)),
    ...(args.classes[0]?.id === selected.id && targetClassLevel === 0 ? { className: nextClasses[0]?.className ?? "Class" } : {}),
    abilityScores, characterData: nextData,
  };
}
