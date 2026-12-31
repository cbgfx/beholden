import { characterBuildProblem, projectCharacterBuild, stripCharacterBuildViews } from "@beholden/shared/domain/characterBuild";
import { withCharacterBuild } from "@beholden/shared/domain/characterBuildView";
import { normalizeClassFeatChoiceFormat } from "./classFeatChoiceFormat.js";
import { repairClassFeatGrantOwnership } from "./classFeatGrantRepair.js";
import { upgradeImportedProgression } from "../lib/migrations/characterProgressionMigration.js";
import { characterBuildDefinitionProblem, loadCharacterBuildDefinitions } from "./characterBuildService.js";
import { characterProgressionEligibilityProblem } from "./characterProgressionEligibility.js";
import type { Db } from "../lib/db.js";
import { hpProgressionHistoryProblem } from "@beholden/shared/domain/progressionHp";
import { classProgressionRequirements } from "@beholden/shared/domain/classProgressionRequirements";

type Data = Record<string, any>;
export type BetaBuildConversion = { ok: true; character: Data; warnings: string[] } | { ok: false; issues: string[] };

/** Deliberately offline. Legacy ownership inference never runs on a normal save,
 * read or server startup. Unresolved choices prevent writing a converted export. */
export function convertBetaCharacterBuild(db: Db, character: Data, overrides: Data = {}): BetaBuildConversion {
  const original = character.characterData ?? {};
  const ruleset = character.ruleset ?? "5.5e";
  const validate = (data: Data): string | null => characterBuildProblem(data.characterBuild)
    ?? classProgressionRequirements(data.classes, character.level ?? 1)[0]?.message
    ?? hpProgressionHistoryProblem(data, character.level ?? 1, character.hpMax ?? 0)
    ?? characterBuildDefinitionProblem(db, data, ruleset)
    ?? characterProgressionEligibilityProblem(db, { ruleset, level: character.level ?? 1,
      scores: Object.fromEntries(["str", "dex", "con", "int", "wis", "cha"].map((key) => [key, character[`${key}Score`]])),
      characterData: data, previousCharacterData: { extraFeatIds: data.extraFeatIds, proficiencies: { infusions: data.proficiencies?.infusions } } });
  if (original.characterBuild) {
    const invalid = characterBuildProblem(original.characterBuild);
    if (invalid) return { ok: false, issues: [invalid] };
    const problem = validate(projectCharacterBuild(original));
    return problem ? { ok: false, issues: [problem] } : { ok: true, character: { ...character, characterData: stripCharacterBuildViews(original) }, warnings: [] };
  }
  let data: Data = upgradeImportedProgression({ ...original, ...overrides }, {
    className: character.className ?? "", level: character.level ?? 1, hpMax: character.hpMax ?? 0, conScore: character.conScore ?? null,
  });
  data = normalizeClassFeatChoiceFormat(db, repairClassFeatGrantOwnership(db, data, ruleset), ruleset);
  const issues: string[] = [];
  for (const field of ["classFeatChoiceConflicts", "classOptionChoiceConflicts"]) if (Object.keys(data[field] ?? {}).length) issues.push(`Resolve ${field}: ${JSON.stringify(data[field])}`);
  if ((data.unresolvedClassOptionNames?.length ?? 0) > 0) issues.push(`Choose an owner or discard: ${data.unresolvedClassOptionNames.join(", ")}`);
  for (const entry of Array.isArray(data.progressionSelectionOccurrences) ? data.progressionSelectionOccurrences : [])
    if (entry.kind === "extra-feat" && entry.featSource === "legacy") issues.push(`Confirm the source of feat ${entry.valueId}.`);
  if (issues.length) return { ok: false, issues };
  const warnings: string[] = [];
  if (!Array.isArray(original.hpProgressionHistory) || !original.hpProgressionHistory.length) {
    const owner = data.classes?.[0];
    data = { ...data, hpProgressionHistory: owner ? [{ characterLevelBefore: 0, characterLevelAfter: character.level,
      classEntryId: owner.id, classLevelAfter: owner.level, baseHpMaxBefore: 0, baseHpMaxAfter: character.hpMax,
      levelHpGain: character.hpMax, hpMethod: "manual", hitDieResult: null,
      constitutionBefore: character.conScore ?? 10, constitutionAfter: character.conScore ?? 10, constitutionHpAdjustment: 0 }] : [] };
    warnings.push("Kept current HP as an aggregate baseline; historical rolls/acquisition order were not invented.");
  } else data = { ...data, hpProgressionHistory: original.hpProgressionHistory };
  try {
    const definitions = loadCharacterBuildDefinitions(db, data, ruleset);
    // Only this offline tool may identify old display tags. Accept exact,
    // unique matches; otherwise require explicit source metadata or rebuilding.
    const tags: Array<{ label: string; metadata: Data }> = [{ label: "Core Rules", metadata: { sourceKind: "core" } }];
    for (const context of definitions.classes) {
      tags.push({ label: context.detail.name, metadata: { classEntryId: context.owner } });
      for (const row of context.detail.levels ?? context.detail.autolevels ?? []) for (const feature of row.features ?? [])
        if (row.level <= context.level) tags.push({ label: feature.name, metadata: { classEntryId: context.owner, featureId: feature.id } });
    }
    for (const [field, table, sourceKind] of [["raceId", "compendium_races", "species"], ["bgId", "compendium_backgrounds", "background"]] as const) {
      if (!data[field] || !db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table)) continue;
      const origin = db.prepare(`SELECT name,data_json FROM ${table} WHERE id=? AND ruleset=?`).get(data[field], ruleset) as { name: string; data_json:string } | undefined;
      if (origin) {
        const labels = new Set([origin.name, ...(JSON.parse(origin.data_json).traits ?? []).map((trait:Data)=>trait.name)]);
        for (const label of labels) tags.push({label,metadata:{sourceKind}});
      }
    }
    for (const talent of definitions.talents ?? []) tags.push({ label: talent.name, metadata: { invocationId: talent.id } });
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='compendium_feats'").get()) {
      const featIds = new Set<string>([...(data.extraFeatIds ?? []),
        ...(data.chosenLevelUpFeats ?? []).map((entry: Data) => entry.featId),
        ...Object.values(data.chosenClassFeatIds ?? {}), data.chosenRaceFeatId, data.chosenBgOriginFeatId].filter(Boolean) as string[]);
      for (const id of featIds) {
        const feat = db.prepare("SELECT name FROM compendium_feats WHERE id=? AND ruleset=?").get(id, ruleset) as { name: string } | undefined;
        if (feat) tags.push({ label: feat.name, metadata: { featId: id } });
      }
    }
    data = { ...data, proficiencies: Object.fromEntries(Object.entries(data.proficiencies ?? {}).map(([category, entries]) => [category,
      Array.isArray(entries) ? entries.map((entry: Data) => {
        if (category === "weaponMasteries" && (typeof entry === "string" || entry && !entry.source && !entry.classEntryId)) {
          const owners = definitions.classes.filter((context) => (context.detail.levels ?? context.detail.autolevels ?? [])
            .some((row:Data) => row.level <= context.level && (row.features ?? []).some((feature:Data) => (feature.choices ?? []).some((choice:Data) => choice.kind === "weapon_mastery"))));
          if (owners.length === 1) {
            const owner=owners[0]!, feature=(owner.detail.levels ?? owner.detail.autolevels).filter((row:Data)=>row.level<=owner.level)
              .flatMap((row:Data)=>row.features??[]).find((value:Data)=>(value.choices??[]).some((choice:Data)=>choice.kind==="weapon_mastery"));
            return { ...(typeof entry === "object" ? entry : { name:entry }), classEntryId:owner.owner,featureId:feature.id,source:feature.name };
          }
        }
        if (!entry || typeof entry !== "object") { issues.push(`Confirm the source of ${category} ${String(entry)}.`); return entry; }
        if (entry.sourceKind || entry.featureId || entry.featId || entry.invocationId || entry.sourceKey) return entry;
        const matches = tags.filter((tag) => tag.label === entry.source && (!entry.classEntryId || !tag.metadata.classEntryId || entry.classEntryId === tag.metadata.classEntryId));
        if (matches.length === 1) return { ...entry, ...matches[0]!.metadata };
        issues.push(`Confirm the source of ${category} ${entry.name}.`); return entry;
      }) : entries,
    ])) };
    if (issues.length) return { ok: false, issues };
    for (const entry of data.proficiencies?.weaponMasteries ?? []) {
      if (!entry?.classEntryId || !entry?.name) { issues.push("Confirm the class that grants each weapon mastery."); continue; }
      const key = `classmasteries:${entry.classEntryId}`;
      data.chosenFeatureChoices = { ...data.chosenFeatureChoices, [key]: [...new Set([...(data.chosenFeatureChoices?.[key] ?? []), entry.name])] };
    }
    if (issues.length) return { ok: false, issues };
    const converted = withCharacterBuild(data, definitions);
    const read = projectCharacterBuild(converted);
    const problem = validate(read);
    if (problem) issues.push(problem);
    const beforeFeats = new Set<string>(original.extraFeatIds ?? []);
    for (const id of beforeFeats) if (!read.extraFeatIds.includes(id)) issues.push(`Feat ${id} would be lost; rebuild or provide explicit choices.`);
    for (const name of original.chosenOptionals ?? []) if (!read.selectedFeatureNames.includes(name)) issues.push(`Feature ${name} would be lost; rebuild or provide explicit choices.`);
    for (const [owner, selection] of Object.entries(original.classSpellSelections ?? {}) as Array<[string, Data]>)
      for (const id of selection.chosenInvocations ?? []) if (!(read.classSpellSelections[owner]?.chosenInvocations ?? []).includes(id)) issues.push(`Invocation ${id} would be lost for ${owner}.`);
    if (issues.length) return { ok: false, issues };
    return { ok: true, character: { ...character, characterData: stripCharacterBuildViews(converted) }, warnings };
  } catch (error) { return { ok: false, issues: [(error as Error).message] }; }
}
