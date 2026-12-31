import { BUILD_VIEW_FIELDS, characterBuildProblem, projectCharacterBuild, type CharacterBuild } from "@beholden/shared/domain/characterBuild";
import { withCharacterBuild, type BuildDefinitions } from "@beholden/shared/domain/characterBuildView";
import type { Db } from "../lib/db.js";
import { classOptionGroups } from "@beholden/shared/domain/classFeatureChoices";
import { classFeatChoiceDefinitions } from "@beholden/shared/domain/classFeatChoices";

type Data = Record<string, any>;
/** Preparation is live spell state; every other build fact requires the authored revision. */
export function characterBuildAuthoredSignature(build: unknown): string {
  if (!build || typeof build !== "object") return "";
  const value = build as CharacterBuild;
  const canonical = (input: any): any => Array.isArray(input) ? input.map(canonical) : input && typeof input === "object"
    ? Object.fromEntries(Object.keys(input).sort().map((key) => [key, canonical(input[key])])) : input;
  return JSON.stringify(canonical({ ...value, records: value.records.map((record) => {
    if (record.kind !== "proficiency" || (record.value as Data).category !== "spells") return record;
    const entry = { ...(record.value as Data).entry }; delete entry.prepared;
    return { ...record, value: { ...(record.value as Data), entry } };
  }).sort((a,b)=>a.id.localeCompare(b.id)) }));
}
export function loadCharacterBuildDefinitions(db: Db, data: Data, ruleset: string): BuildDefinitions {
  const classes = data.characterBuild?.classes ?? data.classes ?? [];
  const definitions: BuildDefinitions = { classes: [] };
  const classQuery = db.prepare("SELECT data_json FROM compendium_classes WHERE id=? AND ruleset=?");
  for (const entry of Array.isArray(classes) ? classes : []) {
    if (!entry?.id || !entry.classId) continue;
    const row = classQuery.get(entry.classId, ruleset) as { data_json: string } | undefined;
    if (row) definitions.classes.push({ owner: entry.id, level: entry.level, detail: JSON.parse(row.data_json) });
  }
  const table = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='compendium_class_talents'").get();
  definitions.talents = table ? (db.prepare("SELECT data_json FROM compendium_class_talents WHERE kind IN ('invocation','infusion') AND ruleset=?").all(ruleset) as Array<{ data_json: string }>).flatMap((row) => {
    try { return [JSON.parse(row.data_json)]; } catch { return []; }
  }) : [];
  return definitions;
}

/** Granting levels and owners are compendium facts, not editable display tags. */
export function characterBuildDefinitionProblem(db: Db, data: Data, ruleset: string): string | null {
  const build = data.characterBuild as CharacterBuild;
  const definitions = loadCharacterBuildDefinitions(db, data, ruleset);
  const byId = new Map(build.records.map((entry) => [entry.id, entry]));
  for (const record of build.records) if (record.parentId && ["feat", "proficiency", "hp-effect", "selection"].includes(record.kind)) {
    const parent = byId.get(record.parentId)!;
    if (parent.source.kind === "class" && (record.source.kind !== "class" || record.source.ownerId !== parent.source.ownerId
      || (record.source.classLevel ?? 0) < (parent.source.classLevel ?? 0))) return "A grant must retain its parent's class and cannot predate its granting level.";
  }
  for (const context of definitions.classes) {
    const owner = build.classes.find((entry) => entry.id === context.owner)!;
    const rows = context.detail.levels ?? context.detail.autolevels ?? [];
    const features = rows.flatMap((row: Data) => (row.features ?? []).map((feature: Data) => ({ ...feature, level: row.level })));
    const invocationFeature = features.find((feature: Data) => feature.level <= owner.level && feature.talent?.kind === "invocation");
    if (invocationFeature) {
      const slots = new Map<number, number>(); let total = 0;
      for (const [level, count] of Object.entries(invocationFeature.talent.known).map(([level,count])=>[Number(level),Number(count)] as const).sort((a,b)=>a[0]-b[0])) {
        if (level > owner.level) continue;
        slots.set(level, count - total); total = count;
      }
      for (const record of build.records.filter((entry)=>entry.kind === "invocation" && entry.source.ownerId === owner.id)) {
        const level = record.source.classLevel!, remaining = slots.get(level) ?? 0;
        if (remaining <= 0) return "Selected invocations exceed the class's available slots at their granting levels.";
        slots.set(level, remaining - 1);
      }
    }
    const groups = classOptionGroups(context.detail, owner.level);
    const featChoices = classFeatChoiceDefinitions(context.detail, owner.id, owner.subclass).filter((entry) => entry.classLevel <= owner.level);
    for (const group of groups) {
      const decision = build.records.find((entry) => entry.slot?.field === "chosenFeatureChoices" && entry.slot.key === group.key);
      const values = decision?.value as unknown[] | undefined;
      if (!decision || values?.length !== 1 || !group.options.some((option: Data) => option.id === values[0])) return `Choose ${group.name} for ${context.detail.name}.`;
      if (decision.source.kind !== "class" || decision.source.ownerId !== owner.id || decision.source.classLevel !== group.level) return "A class option has the wrong owner or granting level.";
    }
    for (const record of build.records.filter((entry) => entry.source.kind === "class" && entry.source.ownerId === owner.id)) {
      if (record.kind === "feature") {
        const feature = features.find((entry: Data) => entry.id === (record.value as Data).id && entry.level === record.source.classLevel);
        if (!feature) return "A feature has the wrong granting level or compendium ID.";
      }
      if (record.kind === "feat" && !record.parentId) return "A class-granted feat must identify the feature or invocation that grants it.";
      const key = record.slot?.key ?? "";
      if (record.slot?.field === "chosenFeatOptions" && key.startsWith("classfeatgrant:")) {
        const definition = featChoices.find((entry) => entry.key === key);
        if (!definition || record.source.classLevel !== definition.classLevel || record.source.featureId !== definition.featureId) return "A class feat has the wrong owner, feature, or granting level.";
        const feature = features.find((entry: Data) => entry.id === definition.featureId && entry.level === definition.classLevel);
        const choice = feature?.choices?.[Number(key.split(":").at(-1))];
        const selected = record.value as string[];
        if (selected.length !== (choice?.count ?? 1)) return `Complete ${definition.featureName}.`;
        for (const featId of selected) {
          const row = db.prepare("SELECT data_json FROM compendium_feats WHERE id=? AND ruleset=?").get(featId, ruleset) as { data_json: string } | undefined;
          if (!row || !choice?.category) continue;
          const feat = JSON.parse(row.data_json);
          const categories: Record<string, string[]> = { F: ["F", "fighting_style", "fighting style"], O: ["O", "origin"], E: ["E", "epic boon", "epic_boon"], G: ["G", "general", ""] };
          if (!(categories[choice.category] ?? [choice.category]).map((value) => value.toLowerCase()).includes(String(feat.category ?? feat.mechanics?.category ?? "").toLowerCase())) return `${definition.featureName} contains an invalid feat category.`;
        }
      }
      if (record.kind === "invocation") {
        const talent = definitions.talents?.find((entry) => entry.id === record.value);
        if (talent && owner.level < (Number(talent.prerequisite?.level) || 1)) return "An invocation requires a higher class level.";
        for (const effect of talent?.effects ?? []) {
          if (effect.type !== "feat_choice" || effect.mode !== "learn") continue;
          const choice = build.records.find((entry) => entry.parentId === record.id && entry.slot?.key === `invocation:${effect.choiceId}`);
          const values = choice?.value as string[] | undefined;
          const count = Number(effect.count?.value ?? effect.count ?? 1);
          if (!values || values.length !== count || values.some((id) => !build.records.some((entry) => entry.parentId === choice?.id && entry.kind === "feat" && (entry.value as Data).featId === id)))
            return `Complete the feat selection granted by ${talent?.name ?? record.value}.`;
        }
      }
    }
  }
  return null;
}

/** Normal saves never repair historical names or guess class ownership. */
export function resolveCharacterBuildWrite(db: Db, data: Data, ruleset: string): Data {
  if (!data.characterBuild) return data;
  const problem = characterBuildProblem(data.characterBuild);
  if (problem) throw new Error(problem);
  const command = data.characterBuildCommand;
  const { characterBuildCommand: _command, ...withoutCommand } = data;
  void _command;
  if (!command) return projectCharacterBuild(withoutCommand);
  if (command.type !== "edit-view" || !command.edits || typeof command.edits !== "object" || Array.isArray(command.edits)
    || Object.keys(command.edits).some((key) => !BUILD_VIEW_FIELDS.has(key))) throw new Error("Invalid character build command.");
  const current = projectCharacterBuild(withoutCommand);
  const next = { ...current, ...command.edits, characterBuild: data.characterBuild as CharacterBuild };
  const definitions = loadCharacterBuildDefinitions(db, { ...next, characterBuild: undefined }, ruleset);
  return withCharacterBuild(next, definitions);
}

export function createCharacterBuildData(db: Db, data: Data, ruleset: string): Data {
  if (data.characterBuild) return resolveCharacterBuildWrite(db, data, ruleset);
  // This is the current creator command DTO. Only explicit IDs/source fields
  // are encoded; old display-name-only selections are not inferred here.
  const classes = Array.isArray(data.classes) ? data.classes.map((entry: Data, index: number) => ({ ...entry, id: entry.id ?? `class_${index}` })) : [];
  const command = { ...data, classes };
  return withCharacterBuild(command, loadCharacterBuildDefinitions(db, command, ruleset));
}
