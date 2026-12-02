import { progressionOccurrenceId } from "./progressionOwnership";
type Data = Record<string, any>;
export type ClassFeatChoiceDefinition = { key: string; featureName: string; classEntryId: string; classLevel: number; featureId: string };
/** undefined means identity is unresolved, so persistence must preserve the evidence. */
export function classFeatureSubclassMatch(detail: Data, featureSubclass: unknown, selectedSubclass: unknown): boolean | undefined {
  const label = (value: any): string => typeof value === "string" ? value.trim() : typeof value?.name === "string" ? value.name.trim() : typeof value?.id === "string" ? value.id.trim() : "";
  const wanted = label(featureSubclass), selected = label(selectedSubclass);
  if (!wanted) return true;
  if (!selected) return undefined;
  if (wanted === selected) return true;
  const options = Object.entries(detail.subclasses?.options ?? {});
  const identity = (value: string) => options.find(([id, option]) => id === value || label(option) === value)?.[0];
  const featureId = identity(wanted), selectedId = identity(selected);
  return featureId && selectedId ? featureId === selectedId : undefined;
}

export function classFeatChoiceDefinitions(detail: Data, classEntryId: string, subclass?: string | null): ClassFeatChoiceDefinition[] {
  return (detail.levels ?? detail.autolevels ?? []).flatMap((row: Data) => (row.features ?? []).filter((feature: Data) => subclass === undefined || classFeatureSubclassMatch(detail, feature.subclass, subclass) !== false).flatMap((feature: Data) =>
    (feature.choices ?? []).flatMap((choice: Data, index: number) => choice.kind === "feat" ? [{ key: `classfeatgrant:${classEntryId}:${row.level}:${feature.id ?? feature.name}:${index}`,
      featureName: feature.name, featureId: feature.id ?? feature.name, classEntryId, classLevel: row.level }] : [])));
}

/** Persist one class-feat grant format. Conflicting historical choices remain intact for an explicit decision. */
export function canonicalizeClassFeatChoices<T extends Data>(data: T, definitions: ClassFeatChoiceDefinition[], resolve = false): T {
  if ((data.chosenClassFeatIds != null && (typeof data.chosenClassFeatIds !== "object" || Array.isArray(data.chosenClassFeatIds)))
    || (data.extraFeatIds != null && !Array.isArray(data.extraFeatIds))
    || (data.progressionSelectionOccurrences != null && (!Array.isArray(data.progressionSelectionOccurrences) || data.progressionSelectionOccurrences.some((entry: unknown) => !entry || typeof entry !== "object")))) return data;
  const ids = { ...data.chosenClassFeatIds }, sources = { ...data.chosenClassFeatSources }, options = { ...data.chosenFeatOptions };
  const conflicts: Record<string, string[]> = {};
  let extra = [...(data.extraFeatIds ?? [])], occurrences = [...(data.progressionSelectionOccurrences ?? [])];
  let changed = Object.keys(data.classFeatChoiceConflicts ?? {}).length > 0;
  const revokedIds = new Set<string>();
  if (resolve) for (const def of definitions) {
    const selected = ids[def.featureName];
    if (typeof selected !== "string" || !selected) continue;
    const prior: string[] = Array.isArray(options[def.key]) ? options[def.key] : [];
    prior.forEach((id) => revokedIds.add(id));
    // Rebuild all edited slots together. A feat moved to an earlier slot must not lose
    // its new occurrence when a later slot revokes the same feat.
    occurrences = occurrences.filter((entry) => entry.kind !== "extra-feat" || entry.featSource !== "class-feature"
      || entry.classEntryId !== def.classEntryId || entry.classLevel !== def.classLevel || !prior.includes(entry.valueId));
  }
  for (const [featureName, featId] of Object.entries(ids)) {
    if (typeof featId !== "string" || !featId) continue;
    const candidates = definitions.filter((def) => def.featureName === featureName && (!sources[featureName]?.classEntryId || def.classEntryId === sources[featureName].classEntryId));
    if (candidates.length !== 1) continue;
    const def = candidates[0]!;
    const prior: string[] = Array.isArray(options[def.key]) ? options[def.key] : [];
    if (!resolve && prior.length && (prior.length !== 1 || prior[0] !== featId)) {
      conflicts[featureName] = [...new Set([featId, ...prior])]; changed = true; continue;
    }
    options[def.key] = [featId];
    for (const [key, value] of Object.entries(options)) if (key.startsWith(`classfeat:${featureName}:`)) {
      options[`extra:${featId}:${key.slice(`classfeat:${featureName}:`.length)}`] = value; delete options[key];
    }
    if (!extra.includes(featId)) extra.push(featId);
    if (!occurrences.some((entry) => entry.kind === "extra-feat" && entry.valueId === featId && entry.classEntryId === def.classEntryId && entry.classLevel === def.classLevel)) {
      const sourceKey = `class:${def.classEntryId}:class-feature-feats`;
      occurrences.push({ occurrenceId: progressionOccurrenceId({ kind: "extra-feat", valueId: featId, sourceKey, classEntryId: def.classEntryId, classLevel: def.classLevel }),
        kind: "extra-feat", valueId: featId, sourceKey, featSource: "class-feature", classEntryId: def.classEntryId, classLevel: def.classLevel, characterLevel: null });
    }
    delete ids[featureName]; delete sources[featureName]; changed = true;
  }
  // Canonical slots also repair missing or incorrectly restamped ownership in older saves.
  for (const def of definitions) for (const featId of Array.isArray(options[def.key]) ? options[def.key] : []) {
    if (!extra.includes(featId)) { extra.push(featId); changed = true; }
    if (occurrences.some((entry) => entry.kind === "extra-feat" && entry.valueId === featId && entry.classEntryId === def.classEntryId && entry.classLevel === def.classLevel)) continue;
    const sourceKey = `class:${def.classEntryId}:class-feature-feats`;
    occurrences.push({ occurrenceId: progressionOccurrenceId({ kind: "extra-feat", valueId: featId, sourceKey, classEntryId: def.classEntryId, classLevel: def.classLevel }),
      kind: "extra-feat", valueId: featId, sourceKey, featSource: "class-feature", classEntryId: def.classEntryId, classLevel: def.classLevel, characterLevel: null });
    changed = true;
  }
  const seen = new Set<string>();
  for (const def of definitions) for (const id of Array.isArray(options[def.key]) ? options[def.key] : []) {
    if (seen.has(id)) { conflicts[def.featureName] = [id]; changed = true; }
    seen.add(id);
  }
  if (resolve) {
    const granted = Object.entries(options).filter(([key]) => key.startsWith("classfeatgrant:")).flatMap(([, value]) => Array.isArray(value) ? value : []);
    extra = extra.filter((id) => !revokedIds.has(id) || granted.includes(id) || occurrences.some((entry) => entry.kind === "extra-feat" && entry.valueId === id));
  }
  return changed ? { ...data, classFeatChoiceConflicts: conflicts, chosenClassFeatIds: ids, chosenClassFeatSources: sources, chosenFeatOptions: options, extraFeatIds: extra, progressionSelectionOccurrences: occurrences } : data;
}

/** The creator's existing controls are a projection of the canonical grants, not a second saved grant. */
export function projectClassFeatChoices(form: Data, definitions: ClassFeatChoiceDefinition[]): Data {
  const ids = { ...form.chosenClassFeatIds }, options = { ...form.chosenFeatOptions }, conflicts = { ...form.classFeatConflicts };
  let changed = false;
  for (const def of definitions) {
    const values: string[] = Array.isArray(options[def.key]) ? options[def.key] : [];
    if (!values.length) continue;
    if (values.length !== 1 || (ids[def.featureName] && ids[def.featureName] !== values[0])) {
      conflicts[def.featureName] = [...new Set([ids[def.featureName], ...values].filter(Boolean))]; ids[def.featureName] = ""; changed = true; continue;
    }
    if (!ids[def.featureName]) { ids[def.featureName] = values[0]; changed = true; }
    for (const [key, value] of Object.entries(options)) if (key.startsWith(`extra:${values[0]}:`)) {
      const projected = `classfeat:${def.featureName}:${key.slice(`extra:${values[0]}:`.length)}`;
      if (!(projected in options)) { options[projected] = value; changed = true; }
    }
  }
  const seen = new Set<string>();
  for (const def of definitions) {
    const id = ids[def.featureName];
    if (!id) continue;
    if (seen.has(id)) { conflicts[def.featureName] = [id]; ids[def.featureName] = ""; changed = true; }
    seen.add(id);
  }
  return changed ? { ...form, chosenClassFeatIds: ids, chosenFeatOptions: options, classFeatConflicts: conflicts } : form;
}
/** Revoke only inactive grants owned by this class; independent sheet/other-class grants survive. */
export function pruneClassFeatChoices<T extends Data>(data: T, owner: string, definitions: ClassFeatChoiceDefinition[]): T {
  const valid = new Set(definitions.map((definition) => definition.key));
  const options = Object.fromEntries(Object.entries(data.chosenFeatOptions ?? {}).filter(([key]) => !key.startsWith(`classfeatgrant:${owner}:`) || valid.has(key)));
  const owned = (entry: Data) => entry.kind === "extra-feat" && entry.classEntryId === owner
    && (entry.featSource === "class-feature" || entry.sourceKey?.endsWith(":class-feature-feats"));
  const active = (entry: Data) => definitions.some((definition) => definition.classLevel === entry.classLevel && (options[definition.key] as string[] | undefined)?.includes(entry.valueId));
  const all: Data[] = data.progressionSelectionOccurrences ?? [];
  const removed = new Set(all.filter((entry) => owned(entry) && !active(entry)).map((entry) => entry.valueId));
  const occurrences = all.filter((entry) => !owned(entry) || active(entry));
  const granted = Object.entries(options).filter(([key]) => key.startsWith("classfeatgrant:")).flatMap(([, values]) => Array.isArray(values) ? values : []);
  return { ...data, chosenFeatOptions: options, progressionSelectionOccurrences: occurrences,
    progressionReplacementEvents: (data.progressionReplacementEvents ?? []).filter((event: Data) => occurrences.some((entry) => entry.occurrenceId === event.addedOccurrenceId)),
    extraFeatIds: (data.extraFeatIds ?? []).filter((id: string) => !removed.has(id) || granted.includes(id) || occurrences.some((entry) => entry.kind === "extra-feat" && entry.valueId === id)) };
}
