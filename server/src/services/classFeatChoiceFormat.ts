import { canonicalizeClassFeatChoices, classFeatChoiceDefinitions, pruneClassFeatChoices } from "@beholden/shared/domain/classFeatChoices";
import type { Db } from "../lib/db.js";
import { classFeatureChoiceDefinitions, tagClassFeatureChoices, normalizeClassOptionChoices, classFeatureSelectionConflicts } from "@beholden/shared/domain/classFeatureChoices";
import { foldClassFeatureChoiceKeys } from "@beholden/shared/domain/classFeatureChoiceKeys";
import { projectInvocationSelections } from "@beholden/shared/domain/invocationSelections";
export function normalizeClassFeatChoiceFormat(db: Db, data: Record<string, any>, ruleset: string): Record<string, any> {
  if (!data) return data;
  // Leave structurally invalid ownership data to the request validator; only repair known facts.
  if (data.progressionSelectionOccurrences != null && (!Array.isArray(data.progressionSelectionOccurrences)
    || data.progressionSelectionOccurrences.some((entry: unknown) => !entry || typeof entry !== "object"))) return data;
  const contexts = (Array.isArray(data.classes) ? data.classes : []).flatMap((entry: any) => {
    if (!entry?.classId || !entry.id) return [];
    const row = db.prepare("SELECT data_json FROM compendium_classes WHERE id=? AND ruleset=?").get(entry.classId, ruleset) as { data_json: string } | undefined;
    if (!row) return [];
    try { return [{ detail: JSON.parse(row.data_json), owner: entry.id as string, level: entry.level as number, subclass: entry.subclass }]; }
    catch { return []; }
  });
  const loadedOwners = new Set(contexts.map((context) => context.owner));
  const selectionConflicts: Array<{ key: string; label: string }> = [];
  const choiceDefinitions: ReturnType<typeof classFeatureChoiceDefinitions> = [];
  const definitions: ReturnType<typeof classFeatChoiceDefinitions> = [];
  for (const context of contexts) {
    const { detail, owner, level, subclass } = context;
    if (data.chosenFeatureChoices) data = { ...data, chosenFeatureChoices: foldClassFeatureChoiceKeys(data.chosenFeatureChoices, detail.levels ?? []) };
    selectionConflicts.push(...classFeatureSelectionConflicts(data, detail, level, subclass));
    data = normalizeClassOptionChoices(data, detail, owner, level, false, contexts);
    choiceDefinitions.push(...classFeatureChoiceDefinitions(detail, owner).filter((def) => def.classLevel <= level));
    definitions.push(...classFeatChoiceDefinitions(detail, owner, subclass ?? null).filter((def) => def.classLevel <= level));
  }

  // Older creators and editors stamped the current build level, even for older
  // picks. Those records cannot prove acquisition history. Future Level Up saves
  // explicitly distinguish their real acquisition events from build snapshots.
  if (Array.isArray(data.progressionSelectionOccurrences)) data = { ...data, progressionSelectionOccurrences: data.progressionSelectionOccurrences.map((entry: any) =>
    entry.kind === "invocation" && entry.classEntryId && entry.acquisitionSource !== "level-up"
      ? { ...entry, classLevel: null, characterLevel: null } : entry) };
  let next = projectInvocationSelections(tagClassFeatureChoices(canonicalizeClassFeatChoices(data, definitions), choiceDefinitions));
  for (const entry of Array.isArray(data.classes) ? data.classes : []) {
    // Only proven canonical grants are revoked; unknown legacy feats remain unknown.
    if (loadedOwners.has(entry?.id))
      next = pruneClassFeatChoices(next, entry.id, definitions.filter((definition) => definition.classEntryId === entry.id));
  }
  return selectionConflicts.length || data.classFeatureChoiceConflicts ? { ...next, classFeatureChoiceConflicts: selectionConflicts } : next;
}
export function migrateClassFeatChoiceFormat(db: Db): boolean {
  for (const row of db.prepare("SELECT id,ruleset,character_data_json FROM user_characters").all() as Array<{ id: string; ruleset: string; character_data_json: string | null }>) {
    let data: Record<string, any>;
    try { data = JSON.parse(row.character_data_json ?? "{}"); } catch { return false; }
    const next = normalizeClassFeatChoiceFormat(db, data, row.ruleset);
    if (next !== data) db.prepare("UPDATE user_characters SET character_data_json=? WHERE id=?").run(JSON.stringify(next), row.id);
  }
  return true;
}
