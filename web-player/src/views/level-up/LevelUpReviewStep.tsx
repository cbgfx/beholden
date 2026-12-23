import { readClassSpellSelection } from "@/domain/character/classSpellSelections";
import { LevelUpSelectionReview } from "./LevelUpSelectionReview";
import { levelUpConstitutionHp } from "@beholden/shared/domain/progressionHp";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { C } from "@/lib/theme";
import { Section } from "@/views/level-up/LevelUpParts";
import { LevelUpFeaturesSection, LevelUpSpellSlotsSection } from "@/views/level-up/LevelUpSections";
import { recordedFeatHpBonus } from "@/domain/character/featEffects";
import type { LevelUpCharacter, LevelUpWorkflow } from "./useLevelUpWorkflow";

/** Step 3: what is about to change. */
export function LevelUpReviewStep({ char, model }: { char: LevelUpCharacter; model: LevelUpWorkflow }) {
  const translateUi = useUiTranslation("playerUi");
  const accentColor = C.accentHl;
  const {
    classDetail, nextLevel, nextClassLevel, targetClassKey, selectedClassEntry, subclass, chosenExpertise,
    chosenFeatureChoices, classCantrips, classSpells, classInvocations, asiMode, asiStats, chosenFeatDetail,
    chosenMulticlassSkills, chosenMulticlassTools, expandedFeatures, setExpandedFeatures, chosenFeatOptions,
    classChoiceGroups, newFeatures, newSlots, expertiseChoices, expertiseReplacementChoices,
    fightingStyleReplacementChoice, pactBoonReplacementChoice, featChoiceEntries, featSpellListChoices,
    featResolvedSpellChoices, classFeatureResolvedSpellChoices, classFeatureProficiencyChoices,
    growthChoiceDefinitions, invocationResolvedSpellChoices, invocationFeatChoices, featSpellChoiceOptions,
    classFeatureSpellChoiceOptions, invocationSpellChoiceOptions, growthOptionEntriesByKey, hpGain,
    featAbilityBonuses, featAbilityMaximums, featHpBonus, baseScores, progressionTableChoiceEntries,
    effectiveChosenCantrips, effectiveChosenSpells, effectiveChosenInvocations, invocationGrantedFeatChoices,
    existingHpEffects, newGrantedFeatHp,
  } = model;
  const previousSpells = readClassSpellSelection(char.characterData, targetClassKey);

  return (
    <>
      <Section title={translateUi("Changes to apply")} accent={accentColor}>
        <p>{classDetail?.name}: {selectedClassEntry?.level ?? 0} → {nextClassLevel} · {translateUi("Level")} {char.level} → {nextLevel}</p>
        <p>{translateUi("HP Max")}: {char.hpMax + recordedFeatHpBonus(existingHpEffects,char.level)} → {hpGain === null ? "—" : char.hpMax + hpGain + recordedFeatHpBonus(existingHpEffects,nextLevel) + featHpBonus + newGrantedFeatHp + levelUpConstitutionHp({ constitution: char.conScore ?? 10, nextLevel, mode: asiMode, asi: asiStats, feat: featAbilityBonuses, featMaximum: featAbilityMaximums.con }).adjustment}</p>
        {subclass && <p>{translateUi("Subclass")}: {subclass}</p>}
        {chosenFeatDetail && <p>{translateUi("Feat")}: {chosenFeatDetail.name}</p>}
        {Object.entries(asiMode === "asi" ? asiStats : featAbilityBonuses).filter(([, bonus]) => bonus > 0).map(([ability, bonus]) => <p key={ability}>{ability.toUpperCase()}: {baseScores[ability]} → {Math.max(baseScores[ability], Math.min(asiMode === "feat" ? featAbilityMaximums[ability] ?? 20 : 20, baseScores[ability] + bonus))}</p>)}
        <LevelUpSelectionReview groups={[
          ...classChoiceGroups.map((group) => ({ title: group.name, selected: chosenFeatureChoices[group.key] ?? [], options: group.options })),
          ...classFeatureProficiencyChoices.map((choice) => ({ title: choice.sourceLabel, selected: chosenFeatureChoices[choice.key] ?? [] })),
          ...expertiseChoices.map((choice) => ({ title: choice.source, selected: chosenExpertise[choice.key] ?? [] })),
          ...expertiseReplacementChoices.map((choice) => ({ title: choice.source, selected: chosenExpertise[choice.key] ?? [], previous: chosenExpertise[`${choice.key}:target`] ?? [] })),
          ...[fightingStyleReplacementChoice, pactBoonReplacementChoice].flatMap((choice) => choice && chosenFeatureChoices[choice.key]?.length ? [{ title: choice.groupName, selected: chosenFeatureChoices[choice.key] ?? [], previous: choice.currentOptionId ? [choice.currentOptionId] : [], options: choice.options }] : []),
          ...growthChoiceDefinitions.map((choice) => ({ title: choice.title, selected: chosenFeatureChoices[choice.key] ?? [], options: growthOptionEntriesByKey[choice.key] })),
          ...progressionTableChoiceEntries.map((entry) => ({ title: entry.definition.prompt, selected: entry.chosen })),
          { title: translateUi("Cantrips"), selected: effectiveChosenCantrips, previous: previousSpells.chosenCantrips, options: classCantrips },
          { title: translateUi("Spells"), selected: effectiveChosenSpells, previous: previousSpells.chosenSpells, options: classSpells },
          { title: translateUi("Invocations"), selected: effectiveChosenInvocations, previous: previousSpells.chosenInvocations, options: classInvocations },
          { title: translateUi("Skills"), selected: chosenMulticlassSkills },
          { title: translateUi("Tools"), selected: chosenMulticlassTools },
          ...featChoiceEntries.filter((choice) => choice.type !== "spell" && choice.type !== "spell_list").map((choice) => {
            const key = `levelupfeat:${nextLevel}:${chosenFeatDetail?.id ?? ""}:${choice.id}`;
            return { title: chosenFeatDetail?.name ?? translateUi("Feat"), selected: chosenFeatOptions[key] ?? [] };
          }),
          ...invocationFeatChoices.map((choice) => ({ title: choice.sourceLabel, selected: chosenFeatOptions[choice.key] ?? [], options: choice.options })),
          ...invocationGrantedFeatChoices.groups.map((choice) => ({ title: choice.sourceLabel, selected: chosenFeatOptions[choice.key] ?? [] })),
          ...invocationGrantedFeatChoices.spellChoices.map((choice) => ({ title: choice.title, selected: chosenFeatOptions[choice.key] ?? [], options: invocationGrantedFeatChoices.spellOptions[choice.key] })),
          ...growthChoiceDefinitions.flatMap((choice) => choice.abilityChoice ? [{ title: choice.title, selected: chosenFeatureChoices[choice.abilityChoice.key] ?? [] }] : []),
          ...featSpellListChoices.map((choice) => ({ title: choice.title, selected: chosenFeatOptions[choice.key] ?? [] })),
          ...featResolvedSpellChoices.map((choice) => ({ title: choice.title, selected: chosenFeatOptions[choice.key] ?? [], options: featSpellChoiceOptions[choice.key] })),
          ...classFeatureResolvedSpellChoices.map((choice) => ({ title: choice.title, selected: chosenFeatOptions[choice.key] ?? [], options: classFeatureSpellChoiceOptions[choice.key] })),
          ...invocationResolvedSpellChoices.map((choice) => ({ title: choice.title, selected: chosenFeatOptions[choice.key] ?? [], options: invocationSpellChoiceOptions[choice.key] })),
        ]} />
      </Section>
      <p style={{ color: C.muted }}>{translateUi("New features and spell slots are applied automatically.")}</p>

      <LevelUpFeaturesSection
        nextLevel={nextLevel}
        accentColor={accentColor}
        newFeatures={newFeatures.filter((feature) => !feature.hidden)}
        expandedFeatures={expandedFeatures}
        onToggleFeature={(key) =>
          setExpandedFeatures((prev) =>
            prev.includes(key) ? prev.filter((entry) => entry !== key) : [...prev, key]
          )
        }
      />

      <LevelUpSpellSlotsSection
        nextLevel={nextLevel}
        accentColor={accentColor}
        newSlots={newSlots}
      />
    </>
  );
}
