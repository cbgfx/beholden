import { collectSpeciesTraitChoiceBundles } from "@/domain/character/speciesTraitChoices";
import { requirementBlocks, type ProgressionRequirement } from "@beholden/shared/domain/progressionRequirements";
import { ABILITY_KEYS } from "../constants/CharacterCreatorConstants";
import { abilityNamesToKeys, parseStartingEquipmentOptions } from "./CharacterCreatorUtils";
import type { BgDetail, RaceDetail } from "./CharacterCreatorTypes";
import type { FormState } from "./CharacterCreatorFormUtils";
import type { CreatorClassDetailLike } from "./CharacterCreatorClassCoreUtils";
import { hasOpenEquipmentChoice } from "../shared/EquipmentItemChoices";
import { skillOverlapMessage, type SkillOverlap } from "./skillOverlaps";

/**
 * What is still missing on the Species, Background and Ability Scores steps. Both the Next button
 * and the requirements list use these, so jumping between steps can't skip a required choice.
 */
export interface StepProblem { id: string; message: string; step: number }

const list = (step: number, checks: Array<[id: string, missing: boolean, message: string]>): StepProblem[] =>
  checks.filter(([, missing]) => missing).map(([id, , message]) => ({ id, message, step }));

export function speciesProblems(form: FormState, raceDetail: RaceDetail | null): StepProblem[] {
  if (!raceDetail) return [];
  const choices = raceDetail.parsedChoices;
  const ability = choices?.abilityScoreChoice;
  const evenTarget = ability?.flexible
    ? Math.min((ability.from ?? ABILITY_KEYS).length, Math.max(1, ability.count))
    : 0;
  const bonusCount = Object.keys(form.raceAbilityBonuses).length;
  const missingAbility = ability
    ? ability.flexible
      ? bonusCount !== (form.raceAbilityMode === "split" ? 2 : evenTarget)
      : form.chosenRaceAbilityChoices.length < ability.count
    : false;
  return list(3, [
    ["species-size", Boolean(choices?.hasChosenSize && !form.chosenRaceSize), "Choose your species size."],
    ["species-abilities", missingAbility, "Choose your species ability score increases."],
    ["species-skills", form.chosenRaceSkills.length < (choices?.skillChoice?.count ?? 0), "Choose your species skills."],
    ["species-tools", form.chosenRaceTools.length < (choices?.toolChoice?.count ?? 0), "Choose your species tools."],
    ["species-languages", form.chosenRaceLanguages.length < (choices?.languageChoice?.count ?? 0), "Choose your species languages."],
    ["species-feat", Boolean(choices?.hasFeatChoice && !form.chosenRaceFeatId), "Choose your species feat."],
    ["species-spell-ability", Boolean(choices?.spellcastingAbilityChoice && !form.chosenRaceSpellAbility), "Choose your species spellcasting ability."],
    ["species-traits", collectSpeciesTraitChoiceBundles(raceDetail).some((bundle) => !form.chosenFeatureChoices[bundle.key]?.[0]), "Choose your species trait options."],
  ]);
}

export function backgroundProblems(form: FormState, bgDetail: BgDetail | null): StepProblem[] {
  if (!bgDetail) return [];
  const prof = bgDetail.proficiencies;
  const abilityKeys = prof?.abilityScores ? abilityNamesToKeys(prof.abilityScores) : [];
  const evenTarget = prof?.abilityScoreChoose
    ? Math.min(abilityKeys.length, Math.max(1, prof.abilityScoreChoose))
    : abilityKeys.length;
  const bonusCount = Object.keys(form.bgAbilityBonuses).length;
  const equipment = parseStartingEquipmentOptions(bgDetail.equipmentOptions);
  const chosenEquipment = equipment.find((option) => option.id === form.chosenBgEquipmentOption);
  const missingItem = hasOpenEquipmentChoice(equipment, form.chosenBgEquipmentOption, form.chosenFeatureChoices);
  return list(4, [
    ["background-abilities", abilityKeys.length > 0 && bonusCount !== (form.bgAbilityMode === "split" ? 2 : evenTarget), "Choose your background ability score increases."],
    ["background-skills", form.chosenBgSkills.length < (prof?.skills.choose ?? 0), "Choose your background skills."],
    ["background-tools", form.chosenBgTools.length < (prof?.tools.choose ?? 0), "Choose your background tools."],
    ["background-languages", form.chosenBgLanguages.length < (prof?.languages.choose ?? 0), "Choose your background languages."],
    ["background-feat", (prof?.featChoice ?? 0) > 0 && !form.chosenBgOriginFeatId, "Choose your background feat."],
    ["background-equipment", equipment.length > 0 && (!chosenEquipment || missingItem), "Choose your background equipment."],
  ]);
}

/** An open pick inside the class's equipment, such as which Holy Symbol. */
function classEquipmentProblems(form: FormState, classDetail?: Pick<CreatorClassDetailLike, "equipmentOptions"> | null): StepProblem[] {
  const options = parseStartingEquipmentOptions(classDetail?.equipmentOptions);
  return list(6, [
    ["class-equipment", hasOpenEquipmentChoice(options, form.chosenClassEquipmentOption, form.chosenFeatureChoices), "Choose your class equipment."],
  ]);
}

/** Point buy may leave points unspent and any rolled score is valid, so only the standard array can be unfinished. */
export function abilityScoreProblems(form: FormState): StepProblem[] {
  return list(5, [
    ["ability-scores", form.abilityMethod === "standard" && ABILITY_KEYS.some((key) => (form.standardAssign[key] ?? -1) < 0), "Assign all six ability scores."],
  ]);
}

/**
 * Every step problem that must be fixed before saving.
 *
 * An existing character only has to complete its species or background choices if that species or
 * background changed. Older characters can have these choices built into their scores without a
 * record of them, so asking again would add the same ability increases twice. Starting equipment
 * and ability scores are only set up when a character is created.
 */
export function creatorStepProblems(args: {
  form: FormState;
  raceDetail: RaceDetail | null;
  bgDetail: BgDetail | null;
  classDetail?: Pick<CreatorClassDetailLike, "equipmentOptions"> | null;
  skillOverlaps: SkillOverlap[];
  featSummaries?: Array<{ id: string; repeatable?: boolean }>;
  /** Null when creating; the saved species and background when editing. */
  original: { raceId: string; bgId: string } | null;
}): StepProblem[] {
  const { form, raceDetail, bgDetail, skillOverlaps, original } = args;
  // A species feat picked first can turn out to be the one the background gives.
  const sameFeat = Boolean(form.chosenRaceFeatId) && form.chosenRaceFeatId === form.chosenBgOriginFeatId
    && !args.featSummaries?.find((feat) => feat.id === form.chosenRaceFeatId)?.repeatable;
  return [
    ...list(3, [["same-origin-feat", sameFeat, "Your background already gives this feat. Choose another species feat."]]),
    ...(!original || form.raceId !== original.raceId ? speciesProblems(form, raceDetail) : []),
    ...(!original || form.bgId !== original.bgId
      ? backgroundProblems(form, bgDetail).filter((problem) => !original || problem.id !== "background-equipment")
      : []),
    ...(!original ? classEquipmentProblems(form, args.classDetail) : []),
    ...(!original ? abilityScoreProblems(form) : []),
    ...skillOverlaps.map((overlap) => ({
      id: `skill-overlap:${overlap.pickId}:${overlap.skill}`, message: skillOverlapMessage(overlap), step: overlap.step,
    })),
  ];
}

/** Steps that still need something, so they aren't ticked as done. */
export function incompleteSteps(requirements: ProgressionRequirement[]): Set<number> {
  const steps = new Set(requirements.filter(requirementBlocks).map((requirement) => requirement.step ?? 8));
  // Without a ruleset nothing else can be checked yet; without a class, neither can the steps built on it.
  if (steps.has(1)) for (let step = 2; step <= 12; step++) steps.add(step);
  if (steps.has(2)) for (const step of [6, 7, 8, 9]) steps.add(step);
  return steps;
}
