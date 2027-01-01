import type { ClassSpellSelection } from "@/domain/character/classSpellSelections";
import type { CharacterData, ProficiencyMap } from "@/views/character/CharacterSheetTypes";
import type {
  BgDetail,
  ClassDetail,
  ClassSummary,
  LevelUpFeatDetail,
  LevelUpFeatSelection,
  RaceDetail,
  SpellSummary,
} from "@/views/character-creator/utils/CharacterCreatorTypes";
import type {
  ParsedFeatChoiceLike as ParsedFeatChoice,
  ParsedFeatLike as ParsedFeat,
  ParsedFeatDetailLike as FeatDetail,
} from "@/views/character-creator/utils/FeatChoiceTypes";
import { buildAppliedCharacterFeatures } from "@/domain/character/characterFeatures";
import { normalizeSpellTrackingKey } from "@/views/character/CharacterSheetUtils";
import { carryPreparedSpells } from "@beholden/shared/domain/spellPreparation";
import { deriveCreatorSheetFacts } from "@/views/character-creator/utils/CharacterCreatorDerivedStats";
import { parseAppliedClassFeatureEffects, parseAppliedSpeciesTraitEffects } from "@/views/character-creator/utils/CharacterCreatorClassFeatureUtils";
import {
  deriveCreatorAbilityProgression,
  deriveCreatorFeatAbilityMaximums,
  deriveFeatGrantedAbilityBonuses,
  deriveRaceAbilityBonuses,
  deriveTotalFeatAbilityBonuses,
  resolvedScores,
  withPreservedAbilityBonuses,
  type FormState,
} from "@/views/character-creator/utils/CharacterCreatorFormUtils";
import { buildProficiencyMap as buildProficiencyMapFromUtils } from "@/views/character-creator/utils/CharacterCreatorProficiencyUtils";
import { getPreparedSpellCount, usesFlexiblePreparedSpells } from "@/views/character-creator/utils/CharacterCreatorUtils";
import { buildCreatorStartingInventory } from "@/views/character-creator/creatorSubmissionInventory";
import { deriveFeatHitPointMaxBonus, deriveFeatHitPointMaxParts } from "@/domain/character/featEffects";
import { buildInitialHpProgressionHistory, reverseHpProgressionToLevel, type HpProgressionEntry } from "@beholden/shared/domain/progressionHp";
import { appendMissingFeatureNotes } from "@/domain/character/featureNoteTemplates";
import { reconcileInvocationExtraFeatIds } from "@/domain/character/invocationFeatChoices";
import { createDefaultSheetViews } from "@/views/character/layout/sheetViewLayout";
import { type ProgressionReplacementEvent, type ProgressionSelectionOccurrence } from "@beholden/shared/domain/progressionOwnership";
import { classFeatChoiceDefinitions } from "@beholden/shared/domain/classFeatChoices";
import { encodeBuildClassForm } from "@beholden/shared/domain/characterBuildForms";
import { withCharacterBuild } from "@beholden/shared/domain/characterBuildView";

type ApiFn = <T>(path: string, init?: RequestInit) => Promise<T>;

/** The built proficiencies with their spells prepared as carried over and newly chosen. */
function withCarriedPreparation<T extends { spells: Array<{ name: string }> }>(
  proficiencies: T,
  carriedFrom: Array<{ name: string; prepared?: boolean }>,
  newlyPrepared: string[],
): T {
  return { ...proficiencies, spells: carryPreparedSpells(proficiencies.spells, carriedFrom, newlyPrepared) };
}

export function resolveCreatorTotalLevel(
  primaryClassLevel: number,
  existingClasses: Array<{ level?: number }>,
): number {
  return primaryClassLevel + existingClasses.slice(1).reduce(
    (sum, entry) => sum + Math.max(0, Number(entry.level) || 0),
    0,
  );
}

function optionalText(value: string | undefined): string {
  return (value ?? "").trim();
}

function positiveIntOrNull(value: unknown): number | null {
  const parsed = Math.round(Number(value));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export type CreatorSubmissionArgs = {
  api: ApiFn;
  form: FormState;
  classDetail: ClassDetail | null;
  selectedClassSummary: ClassSummary | null;
  raceDetail: RaceDetail | null;
  bgDetail: BgDetail | null;
  featDetailCache: Record<string, FeatDetail>;
  resolvedRaceFeatDetail: FeatDetail | null;
  resolvedBgOriginFeatDetail: FeatDetail | null;
  classFeatDetails: Record<string, FeatDetail>;
  levelUpFeatDetails: LevelUpFeatDetail[];
  featSpellChoiceOptions: Record<string, Array<{ id: string; name: string }>>;
  growthOptionEntriesByKey: Record<string, Array<{ id: string; name: string; rarity?: string | null; type?: string | null; magic?: boolean; attunement?: boolean }>>;
  classCantrips: SpellSummary[];
  classSpells: SpellSummary[];
  classInvocations: SpellSummary[];
  isEditing: boolean;
  fallbackClassName?: string | null;
  fallbackHitDie?: number | null;
  fallbackSpecies?: string | null;
  existingHpCurrent?: number | null;
  existingHpMax?: number | null;
  existingHpProgressionHistory?: unknown[];
  existingCharacterRevision?: number | null;
  existingClassSpellSelections?: Record<string, ClassSpellSelection>;
  existingExtraFeatIds: string[];
  existingInvocationFeatIds: string[];
  existingSpells?: Array<{ id?: string; name?: string; level?: number | null; classEntryId?: string | null; prepared?: boolean }>;
  existingInvocations?: Array<{ id?: string; level?: number | null }>;
  existingAcquisitionLevels?: Record<string, number | null>;
  preservedLevelUpFeats?: LevelUpFeatSelection[];
  preservedLevelUpFeatOptions?: Record<string, string[]>;
  existingClasses?: Array<{ id?: string; classId?: string | null; className?: string | null; level?: number; subclass?: string | null }>;
  existingSelectedFeatureNames?: string[];
  existingProficiencies?: Partial<ProficiencyMap>;
  existingProgressionSelectionOccurrences?: ProgressionSelectionOccurrence[];
  existingProgressionReplacementEvents?: ProgressionReplacementEvent[];
  existingProgressionHpEffects?: Array<{ sourceKey: string; multiplier: number; classEntryId?: string; classLevel?: number }>;
  classifyFeatSelection: (
    choice: ParsedFeatChoice<string>,
    value: string,
  ) => "skill" | "tool" | "language" | "armor" | "weapon" | "saving_throw" | "weapon_mastery" | "maneuver" | null;
};

export async function buildCreatorSubmissionBody(args: CreatorSubmissionArgs) {
  const {
    api,
    form: inputForm,
    classDetail,
    selectedClassSummary,
    raceDetail,
    bgDetail,
    featDetailCache,
    resolvedRaceFeatDetail,
    resolvedBgOriginFeatDetail,
    classFeatDetails,
    levelUpFeatDetails,
    featSpellChoiceOptions,
    growthOptionEntriesByKey,
    classCantrips,
    classSpells,
    classInvocations,
    isEditing,
    fallbackClassName,
    fallbackHitDie,
    fallbackSpecies,
    existingHpCurrent,
    existingExtraFeatIds,
    existingInvocationFeatIds,
    existingSpells,
    existingInvocations,
    existingClasses = [],
    existingSelectedFeatureNames = [],
    existingProficiencies,
    classifyFeatSelection,
  } = args;

  const activeClassFeatNames = classDetail ? new Set(classFeatChoiceDefinitions(classDetail, "editor", inputForm.subclass)
    .filter((definition) => definition.classLevel <= inputForm.level).map((definition) => definition.featureName)) : null;
  const form = activeClassFeatNames ? { ...inputForm, chosenClassFeatIds: Object.fromEntries(Object.entries(inputForm.chosenClassFeatIds).filter(([name]) => activeClassFeatNames.has(name))) } : inputForm;

  const raceFeatId = typeof form.chosenRaceFeatId === "string" ? form.chosenRaceFeatId.trim() : "";
  const bgFeatId = typeof form.chosenBgOriginFeatId === "string" ? form.chosenBgOriginFeatId.trim() : "";
  const classFeatEntries = Object.entries(form.chosenClassFeatIds).filter(
    ([, featId]) => typeof featId === "string" && featId.trim().length > 0,
  ) as [string, string][];
  const levelUpFeatEntries = form.chosenLevelUpFeats.filter(
    (entry): entry is { level: number; featId: string } =>
      typeof entry?.level === "number"
      && typeof entry?.featId === "string"
      && entry.featId.trim().length > 0,
  );
  const selectedInvocationIds = new Set(form.chosenInvocations);
  const sheetFeatEntries = (form.characterBuild?.records ?? []).flatMap((record) => {
    const featId = (record.value as { featId?: string })?.featId;
    return record.kind === "feat" && record.source.kind === "sheet" && !record.parentId && featId ? [{recordId:record.id,featId}] : [];
  });
  const invocationFeatIds = Array.from(new Set(classInvocations
    .filter((invocation) => selectedInvocationIds.has(invocation.id))
    .flatMap((invocation) => (invocation.effects ?? []).flatMap((rawEffect) => {
      const effect = rawEffect as Record<string, unknown>;
      if (effect.type !== "feat_choice" || effect.mode !== "learn") return [];
      const choiceId = String(effect.choiceId ?? "").trim();
      return choiceId ? (form.chosenFeatOptions[`invocation:${choiceId}`] ?? []) : [];
    }))));
  const selectedFeatIds = Array.from(
    new Set(
      [
        raceFeatId,
        bgFeatId,
        ...classFeatEntries.map(([, featId]) => featId.trim()),
        ...levelUpFeatEntries.map((entry) => entry.featId.trim()),
        ...invocationFeatIds,
        ...sheetFeatEntries.map((entry) => entry.featId),
      ].filter(Boolean),
    ),
  );
  const submittedExtraFeatIds = reconcileInvocationExtraFeatIds(
    existingExtraFeatIds,
    existingInvocationFeatIds,
    invocationFeatIds,
  );

  const primaryClassEntryId = existingClasses[0]?.id ?? `class_${form.classId}`;
  const discardedOptionNames = new Set(form.discardedClassOptionNames ?? []);
  const submitFeatDetailById = new Map<string, FeatDetail<ParsedFeatChoice<string>>>(
    Object.entries(featDetailCache)
      .filter(([, detail]) => Boolean(detail?.id))
      .map(([, detail]) => [String(detail.id), detail]),
  );
  if (resolvedRaceFeatDetail?.id) submitFeatDetailById.set(resolvedRaceFeatDetail.id, resolvedRaceFeatDetail);
  if (resolvedBgOriginFeatDetail?.id) submitFeatDetailById.set(resolvedBgOriginFeatDetail.id, resolvedBgOriginFeatDetail);
  for (const detail of Object.values(classFeatDetails)) {
    if (detail?.id) submitFeatDetailById.set(detail.id, detail);
  }
  for (const detail of levelUpFeatDetails) {
    if (detail?.feat?.id) submitFeatDetailById.set(detail.feat.id, detail.feat);
  }

  const missingFeatIds = selectedFeatIds.filter((id) => !submitFeatDetailById.has(id));
  if (missingFeatIds.length > 0) {
    const payload = await api<{ rows: Array<{ id: string; feat: ({ name: string; text?: string; parsed: ParsedFeat } & Record<string, unknown>) | null }> }>(
      "/api/compendium/feats/lookup",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: missingFeatIds, ruleset: form.ruleset }),
      },
    );
    for (const row of payload.rows ?? []) {
      if (!row?.id || !row?.feat) continue;
      submitFeatDetailById.set(String(row.id), {
        id: String(row.id),
        name: String(row.feat.name ?? ""),
        text: typeof row.feat.text === "string" ? row.feat.text : undefined,
        parsed: row.feat.parsed as ParsedFeat,
      });
    }
  }

  const submitRaceFeatDetail = raceFeatId ? submitFeatDetailById.get(raceFeatId) ?? null : null;
  const submitBgOriginFeatDetail = bgFeatId ? submitFeatDetailById.get(bgFeatId) ?? null : null;
  const submitClassFeatDetails = Object.fromEntries(
    classFeatEntries.flatMap(([featureName, featId]) => {
      const detail = submitFeatDetailById.get(featId);
      return detail ? [[featureName, detail] as const] : [];
    }),
  );
  const submitLevelUpFeatDetails = levelUpFeatEntries.flatMap(({ level, featId }) => {
    const detail = submitFeatDetailById.get(featId);
    return detail ? [{ level, featId, feat: detail } satisfies LevelUpFeatDetail] : [];
  });
  const submitInvocationFeatDetails = invocationFeatIds.flatMap((featId) => {
    const detail = submitFeatDetailById.get(featId);
    return detail ? [detail] : [];
  });
  const submitFeatGrantedAbilityBonuses = deriveFeatGrantedAbilityBonuses({
    bgOriginFeatDetail: submitBgOriginFeatDetail,
    raceFeatDetail: submitRaceFeatDetail,
    classFeatDetails: submitClassFeatDetails,
    levelUpFeatDetails: submitLevelUpFeatDetails,
    chosenFeatOptions: form.chosenFeatOptions,
  });
  // Secondary and ambiguous legacy progression records are intentionally outside the primary
  // editor. Their recorded permanent bonuses still contribute to the character's final scores.
  const submitFeatAbilityBonuses = deriveTotalFeatAbilityBonuses(
    withPreservedAbilityBonuses(submitFeatGrantedAbilityBonuses, args.preservedLevelUpFeats),
    form.chosenLevelUpFeats,
  );
  const submitRaceAbilityBonuses = deriveRaceAbilityBonuses(raceDetail, raceDetail?.parsedChoices?.abilityScoreChoice, form);
  const submitFeatMaximums = deriveCreatorFeatAbilityMaximums({
    bgOriginFeatDetail: submitBgOriginFeatDetail, raceFeatDetail: submitRaceFeatDetail,
    classFeatDetails: submitClassFeatDetails, levelUpFeatDetails: submitLevelUpFeatDetails, chosenFeatOptions: form.chosenFeatOptions,
  });
  const abilityProgression = deriveCreatorAbilityProgression(form, {
    bgOriginFeatDetail: submitBgOriginFeatDetail, raceFeatDetail: submitRaceFeatDetail,
    classFeatDetails: submitClassFeatDetails, levelUpFeatDetails: submitLevelUpFeatDetails, chosenFeatOptions: form.chosenFeatOptions,
  });
  const scores = resolvedScores(form, submitFeatAbilityBonuses, submitRaceAbilityBonuses, submitFeatMaximums, abilityProgression);
  const selectedFeatureNames = buildAppliedCharacterFeatures({
    charData: {
      classes: [{
        id: existingClasses[0]?.id ?? `class_${form.classId}`,
        classId: form.classId,
        className: classDetail?.name ?? selectedClassSummary?.name ?? fallbackClassName ?? null,
        level: form.level,
        subclass: form.subclass || null,
      }],
      chosenOptionals: form.chosenOptionals,
      chosenFeatureChoices: form.chosenFeatureChoices,
    } as CharacterData,
    characterLevel: form.level,
    classDetail,
    raceDetail,
    backgroundDetail: bgDetail,
    bgOriginFeatDetail: submitBgOriginFeatDetail,
    raceFeatDetail: submitRaceFeatDetail,
    classFeatDetails: Object.entries(form.chosenClassFeatIds)
      .map(([featureName]) => submitClassFeatDetails[featureName])
      .filter(Boolean),
    levelUpFeatDetails: submitLevelUpFeatDetails,
    invocationDetails: [],
    extraFeatDetails: submitInvocationFeatDetails,
  }).map((feature) => feature.name);
  // This computation is inherently scoped to the primary class only (classDetail is a single
  // class's data, and this editor never loads a second class's detail) -- so before saving,
  // reunite it with any existing selected-feature names it has no way to derive, i.e. anything
  // that isn't even a possible name for THIS class. Otherwise a multiclass character's other
  // class's optional-feature picks (Fighting Style, Pact Boon, ...) go from "selected" to
  // "unselected" the moment this editor is used for literally anything unrelated.
  const primaryClassFeatureNameUniverse = new Set(
    (classDetail?.autolevels ?? []).flatMap((autolevel) => autolevel.features.map((feature) => feature.name)),
  );
  const preservedOtherClassFeatureNames = existingSelectedFeatureNames.filter(
    (name) => !primaryClassFeatureNameUniverse.has(name),
  );
  const finalSelectedFeatureNames = Array.from(new Set([...selectedFeatureNames, ...preservedOtherClassFeatureNames]));
  const startingInventory = await buildCreatorStartingInventory({
    form,
    bgDetail,
    classDetail,
    isEditing,
    classifyFeatSelection,
  });

  const hpMax = Number(form.hpMax) || 0;
  const className = classDetail?.name ?? selectedClassSummary?.name ?? fallbackClassName ?? "";
  const species = raceDetail?.name ?? fallbackSpecies ?? "";
  const hitDie =
    positiveIntOrNull(classDetail?.hd)
    ?? positiveIntOrNull(selectedClassSummary?.hd)
    ?? positiveIntOrNull(fallbackHitDie);
  if (hitDie == null) throw new Error(`Class ${form.classId || className} has no canonical hit die.`);
  const totalLevel = resolveCreatorTotalLevel(form.level, existingClasses);
  const hpFeatDetails = [
    ...sheetFeatEntries.map((entry) => submitFeatDetailById.get(entry.featId)),
    submitRaceFeatDetail,
    submitBgOriginFeatDetail,
    ...Object.values(submitClassFeatDetails),
    ...submitLevelUpFeatDetails.map(({ feat }) => feat),
    ...submitInvocationFeatDetails,
  ].filter((feat) => Boolean(feat));
  const featHpMaxBonus = deriveFeatHitPointMaxBonus(Array.from(new Map(hpFeatDetails.map((feat) => [feat!.id,feat])).values()), totalLevel);
  const effectiveHpMax = hpMax + featHpMaxBonus;
  // The editor knows the first class only, so its maximum can miss a feat such as Tough that came with
  // another class's level. An edit therefore keeps the current hit points as they are and sends no
  // maximum: the sheet, which opens next, works out the real one and stops the hit points there.
  const preservedHpCurrent =
    isEditing && Number.isFinite(Number(existingHpCurrent))
      ? Math.max(0, Number(existingHpCurrent))
      : effectiveHpMax;
  const initialFeatureNotes = !isEditing && classDetail
    ? appendMissingFeatureNotes([], classDetail.autolevels
        .filter((entry) => entry.level <= form.level)
        .flatMap((entry) => entry.features)
        .filter((feature) => !feature.subclass || feature.subclass === form.subclass)
        .filter((feature) => !feature.optional || form.chosenOptionals.includes(feature.name))
        .map((feature) => feature.noteTemplate))
    : [];

  const bonusesThroughLevel = (level: number) => {
    const steps = abilityProgression.filter((step) => step.level <= level);
    const bonuses = { ...submitFeatAbilityBonuses };
    for (const step of abilityProgression.filter((step) => step.level > level)) for (const [ability, bonus] of Object.entries(step.bonuses)) bonuses[ability] = (bonuses[ability] ?? 0) - bonus;
    return resolvedScores(form, bonuses, submitRaceAbilityBonuses, submitFeatMaximums, steps);
  };
  const primaryLevelUpFeats = form.chosenLevelUpFeats.map((entry) => ({
    ...entry,
    abilityBonuses: Object.fromEntries(Object.entries(bonusesThroughLevel(entry.level)).flatMap(([ability, score]) => {
      const applied = score - (bonusesThroughLevel(entry.level - 1)[ability] ?? score);
      return applied > 0 ? [[ability, applied]] : [];
    })),
    level: entry.classLevel ?? entry.level,
    classEntryId: primaryClassEntryId,
    classLevel: entry.classLevel ?? entry.level,
    characterLevel: entry.characterLevel ?? (existingClasses.length <= 1 ? entry.level : undefined),
    sourceFeatureId: entry.sourceFeatureId ?? `class:${primaryClassEntryId}:asi:${entry.classLevel ?? entry.level}`,
    ...(entry.type === "feat" && entry.featId ? {
      hitPointMaxBonusPerLevel: deriveFeatHitPointMaxParts([submitFeatDetailById.get(entry.featId)]).multiplier,
    } : {}),
  }));
  const submittedLevelUpFeats = [
    ...(args.preservedLevelUpFeats ?? []),
    ...primaryLevelUpFeats,
  ];
  const hpEffect = (feat: FeatDetail<ParsedFeatChoice<string>> | null | undefined, sourceKey: string, owner?: { classEntryId: string; classLevel: number }) => {
    const { flat, multiplier } = deriveFeatHitPointMaxParts([feat]);
    return flat > 0 || multiplier > 0 ? [{ sourceKey, flat, multiplier, featId: feat?.id, ...(owner ?? {}) }] : [];
  };
  const generatedHpEffects = [
    ...sheetFeatEntries.flatMap((entry) => hpEffect(submitFeatDetailById.get(entry.featId), `sheet-feat:${entry.featId}`)
      .map((effect) => ({...effect,parentId:entry.recordId}))),
    ...hpEffect(submitRaceFeatDetail, `race-feat:${submitRaceFeatDetail?.id ?? "none"}`),
    ...hpEffect(submitBgOriginFeatDetail, `background-feat:${submitBgOriginFeatDetail?.id ?? "none"}`),
    ...Object.entries(submitClassFeatDetails).flatMap(([feature, feat]) => hpEffect(feat, `class-feature-feat:${primaryClassEntryId}:${feature}`, { classEntryId: primaryClassEntryId, classLevel: 1 })),
    ...submittedLevelUpFeats.flatMap((entry) => entry.type === "feat" && entry.featId
      ? hpEffect(submitFeatDetailById.get(entry.featId), `level-feat:${entry.classEntryId}:${entry.classLevel}:${entry.featId}`, entry.classEntryId && entry.classLevel ? { classEntryId: entry.classEntryId, classLevel: entry.classLevel } : undefined)
      : []),
    ...submitInvocationFeatDetails.flatMap((feat) => hpEffect(feat, `invocation-feat:${primaryClassEntryId}:${feat.id}`, { classEntryId: primaryClassEntryId, classLevel: 1 })),
  ];
  const preservedHpEffects = (args.existingProgressionHpEffects ?? []).filter((effect) => effect.classEntryId !== primaryClassEntryId
    && !effect.sourceKey.startsWith("race-feat:") && !effect.sourceKey.startsWith("background-feat:"));
  const uniqueHpEffects = new Map<string, (typeof generatedHpEffects)[number] | (typeof preservedHpEffects)[number]>();
  for (const effect of [...generatedHpEffects, ...preservedHpEffects]) {
    const key = (effect as {featId?:string}).featId ?? effect.sourceKey;
    if (!uniqueHpEffects.has(key)) uniqueHpEffects.set(key,effect);
  }
  const progressionHpEffects = [...uniqueHpEffects.values()];
  // Which spells come out prepared. Preparation is a flag on each spell's entry, so the new
  // spell list takes it from the old one. Editing a flexible preparer keeps every prepared spell as
  // it was. Otherwise the primary class is rebuilt: a class that prepares at creation has its chosen
  // spells prepared, any other has none, and every other class keeps what it had.
  const existingSpellEntries = (args.existingSpells ?? [])
    .filter((spell): spell is typeof spell & { name: string } => typeof spell.name === "string");
  const keepsAllPreparations = isEditing && usesFlexiblePreparedSpells(classDetail);
  const primaryPreparedKeys = !keepsAllPreparations
    && classDetail
    && getPreparedSpellCount(classDetail, form.level, form.subclass, scores[String(classDetail.spellAbility ?? "").toLowerCase()]) > 0
    ? form.chosenSpells
      .map((id) => classSpells.find((spell) => spell.id === id)?.name ?? "")
      .filter(Boolean)
      .map(normalizeSpellTrackingKey)
    : [];
  const preparedCarriedFrom = keepsAllPreparations
    ? existingSpellEntries
    : existingSpellEntries.filter((spell) => spell.classEntryId && spell.classEntryId !== primaryClassEntryId || (spell as { sourceKind?: string }).sourceKind === "sheet");
  const classSpellSelections = {
    ...args.existingClassSpellSelections,
    [primaryClassEntryId]: {
      ...args.existingClassSpellSelections?.[primaryClassEntryId],
      chosenCantrips: form.chosenCantrips,
      chosenSpells: form.chosenSpells,
      chosenInvocations: form.chosenInvocations,
    },
  };

  const priorTotalLevel = existingClasses.reduce((sum, entry) => sum + Math.max(0, Number(entry.level) || 0), 0);
  const reversedHp = isEditing && existingClasses.length === 1 && totalLevel < priorTotalLevel
    ? reverseHpProgressionToLevel(args.existingHpProgressionHistory, totalLevel)
    : null;
  const repairedHpHistory = isEditing && existingClasses.length === 1 && totalLevel < priorTotalLevel && !reversedHp
    ? buildInitialHpProgressionHistory({
        level: totalLevel, hitDie, constitution: scores.con, hpMax,
        classEntryId: primaryClassEntryId, hpMethod: "manual",
      })
    : null;
  const submittedHpMax = reversedHp?.hpMax ?? hpMax;
  const existingDamage = args.existingHpMax != null && existingHpCurrent != null ? Math.max(0, args.existingHpMax - existingHpCurrent) : 0;
  const submittedHpCurrent = reversedHp || repairedHpHistory ? Math.max(0, submittedHpMax - existingDamage) : preservedHpCurrent;
  const body = {
    name: form.characterName.trim(),
    playerName: optionalText(form.playerName),
    ruleset: form.ruleset ?? "5.5e",
    className,
    species,
    level: totalLevel,
    hpMax: submittedHpMax,
    hpCurrent: submittedHpCurrent,
    ac: Number(form.ac) || 10,
    speed: Number(form.speed) || 30,
    strScore: scores.str, dexScore: scores.dex, conScore: scores.con,
    intScore: scores.int, wisScore: scores.wis, chaScore: scores.cha,
    color: form.color,
    progressionClassEntryId: existingClasses[0]?.id ?? `class_${form.classId}`,
    ...(isEditing && args.existingCharacterRevision != null
      ? { expectedCharacterRevision: args.existingCharacterRevision }
      : {}),
    characterData: {
      progressionSchemaVersion: 3,
      // This editor only ever exposes/edits the character's primary class (FormState has a single
      // classId/level, no concept of a second class) -- existingClasses[0] is that same primary
      // slot the form was hydrated from, so it's replaced with the form's current values, but any
      // *other* class entries (existingClasses[1+], a multiclass character's second/third class)
      // must be carried through unchanged. Overwriting the whole array here previously deleted
      // every class but the one being edited on every single save of a multiclass character.
      classes: [
        {
          id: existingClasses[0]?.id ?? `class_${form.classId}`,
          classId: form.classId,
          className: className || null,
          level: form.level,
          subclass: form.subclass || null,
        },
        ...existingClasses.slice(1),
      ],
      raceId: form.raceId,
      bgId: form.bgId,
      abilityMethod: form.abilityMethod,
      standardAssign: form.abilityMethod === "standard" ? form.standardAssign : undefined,
      pbScores: form.abilityMethod === "pointbuy" ? form.pbScores : undefined,
      rolledScores: form.abilityMethod === "rolled" ? form.rolledScores : undefined,
      bgAbilityMode: form.bgAbilityMode,
      bgAbilityBonuses: form.bgAbilityBonuses,
      alignment: optionalText(form.alignment),
      biography: form.biography,
      hair: optionalText(form.hair),
      skin: optionalText(form.skin),
      height: optionalText(form.heightText),
      age: optionalText(form.age),
      weight: optionalText(form.weight),
      gender: optionalText(form.gender),
      hd: hitDie,
      ...(reversedHp ? { derivedHpMax: submittedHpMax + featHpMaxBonus } : !isEditing || repairedHpHistory ? { derivedHpMax: effectiveHpMax } : {}),
      ...(reversedHp ? { hpProgressionHistory: reversedHp.history } : repairedHpHistory ? { hpProgressionHistory: repairedHpHistory } : {}),
      ...(!isEditing ? { hpProgressionHistory: buildInitialHpProgressionHistory({
        level: form.level,
        hitDie,
        constitution: scores.con,
        hpMax,
        classEntryId: primaryClassEntryId,
        hpMethod: form.creationHpMethod,
        physicalRolls: form.creationHpRolls,
        constitutionIncreases: primaryLevelUpFeats.flatMap((entry) => entry.abilityBonuses.con
          ? [{ level: entry.level, amount: entry.abilityBonuses.con }] : []),
      }) } : {}),
      chosenOptionals: form.chosenOptionals,
      unresolvedClassOptionNames: form.unresolvedClassOptionNames ?? [],
      selectedFeatureNames: finalSelectedFeatureNames.filter((name) => !discardedOptionNames.has(name)),
      chosenClassFeatIds: form.chosenClassFeatIds,
      chosenClassFeatSources: Object.fromEntries(classFeatEntries.flatMap(([featureName]) => {
        const level = classDetail?.autolevels.find((row) => row.level <= form.level && row.features.some((feature) => feature.name === featureName && feature.choices?.some((choice) => choice.kind === "feat")));
        return level ? [[featureName, { classEntryId: primaryClassEntryId, classLevel: level.level,
          sourceFeatureId: level.features.find((feature) => feature.name === featureName)?.id ?? null }]] : [];
      })),
      chosenLevelUpFeats: submittedLevelUpFeats,
      chosenRaceSkills: form.chosenRaceSkills,
      chosenRaceLanguages: form.chosenRaceLanguages,
      chosenRaceTools: form.chosenRaceTools,
      chosenRaceFeatId: form.chosenRaceFeatId,
      chosenRaceSize: form.chosenRaceSize,
      chosenRaceSpellAbility: form.chosenRaceSpellAbility,
      chosenRaceAbilityChoices: form.chosenRaceAbilityChoices,
      raceAbilityMode: form.raceAbilityMode,
      raceAbilityBonuses: form.raceAbilityBonuses,
      chosenBgSkills: form.chosenBgSkills,
      chosenBgTools: form.chosenBgTools,
      chosenBgLanguages: form.chosenBgLanguages,
      chosenBgOriginFeatId: form.chosenBgOriginFeatId,
      chosenSkills: form.chosenSkills,
      chosenClassLanguages: form.chosenClassLanguages,
      chosenClassTools: form.chosenClassTools,
      chosenClassEquipmentOption: form.chosenClassEquipmentOption,
      chosenBgEquipmentOption: form.chosenBgEquipmentOption,
      chosenFeatOptions: { ...args.preservedLevelUpFeatOptions, ...form.chosenFeatOptions },
      chosenFeatureChoices: { ...form.chosenFeatureChoices, [`classmasteries:${primaryClassEntryId}`]: form.chosenWeaponMasteries },
      chosenWeaponMasteries: form.chosenWeaponMasteries,
      classSpellSelections,
      progressionSelectionOccurrences: (args.existingProgressionSelectionOccurrences ?? []).filter((entry) => entry.kind !== "optional" || !discardedOptionNames.has(entry.valueId) || Boolean(entry.classEntryId)),
      progressionHpEffects,
      ...((isEditing || submittedExtraFeatIds.length > 0) ? { extraFeatIds: submittedExtraFeatIds } : {}),
      ...(initialFeatureNotes.length > 0 ? { playerNotesList: initialFeatureNotes } : {}),
      ...(startingInventory ? { inventory: startingInventory } : {}),
      // Only ever set on true creation -- this object gets merge-patched into
      // characterData on every edit/level-up save too, and re-sending it then
      // would silently overwrite any layout the player has since customized.
      ...(!isEditing ? { sheetViews: createDefaultSheetViews() } : {}),
      proficiencies: withCarriedPreparation(buildProficiencyMapFromUtils({
        preserveGrantSources: true,
        form,
        classDetail,
        raceDetail,
        bgDetail,
        classCantrips,
        classSpells,
        classInvocations,
        bgOriginFeatDetail: submitBgOriginFeatDetail,
        raceFeatDetail: submitRaceFeatDetail,
        classFeatDetails: submitClassFeatDetails,
        levelUpFeatDetails: submitLevelUpFeatDetails,
        extraFeatDetails: submitInvocationFeatDetails,
        spellChoiceOptionsByKey: featSpellChoiceOptions,
        itemChoiceOptionsByKey: growthOptionEntriesByKey,
        existingSpells,
        existingInvocations,
        existingClasses,
        existingProficiencies,
        primaryClassEntryId: existingClasses[0]?.id ?? `class_${form.classId}`,
      }), preparedCarriedFrom, primaryPreparedKeys),
    },
  };

  if (!isEditing || startingInventory) {
    const finalized = deriveCreatorSheetFacts({
      baseSpeed: raceDetail?.speed ?? (Number(form.speed) || 30),
      level: form.level,
      scores,
      classFeatureEffects: parseAppliedClassFeatureEffects(classDetail, form.level, form.subclass, form.chosenOptionals, form.chosenFeatureChoices),
      speciesTraitEffects: parseAppliedSpeciesTraitEffects(raceDetail),
    });
    body.ac = finalized.ac;
    body.speed = finalized.speed;
  }

  if (!classDetail) return { body: { ...body, characterData: withCharacterBuild({ ...body.characterData, characterBuild: form.characterBuild }, { classes: [], talents: classInvocations }) } };
  const contexts = form.classOptionContexts?.map((context) => context.owner === primaryClassEntryId ? { detail: classDetail, owner: primaryClassEntryId, level: form.level } : context);
  const nextData = encodeBuildClassForm(body.characterData, classDetail, primaryClassEntryId, form.level, form.subclass);
  const buildData = withCharacterBuild({ ...nextData,
    ...(isEditing && !nextData.hpProgressionHistory ? { hpProgressionHistory: (args.existingHpProgressionHistory ?? form.characterBuild?.hpHistory ?? []) as HpProgressionEntry[] } : {}), characterBuild: form.characterBuild }, {
    classes: contexts ?? [{ detail: classDetail, owner: primaryClassEntryId, level: form.level }], talents: classInvocations,
  });
  return { body: { ...body, characterData: buildData } };
}
