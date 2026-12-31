import type { ProficiencyGrantEffect } from "@/domain/character/featureEffects";
import { isProficiencyChoiceOffered } from "@/domain/character/parseFeatureEffectsDerived";

type ToolsLike = { fixed?: string[] | null } | null | undefined;

interface FormLike {
  chosenClassTools: string[];
  chosenBgTools: string[];
  chosenRaceTools: string[];
  chosenFeatOptions: Record<string, string[]>;
  chosenFeatureChoices: Record<string, string[]>;
}

/**
 * Some class features offer another proficiency to a character who already has the one they grant
 * ("If you already have this proficiency, you gain one other"). What the feature itself grants does
 * not count, so only the other sources are looked at here.
 */
export function isCreatorProficiencyChoiceOffered(
  choice: ProficiencyGrantEffect,
  form: FormLike,
  classDetail: { proficiencies?: { savingThrows?: string[]; tools?: ToolsLike } | null } | null,
  bgDetail: { proficiencies?: { tools?: ToolsLike } | null } | null,
): boolean {
  const owned = [
    ...(classDetail?.proficiencies?.savingThrows ?? []),
    ...(classDetail?.proficiencies?.tools?.fixed ?? []),
    ...(bgDetail?.proficiencies?.tools?.fixed ?? []),
    ...form.chosenClassTools,
    ...form.chosenBgTools,
    ...form.chosenRaceTools,
    ...Object.values(form.chosenFeatOptions ?? {}).flat(),
  ];
  if (isProficiencyChoiceOffered(choice, owned)) return true;
  // A save can also come from a feat or another class, which this form does not list: keep a pick made earlier.
  return choice.category === "saving_throw"
    && (form.chosenFeatureChoices[`classfeature:${choice.choiceId ?? choice.id}`]?.length ?? 0) > 0;
}
