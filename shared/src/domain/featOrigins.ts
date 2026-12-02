import { progressionOccurrenceId, type ProgressionSelectionOccurrence } from "./progressionOwnership";
import { applyCharacterBuildCommand, buildRecordId, projectCharacterBuild, type CharacterBuild } from "./characterBuild";

export type FeatSource = "sheet" | "class-feature" | "invocation" | "legacy" | "species" | "background" | "level-up";
export interface FeatOrigin {
  featId: string;
  source: FeatSource;
  sourceKey: string;
  classEntryId: string | null;
  classLevel: number | null;
  characterLevel: number | null;
}
type Data = Record<string, any>;
const array = (value: unknown): any[] => Array.isArray(value) ? value : [];

/** Missing historical evidence stays unknown; new sheet additions carry explicit records. */
export function normalizeExtraFeatOrigins<T extends Data>(data: T): T {
  if (!Array.isArray(data.extraFeatIds) || (data.progressionSelectionOccurrences != null && !Array.isArray(data.progressionSelectionOccurrences))) return data;
  const original = array(data.progressionSelectionOccurrences) as ProgressionSelectionOccurrence[];
  if (original.some((entry) => !entry || typeof entry !== "object")) return data;
  const invocationIds = new Set(Object.entries(data.chosenFeatOptions ?? {}).filter(([key]) => key.startsWith("invocation:")).flatMap(([, values]) => array(values)));
  const next = original.map((entry) => {
    if (entry.kind !== "extra-feat" || entry.featSource) return entry;
    const key = typeof entry.sourceKey === "string" ? entry.sourceKey : "";
    const featSource = key.endsWith(":class-feature-feats") ? "class-feature"
      : key.endsWith(":invocation-feats") || invocationIds.has(entry.valueId) ? "invocation"
      : key === "sheet:added-feat" ? "sheet" : "legacy";
    return { ...entry, featSource } as ProgressionSelectionOccurrence;
  });
  for (const featId of data.extraFeatIds.filter((id: unknown): id is string => typeof id === "string")) {
    if (next.some((entry) => entry.kind === "extra-feat" && entry.valueId === featId)) continue;
    const sourceKey = "legacy:unknown-feat-source";
    next.push({ occurrenceId: progressionOccurrenceId({ kind: "extra-feat", valueId: featId, sourceKey }),
      kind: "extra-feat", valueId: featId, sourceKey, featSource: "legacy", classEntryId: null, classLevel: null, characterLevel: null });
  }
  return next.length === original.length && next.every((entry, index) => entry === original[index])
    ? data : { ...data, progressionSelectionOccurrences: next };
}

export function addSheetFeat(data: Data, featId: string, abilityChoices: string[], level: number): Data {
  if (data.characterBuild) {
    const build = data.characterBuild as CharacterBuild;
    const id = buildRecordId("feat", "sheet", featId);
    if (build.records.some((entry) => entry.id === id)) return data;
    return projectCharacterBuild({ ...data, characterBuild: applyCharacterBuildCommand(build, { type: "set-record", record: {
      id, kind: "feat", source: { kind: "sheet", ownerId: "sheet" }, value: { featId, abilityChoices, addedAtLevel: level },
    } }) });
  }
  const current = array(data.extraFeatIds);
  if (current.includes(featId)) return data;
  const sourceKey = "sheet:added-feat";
  const occurrence: ProgressionSelectionOccurrence = {
    occurrenceId: progressionOccurrenceId({ kind: "extra-feat", valueId: featId, sourceKey }), kind: "extra-feat", valueId: featId,
    sourceKey, featSource: "sheet", classEntryId: null, classLevel: null, characterLevel: level,
  };
  return { ...data, extraFeatIds: [...current, featId],
    extraFeatAbilityChoices: { ...data.extraFeatAbilityChoices, ...(abilityChoices.length ? { [featId]: abilityChoices } : {}) },
    progressionSelectionOccurrences: [...array(data.progressionSelectionOccurrences), occurrence] };
}

export function featOrigins(data: Data, featId: string): FeatOrigin[] {
  if (data.characterBuild) data = projectCharacterBuild(data);
  const origins: FeatOrigin[] = [];
  const add = (source: FeatSource, sourceKey: string, entry: Data = {}) => origins.push({ featId, source, sourceKey,
    classEntryId: entry.classEntryId ?? null, classLevel: entry.classLevel ?? null, characterLevel: entry.characterLevel ?? null });
  if (data.chosenRaceFeatId === featId) add("species", `species:${data.raceId ?? ""}`);
  if (data.chosenBgOriginFeatId === featId) add("background", `background:${data.bgId ?? ""}`);
  for (const [feature, id] of Object.entries(data.chosenClassFeatIds ?? {})) if (id === featId) {
    add("class-feature", `classfeat:${feature}`, data.chosenClassFeatSources?.[feature]);
  }
  for (const entry of array(data.chosenLevelUpFeats)) if (entry?.featId === featId) add("level-up", entry.sourceFeatureId ?? `levelupfeat:${entry.level}`, entry);
  const normalized = normalizeExtraFeatOrigins(data);
  for (const entry of array(normalized.progressionSelectionOccurrences)) {
    if (entry.kind === "extra-feat" && entry.valueId === featId && array(data.extraFeatIds).includes(featId)) add(entry.featSource ?? "legacy", entry.sourceKey, entry);
  }
  return origins;
}

export function canRemoveSheetFeat(data: Data, featId: string): boolean {
  if (data.characterBuild) return (data.characterBuild as CharacterBuild).records.some((entry) => entry.kind === "feat" && entry.source.kind === "sheet" && !entry.parentId && (entry.value as Data).featId === featId);
  if (!array(data.extraFeatIds).includes(featId)) return false;
  const records = array(normalizeExtraFeatOrigins(data).progressionSelectionOccurrences)
    .filter((entry) => entry.kind === "extra-feat" && entry.valueId === featId);
  return records.length > 0 && records.every((entry) => !entry.classEntryId && (entry.featSource === "sheet" || entry.featSource === "legacy"));
}

export function removeSheetFeat(data: Data, featId: string): Data {
  if (data.characterBuild) {
    let build = data.characterBuild as CharacterBuild;
    const removable = build.records.filter((entry) => entry.kind === "feat" && entry.source.kind === "sheet" && !entry.parentId && (entry.value as Data).featId === featId);
    if (!removable.length) return data;
    for (const entry of removable) build = applyCharacterBuildCommand(build, { type: "remove-record", id: entry.id });
    return projectCharacterBuild({ ...data, characterBuild: build });
  }
  if (!canRemoveSheetFeat(data, featId)) return data;
  const choices = { ...data.extraFeatAbilityChoices }; delete choices[featId];
  return { ...data, extraFeatIds: array(data.extraFeatIds).filter((id) => id !== featId), extraFeatAbilityChoices: choices,
    progressionSelectionOccurrences: array(data.progressionSelectionOccurrences).filter((entry) => entry.kind !== "extra-feat" || entry.valueId !== featId) };
}
