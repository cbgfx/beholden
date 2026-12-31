import { creatorStepProblems } from "./utils/creatorStepProblems";
import { evaluateChoiceRequirement, type ProgressionRequirement } from "@beholden/shared/domain/progressionRequirements";
import { creatorRequirements } from "./creatorRequirements";
import type { ParsedFeatDetailLike as BackgroundFeat } from "@/views/character-creator/utils/FeatChoiceTypes";
import { deriveRaceAbilityBonuses, resolvedScores, type FormState } from "@/views/character-creator/utils/CharacterCreatorFormUtils";
import type { useCreatorCompendiumCatalogs } from "@/views/character-creator/useCreatorCompendiumCatalogs";
import type { useCharacterCreatorDerivedState } from "@/views/character-creator/useCharacterCreatorDerivedState";
import type { useCharacterCreatorFeatDetails } from "@/views/character-creator/useCharacterCreatorFeatDetails";
import type { useCreatorSelectedCompendium } from "@/views/character-creator/useCreatorSelectedCompendium";
import type { CreatorEditSummary } from "@/views/character-creator/creatorEditSummary";
import type { InvocationFeatChoiceEntry } from "@/domain/character/invocationFeatChoices";

type Requirements = Parameters<typeof creatorRequirements>[0];

type Args = Pick<ReturnType<typeof useCharacterCreatorDerivedState>,
  "selectedClassFeatureProficiencyChoices" | "selectedFeatGrantedAbilityBonuses"
  | "selectedFeatAbilityMaximums" | "selectedFeatAbilityProgression" | "step5SkillList" | "step5NumSkills"
  | "step5ChoiceState" | "skillOverlaps" | "step6SpellListChoices" | "step6ResolvedSpellChoices"
  | "selectedFeatSpellcastingAbilityChoices" | "growthChoiceDefinitions" | "featSpellChoiceLoadState"
  | "growthChoiceLoadState" | "growthOptionEntriesByKey" | "preparedSpellProgressionChoiceDefinitions"
  | "levelUpFeatLevels" | "levelUpFeatConflict" | "eligibleInvocationIds"
> & Pick<ReturnType<typeof useCreatorSelectedCompendium>,
  "classDetail" | "raceDetail" | "bgDetail" | "loadRequirements" | "classSpellOptionsLoaded"
> & Pick<ReturnType<typeof useCreatorCompendiumCatalogs>,
  "loadStates"
> & {
  form: FormState;
  featSummaries: Array<{ id: string; repeatable?: boolean }>;
  isEditing: boolean;
  editSummaryFallback: CreatorEditSummary | null;
  creatorResolvedScores: ReturnType<typeof resolvedScores>;
  invocCount: number;
  hpReviewRequired: boolean;
  hpReviewed: boolean;
  invocationFeatChoices: InvocationFeatChoiceEntry[];
  invocationGrantedFeatChoicesValid: boolean;
  allFeatSpellChoiceOptions: Requirements["spellOptions"];
  featDetailCache: Record<string, BackgroundFeat>;
  featLoad: ReturnType<typeof useCharacterCreatorFeatDetails>;
};

/** Everything the character still needs, step by step, including options that are still loading. */
export function collectCreatorRequirements({
  form, isEditing, editSummaryFallback, creatorResolvedScores, invocCount, hpReviewRequired, hpReviewed,
  featSummaries, invocationFeatChoices, invocationGrantedFeatChoicesValid, allFeatSpellChoiceOptions, featDetailCache,
  featLoad, classDetail, raceDetail, bgDetail, loadRequirements, classSpellOptionsLoaded,
  loadStates, selectedClassFeatureProficiencyChoices, selectedFeatGrantedAbilityBonuses,
  selectedFeatAbilityMaximums, selectedFeatAbilityProgression, step5SkillList, step5NumSkills,
  step5ChoiceState, skillOverlaps, step6SpellListChoices, step6ResolvedSpellChoices,
  selectedFeatSpellcastingAbilityChoices, growthChoiceDefinitions, featSpellChoiceLoadState,
  growthChoiceLoadState, growthOptionEntriesByKey, preparedSpellProgressionChoiceDefinitions,
  levelUpFeatLevels, levelUpFeatConflict, eligibleInvocationIds,
}: Args): ProgressionRequirement[] {
  const requirements = creatorRequirements({
    existingClasses: editSummaryFallback?.existingClasses,
    form, classDetail, scores: creatorResolvedScores, levelUpFeatLevels,
    scoresBeforeAsi: resolvedScores(form, selectedFeatGrantedAbilityBonuses, deriveRaceAbilityBonuses(raceDetail, raceDetail?.parsedChoices?.abilityScoreChoice, form), selectedFeatAbilityMaximums, selectedFeatAbilityProgression.filter((step) => form.chosenLevelUpFeats.some((entry) => entry.level === step.level && entry.type === "feat"))),
    levelUpFeatConflict: Boolean(levelUpFeatConflict), loads: [
      ...loadRequirements,
      ...Object.entries(loadStates).map(([name, state]) => ({
        id: `load:catalog:${name}`, step: name === "classes" ? 2 : name === "species" ? 3 : name === "backgrounds" ? 4 : 6,
        state,
        message: state === "failed" ? `Could not load the ${name} catalog. Retry loading options.` : state === "loading" ? `Loading the ${name} catalog...` : `Loaded the ${name} catalog.`,
      })),
    ],
    optionsLoaded: classSpellOptionsLoaded, step5: step5ChoiceState,
    stepProblems: creatorStepProblems({ form, featSummaries, raceDetail, bgDetail, classDetail, skillOverlaps, original: isEditing ? editSummaryFallback?.original ?? { raceId: form.raceId, bgId: form.bgId } : null }),
    skillsCount: step5NumSkills, skillOptions: step5SkillList,
    invocCount, invocationIds: [...eligibleInvocationIds],
    invocationFeatChoices, invocationGrantedFeatChoicesValid,
    spellLists: step6SpellListChoices, spellChoices: step6ResolvedSpellChoices,
    spellOptions: allFeatSpellChoiceOptions,
  });
  const selectedFeatIds = [
    form.chosenRaceFeatId, form.chosenBgOriginFeatId,
    ...Object.values(form.chosenClassFeatIds),
    ...form.chosenLevelUpFeats.filter((entry) => entry.type === "feat").map((entry) => entry.featId),
  ].filter((id): id is string => Boolean(id));
  for (const id of new Set(selectedFeatIds)) {
    const detail = featDetailCache[id];
    requirements.push({
      id: "feat:" + id, step: 7,
      state: featLoad.failed ? "failed" : !featLoad.loading && detail ? "complete" : "loading",
      message: featLoad.failed ? "Could not load selected feats. Retry loading options." : !featLoad.loading && detail ? detail.name : "Loading selected feat choices...",
    });
  }
  for (const entry of growthChoiceDefinitions) {
    const selected = form.chosenFeatureChoices[entry.key] ?? [];
    requirements.push({
      ...evaluateChoiceRequirement({ id: entry.key, step: 8, loading: growthChoiceLoadState === "loading" || growthOptionEntriesByKey[entry.key] === undefined, selected, count: entry.totalCount, options: growthOptionEntriesByKey[entry.key]?.map((option) => option.id), message: "Complete " + entry.title + "." }),
      ...(growthChoiceLoadState === "failed" ? { state: "failed" as const, message: "Could not load options for " + entry.title + ". Retry loading options." } : {}),
    });
  }
  if (step6ResolvedSpellChoices.length > 0 && featSpellChoiceLoadState !== "complete") requirements.push({
    id: "load:feat-spell-choices", step: 8, state: featSpellChoiceLoadState,
    message: featSpellChoiceLoadState === "failed" ? "Could not load feat spell choices. Retry loading options." : "Loading feat spell choices...",
  });
  for (const entry of selectedFeatSpellcastingAbilityChoices) {
    requirements.push(evaluateChoiceRequirement({ id: entry.key, selected: entry.chosen, count: entry.max, step: 8, message: "Choose the spellcasting ability for " + entry.title + "." }));
  }
  for (const entry of preparedSpellProgressionChoiceDefinitions) {
    requirements.push(evaluateChoiceRequirement({ id: entry.key, selected: form.chosenFeatureChoices[entry.key] ?? [], count: 1, options: entry.options, step: 8, message: entry.prompt }));
  }
  for (const entry of growthChoiceDefinitions) {
    if (!entry.abilityChoice) continue;
    requirements.push(evaluateChoiceRequirement({ id: entry.abilityChoice.key, selected: form.chosenFeatureChoices[entry.abilityChoice.key] ?? [], count: 1, options: entry.abilityChoice.options, step: 8, message: "Choose an ability for " + entry.title + "." }));
  }
  for (const entry of selectedClassFeatureProficiencyChoices) {
    if (entry.choice?.count.kind !== "fixed") continue;
    const id = "classfeature:" + (entry.choiceId ?? entry.id);
    requirements.push(evaluateChoiceRequirement({ id, selected: form.chosenFeatureChoices[id] ?? [], count: entry.choice.count.value, step: 7, message: "Complete " + entry.source.name + "." }));
  }
  if (hpReviewRequired) requirements.push({
    id: "hp-review", step: 9, state: hpReviewed ? "complete" : "incomplete",
    message: "Review HP Max after changing class, level, or Constitution.",
  });
  for (const issue of editSummaryFallback?.progressionRepairIssues ?? []) requirements.push({
    id: `migration:${issue.code}`, step: 6, state: "failed", message: `This beta character needs progression repair: ${issue.message}`,
  });
  return requirements;
}
