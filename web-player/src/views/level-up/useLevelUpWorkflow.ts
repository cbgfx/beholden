import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import React, { useState } from "react";
import { useInvocationGrantedFeatChoices } from "@/views/shared/useInvocationGrantedFeatChoices";
import type { AsiMode, HpChoice } from "@/views/level-up/LevelUpTypes";
import {
  deriveFeatAbilityMaximums,
  deriveFeatAbilityBonuses,
  deriveHpGain,
  deriveLevelUpValidation,
  type LevelUpBlockerKey,
} from "@/views/level-up/LevelUpUtils";
import { deriveFeatHitPointMaxBonus, withMissingFeatHpEffects } from "@/domain/character/featEffects";
import { useFeatListedSpells, withFeatListedSpells } from "@/views/shared/useFeatListedSpells";
import { useLevelUpInitialData } from "@/views/level-up/useLevelUpInitialData";
import { useLevelUpDerivedState } from "@/views/level-up/useLevelUpDerivedState";
import { useLevelUpChoiceSelections } from "@/views/level-up/useLevelUpChoiceSelections";
import { useLevelUpSelectionSanitizers } from "@/views/level-up/useLevelUpSelectionSanitizers";
import { useLevelUpSubmit } from "@/views/level-up/useLevelUpSubmit";
import { useLevelUpActions } from "@/views/level-up/useLevelUpActions";
import { describeMulticlassRequirement, multiclassRequirementMet, multiclassSkillOptions } from "@/domain/character/multiclassEligibility";
import { ALL_SKILLS } from "@/views/character/CharacterSheetConstants";
import type { NavigateFunction } from "react-router-dom";
import { levelUpBlockerText } from "./levelUpBlockerText";
import { useExtraFeatDetails } from "./useExtraFeatDetails";

/**
 * Everything the level-up screen knows and decides: what the player has picked so far, what the next
 * level offers, what is still missing, and saving it. The step components only draw this.
 */
export function useLevelUpWorkflow(id: string | undefined, navigate: NavigateFunction) {
  const translateUi = useUiTranslation("playerUi");

  const {
    char,
    classDetail,
    loading,
    error,
    setError,
    retryOptions,
    nextLevel,
    nextClassLevel,
    mergedAutolevels,
    primaryClassEntry,
    classEntries,
    classCatalog,
    ownedClassDetails,
    targetClassKey,
    setTargetClassKey,
    targetClassId,
    targetClassEntryId,
    selectedClassEntry,
    isAddingClass,
    subclass,
    setSubclass,
    chosenCantrips,
    setChosenCantrips,
    chosenSpells,
    setChosenSpells,
    chosenInvocations,
    setChosenInvocations,
    chosenExpertise,
    setChosenExpertise,
    chosenFeatureChoices,
    setChosenFeatureChoices,
    featSummaries,
    chosenFeatId,
    setChosenFeatId,
    chosenFeatDetail: loadedChosenFeatDetail,
    classCantrips,
    classSpells: ownClassSpells,
    classInvocations,
    classSpellOptionsLoaded: ownClassSpellOptionsLoaded,
  } = useLevelUpInitialData(id);

  const [invocationReplacementIndex, setInvocationReplacementIndex] = useState<number | null>(null);
  const [cantripReplacementIndex, setCantripReplacementIndex] = useState<number | null>(null);
  React.useEffect(() => setCantripReplacementIndex(null), [targetClassKey]);
  const [spellReplacementId, setSpellReplacementId] = useState<string | null>(null);
  React.useEffect(() => setSpellReplacementId(null), [targetClassKey]);
  React.useEffect(() => setInvocationReplacementIndex(null), [targetClassKey]);

  // HP
  const [hpChoice, setHpChoice] = useState<HpChoice>(null);
  const [physicalDieResult, setPhysicalDieResult] = useState<number | null>(null);
  const [manualHp, setManualHp] = useState<string>("");
  React.useEffect(() => {
    setHpChoice(null);
    setPhysicalDieResult(null);
    setManualHp("");
  }, [targetClassKey]);

  // ASI
  const [asiMode, setAsiMode] = useState<AsiMode>(null);
  const [asiStats, setAsiStats] = useState<Record<string, number>>({});
  const chosenFeatDetail = asiMode === "feat" ? loadedChosenFeatDetail : null;
  React.useEffect(() => {
    setAsiMode(null);
    setAsiStats({});
    setChosenFeatId("");
  }, [targetClassKey, setChosenFeatId]);
  const savedData = char?.characterData;
  const featListedSpells = useFeatListedSpells({
    classSpells: ownClassSpells,
    feats: [chosenFeatDetail],
    featIds: [savedData?.chosenRaceFeatId, savedData?.chosenBgOriginFeatId, ...Object.values(savedData?.chosenClassFeatIds ?? {}),
      ...(savedData?.chosenLevelUpFeats ?? []).map((entry) => entry.featId), ...(savedData?.extraFeatIds ?? [])]
      .filter((featId): featId is string => typeof featId === "string"),
    ruleset: char?.ruleset,
  });
  const classSpells = featListedSpells.classSpells;
  const classSpellOptionsLoaded = ownClassSpellOptionsLoaded && featListedSpells.loaded;
  const [chosenMulticlassSkills, setChosenMulticlassSkills] = useState<string[]>([]);
  const [chosenMulticlassTools, setChosenMulticlassTools] = useState<string[]>([]);
  React.useEffect(() => {
    setChosenMulticlassSkills([]);
    setChosenMulticlassTools([]);
  }, [targetClassKey]);

  // Feature expand
  const [expandedFeatures, setExpandedFeatures] = useState<string[]>([]);
  const [featSearch, setFeatSearch] = useState("");
  const [chosenFeatOptions, setChosenFeatOptions] = useState<Record<string, string[]>>({});
  React.useEffect(() => {
    setChosenFeatOptions((char?.characterData?.chosenFeatOptions ?? {}) as Record<string, string[]>);
  }, [char?.id, char?.characterData?.chosenFeatOptions]);

  const {
    hd,
    conMod,
    hpAverage,
    usesFlexiblePreparedSpellsModel,
    classChoiceGroups,
    newFeatures,
    isAsiLevel,
    newSlots,
    subclassOptions,
    showSubclassChoice,
    needsSubclassChoice,
    subclassOverview,
    selectedSubclassFeatures,
    cantripCount,
    invocCount,
    prepCount,
    maxSpellLevel,
    spellcaster,
    expertiseChoices,
    expertiseSkills,
    expertiseReplacementChoices,
    fightingStyleReplacementChoice,
    pactBoonReplacementChoice,
    charProficiencies,
    proficientSkills,
    existingExpertise,
    existingClassSpellNames,
    featChoiceEntries,
    featSourceLabel,
    featSpellListChoices,
    featResolvedSpellChoices,
    classFeatureResolvedSpellChoices,
    cantripReplacementCount,
    canReplaceSpell,
    classFeatureProficiencyChoices,
    classFeatureSkillKeys,
    classFeatureToolKeys,
    classFeatureLanguageKeys,
    classFeatureSaveKeys,
    growthChoiceDefinitions,
    preparedSpellProgressionChoiceDefinitions,
    preparedSpellProgressionGrantedKeys,
    invocationResolvedSpellChoices,
    invocationFeatChoices,
    allInvocationFeatChoices,
    allowedInvocationIds,
    featSpellChoiceOptions,
    classFeatureSpellChoiceOptions: ownClassFeatureSpellChoiceOptions,
    invocationSpellChoiceOptions,
    growthOptionEntriesByKey,
  } = useLevelUpDerivedState({
    char,
    classDetail,
    ownedClassDetails,
    mergedAutolevels,
    nextLevel,
    nextClassLevel,
    primaryClassEntry,
    subclass,
    chosenCantrips,
    chosenInvocations,
    chosenFeatOptions,
    chosenFeatureChoices,
    chosenFeatDetail,
    featSummaries,
    classCantrips,
    classInvocations,
    chosenMulticlassSkills,
  });

  const classFeatureSpellChoiceOptions = React.useMemo(
    () => withFeatListedSpells(ownClassFeatureSpellChoiceOptions, classFeatureResolvedSpellChoices,
      { classDetail, listedSpells: featListedSpells.listedSpells, loaded: featListedSpells.loaded }),
    [ownClassFeatureSpellChoiceOptions, classFeatureResolvedSpellChoices, classDetail, featListedSpells.listedSpells, featListedSpells.loaded],
  );

  useLevelUpSelectionSanitizers({
    char,
    classCantrips,
    classSpells,
    classInvocations,
    classSpellOptionsLoaded,
    existingClassSpellNames,
    cantripCount,
    maxSpellLevel,
    usesFlexiblePreparedSpellsModel,
    prepCount,
    allowedInvocationIds,
    invocCount,
    setChosenCantrips,
    setChosenSpells,
    setChosenInvocations,
    expertiseChoices,
    expertiseReplacementChoices,
    proficientSkills,
    expertiseSkills,
    existingExpertise,
    setChosenExpertise,
  });

  const hpGain = deriveHpGain(hpChoice, hpAverage, physicalDieResult, manualHp, hd, conMod);
  const featAbilityBonuses = React.useMemo(
    () => deriveFeatAbilityBonuses({ chosenFeatDetail, chosenFeatOptions, featChoiceEntries, nextLevel }),
    [chosenFeatDetail, chosenFeatOptions, featChoiceEntries, nextLevel]
  );
  const featAbilityMaximums = deriveFeatAbilityMaximums({ chosenFeatDetail, chosenFeatOptions, featChoiceEntries, nextLevel });
  const featHpBonus = asiMode === "feat"
    ? deriveFeatHitPointMaxBonus([chosenFeatDetail], nextLevel)
    : 0;

  // Current scores + ASI deltas
  const baseScores = React.useMemo<Record<string, number>>(
    () => ({
      str: char?.strScore ?? 10,
      dex: char?.dexScore ?? 10,
      con: char?.conScore ?? 10,
      int: char?.intScore ?? 10,
      wis: char?.wisScore ?? 10,
      cha: char?.chaScore ?? 10,
    }),
    [char?.chaScore, char?.conScore, char?.dexScore, char?.intScore, char?.strScore, char?.wisScore],
  );
  const {
    featChoiceOptionsByKey,
    extraFeatSpellSelectionsValid,
    cantripChoiceCount,
    spellChoiceCount,
    invocationChoiceCount,
    displayedChosenCantrips,
    displayedChosenSpells,
    displayedChosenInvocations,
    lockedCantripIds,
    lockedSpellIds,
    lockedInvocationIds,
    lockedInvocationSelectionIds,
    maneuverChoiceEntries,
    planChoiceEntries,
    progressionTableChoiceEntries,
    effectiveChosenCantrips,
    effectiveChosenSpells,
    effectiveChosenInvocations,
    globallyChosenSpellChoiceIds,
    globallyChosenSpellChoiceNames,
  } = useLevelUpChoiceSelections({
    invocationReplacementIndex,
    targetClassKey,
    char,
    nextLevel,
    chosenFeatDetail,
    featChoiceEntries,
    featSpellChoiceOptions,
    featSpellListChoices,
    featResolvedSpellChoices,
    classFeatureResolvedSpellChoices,
    classFeatureProficiencyChoices,
    invocationResolvedSpellChoices,
    classFeatureSpellChoiceOptions,
    invocationSpellChoiceOptions,
    growthChoiceDefinitions,
    growthOptionEntriesByKey,
    preparedSpellProgressionChoiceDefinitions,
    preparedSpellProgressionGrantedKeys,
    chosenFeatureChoices,
    setChosenFeatureChoices,
    chosenFeatOptions,
    setChosenFeatOptions,
    chosenCantrips,
    chosenSpells,
    chosenInvocations,
    classCantrips,
    classSpells,
    classInvocations,
    existingClassSpellNames,
    cantripCount,
    cantripReplacementCount,
    maxSpellLevel,
    cantripReplacementIndex,
    spellReplacementId: canReplaceSpell ? spellReplacementId : null,
    usesFlexiblePreparedSpellsModel,
    prepCount,
    allowedInvocationIds,
    invocCount,
  });
  const invocationGrantedFeatChoices = useInvocationGrantedFeatChoices({
    ruleset: char?.ruleset ?? "5.5e",
    choices: invocationFeatChoices,
    selectedOptions: chosenFeatOptions,
    level: nextLevel,
  });
  const invocationFeatSelectionsValid = invocationFeatChoices.every(
    (choice) => (chosenFeatOptions[choice.key] ?? []).length === choice.count,
  );
  const allExtraSelectionsValid = extraFeatSpellSelectionsValid && invocationFeatSelectionsValid && invocationGrantedFeatChoices.valid;
  const existingExtraFeatDetails = useExtraFeatDetails(char);
  const existingHpEffects = withMissingFeatHpEffects(
    Array.isArray(char?.characterData?.progressionHpEffects) ? char.characterData.progressionHpEffects : [],
    existingExtraFeatDetails,
  );
  const existingFeatIds = new Set([...(char?.characterData?.extraFeatIds ?? []),
    ...(char?.characterData?.chosenLevelUpFeats ?? []).flatMap((entry) => entry.featId ? [entry.featId] : []),
    char?.characterData?.chosenRaceFeatId, char?.characterData?.chosenBgOriginFeatId].filter(Boolean));
  // Feats an invocation grants count as they are picked now, not as they were saved.
  const savedInvocationFeatIds = React.useMemo(() => new Set(Object.entries(char?.characterData?.chosenFeatOptions ?? {})
    .flatMap(([key, values]) => key.startsWith("invocation:") ? values : [])), [char?.characterData?.chosenFeatOptions]);
  const newGrantedFeatHp = deriveFeatHitPointMaxBonus(invocationGrantedFeatChoices.details.filter((feat) => !existingFeatIds.has(feat.id)), nextLevel);

  const { filteredFeatSummaries, featPrereqsMet, featRepeatableValid, canConfirm: baseCanConfirm, blockers: baseBlockers } = React.useMemo(
    () =>
      deriveLevelUpValidation({
        ruleset: char?.ruleset ?? "5.5e",
        isAsiLevel,
        asiMode,
        asiStats,
        needsSubclassChoice,
        subclass,
        cantripCount,
        chosenCantrips: effectiveChosenCantrips,
        spellcaster,
        usesFlexiblePreparedSpellsModel,
        prepCount,
        chosenSpells: effectiveChosenSpells,
        invocCount,
        chosenInvocations: effectiveChosenInvocations,
        expertiseChoices,
        expertiseReplacementChoices,
        chosenExpertise,
        chosenFeatDetail,
        featChoiceEntries,
        chosenFeatOptions,
        nextLevel,
        className: classDetail?.name ?? char?.className,
        level: nextLevel,
        scores: baseScores,
        prof: charProficiencies,
        featSearch,
        featSummaries,
        hpGain,
        existingLevelUpFeats: char?.characterData?.chosenLevelUpFeats ?? [],
        ownedFeatIds: [
          char?.characterData?.chosenRaceFeatId,
          char?.characterData?.chosenBgOriginFeatId,
          ...Object.values(char?.characterData?.chosenClassFeatIds ?? {}),
          ...(char?.characterData?.extraFeatIds ?? []).filter((id) => !savedInvocationFeatIds.has(id)),
          ...invocationGrantedFeatChoices.featIds,
        ].map((value) => String(value ?? "")).filter(Boolean),
      }),
    [
      isAsiLevel,
      asiMode,
      asiStats,
      needsSubclassChoice,
      subclass,
      cantripCount,
      effectiveChosenCantrips,
      spellcaster,
      usesFlexiblePreparedSpellsModel,
      prepCount,
      effectiveChosenSpells,
      invocCount,
      effectiveChosenInvocations,
      expertiseChoices,
      expertiseReplacementChoices,
      chosenExpertise,
      chosenFeatDetail,
      featChoiceEntries,
      chosenFeatOptions,
      nextLevel,
      classDetail?.name,
      char?.className,
      char?.ruleset,
      char?.characterData?.chosenLevelUpFeats,
      char?.characterData?.chosenRaceFeatId,
      char?.characterData?.chosenBgOriginFeatId,
      char?.characterData?.chosenClassFeatIds,
      char?.characterData?.extraFeatIds,
      savedInvocationFeatIds,
      invocationGrantedFeatChoices.featIds,
      baseScores,
      charProficiencies,
      featSearch,
      featSummaries,
      hpGain,
    ]
  );

  const multiclassRequirements = React.useMemo(() => {
    if (!isAddingClass || !classDetail) return [];
    return [
      ...classEntries.map((entry) => ({ name: entry.className ?? ownedClassDetails[entry.id]?.name ?? "Current class", detail: ownedClassDetails[entry.id] })),
      { name: classDetail.name, detail: classDetail },
    ].flatMap(({ name, detail }) => {
      const requirement = detail?.multiclass?.requirements;
      if (!requirement) return [];
      return [{ name, label: describeMulticlassRequirement(requirement.ability, requirement.minimum ?? 13), met: multiclassRequirementMet(requirement.ability, requirement.minimum, baseScores) }];
    }).filter((requirement, index, all) => all.findIndex(other => other.name === requirement.name && other.label === requirement.label) === index);
  }, [baseScores, classDetail, classEntries, isAddingClass, ownedClassDetails]);
  const multiclassEligible = (!isAddingClass || classEntries.every((entry) => Boolean(ownedClassDetails[entry.id])))
    && multiclassRequirements.every((requirement) => requirement.met);
  const multiclassSkillChoices = multiclassSkillOptions(classDetail?.multiclass?.skills?.from, ALL_SKILLS.map((skill) => skill.name), proficientSkills);
  const multiclassSkillCount = isAddingClass ? Math.min(classDetail?.multiclass?.skills?.choose ?? 0, multiclassSkillChoices.length) : 0;
  const multiclassToolCount = isAddingClass ? (classDetail?.multiclass?.tools?.choices ?? []).reduce((sum, choice) => sum + choice.count, 0) : 0;
  const multiclassChoicesComplete = chosenMulticlassSkills.length === multiclassSkillCount && chosenMulticlassTools.length === multiclassToolCount;
  const classChoicesComplete = classChoiceGroups.every((group) => group.options.some((option) => option.id === chosenFeatureChoices[group.key]?.[0]));
  const ownedClassesReady = classEntries.every((entry) => Boolean(ownedClassDetails[entry.id]));
  const canConfirm = Boolean(classDetail) && classSpellOptionsLoaded && ownedClassesReady && baseCanConfirm && multiclassEligible && multiclassChoicesComplete && classChoicesComplete;

  // The gates the view owns, appended to the ones the validation helper found.
  const blockers = React.useMemo<LevelUpBlockerKey[]>(() => {
    const all = [...baseBlockers];
    if (!classDetail || !classSpellOptionsLoaded || !ownedClassesReady) all.push("optionsLoading");
    if (!multiclassEligible) all.push("multiclassRequirements");
    if (!multiclassChoicesComplete) all.push("multiclassChoices");
    if (!classChoicesComplete) all.push("classChoices");
    if (!allExtraSelectionsValid) all.push("extraChoices");
    return all;
  }, [classDetail, classSpellOptionsLoaded, ownedClassesReady, allExtraSelectionsValid, baseBlockers, classChoicesComplete, multiclassChoicesComplete, multiclassEligible]);

  const blockerText = blockers.map((blocker) => levelUpBlockerText(blocker, translateUi));

  const {
    availableCantripChoices,
    availableSpellChoices,
    availableInvocationChoices,
    toggleAsiPoint,
    clearAsi,
    toggleSelection,
    toggleMultiChoice,
    resetHpToAverage,
    rollHp,
    chooseHpManual,
  } = useLevelUpActions({
    baseScores,
    hd,
    conMod,
    classCantrips,
    classSpells,
    classInvocations,
    lockedCantripIds,
    lockedSpellIds,
    lockedInvocationIds,
    preparedSpellProgressionGrantedKeys,
    maxSpellLevel,
    allowedInvocationIds,
    setHpChoice,
    setPhysicalDieResult,
    setManualHp,
    setAsiStats,
    setAsiMode,
  });

  const { saving, confirm } = useLevelUpSubmit({
    char,
    canConfirm,
    extraFeatSpellSelectionsValid: allExtraSelectionsValid,
    classGrantedFeats: invocationGrantedFeatChoices.details,
    classGrantedFeatSpellOptions: invocationGrantedFeatChoices.spellOptions,
    grantedFeatDetails: [...invocationGrantedFeatChoices.details, ...existingExtraFeatDetails.filter(feat => !invocationGrantedFeatChoices.details.some(other => other.id === feat.id))],
    navigate,
    setError,
    nextLevel,
    nextClassLevel,
    targetClassEntryId,
    targetClassId: targetClassId ?? classDetail?.id ?? null,
    isAddingClass,
    multiclassProficiencies: {
      skills: chosenMulticlassSkills,
      tools: [...(classDetail?.multiclass?.tools?.fixed ?? []), ...chosenMulticlassTools],
      armor: classDetail?.multiclass?.armor ?? [],
      weapons: classDetail?.multiclass?.weapons ?? [],
    },
    hpGain,
    hpChoice,
    physicalDieResult,
    featHpBonus,
    subclass,
    chosenCantrips,
    chosenSpells,
    chosenInvocations,
    chosenExpertise,
    chosenFeatOptions,
    invocationFeatChoices,
    allInvocationFeatChoices,
    chosenFeatureChoices,
    expertiseChoices,
    expertiseReplacementChoices,
    fightingStyleReplacementChoice,
    pactBoonReplacementChoice,
    featChoiceEntries,
    chosenFeatDetail,
    featSourceLabel,
    featSpellChoiceOptions,
    newFeatures,
    usesFlexiblePreparedSpellsModel,
    classDetailName: classDetail?.name,
    classDetail,
    classCantrips,
    classSpells,
    classInvocations,
    ownedClassDetails,
    effectiveChosenCantrips,
    effectiveChosenSpells,
    effectiveChosenInvocations,
    classFeatureResolvedSpellChoices,
    classFeatureSpellChoiceOptions,
    classFeatureProficiencyChoices,
    invocationResolvedSpellChoices,
    invocationSpellChoiceOptions,
    maneuverChoiceEntries,
    planChoiceEntries,
    growthOptionEntriesByKey,
    baseScores,
    asiMode,
    asiStats,
    featAbilityBonuses,
  });

  return {
    char, classDetail, loading, error, setError, retryOptions, nextLevel, nextClassLevel, classEntries,
    classCatalog, ownedClassDetails, targetClassKey, setTargetClassKey, selectedClassEntry, isAddingClass,
    subclass, setSubclass, setChosenCantrips, setChosenSpells, setChosenInvocations, chosenExpertise,
    setChosenExpertise, chosenFeatureChoices, setChosenFeatureChoices, chosenFeatId, setChosenFeatId,
    classCantrips, classSpells, classInvocations, classSpellOptionsLoaded, invocationReplacementIndex,
    setInvocationReplacementIndex, cantripReplacementIndex, setCantripReplacementIndex, hpChoice,
    canReplaceSpell, spellReplacementId, setSpellReplacementId,
    physicalDieResult, setPhysicalDieResult, manualHp, setManualHp, asiMode, setAsiMode, asiStats,
    chosenFeatDetail, chosenMulticlassSkills, setChosenMulticlassSkills, chosenMulticlassTools,
    setChosenMulticlassTools, expandedFeatures, setExpandedFeatures, featSearch, setFeatSearch,
    chosenFeatOptions, setChosenFeatOptions, hd, conMod, hpAverage, usesFlexiblePreparedSpellsModel,
    classChoiceGroups, newFeatures, isAsiLevel, newSlots, subclassOptions, showSubclassChoice,
    subclassOverview, selectedSubclassFeatures, cantripCount, invocCount, prepCount, maxSpellLevel,
    spellcaster, expertiseChoices, expertiseSkills, expertiseReplacementChoices,
    fightingStyleReplacementChoice, pactBoonReplacementChoice, proficientSkills, existingExpertise,
    featChoiceEntries, featSpellListChoices, featResolvedSpellChoices, classFeatureResolvedSpellChoices,
    cantripReplacementCount, classFeatureProficiencyChoices, classFeatureSkillKeys, classFeatureToolKeys,
    classFeatureLanguageKeys, classFeatureSaveKeys, growthChoiceDefinitions,
    preparedSpellProgressionGrantedKeys, invocationResolvedSpellChoices, invocationFeatChoices,
    allowedInvocationIds, featSpellChoiceOptions, classFeatureSpellChoiceOptions,
    invocationSpellChoiceOptions, growthOptionEntriesByKey, hpGain, featAbilityBonuses, featAbilityMaximums,
    featHpBonus, baseScores, featChoiceOptionsByKey, cantripChoiceCount,
    spellChoiceCount, invocationChoiceCount, displayedChosenCantrips, displayedChosenSpells,
    displayedChosenInvocations, lockedCantripIds, lockedSpellIds, lockedInvocationIds,
    lockedInvocationSelectionIds, maneuverChoiceEntries, planChoiceEntries, progressionTableChoiceEntries,
    effectiveChosenCantrips, effectiveChosenSpells, effectiveChosenInvocations, globallyChosenSpellChoiceIds,
    globallyChosenSpellChoiceNames, invocationGrantedFeatChoices, allExtraSelectionsValid, existingHpEffects,
    newGrantedFeatHp, filteredFeatSummaries, featPrereqsMet, featRepeatableValid, multiclassRequirements,
    multiclassEligible, multiclassSkillChoices, multiclassSkillCount, multiclassToolCount, multiclassChoicesComplete,
    blockerText, availableCantripChoices, availableSpellChoices, availableInvocationChoices, toggleAsiPoint,
    clearAsi, toggleSelection, toggleMultiChoice, resetHpToAverage, rollHp, chooseHpManual, saving, confirm,
  };
}

export type LevelUpWorkflow = ReturnType<typeof useLevelUpWorkflow>;
/** The character being levelled, once it has loaded. */
export type LevelUpCharacter = NonNullable<LevelUpWorkflow["char"]>;
