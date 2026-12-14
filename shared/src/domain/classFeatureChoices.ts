import { progressionOccurrenceId } from "./progressionOwnership";
import { classFeatureSubclassMatch } from "./classFeatChoices";
type Data = Record<string, any>;
/**
 * A feature can belong to one option of another feature's "selection" choice: the Totem Warrior picks
 * one animal and only that animal's feature applies. Returns "undecided" while nothing is picked, so a
 * sheet can still list the options without counting any of them.
 */
export function featureSelectionState(
  feature: { requiresSelection?: { choiceId: string; option: string } | null },
  chosenFeatureChoices: Record<string, unknown> | null | undefined,
): "chosen" | "rejected" | "undecided" {
  const requirement = feature.requiresSelection;
  if (!requirement) return "chosen";
  const selected = chosenFeatureChoices?.[`classfeature:${requirement.choiceId}`];
  if (!Array.isArray(selected) || selected.length === 0) return "undecided";
  return selected.includes(requirement.option) ? "chosen" : "rejected";
}
export function classFeatureChoiceDefinitions(detail: Data, owner: string): Array<{ key: string; classEntryId: string; classLevel: number; sourceLabel: string; category: string; selectionGroup?: string }> {
  return (detail.levels ?? detail.autolevels ?? []).flatMap((row: Data) => (row.features ?? []).flatMap((feature: Data) =>
    (feature.choices ?? []).flatMap((choice: Data, index: number) => ["selection", "proficiency"].includes(choice.kind) ? [{
      key: `classfeature:${choice.id ?? `${feature.id}:choice:${index}`}`, classEntryId: owner, classLevel: row.level,
      sourceLabel: feature.name, category: choice.category ?? "selection", ...(choice.kind === "selection" ? { selectionGroup: choice.label } : {}),
    }] : [])));
}
export function tagClassFeatureChoices<T extends Data>(data: T, definitions: ReturnType<typeof classFeatureChoiceDefinitions>): T {
  const choices = data.chosenFeatureChoices && typeof data.chosenFeatureChoices === "object" && !Array.isArray(data.chosenFeatureChoices) ? data.chosenFeatureChoices : {};
  const sources = { ...data.classFeatureChoiceSources };
  let changed = false;
  for (const definition of definitions) {
    if (!(definition.key in choices) || sources[definition.key]) continue;
    if (definitions.filter((candidate) => candidate.key === definition.key).length !== 1) continue;
    sources[definition.key] = definition; changed = true;
  }
  const proficiencies = { ...data.proficiencies };
  for (const [category, entries] of Object.entries(proficiencies)) if (Array.isArray(entries)) proficiencies[category] = entries.map((entry: Data) => {
    if (!entry || typeof entry !== "object") return entry;
    if (entry.classEntryId && entry.level != null && entry.sourceKey) return entry;
    const candidates = definitions.filter((definition) => definition.sourceLabel === entry.source && (data.chosenFeatureChoices?.[definition.key] ?? []).includes(entry.name));
    if (candidates.length !== 1 || (entry.classEntryId && entry.classEntryId !== candidates[0]!.classEntryId)) return entry;
    changed = true;
    return { ...entry, sourceKey: candidates[0]!.key, classEntryId: candidates[0]!.classEntryId, level: candidates[0]!.classLevel };
  });
  return changed ? { ...data, classFeatureChoiceSources: sources, ...(data.proficiencies ? { proficiencies } : {}) } : data;
}
export type ClassOptionContext = { detail: Data; owner: string; level: number };

/** An option is acquired with its first feature; later upgrades do not move its grant. */
export function classOptionGroups(detail: Data, level: number): Data[] {
  const features = (detail.levels ?? detail.autolevels ?? []).flatMap((row: Data) => (row.features ?? []).map((feature: Data) => ({ ...feature, level: row.level })));
  const byId = new Map<string, Data>();
  for (const feature of features) if (!byId.has(feature.id)) byId.set(feature.id, feature);
  return (detail.choices ?? []).flatMap((group: Data) => {
    const options = (group.options ?? []).flatMap((option: Data) => {
      const grants = (option.features ?? []).map((id: string) => byId.get(id));
      if (!grants.length || grants.some((feature: Data | undefined) => !feature)) return [];
      const firstLevel = Math.min(...grants.map((feature: Data) => feature.level));
      if (firstLevel > level) return [];
      return [{ ...option, level: firstLevel, allNames: grants.map((feature: Data) => feature.name), names: grants.filter((feature: Data) => feature.level <= level).map((feature: Data) => feature.name) }];
    });
    return options.length >= 2 ? [{ ...group, key: `classchoice:${detail.id}:${group.id}`, level: Math.min(...options.map((option: Data) => option.level)), options }] : [];
  });
}

/** Canonical selections are class-scoped. The shared name list is only a compatibility projection. */
export function normalizeClassOptionChoices<T extends Data>(data: T, detail: Data, owner: string, level: number, resolve = false, contexts: ClassOptionContext[] = [{ detail, owner, level }]): T {
  const choices = { ...data.chosenFeatureChoices }, sources = { ...data.classFeatureChoiceSources };
  const conflicts = { ...data.classOptionChoiceConflicts };
  let names: string[] = [...new Set([...(data.chosenOptionals ?? []), ...(data.unresolvedClassOptionNames ?? [])])], selectedNames: string[] = [...(data.selectedFeatureNames ?? [])];
  let occurrences: Data[] = [...(data.progressionSelectionOccurrences ?? [])];
  const acquisition = { ...data.acquisitionLevels };
  const unresolved = new Set<string>(data.unresolvedClassOptionNames ?? []);
  const allGroups: Data[] = contexts.flatMap((context) => classOptionGroups(context.detail, context.level).map((group) => ({ ...group, owner: context.owner })));
  const multiclass = contexts.length > 1 || (data.classes?.length ?? 0) > 1 || Object.keys(choices).some((key) => key.startsWith("classchoice:") && !key.startsWith(`classchoice:${detail.id}:`));
  for (const group of classOptionGroups(detail, level)) {
    const canonical: string[] = Array.isArray(choices[group.key]) ? choices[group.key] : [];
    const selectionNames: string[] = resolve ? data.chosenOptionals ?? [] : names;
    const projected = group.options.filter((option: Data) => option.names.every((name: string) => selectionNames.includes(name))).map((option: Data) => option.id);
    if (resolve && projected.length === 1) choices[group.key] = projected;
    const accounted = (name: string) => allGroups.some((candidate) => (choices[candidate.key] ?? []).some((id: string) => candidate.options.some((option: Data) => option.id === id && option.names.includes(name))));
    const possibleOwners = (name: string) => new Set(allGroups.filter((candidate) => candidate.options.some((option: Data) => option.names.includes(name))
      && (!(choices[candidate.key]?.length) || candidate.options.some((option: Data) => (choices[candidate.key] ?? []).includes(option.id) && option.names.includes(name)))).map((candidate) => candidate.owner));
    const legacy = projected.filter((id: string) => !multiclass || (contexts.length > 1 && group.options.find((option: Data) => option.id === id).names.every((name: string) => !accounted(name) && possibleOwners(name).size === 1 && possibleOwners(name).has(owner))));
    const ownedNames = new Set<string>((data.progressionSelectionOccurrences ?? []).filter((entry: Data) => entry.kind === "optional" && entry.classEntryId === owner).map((entry: Data) => entry.valueId));
    const owned = group.options.filter((option: Data) => option.names.every((name: string) => ownedNames.has(name))).map((option: Data) => option.id);
    const picks: string[] = resolve ? projected : canonical.length && multiclass ? canonical : canonical.length ? [...new Set([...canonical, ...legacy])] : owned.length ? owned : legacy;
    const allNames = new Set<string>(group.options.flatMap((option: Data) => option.allNames));
    const foreignNames = allGroups.filter((candidate) => candidate.owner !== owner).flatMap((candidate) => candidate.options
      .filter((option: Data) => (choices[candidate.key] ?? []).includes(option.id)).flatMap((option: Data) => option.names));
    const availableNames = new Set<string>(group.options.flatMap((option: Data) => option.names));
    const uncertainNames = [...allNames].filter((name) => availableNames.has(name) && names.includes(name) && !accounted(name)
      && (possibleOwners(name).size > 1 || (multiclass && contexts.length < (data.classes?.length ?? 2))));
    if (resolve && projected.length === 1) for (const name of allNames) {
      if (possibleOwners(name).size || accounted(name)) continue;
      unresolved.delete(name);
      occurrences = occurrences.filter((entry) => entry.kind !== "optional" || entry.valueId !== name || Boolean(entry.classEntryId && entry.classEntryId !== owner));
      delete acquisition[`optional:${name}`];
    }
    for (const name of uncertainNames) unresolved.add(name);
    names = names.filter((name) => !allNames.has(name)); selectedNames = selectedNames.filter((name) => !allNames.has(name));
    names.push(...uncertainNames); selectedNames.push(...uncertainNames);
    delete conflicts[group.name]; // Clear obsolete, unscoped conflict flags.
    if (picks.length > 1) {
      conflicts[group.key] = picks;
      names.push(...group.options.filter((option: Data) => projected.includes(option.id)).flatMap((option: Data) => option.names), ...foreignNames);
      continue;
    }
    delete conflicts[group.key];
    const option = group.options.find((candidate: Data) => candidate.id === picks[0]);
    if (!option) {
      if (resolve) { delete choices[group.key]; delete sources[group.key]; }
      if (uncertainNames.length) conflicts[group.key] = group.options.filter((candidate: Data) => candidate.names.some((name: string) => uncertainNames.includes(name))).map((candidate: Data) => candidate.id);
      names.push(...foreignNames); continue;
    }
    choices[group.key] = [option.id]; names.push(...option.names, ...foreignNames); selectedNames.push(...option.names, ...foreignNames);
    sources[group.key] = { key: group.key, classEntryId: owner, classLevel: option.level, sourceLabel: group.name, category: "option", selectionNames: option.names };
    // Reconcile the actual grant, not the level at which a serializer happened to run.
    occurrences = occurrences.filter((entry) => entry.kind !== "optional" || entry.classEntryId !== owner || !allNames.has(entry.valueId) || option.names.includes(entry.valueId));
    for (const name of option.names) {
      const baselineRecord = (entry: Data) => entry.kind === "optional" && !entry.classEntryId && (entry.sourceKey === "baseline:beta-repair" || String(entry.sourceKey).startsWith("legacy:") || String(entry.sourceKey).startsWith("class:"));
      const existing = occurrences.find((entry) => entry.kind === "optional" && entry.classEntryId === owner && entry.valueId === name)
        ?? (possibleOwners(name).size === 1 ? occurrences.find((entry) => baselineRecord(entry) && entry.valueId === name) : undefined);
      const sourceKey = `class:${owner}:optionals`;
      const next = { ...existing, kind: "optional" as const, valueId: name, sourceKey, classEntryId: owner, classLevel: option.level,
        characterLevel: data.classes?.length === 1 ? option.level : existing?.classLevel === option.level ? existing?.characterLevel ?? null : null };
      const record = { ...next, occurrenceId: existing?.occurrenceId ?? progressionOccurrenceId(next) };
      if (existing) occurrences = occurrences.map((entry) => entry === existing ? record : entry); else occurrences.push(record);
      acquisition[`optional:${name}`] = option.level;
      unresolved.delete(name);
      occurrences = occurrences.filter((entry) => !(baselineRecord(entry) && entry.valueId === name));
    }
    for (const name of allNames) {
      const grants = allGroups.flatMap((candidate) => candidate.options.filter((pick: Data) => (choices[candidate.key] ?? []).includes(pick.id) && pick.names.includes(name)).map((pick: Data) => pick.level));
      if (grants.length) acquisition[`optional:${name}`] = Math.min(...grants);
      else if (!names.includes(name)) delete acquisition[`optional:${name}`];
    }
  }
  return { ...data, unresolvedClassOptionNames: [...unresolved], acquisitionLevels: acquisition, progressionSelectionOccurrences: occurrences, chosenFeatureChoices: choices, classFeatureChoiceSources: sources, chosenOptionals: [...new Set(names)], selectedFeatureNames: [...new Set(selectedNames)], classOptionChoiceConflicts: conflicts };
}

export function projectClassOptionChoices<T extends Data>(form: T, detail: Data, owner: string, level: number, contexts?: ClassOptionContext[]): T {
  const normalized = normalizeClassOptionChoices(form, detail, owner, level, false, contexts);
  const groups = classOptionGroups(detail, level);
  const allNames = new Set<string>(groups.flatMap((group) => group.options.flatMap((option: Data) => option.names)));
  const chosenNames = groups.flatMap((group) => normalized.classOptionChoiceConflicts[group.key] ? [] : group.options
    .filter((option: Data) => (normalized.chosenFeatureChoices[group.key] ?? []).includes(option.id)).flatMap((option: Data) => option.names));
  return { ...normalized, chosenOptionals: [...new Set([...normalized.chosenOptionals.filter((name: string) => !allNames.has(name)), ...chosenNames])],
    classOptionChoiceConflicts: Object.fromEntries(groups.filter((group) => normalized.classOptionChoiceConflicts[group.key]).map((group) => [group.name, normalized.classOptionChoiceConflicts[group.key]])) };
}
export function classFeatureSelectionConflicts(data: Data, detail: Data, level: number, subclass?: string | null): Array<{ key: string; label: string }> {
  const grouped = new Set<string>((detail.choices ?? []).flatMap((group: Data) => group.options.flatMap((option: Data) => option.features)));
  const active = new Set<string>((detail.choices ?? []).flatMap((group: Data) => group.options
    .filter((option: Data) => (data.chosenFeatureChoices?.[`classchoice:${detail.id}:${group.id}`] ?? []).includes(option.id)).flatMap((option: Data) => option.features)));
  const seen = new Map<string, Set<string>>();
  const result: Array<{ key: string; label: string }> = [];
  for (const row of detail.levels ?? detail.autolevels ?? []) {
    if (row.level > level) continue;
    for (const feature of row.features ?? []) {
      if (classFeatureSubclassMatch(detail, feature.subclass, subclass) !== true) continue;
      if (grouped.has(feature.id) && !active.has(feature.id) && !(data.chosenOptionals ?? []).includes(feature.name)) continue;
      for (const choice of feature.choices ?? []) {
        if (choice.kind !== "selection" || !choice.id) continue;
        const key = `classfeature:${choice.id}`, label = String(choice.label ?? choice.id);
        const selected: string[] = data.chosenFeatureChoices?.[key] ?? [];
        const taken = seen.get(label) ?? new Set<string>();
        if (selected.some((value) => taken.has(value)) || new Set(selected).size !== selected.length) result.push({ key, label });
        selected.forEach((value) => taken.add(value)); seen.set(label, taken);
      }
    }
  }
  return result;
}
