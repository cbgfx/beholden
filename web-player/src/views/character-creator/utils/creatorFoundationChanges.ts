import { normalizeLanguageName } from "@/views/character/CharacterSheetUtils";
import { normalizeChoiceKey } from "./CharacterCreatorClassCoreUtils";
import type { BgDetail } from "./CharacterCreatorTypes";
import type { FormState } from "./CharacterCreatorFormUtils";

/**
 * What changing a character's class, species, background or ruleset clears.
 *
 * Each change clears only the choices that came from the thing being replaced, so nothing invisible
 * is left filling a slot and unrelated choices survive. Picking the current option again changes
 * nothing. This is the only place these resets happen.
 */

type Choices = Record<string, string[]>;

const keepKeys = (choices: Choices, prefixes: string[]): Choices =>
  Object.fromEntries(Object.entries(choices).filter(([key]) => prefixes.some((prefix) => key.startsWith(prefix))));
const dropKeys = (choices: Choices, prefixes: string[]): Choices =>
  Object.fromEntries(Object.entries(choices).filter(([key]) => !prefixes.some((prefix) => key.startsWith(prefix))));

function clearClassChoices(form: FormState): FormState {
  return {
    ...form,
    subclass: "", chosenOptionals: [], chosenClassFeatIds: {}, chosenClassEquipmentOption: null,
    chosenSkills: [], chosenClassLanguages: [], chosenClassTools: [], chosenWeaponMasteries: [],
    chosenCantrips: [], chosenSpells: [], chosenInvocations: [],
    // Physical rolls were made with the old class's hit die.
    creationHpRolls: {},
    // Everything else here belongs to a class: its features, expertise, invocations and so on.
    // Feats and ability increases taken at a level stay; the level check drops any that don't fit.
    chosenFeatOptions: keepKeys(form.chosenFeatOptions, ["race:", "racetrait:", "bg:", "levelupfeat:"]),
    chosenFeatureChoices: keepKeys(form.chosenFeatureChoices, ["species:", "background."]),
  };
}

/**
 * `chosenRaceLanguages` is not cleared here. It also holds the core-rules languages, which don't
 * depend on species; useCreatorSelectedCompendium decides once the new species has loaded.
 */
function clearSpeciesChoices(form: FormState): FormState {
  return {
    ...form,
    chosenRaceSkills: [], chosenRaceTools: [], chosenRaceFeatId: null, chosenRaceSize: null,
    chosenRaceSpellAbility: null, chosenRaceAbilityChoices: [], raceAbilityMode: "split", raceAbilityBonuses: {},
    chosenFeatOptions: dropKeys(form.chosenFeatOptions, ["race:", "racetrait:"]),
    chosenFeatureChoices: dropKeys(form.chosenFeatureChoices, ["species:"]),
  };
}

function clearBackgroundChoices(form: FormState): FormState {
  return {
    ...form,
    chosenBgSkills: [], chosenBgTools: [], chosenBgLanguages: [], chosenBgOriginFeatId: null,
    chosenBgEquipmentOption: null, bgAbilityMode: "split", bgAbilityBonuses: {},
    chosenFeatOptions: dropKeys(form.chosenFeatOptions, ["bg:"]),
    chosenFeatureChoices: dropKeys(form.chosenFeatureChoices, ["background."]),
  };
}

export function selectClass(form: FormState, classId: string): FormState {
  return form.classId === classId ? form : { ...clearClassChoices(form), classId };
}

export function selectSpecies(form: FormState, raceId: string): FormState {
  return form.raceId === raceId ? form : { ...clearSpeciesChoices(form), raceId };
}

export function selectBackground(form: FormState, bgId: string): FormState {
  return form.bgId === bgId ? form : { ...clearBackgroundChoices(form), bgId };
}

/**
 * The rulesets often share ids ("Acolyte" is in both) but grant different things, so every choice is
 * cleared even when the class, species and background themselves carry over.
 */
export function selectRuleset(form: FormState, ruleset: "5e" | "5.5e"): FormState {
  if (form.ruleset === ruleset) return form;
  const cleared = clearBackgroundChoices(clearSpeciesChoices(clearClassChoices(form)));
  return {
    ...cleared, ruleset, chosenRaceLanguages: [], chosenLevelUpFeats: [],
    chosenFeatOptions: {}, chosenFeatureChoices: {},
  };
}

/** Drops a class, species or background the ruleset doesn't have. Null means "still loading". */
export function dropUnavailableFoundations(form: FormState, available: {
  classes: Array<{ id: string }> | null;
  species: Array<{ id: string }> | null;
  backgrounds: Array<{ id: string }> | null;
}): FormState {
  const missing = (id: string, rows: Array<{ id: string }> | null) => Boolean(id) && rows !== null && !rows.some((row) => row.id === id);
  let next = form;
  if (missing(next.classId, available.classes)) next = selectClass(next, "");
  if (missing(next.raceId, available.species)) next = selectSpecies(next, "");
  if (missing(next.bgId, available.backgrounds)) next = selectBackground(next, "");
  return next;
}

/**
 * Class languages used to have a second picker of their own (`chosenClassLanguages`). They are now
 * chosen only under the class feature that grants them, so older picks move there if there's room.
 */
export function moveLegacyClassLanguages(form: FormState, choices: Array<{ key: string; count: number }>): FormState {
  if (form.chosenClassLanguages.length === 0) return form;
  const remaining = [...form.chosenClassLanguages];
  const chosenFeatureChoices = { ...form.chosenFeatureChoices };
  for (const { key, count } of choices) {
    const selected = [...(chosenFeatureChoices[key] ?? [])];
    while (selected.length < count && remaining.length > 0) {
      const language = remaining.shift()!;
      if (!selected.includes(language)) selected.push(language);
    }
    if (selected.length > 0) chosenFeatureChoices[key] = selected;
  }
  return { ...form, chosenClassLanguages: [], chosenFeatureChoices };
}

/**
 * Background skill, tool and language picks used to be saved only as finished proficiencies. This
 * recovers them for editing; otherwise saving an edit would remove them from the character.
 */
export function recoverBackgroundChoices(
  bgDetail: BgDetail,
  proficiencies: Partial<Record<"skills" | "tools" | "languages", Array<{ name?: string; source?: string }>>>,
): Pick<FormState, "chosenBgSkills" | "chosenBgTools" | "chosenBgLanguages"> {
  const key = (name: string) => normalizeChoiceKey(normalizeLanguageName(name));
  const recover = (kind: "skills" | "tools" | "languages"): string[] => {
    const choice = bgDetail.proficiencies?.[kind];
    if (!choice || choice.choose <= 0) return [];
    const fixed = new Set(choice.fixed.map(key));
    const names = (proficiencies[kind] ?? [])
      .filter((entry) => entry.source === bgDetail.name)
      .map((entry) => String(entry.name ?? ""))
      .filter((name) => name && !fixed.has(key(name)));
    const picks = names.flatMap((name) => {
      if (!choice.from) return [name];
      const option = choice.from.find((candidate) => key(candidate) === key(name));
      return option ? [option] : [];
    });
    return Array.from(new Set(picks)).slice(0, choice.choose);
  };
  return { chosenBgSkills: recover("skills"), chosenBgTools: recover("tools"), chosenBgLanguages: recover("languages") };
}
