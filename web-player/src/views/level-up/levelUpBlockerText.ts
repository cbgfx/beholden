import type { UiTranslator } from "@beholden/shared/i18n";
import type { LevelUpBlockerKey } from "./LevelUpUtils";

/** Tells the player what still has to be chosen before the level can be saved. */
export function levelUpBlockerText(blocker: LevelUpBlockerKey, translateUi: UiTranslator): string {
  const messages: Record<LevelUpBlockerKey, string> = {
    optionsLoading: translateUi("Level-up options must finish loading before you can continue."),
    hp: translateUi("Choose how to gain hit points — roll, take the average, or enter a value."),
    asi: translateUi("Spend both ability score points, or choose a feat instead."),
    subclass: translateUi("Choose a subclass."),
    cantrips: translateUi("Choose your new cantrips."),
    spells: translateUi("You have more spells selected than you can prepare."),
    invocations: translateUi("Choose your new invocations."),
    expertise: translateUi("Choose your expertise skills."),
    expertiseReplacement: translateUi("Finish choosing which expertise to replace."),
    featMissing: translateUi("Choose a feat."),
    featPrereq: translateUi("You don't meet the prerequisite for the selected feat."),
    featRepeatable: translateUi("You already have that feat, and it can't be taken twice."),
    featOptions: translateUi("The selected feat still needs its options chosen."),
    multiclassRequirements: translateUi("You don't meet the ability score requirements to multiclass."),
    multiclassChoices: translateUi("Choose your multiclass skills and tools."),
    classChoices: translateUi("Choose your new class feature options."),
    extraChoices: translateUi("Some spell, proficiency or feature choices are incomplete."),
  };
  return messages[blocker];
}
