import { ALL_LANGUAGES, ALL_SKILLS, ALL_TOOLS } from "../constants/CharacterCreatorConstants";
import { getFeatChoiceOptions, normalizeChoiceKey } from "./CharacterCreatorUtils";
import type { ParsedFeatChoiceLike as Step5FeatChoiceLike, ParsedFeatLike as Step5ParsedFeatLike, ParsedFeatDetailLike as Step5BackgroundFeatLike } from "./FeatChoiceTypes";
import { getFeatSpellcastingAbilityChoice } from "./FeatSpellcastingUtils";

export type { Step5FeatChoiceLike, Step5ParsedFeatLike };

export interface Step5ClassFeatChoiceLike {
  featureName: string;
  featGroup: string;
  options: Array<{ id: string; name: string }>;
}

export interface Step5ClassExpertiseChoiceLike {
  key: string;
  source: string;
  count: number;
  options: string[] | null;
}

export interface Step5WeaponMasteryChoiceLike {
  source: string;
  count: number;
}

export interface Step5LanguageChoiceLike {
  fixed: string[];
  choose: number;
  from: string[] | null;
  source?: string;
}

interface Step5FormLike {
  chosenSkills: string[];
  chosenRaceSkills: string[];
  chosenRaceTools: string[];
  chosenRaceLanguages: string[];
  chosenBgTools: string[];
  chosenBgLanguages: string[];
  chosenBgSkills?: string[];
  chosenClassTools: string[];
  chosenClassFeatIds: Record<string, string>;
  chosenFeatOptions: Record<string, string[]>;
  chosenFeatureChoices?: Record<string, string[]>;
  chosenWeaponMasteries: string[];
}

export interface ClassToolProficiencyLike {
  fixed: string[];
  choices: Array<{ count: number; from: string[] }>;
  notes: string[];
}

export interface Step5EntryWithChoice {
  featName: string;
  feat: Step5ParsedFeatLike;
  choice: Step5FeatChoiceLike;
  key: string;
  sourceLabel?: string;
}

export interface Step5ChoiceStateArgs {
  form: Step5FormLike;
  bgDetail: { name?: string | null; proficiencies?: { languages?: Step5LanguageChoiceLike; feats?: Step5BackgroundFeatLike[] } } | null;
  raceDetailName?: string | null;
  bgOriginFeatDetail?: Step5BackgroundFeatLike | null;
  bgSkillFixed: string[];
  bgToolFixed: string[];
  classToolProficiency: ClassToolProficiencyLike | null;
  classFeatChoices: Step5ClassFeatChoiceLike[];
  classFeatDetails: Record<string, Step5BackgroundFeatLike>;
  raceFeatDetail: Step5BackgroundFeatLike | null;
  levelUpFeatDetails: Array<{ level: number; featId: string; feat: Step5BackgroundFeatLike }>;
  classLanguages: { fixed: string[]; source: string } | null;
  /** Skills granted by species, feats and class features. */
  otherGrantedSkills?: string[];
  coreLanguageChoice: Step5LanguageChoiceLike | null;
  classExpertiseChoices: Step5ClassExpertiseChoiceLike[];
  weaponMasteryChoice: Step5WeaponMasteryChoiceLike | null;
  weaponOptions: string[];
}

export interface Step5ChoiceState {
  bgFeatChoices: Step5EntryWithChoice[];
  raceFeatChoices: Step5EntryWithChoice[];
  selectedClassFeatEntries: Array<{ choice: Step5ClassFeatChoiceLike; detail: Step5BackgroundFeatLike }>;
  classSelectedFeatChoices: Step5EntryWithChoice[];
  levelUpFeatChoices: Step5EntryWithChoice[];
  allFeatChoices: Step5EntryWithChoice[];
  classToolProficiency: ClassToolProficiencyLike | null;
  missingClassFeatChoices: boolean;
  missingClassExpertiseChoices: boolean;
  missingFeatOptionSelections: boolean;
  missingCoreLanguages: boolean;
  missingWeaponMasteries: boolean;
  missingClassToolChoices: boolean;
  hasAnything: boolean;
  takenSkillKeys: Set<string>;
  takenToolKeys: Set<string>;
  takenLanguageKeys: Set<string>;
  takenExpertiseKeys: Set<string>;
}

function buildFeatChoiceEntries(
  detail: Step5BackgroundFeatLike,
  keyPrefix: string,
  sourceLabel?: string,
): Step5EntryWithChoice[] {
  const filtered = detail.parsed.choices
    .filter((choice) =>
      choice.type === "proficiency" ||
      choice.type === "weapon_mastery" ||
      choice.type === "expertise" ||
      choice.type === "ability_score" ||
      choice.type === "damage_type" ||
      choice.type === "spell" ||
      choice.type === "spell_list"
    )
    .map((choice) => ({
      featName: detail.name,
      feat: detail.parsed as Step5ParsedFeatLike,
      choice,
      key: `${keyPrefix}:${choice.id}`,
      sourceLabel,
    }));

  const abilityChoice = getFeatSpellcastingAbilityChoice(detail) as Step5FeatChoiceLike | null;
  if (!abilityChoice) return filtered;
  if (filtered.some((entry) => entry.choice.id === abilityChoice.id)) return filtered;
  return [
    ...filtered,
    {
      featName: detail.name,
      feat: detail.parsed as Step5ParsedFeatLike,
      choice: abilityChoice,
      key: `${keyPrefix}:${abilityChoice.id}`,
      sourceLabel,
    },
  ];
}

function selectedFeatOptionsMatching(
  chosenFeatOptions: Record<string, string[]>,
  choices: Step5EntryWithChoice[],
  kind: "skill" | "tool" | "language"
): string[] {
  const matcher =
    kind === "skill"
      ? (value: string) => ALL_SKILLS.some((skill) => normalizeChoiceKey(skill) === normalizeChoiceKey(value))
      : kind === "tool"
        ? (value: string) => ALL_TOOLS.some((tool) => normalizeChoiceKey(tool) === normalizeChoiceKey(value))
        : (value: string) => ALL_LANGUAGES.some((language) => normalizeChoiceKey(language) === normalizeChoiceKey(value));

  return choices.flatMap(({ key }) => (chosenFeatOptions[key] ?? []).filter(matcher));
}

export function duplicateLockedForStep5(
  kind: "skill" | "tool" | "language" | "expertise",
  value: string,
  selected: boolean,
  taken: Pick<Step5ChoiceState, "takenSkillKeys" | "takenToolKeys" | "takenLanguageKeys" | "takenExpertiseKeys">
): boolean {
  if (selected) return false;
  const key = normalizeChoiceKey(value);
  if (kind === "skill") return taken.takenSkillKeys.has(key);
  if (kind === "tool") return taken.takenToolKeys.has(key);
  if (kind === "expertise") return taken.takenExpertiseKeys.has(key) || !taken.takenSkillKeys.has(key);
  return taken.takenLanguageKeys.has(key);
}

export function getStep5ChoiceState(args: Step5ChoiceStateArgs): Step5ChoiceState {
  const {
    form,
    bgDetail,
    bgOriginFeatDetail,
    bgSkillFixed,
    bgToolFixed,
    classToolProficiency,
    classFeatChoices,
    classFeatDetails,
    raceFeatDetail,
    levelUpFeatDetails,
    classLanguages,
    otherGrantedSkills = [],
    coreLanguageChoice,
    classExpertiseChoices,
    weaponMasteryChoice,
    weaponOptions,
  } = args;

  const selectedClassFeatEntries = classFeatChoices
    .map((choice) => {
      const featId = form.chosenClassFeatIds[choice.featureName];
      if (!featId) return null;
      const detail = classFeatDetails[choice.featureName];
      if (!detail) return null;
      return { choice, detail };
    })
    .filter(Boolean) as Array<{ choice: Step5ClassFeatChoiceLike; detail: Step5BackgroundFeatLike }>;

  const classSelectedFeatChoices = selectedClassFeatEntries.flatMap(({ choice, detail }) =>
    buildFeatChoiceEntries(detail, `classfeat:${choice.featureName}`, choice.featureName)
  );

  const bgOriginFeatChoices: Step5EntryWithChoice[] = bgOriginFeatDetail
    ? buildFeatChoiceEntries(bgOriginFeatDetail, `bg:${bgOriginFeatDetail.name}`)
    : [];
  const backgroundFixedFeatChoices = (bgDetail?.proficiencies?.feats ?? []).flatMap((feat) =>
    buildFeatChoiceEntries(feat as Step5BackgroundFeatLike, `bg:${feat.name}`, bgDetail?.name ?? undefined)
  );
  // A fixed background feat can also be the selected Origin Feat. Both entries
  // use the same persisted choice key, so they represent one set of decisions.
  const bgFeatChoices = [
    ...backgroundFixedFeatChoices,
    ...bgOriginFeatChoices,
  ].filter((entry, index, entries) => entries.findIndex((candidate) => candidate.key === entry.key) === index);
  const raceFeatChoices: Step5EntryWithChoice[] = raceFeatDetail
    ? buildFeatChoiceEntries(raceFeatDetail, `race:${raceFeatDetail.name}`)
    : [];
  const levelUpFeatChoices: Step5EntryWithChoice[] = levelUpFeatDetails.flatMap(({ level, featId, feat }) =>
    buildFeatChoiceEntries(feat, `levelupfeat:${level}:${featId}`, `Level ${level}`)
  );

  const chosenBgFeatSkills = selectedFeatOptionsMatching(form.chosenFeatOptions, bgFeatChoices, "skill");
  const chosenBgFeatTools = selectedFeatOptionsMatching(form.chosenFeatOptions, bgFeatChoices, "tool");
  const chosenBgFeatLanguages = selectedFeatOptionsMatching(form.chosenFeatOptions, bgFeatChoices, "language");
  const chosenRaceFeatSkills = selectedFeatOptionsMatching(form.chosenFeatOptions, raceFeatChoices, "skill");
  const chosenRaceFeatTools = selectedFeatOptionsMatching(form.chosenFeatOptions, raceFeatChoices, "tool");
  const chosenRaceFeatLanguages = selectedFeatOptionsMatching(form.chosenFeatOptions, raceFeatChoices, "language");
  const chosenClassFeatSkills = selectedFeatOptionsMatching(form.chosenFeatOptions, classSelectedFeatChoices, "skill");
  const chosenClassFeatTools = selectedFeatOptionsMatching(form.chosenFeatOptions, classSelectedFeatChoices, "tool");
  const chosenClassFeatLanguages = selectedFeatOptionsMatching(form.chosenFeatOptions, classSelectedFeatChoices, "language");
  const chosenLevelUpFeatSkills = selectedFeatOptionsMatching(form.chosenFeatOptions, levelUpFeatChoices, "skill");
  const chosenLevelUpFeatTools = selectedFeatOptionsMatching(form.chosenFeatOptions, levelUpFeatChoices, "tool");
  const chosenLevelUpFeatLanguages = selectedFeatOptionsMatching(form.chosenFeatOptions, levelUpFeatChoices, "language");

  const takenSkillKeys = new Set<string>(
    [
      ...form.chosenSkills,
      ...form.chosenRaceSkills,
      ...(form.chosenBgSkills ?? []),
      ...bgSkillFixed,
      ...otherGrantedSkills,
      ...chosenBgFeatSkills,
      ...chosenRaceFeatSkills,
      ...chosenClassFeatSkills,
      ...chosenLevelUpFeatSkills,
    ].map(normalizeChoiceKey)
  );
  const takenToolKeys = new Set<string>(
    [
      ...form.chosenRaceTools,
      ...bgToolFixed,
      ...form.chosenBgTools,
      ...(classToolProficiency?.fixed ?? []),
      ...form.chosenClassTools,
      ...Object.entries(form.chosenFeatureChoices ?? {}).flatMap(([key, picks]) => key.startsWith("classfeature:") ? picks : []),
      ...chosenBgFeatTools,
      ...chosenRaceFeatTools,
      ...chosenClassFeatTools,
      ...chosenLevelUpFeatTools,
    ].map(normalizeChoiceKey)
  );
  const takenLanguageKeys = new Set<string>(
    [
      ...(bgDetail?.proficiencies?.languages?.fixed ?? []),
      ...form.chosenBgLanguages,
      ...(classLanguages?.fixed ?? []),
      ...(coreLanguageChoice?.fixed ?? []),
      ...form.chosenRaceLanguages,
      ...chosenBgFeatLanguages,
      ...chosenRaceFeatLanguages,
      ...chosenClassFeatLanguages,
      ...chosenLevelUpFeatLanguages,
    ].map(normalizeChoiceKey)
  );
  const takenExpertiseKeys = new Set<string>(
    [
      ...classExpertiseChoices.flatMap((choice) => form.chosenFeatOptions[choice.key] ?? []),
      ...bgFeatChoices.flatMap(({ key, choice }) => (choice.type === "expertise" ? (form.chosenFeatOptions[key] ?? []) : [])),
      ...raceFeatChoices.flatMap(({ key, choice }) => (choice.type === "expertise" ? (form.chosenFeatOptions[key] ?? []) : [])),
      ...classSelectedFeatChoices.flatMap(({ key, choice }) => (choice.type === "expertise" ? (form.chosenFeatOptions[key] ?? []) : [])),
      ...levelUpFeatChoices.flatMap(({ key, choice }) => (choice.type === "expertise" ? (form.chosenFeatOptions[key] ?? []) : [])),
    ].map(normalizeChoiceKey)
  );

  const missingClassFeatChoices = classFeatChoices.some((choice) => !form.chosenClassFeatIds[choice.featureName]);
  const missingClassExpertiseChoices = classExpertiseChoices.some((choice) => (form.chosenFeatOptions[choice.key] ?? []).length < choice.count);
  const allFeatChoices = [...bgFeatChoices, ...raceFeatChoices, ...classSelectedFeatChoices, ...levelUpFeatChoices];
  const missingFeatOptionSelections = allFeatChoices
    .filter(({ choice }) => choice.type !== "spell" && choice.type !== "spell_list")
    .some(({ key, choice }) => (form.chosenFeatOptions[key] ?? []).length < choice.count);
  const missingCoreLanguages = form.chosenRaceLanguages.length < (coreLanguageChoice?.choose ?? 0);
  const missingWeaponMasteries = weaponMasteryChoice != null && form.chosenWeaponMasteries.length < weaponMasteryChoice.count;
  // Each structured choice group must be fully satisfied.
  const missingClassToolChoices = (classToolProficiency?.choices ?? []).some((choice, i) => {
    const pool = new Set(choice.from.map(normalizeChoiceKey));
    const picked = form.chosenClassTools.filter((t) => pool.has(normalizeChoiceKey(t)));
    // Only the first choice group is tracked in the flat list; for multi-group
    // classes count how many from each pool are selected.
    void i;
    return picked.length < choice.count;
  });
  const hasAnything =
    classFeatChoices.length > 0 ||
    classSelectedFeatChoices.length > 0 ||
    bgFeatChoices.length > 0 ||
    raceFeatChoices.length > 0 ||
    classExpertiseChoices.length > 0 ||
    Boolean(weaponMasteryChoice) ||
    Boolean(classLanguages) ||
    Boolean(coreLanguageChoice) ||
    (bgDetail?.proficiencies?.languages?.fixed.length ?? 0) > 0 ||
    (bgDetail?.proficiencies?.languages?.choose ?? 0) > 0 ||
    bgSkillFixed.length > 0 ||
    weaponOptions.length > 0 ||
    (classToolProficiency != null && (classToolProficiency.fixed.length > 0 || classToolProficiency.choices.length > 0 || classToolProficiency.notes.length > 0));

  return {
    bgFeatChoices,
    raceFeatChoices,
    selectedClassFeatEntries,
    classSelectedFeatChoices,
    allFeatChoices,
    levelUpFeatChoices,
    classToolProficiency: classToolProficiency ?? null,
    missingClassFeatChoices,
    missingClassExpertiseChoices,
    missingFeatOptionSelections,
    missingCoreLanguages,
    missingWeaponMasteries,
    missingClassToolChoices,
    hasAnything,
    takenSkillKeys,
    takenToolKeys,
    takenLanguageKeys,
    takenExpertiseKeys,
  };
}

export function getFixedGrantsForStep5(feat: Step5ParsedFeatLike): string[] {
  return [
    ...feat.grants.skills,
    ...feat.grants.tools,
    ...feat.grants.languages,
    ...feat.grants.weapons,
    ...feat.grants.armor,
  ];
}

export function getFeatChoiceOptionsForStep5(choice: Step5FeatChoiceLike): string[] {
  return getFeatChoiceOptions(choice as never);
}
