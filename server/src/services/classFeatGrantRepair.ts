import { classFeatureSubclassMatch } from "@beholden/shared/domain/classFeatChoices";
import { progressionOccurrenceId } from "@beholden/shared/domain/progressionOwnership";
import { foldClassFeatureChoiceKeys } from "@beholden/shared/domain/classFeatureChoiceKeys";
import type { Db } from "../lib/db.js";

/** Repairs the mismatched grant keys written when multiclassing used the primary class's id.
 * Only an existing grant key plus a unique canonical owner is evidence; sheet feats are untouched. */
export function repairClassFeatGrantOwnership(db: Db, data: Record<string, any>, ruleset: string): Record<string, any> {
  if ((data.classes != null && (!Array.isArray(data.classes) || data.classes.some((entry: unknown) => !entry || typeof entry !== "object")))
    || (data.extraFeatIds != null && !Array.isArray(data.extraFeatIds))
    || (data.progressionSelectionOccurrences != null && (!Array.isArray(data.progressionSelectionOccurrences)
      || data.progressionSelectionOccurrences.some((entry: unknown) => !entry || typeof entry !== "object")))) return data;
  const classes: Array<Record<string, any>> = Array.isArray(data.classes) ? data.classes : [];
  const options: Record<string, string[]> = { ...data.chosenFeatOptions };
  const occurrences: Array<Record<string, any>> = [...(data.progressionSelectionOccurrences ?? [])];
  let changed = false;
  let featureChoices = data.chosenFeatureChoices;
  if (featureChoices && typeof featureChoices === "object" && !Array.isArray(featureChoices)) for (const entry of classes) {
    if (!entry.classId) continue;
    const row = db.prepare("SELECT data_json FROM compendium_classes WHERE id = ? AND ruleset = ?").get(entry.classId, ruleset) as { data_json: string } | undefined;
    if (!row) continue;
    try { featureChoices = foldClassFeatureChoiceKeys(featureChoices, JSON.parse(row.data_json).levels ?? []); } catch { continue; }
  }
  if (featureChoices !== data.chosenFeatureChoices) changed = true;
  for (const [key, values] of Object.entries(options)) {
    const match = /^classfeatgrant:([^:]+):(\d+):(.+):(\d+)$/.exec(key);
    if (!match || !Array.isArray(values)) continue;
    const [, oldOwner, levelText, featureId, indexText] = match;
    const level = Number(levelText);
    const candidates = classes.filter((entry) => {
      if (!entry.classId || Number(entry.level) < level) return false;
      const row = db.prepare("SELECT data_json FROM compendium_classes WHERE id = ? AND ruleset = ?")
        .get(entry.classId, ruleset) as { data_json: string } | undefined;
      if (!row) return false;
      let detail: Record<string, any>;
      try { detail = JSON.parse(row.data_json); } catch { return false; }
      return (detail.levels ?? []).some((at: any) => at.level === level && (at.features ?? []).some((feature: any) =>
        (feature.id ?? feature.name) === featureId && feature.choices?.[Number(indexText)]?.kind === "feat"
        && (classFeatureSubclassMatch(detail, feature.subclass, entry.subclass) === true)));
    });
    if (candidates.length !== 1) continue;
    const owner = candidates[0]!.id as string;
    if (owner === oldOwner) continue;
    const nextKey = `classfeatgrant:${owner}:${level}:${featureId}:${indexText}`;
    if (options[nextKey] && JSON.stringify(options[nextKey]) !== JSON.stringify(values)) continue;
    options[nextKey] = values;
    delete options[key];
    for (const valueId of values.filter((value) => (data.extraFeatIds ?? []).includes(value))) {
      const sourceKey = `class:${owner}:class-feature-feats`;
      const existing = occurrences.findIndex((entry) => entry.kind === "extra-feat" && entry.valueId === valueId
        && (entry.classEntryId === owner || entry.sourceKey === `class:${oldOwner}:class-feature-feats`));
      const occurrence = { kind: "extra-feat" as const, valueId, sourceKey, classEntryId: owner, classLevel: level,
        characterLevel: existing >= 0 ? occurrences[existing]!.characterLevel ?? null : null,
        occurrenceId: existing >= 0 ? occurrences[existing]!.occurrenceId
          : progressionOccurrenceId({ kind: "extra-feat", valueId, sourceKey, classEntryId: owner, classLevel: level }) };
      if (existing >= 0) occurrences[existing] = occurrence;
      else occurrences.push(occurrence);
    }
    changed = true;
  }
  return changed ? { ...data, ...(featureChoices ? { chosenFeatureChoices: featureChoices } : {}), chosenFeatOptions: options, progressionSelectionOccurrences: occurrences } : data;
}

export function migrateClassFeatGrantOwnership(db: Db): boolean {
  for (const row of db.prepare("SELECT id, ruleset, character_data_json FROM user_characters").all() as Array<{ id: string; ruleset: string; character_data_json: string | null }>) {
    let data: Record<string, any>;
    try { data = JSON.parse(row.character_data_json ?? "{}"); } catch { return false; }
    if (!data || typeof data !== "object") continue;
    const next = repairClassFeatGrantOwnership(db, data, row.ruleset);
    if (next !== data) db.prepare("UPDATE user_characters SET character_data_json = ? WHERE id = ?").run(JSON.stringify(next), row.id);
  }
  return true;
}
