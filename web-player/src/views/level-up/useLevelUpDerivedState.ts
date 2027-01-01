import { getWeaponMasteryChoice } from "@/views/character-creator/utils/CharacterCreatorClassFeatureUtils";
import { classOptionGroups } from "@beholden/shared/domain/classFeatureChoices";
import React from "react";
import { featsForClass } from "@/domain/character/featCatalog";
import { classFeatureChoiceDefinitions, featureSelectionState } from "@beholden/shared/domain/classFeatureChoices";
import { getClassFeatureFeatChoices, getInvocationFeatChoices } from "@/domain/character/invocationFeatChoices";
import { abilityMod } from "@/views/character/CharacterSheetUtils";
import {
  featureMatchesSubclass,
  getCantripCount,
  getClassFeatureTable,
  getFeatChoiceOptions,
  getFeatureSubclassName,
  getGrowthChoiceDefinitions,
  getMaxSlotLevel,
  getPreparedSpellCount,
  getSpellSlotsAtLevel,
  getLevelUpCantripReplacements,
  getSlotLevelTriggeredSpellChoices,
  getSubclassLevel,
  getSubclassList,
  isSpellcaster,
  normalizeChoiceKey,
  tableValueAtLevel,
  usesFlexiblePreparedSpells,
} from "@/views/character-creator/utils/CharacterCreatorUtils";
import { levelUpSpellSlots, type MulticlassSpellcastingClass } from "@/domain/character/multiclassSpellcasting";
import { parseFeatureEffects, collectSpellChoicesFromEffects, collectProficiencyChoiceEffectsFromEffects, isProficiencyChoiceOffered, withoutGrantedOptions } from "@/domain/character/parseFeatureEffects";
import { buildResolvedSpellChoiceEntry, buildSpellListChoiceEntry } from "@/views/character-creator/utils/SpellChoiceUtils";
import { getFeatSpellcastingAbilityChoice } from "@/views/character-creator/utils/FeatSpellcastingUtils";
import { deriveAllowedInvocationIds } from "@/views/level-up/LevelUpUtils";
import { getExclusiveGroupReplacementChoice } from "@/views/level-up/LevelUpExclusiveChoiceUtils";
import { getSpellChoiceReplacements } from "@/views/level-up/SpellChoiceReplacementUtils";
import type {
  LevelUpCharacter as Character,
  LevelUpClassDetail as ClassDetail,
  LevelUpFeatDetail as FeatDetail,
  LevelUpResolvedSpellChoiceEntry,
  LevelUpSpellListChoiceEntry,
} from "@/views/level-up/LevelUpTypes";
import { useLevelUpChoiceData } from "@/views/level-up/useLevelUpChoiceData";
import { useLevelUpProficiencyChoices } from "@/views/level-up/useLevelUpProficiencyChoices";
import { readClassSpellSelection } from "@/domain/character/classSpellSelections";

type PrimaryClassLike = {
  id?: string;
  classId?: string | null;
  className?: string | null;
  subclass?: string | null;
};

export function buildProficiencyKeySet(
  category: "skill" | "tool" | "language" | "saving_throw",
  proficientBase: string[],
  classFeatureProficiencyChoices: Array<{ key: string; category: string }>,
  chosenFeatureChoices: Record<string, string[]>,
): Set<string> {
  return new Set([
    ...proficientBase.map(normalizeChoiceKey),
    ...classFeatureProficiencyChoices
      .filter((choice) => choice.category === category)
      .flatMap((choice) => chosenFeatureChoices[choice.key] ?? [])
      .map(normalizeChoiceKey),
  ]);
}

export function useLevelUpDerivedState(args: {
  char: Character | null;
  classDetail: ClassDetail | null;
  ownedClassDetails: Record<string, ClassDetail>;
  mergedAutolevels: ClassDetail["autolevels"];
  nextLevel: number;
  nextClassLevel: number;
  primaryClassEntry: PrimaryClassLike | null;
  subclass: string;
  chosenCantrips: string[];
  chosenInvocations: string[];
  chosenFeatOptions: Record<string, string[]>;
  chosenFeatureChoices: Record<string, string[]>;
  chosenFeatDetail: FeatDetail | null;
  featSummaries: Array<{ id: string; name: string; category?: string | null; repeatable?: boolean; noneOfFeats?: string[] }>;
  classCantrips: Array<{ id: string; name: string; level?: number | null; text?: string | null }>;
  classInvocations: Array<{ id: string; name: string; level?: number | null; text?: string | null; effects?: unknown[] }>;
  /** Skills picked on the Class step because a class is being added. */
  chosenMulticlassSkills?: string[];
}) {
  const {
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
  } = args;
  const targetClassEntryId = primaryClassEntry?.id ?? "";

  const hd = classDetail?.hd ?? 8;
  const conScore = char?.conScore ?? 10;
  const conMod = abilityMod(conScore);
  const hpAverage = Math.max(1, Math.floor(hd / 2) + 1 + conMod);

  const autoLevel = React.useMemo(
    () => mergedAutolevels.find((al) => al.level === nextClassLevel) ?? null,
    [mergedAutolevels, nextClassLevel]
  );
  const usesFlexiblePreparedSpellsModel = usesFlexiblePreparedSpells(classDetail);
  const classChoiceGroups = React.useMemo(() => {
    if (!classDetail || !autoLevel) return [];
    return classOptionGroups(classDetail, nextClassLevel).filter((group) => group.level === nextClassLevel)
      .map((group) => ({ key: group.key as string, name: group.name as string, options: group.options as Array<{ id: string; name: string; features: string[] }> }));
  }, [autoLevel, classDetail, nextClassLevel]);
  const selectedClassChoiceFeatureIds = React.useMemo(() => new Set(classChoiceGroups.flatMap((group) => {
    const selectedOptionId = chosenFeatureChoices[group.key]?.[0];
    return group.options.find((option) => option.id === selectedOptionId)?.features ?? [];
  })), [classChoiceGroups, chosenFeatureChoices]);
  // Options of a choice (a totem animal) stay listed until one is picked; then only that one does.
  const newFeatures = React.useMemo(
    () => autoLevel?.features.filter((f) =>
      featureSelectionState(f, chosenFeatureChoices) !== "rejected"
      && (getFeatureSubclassName(f)
        ? featureMatchesSubclass(f, subclass || null)
        : !f.optional || (Boolean(f.id) && selectedClassChoiceFeatureIds.has(String(f.id))))
    ) ?? [],
    [autoLevel, chosenFeatureChoices, selectedClassChoiceFeatureIds, subclass]
  );
  const isAsiLevel = autoLevel?.scoreImprovement === true;
  const newSlots = classDetail ? levelUpSpellSlots(
    getSpellSlotsAtLevel(classDetail, nextClassLevel, subclass),
    { entry: { id: targetClassEntryId, level: nextClassLevel, subclass }, detail: classDetail as MulticlassSpellcastingClass["detail"] },
    (char?.characterData?.classes ?? []).flatMap((entry) => {
      const detail = entry.id === targetClassEntryId ? undefined : ownedClassDetails[entry.id];
      return detail ? [{ entry, detail: detail as MulticlassSpellcastingClass["detail"] }] : [];
    }),
  ) : null;
  const subclassLevel = classDetail ? getSubclassLevel(classDetail) : null;
  const subclassOptions = classDetail ? getSubclassList(classDetail) : [];
  const showSubclassChoice = Boolean(subclassLevel && nextClassLevel >= subclassLevel && subclassOptions.length > 0 && (nextClassLevel === subclassLevel || !primaryClassEntry?.subclass));
  const needsSubclassChoice = Boolean(subclassLevel && nextClassLevel >= subclassLevel && subclassOptions.length > 0 && !subclass.trim());
  const subclassOverview = React.useMemo(() => {
    if (!subclass.trim()) return null;
    for (const autolevel of mergedAutolevels) {
      const feature = autolevel.features.find((entry) => entry.subclass === subclass);
      if (feature) return feature;
    }
    return null;
  }, [mergedAutolevels, subclass]);
  const selectedSubclassFeatures = React.useMemo(() => {
    if (!autoLevel || !subclass.trim()) return [];
    return autoLevel.features.filter((feature) => feature.subclass === subclass);
  }, [autoLevel, subclass]);
  const cantripCount = classDetail ? getCantripCount(classDetail, nextClassLevel, subclass) : 0;
  const invocTable = classDetail ? getClassFeatureTable(classDetail, "Invocation", nextClassLevel, subclass) : [];
  const invocCount = invocTable.length > 0 ? tableValueAtLevel(invocTable, nextClassLevel) : 0;
  const spellAbilityScore = classDetail?.spellAbility
    ? char?.[`${classDetail.spellAbility.toLowerCase()}Score` as "strScore" | "dexScore" | "conScore" | "intScore" | "wisScore" | "chaScore"]
    : null;
  const prepCount = classDetail ? getPreparedSpellCount(classDetail, nextClassLevel, subclass, spellAbilityScore) : 0;
  const maxSpellLevel = classDetail ? getMaxSlotLevel(classDetail, nextClassLevel, subclass) : 0;
  const spellcaster = classDetail ? isSpellcaster(classDetail, nextClassLevel, subclass) : false;
  const {
    expertiseChoices: offeredExpertiseChoices,
    expertiseReplacementChoices,
    charProficiencies,
    proficientSkills,
    proficientTools,
    proficientLanguages,
    proficientSaves,
    existingExpertise,
    preparedSpellProgressionChoiceDefinitions,
    preparedSpellProgressionGrantedKeys,
  } = useLevelUpProficiencyChoices({
    char,
    classDetail,
    nextClassLevel,
    subclass,
    primaryClassEntry,
    chosenFeatureChoices,
  });
  const existingClassSpellNames = React.useMemo(
    () => Array.isArray(char?.characterData?.proficiencies?.spells)
      ? char.characterData.proficiencies.spells
        .filter((entry) => entry.source === (classDetail?.name ?? primaryClassEntry?.className ?? char.className))
        .map((entry) => entry.name)
      : [],
    [char?.characterData?.proficiencies?.spells, char?.className, classDetail?.name, primaryClassEntry?.className]
  );
  const featChoiceEntries = React.useMemo(
    () => {
      if (!chosenFeatDetail) return [];
      const baseChoices = (chosenFeatDetail.parsed.choices ?? []).map((choice) => {
        if (choice.type !== "proficiency") return choice;
        const owned = new Set(proficientSkills.map(normalizeChoiceKey));
        const options = getFeatChoiceOptions(choice);
        const available = options.filter((option) => !owned.has(normalizeChoiceKey(option)));
        return available.length >= choice.count ? { ...choice, options: available } : choice;
      });
      const abilityChoice = getFeatSpellcastingAbilityChoice(chosenFeatDetail);
      if (!abilityChoice || baseChoices.some((choice) => choice.id === abilityChoice.id)) return baseChoices;
      return [...baseChoices, abilityChoice];
    },
    [chosenFeatDetail, proficientSkills]
  );
  const featSourceLabel = chosenFeatDetail ? `${chosenFeatDetail.name} (Level ${nextLevel})` : "";
  const featSpellListChoices = React.useMemo<LevelUpSpellListChoiceEntry[]>(
    () => {
      if (!chosenFeatDetail) return [];
      return featChoiceEntries
        .filter((choice) => choice.type === "spell_list")
        .map((choice) => {
          const entry = buildSpellListChoiceEntry({
            key: `levelupfeat:${nextLevel}:${chosenFeatDetail.id}:${choice.id}`,
            choice: { ...choice, options: getFeatChoiceOptions(choice) },
            level: nextLevel,
            sourceLabel: featSourceLabel,
          });
          return {
            ...entry,
            title: "Spell List",
            note: entry.options.length === 1
              ? (choice.note ?? "Spell list fixed by this feat.")
              : choice.note,
          };
        });
    },
    [chosenFeatDetail, featChoiceEntries, featSourceLabel, nextLevel]
  );
  const featResolvedSpellChoices = React.useMemo<LevelUpResolvedSpellChoiceEntry[]>(
    () => {
      if (!chosenFeatDetail) return [];
      return featChoiceEntries
        .filter((choice) => choice.type === "spell")
        .map((choice) => {
          const key = `levelupfeat:${nextLevel}:${chosenFeatDetail.id}:${choice.id}`;
          const linkedChoiceKey = choice.linkedTo ? `levelupfeat:${nextLevel}:${chosenFeatDetail.id}:${choice.linkedTo}` : null;
          return {
            ...buildResolvedSpellChoiceEntry({
              key,
              choice,
              level: nextLevel,
              sourceLabel: chosenFeatDetail.name,
              chosenOptions: chosenFeatOptions,
              linkedChoiceKey,
            }),
          };
        });
    },
    [chosenFeatDetail, chosenFeatOptions, featChoiceEntries, nextLevel]
  );
  const parsedNewFeatureEffects = React.useMemo(
    () => newFeatures.filter((feature) => featureSelectionState(feature, chosenFeatureChoices) === "chosen").map((feature, index) =>
      parseFeatureEffects({
        source: {
          id: `levelup:${nextLevel}:${index}:${feature.name}`,
          kind: feature.subclass ? "subclass" : "class",
          name: feature.name,
          text: feature.text,
          level: nextClassLevel,
          rawFeatureId: feature.id,
          progressionRole: feature.progressionRole,
        },
        text: feature.text,
        classEffects: feature.effects,
        classChoices: feature.choices,
      })
    ),
    [chosenFeatureChoices, newFeatures, nextClassLevel, nextLevel]
  );
  const slotLevelTriggeredSpellChoices = React.useMemo<LevelUpResolvedSpellChoiceEntry[]>(
    () =>
      getSlotLevelTriggeredSpellChoices(
        classDetail,
        Math.max(0, nextClassLevel - 1),
        nextClassLevel,
        subclass || primaryClassEntry?.subclass || null,
      ).map((choice) => ({
        // The same key the editor uses, so it recognises a spell chosen here.
        key: choice.key,
        title: choice.title,
        sourceLabel: choice.sourceLabel,
        count: choice.count,
        level: null,
        maxLevel: choice.maxLevel,
        note: choice.note ?? null,
        linkedTo: null,
        listNames: choice.listNames,
        schools: choice.schools,
        ritualOnly: false,
      })),
    [classDetail, nextClassLevel, primaryClassEntry?.subclass, subclass]
  );
  const spellChoiceReplacements = React.useMemo(
    () => getSpellChoiceReplacements({
      replacementFeatures: newFeatures,
      autolevels: mergedAutolevels,
      nextClassLevel,
      subclass,
    }),
    [mergedAutolevels, newFeatures, nextClassLevel, subclass]
  );
  const newFeatureSpellChoiceEffects = React.useMemo(
    () => collectSpellChoicesFromEffects(parsedNewFeatureEffects),
    [parsedNewFeatureEffects]
  );
  const classFeatureResolvedSpellChoices = React.useMemo<LevelUpResolvedSpellChoiceEntry[]>(
    () => [
      ...newFeatureSpellChoiceEffects
        // Replacement cantrips are handled by unlocking one existing choice in the main
        // class cantrip picker; rendering them here would incorrectly add another cantrip.
        .filter((choice) => !(choice.canReplace && choice.level === 0 && choice.mode === "learn"))
        .filter((choice) => choice.source.progressionRole !== "spellcasting")
        .filter((choice) => !choice.ifKnown || existingClassSpellNames.some((name) => name.trim().toLowerCase() === choice.ifKnown!.trim().toLowerCase()))
        .map((choice) => ({
          // Canonical key: `classfeature:<compendium choice id>`, the same scheme the creator/
          // editor and SpellChoiceReplacementUtils use for this exact choice. The compendium's raw
          // choiceId is already unique per feature occurrence (e.g. distinct ids per level for a
          // repeatable feature like Eldritch Versatility), so no level number needs to be baked
          // into the key -- doing so previously produced a different key per entry point for what
          // is conceptually the same pick, causing edits made in one flow to be invisible to the
          // other. Never key class-feature spell choices any other way.
          key: `classfeature:${choice.choiceId ?? choice.id}`,
          title: choice.source.name,
          sourceLabel: choice.source.name,
          count: choice.count.kind === "fixed" ? choice.count.value : 0,
          level: choice.level,
          // Cap "any level" choices (level===null) to the character's highest spell slot so
          // e.g. a L6 Bard picking Magical Discoveries only sees up to 3rd-level spells.
          maxLevel: choice.level === null && maxSpellLevel > 0 ? maxSpellLevel : null,
          note: choice.note ?? null,
          linkedTo: null,
          listNames: choice.spellLists,
          schools: choice.schools,
          includeCantrips: choice.includeCantrips,
          ritualOnly: false,
        })),
      ...slotLevelTriggeredSpellChoices,
      ...spellChoiceReplacements,
    ],
    [existingClassSpellNames, maxSpellLevel, newFeatureSpellChoiceEffects, slotLevelTriggeredSpellChoices, spellChoiceReplacements]
  );
  const cantripReplacementCount = React.useMemo(
    () => Math.max(getLevelUpCantripReplacements(classDetail, nextClassLevel, subclass), newFeatureSpellChoiceEffects
      .filter((choice) => choice.canReplace && choice.level === 0 && choice.mode === "learn")
      .reduce((total, choice) => total + (choice.count.kind === "fixed" ? choice.count.value : 0), 0)),
    [newFeatureSpellChoiceEffects, classDetail, nextClassLevel, subclass],
  );
  // A class whose spells only change on gaining a level (Bard, Sorcerer, Warlock and the third
  // casters) may trade one of them then. Classes that change theirs after a rest do that on the sheet.
  const canReplaceSpell = spellcaster && prepCount > 0 && !usesFlexiblePreparedSpellsModel && nextClassLevel > 1;
  const classFeatureProficiencyChoices = React.useMemo(
    () => collectProficiencyChoiceEffectsFromEffects(parsedNewFeatureEffects)
      .filter((choice) =>
        !choice.expertise
        && choice.choice?.count.kind === "fixed"
        && ["skill", "tool", "language", "saving_throw", "selection"].includes(choice.choice?.optionCategory ?? "")
        && isProficiencyChoiceOffered(choice, [...proficientSaves, ...proficientTools])
      )
      .map((choice) => withoutGrantedOptions(choice, parsedNewFeatureEffects))
      .map((choice) => ({
        key: `classfeature:${choice.choiceId ?? choice.id}`,
        sourceLabel: choice.source.name,
        category: choice.choice?.optionCategory as "skill" | "tool" | "language" | "saving_throw" | "selection",
        count: choice.choice?.count.kind === "fixed" ? choice.choice.count.value : 0,
        options: choice.choice?.options?.filter((option) => {
          if (choice.category !== "selection" || !classDetail) return true;
          const definitions = classFeatureChoiceDefinitions(classDetail, targetClassEntryId);
          const current = definitions.find((definition) => definition.key === `classfeature:${choice.choiceId ?? choice.id}`);
          return !definitions.some((definition) => definition.key !== current?.key && definition.selectionGroup && definition.selectionGroup === current?.selectionGroup
            && (char?.characterData?.chosenFeatureChoices?.[definition.key] ?? []).includes(option));
        }),
      }))
      .filter((choice) => choice.count > 0)
      .concat(classDetail && (getWeaponMasteryChoice(classDetail,nextClassLevel)?.count ?? 0) > (getWeaponMasteryChoice(classDetail,nextClassLevel-1)?.count ?? 0) ? [{
        key: `classmasteries:${targetClassEntryId}`, sourceLabel: "Weapon Mastery", category: "selection" as const,
        count: getWeaponMasteryChoice(classDetail,nextClassLevel)!.count,
        options: classDetail.weaponMasteryOptions ?? [],
      }] : []),
    [parsedNewFeatureEffects, proficientSaves, proficientTools, classDetail, targetClassEntryId, nextClassLevel, char?.characterData?.chosenFeatureChoices]
  );
  // Expertise can go to a skill this same level-up grants (Blessings of Knowledge, or the skill that
  // comes with a new class: a first Rogue level gives both).
  const expertiseSkills = React.useMemo(
    () => [...new Set([...proficientSkills, ...(args.chosenMulticlassSkills ?? []), ...classFeatureProficiencyChoices
      .filter((choice) => choice.category === "skill")
      .flatMap((choice) => chosenFeatureChoices[choice.key] ?? [])])],
    [args.chosenMulticlassSkills, chosenFeatureChoices, classFeatureProficiencyChoices, proficientSkills]
  );
  // A choice can't ask for more skills than the character is able to pick, or a Wizard without any
  // of the Scholar skills could never finish the level-up.
  const expertiseChoices = React.useMemo(() => {
    const skills = new Set(expertiseSkills.map(normalizeChoiceKey));
    const taken = new Set(existingExpertise.map(normalizeChoiceKey));
    return offeredExpertiseChoices
      .map((choice) => ({
        ...choice,
        count: Math.min(choice.count, (choice.options ?? expertiseSkills).map(normalizeChoiceKey).filter((skill) => skills.has(skill) && !taken.has(skill)).length),
      }))
      .filter((choice) => choice.count > 0);
  }, [existingExpertise, expertiseSkills, offeredExpertiseChoices]);
  const classFeatureSkillKeys = React.useMemo(
    () => buildProficiencyKeySet("skill", proficientSkills, classFeatureProficiencyChoices, chosenFeatureChoices),
    [chosenFeatureChoices, classFeatureProficiencyChoices, proficientSkills]
  );
  const classFeatureToolKeys = React.useMemo(
    () => buildProficiencyKeySet("tool", proficientTools, classFeatureProficiencyChoices, chosenFeatureChoices),
    [chosenFeatureChoices, classFeatureProficiencyChoices, proficientTools]
  );
  const classFeatureLanguageKeys = React.useMemo(
    () => buildProficiencyKeySet("language", proficientLanguages, classFeatureProficiencyChoices, chosenFeatureChoices),
    [chosenFeatureChoices, classFeatureProficiencyChoices, proficientLanguages]
  );
  const classFeatureSaveKeys = React.useMemo(
    () => buildProficiencyKeySet("saving_throw", proficientSaves, classFeatureProficiencyChoices, chosenFeatureChoices),
    [chosenFeatureChoices, classFeatureProficiencyChoices, proficientSaves]
  );
  const growthChoiceDefinitions = React.useMemo(
    () => {
      const replacementEffects = parsedNewFeatureEffects.flatMap((parsed) => parsed.effects)
        .filter((effect) => effect.type === "selection_replacement");
      const replacementLimitFor = (target: "maneuver" | "metamagic") => replacementEffects
        .filter((effect) => effect.target === target)
        .reduce((total, effect) => total + (effect.count.kind === "fixed" ? effect.count.value : 0), 0);
      // Infuse Item text: "Whenever you gain a level in this class, you can replace one of the
      // artificer infusions you learned with a new one" -- an ongoing per-level-up ability, not a
      // one-off grant tracked via a selection_replacement effect like maneuvers/metamagic.
      const infusionTalentActive = (classDetail?.autolevels ?? []).some(
        (row) => row.level != null && row.level <= nextClassLevel && (row.features ?? []).some((feature) => feature.talent?.kind === "infusion"),
      );
      return getGrowthChoiceDefinitions({
      classId: String(primaryClassEntry?.classId ?? ""),
      className: classDetail?.name ?? char?.className ?? null,
      classDetail,
      level: nextClassLevel,
      selectedSubclass: subclass || primaryClassEntry?.subclass || null,
      maneuverReplacementLimit: replacementLimitFor("maneuver"),
      metamagicReplacementLimit: replacementLimitFor("metamagic"),
      infusionReplacementLimit: infusionTalentActive ? 1 : 0,
    });
    },
    [char?.className, classDetail, nextClassLevel, parsedNewFeatureEffects, primaryClassEntry?.classId, primaryClassEntry?.subclass, subclass]
  );
  const chosenOptionals = React.useMemo(
    () => Array.isArray(char?.characterData?.chosenOptionals) ? char.characterData.chosenOptionals : [],
    [char?.characterData?.chosenOptionals]
  );
  const fightingStyleReplacementAvailable = React.useMemo(
    () => parsedNewFeatureEffects.flatMap((parsed) => parsed.effects)
      .some((effect) => effect.type === "selection_replacement" && effect.target === "fighting_style"),
    [parsedNewFeatureEffects]
  );
  const pactBoonReplacementAvailable = React.useMemo(
    () => parsedNewFeatureEffects.flatMap((parsed) => parsed.effects)
      .some((effect) => effect.type === "selection_replacement" && effect.target === "pact_boon"),
    [parsedNewFeatureEffects]
  );
  const fightingStyleReplacementChoice = React.useMemo(
    () => fightingStyleReplacementAvailable && classDetail
      ? getExclusiveGroupReplacementChoice({ choices: classDetail.choices, autolevels: mergedAutolevels, replacementKind: "fighting_style", level: nextClassLevel, chosenOptionals })
      : null,
    [chosenOptionals, classDetail, fightingStyleReplacementAvailable, mergedAutolevels, nextClassLevel]
  );
  const pactBoonReplacementChoice = React.useMemo(
    () => pactBoonReplacementAvailable && classDetail
      ? getExclusiveGroupReplacementChoice({ choices: classDetail.choices, autolevels: mergedAutolevels, replacementKind: "pact_boon", level: nextClassLevel, chosenOptionals })
      : null,
    [chosenOptionals, classDetail, mergedAutolevels, nextClassLevel, pactBoonReplacementAvailable]
  );
  const selectedInvocationEffects = React.useMemo(
    () => classInvocations
      .filter((invocation) => chosenInvocations.includes(invocation.id) && String(invocation.text ?? "").trim())
      .map((invocation) => parseFeatureEffects({
        source: {
          id: `levelupinvocation:${nextLevel}:${invocation.id}`,
          kind: "invocation",
          name: invocation.name,
          parentName: classDetail?.name ?? char?.className ?? null,
          text: invocation.text ?? "",
        },
        text: invocation.text ?? "",
        classEffects: invocation.effects,
      })),
    [char?.className, chosenInvocations, classDetail?.name, classInvocations, nextLevel]
  );
  const invocationResolvedSpellChoices = React.useMemo<LevelUpResolvedSpellChoiceEntry[]>(
    () => collectSpellChoicesFromEffects(selectedInvocationEffects).flatMap((rawChoice) => {
      const invocationId = rawChoice.source.id.replace(/^levelupinvocation:\d+:/, "");
      const copies = Math.max(1, chosenInvocations.filter((id) => id === invocationId).length);
      const choice = rawChoice.count.kind === "fixed" ? { ...rawChoice, count: { ...rawChoice.count, value: rawChoice.count.value * copies } } : rawChoice;
      if (choice.count.kind !== "fixed") return [];
      return [{
        key: `invocation:${choice.choiceId ?? choice.id}`,
        title: choice.source.name,
        sourceLabel: choice.source.name,
        count: choice.count.value,
        level: choice.level,
        note: choice.note ?? choice.summary ?? null,
        linkedTo: null,
        listNames: choice.spellLists,
        schools: choice.schools,
        ritualOnly: choice.filters?.ritual === true,
        damageOnly: choice.filters?.damage === true,
        attackOnly: choice.filters?.attack === true,
        allowedSpellIds: choice.filters?.known === true
          ? [...readClassSpellSelection(char?.characterData, targetClassEntryId).chosenCantrips, ...chosenCantrips]
          : undefined,
        grantsSpell: choice.mode !== "select",
      }];
    }),
    [char?.characterData, targetClassEntryId, chosenCantrips, chosenInvocations, selectedInvocationEffects]
  );
  const classGrantedFeatChoices = React.useMemo(() =>
    getClassFeatureFeatChoices(mergedAutolevels.map((level) => ({ ...level, features: level.features.filter((feature) =>
      featureMatchesSubclass(feature, subclass || primaryClassEntry?.subclass || null)
      && (!feature.optional || chosenOptionals.includes(feature.name) || Boolean(feature.id && selectedClassChoiceFeatureIds.has(feature.id)))) })), targetClassEntryId, nextClassLevel,
      featsForClass(featSummaries, classDetail?.name, char?.characterData?.extraFeatIds ?? []),
      [
        ...Object.values(char?.characterData?.chosenClassFeatIds ?? {}) as string[],
        ...(char?.characterData?.chosenLevelUpFeats ?? []).flatMap((entry) => entry.featId ? [entry.featId] : []),
        ...(char?.characterData?.extraFeatIds ?? []).filter((id) => !Object.entries(char?.characterData?.chosenFeatOptions ?? {})
          .some(([key, values]) => key.startsWith("classfeatgrant:") && values.includes(id))),
        ...[char?.characterData?.chosenRaceFeatId, char?.characterData?.chosenBgOriginFeatId].filter((id): id is string => Boolean(id)),
      ], chosenFeatOptions),
    [mergedAutolevels, targetClassEntryId, nextClassLevel, featSummaries, classDetail?.name, subclass, primaryClassEntry?.subclass, chosenOptionals, selectedClassChoiceFeatureIds, char?.characterData, chosenFeatOptions]);
  // Every feat the character has, or is taking at this level, that an invocation didn't grant.
  const featsFromElsewhere = React.useMemo((): Array<string | null | undefined> => {
    const data = char?.characterData;
    const fromInvocations = new Set(Object.entries(data?.chosenFeatOptions ?? {})
      .flatMap(([key, values]) => key.startsWith("invocation:") ? values : []));
    return [
      data?.chosenRaceFeatId as string | null | undefined, data?.chosenBgOriginFeatId as string | null | undefined, chosenFeatDetail?.id,
      ...Object.values(data?.chosenClassFeatIds ?? {}) as string[],
      ...(data?.chosenLevelUpFeats ?? []).map((entry) => entry.featId),
      ...(data?.extraFeatIds ?? []).filter((id) => !fromInvocations.has(id)),
    ];
  }, [char?.characterData, chosenFeatDetail?.id]);
  const invocationFeatChoices = React.useMemo(
    () => [...getInvocationFeatChoices(classInvocations, chosenInvocations, featSummaries, featsFromElsewhere, chosenFeatOptions),
      ...classGrantedFeatChoices.filter((choice) => choice.classLevel === nextClassLevel || Boolean(chosenFeatOptions[choice.key]?.length) || Boolean(char?.characterData?.chosenFeatOptions?.[choice.key]?.length))],
    [classInvocations, chosenInvocations, featSummaries, featsFromElsewhere, classGrantedFeatChoices, nextClassLevel, chosenFeatOptions, char?.characterData?.chosenFeatOptions],
  );
  const allInvocationFeatChoices = React.useMemo(
    () => [...getInvocationFeatChoices(classInvocations, classInvocations.map((invocation) => invocation.id), featSummaries), ...classGrantedFeatChoices],
    [classInvocations, featSummaries, classGrantedFeatChoices],
  );
  const allowedInvocationIds = React.useMemo(
    () => deriveAllowedInvocationIds({ classCantrips, classInvocations, chosenCantrips, chosenInvocations, nextLevel: nextClassLevel, chosenOptionals, autolevels: mergedAutolevels }),
    [chosenCantrips, chosenInvocations, classCantrips, classInvocations, nextClassLevel, chosenOptionals, mergedAutolevels]
  );
  const {
    featSpellChoiceOptions,
    classFeatureSpellChoiceOptions,
    invocationSpellChoiceOptions,
    growthOptionEntriesByKey,
  } = useLevelUpChoiceData({
    chosenFeatDetail,
    featResolvedSpellChoices,
    classFeatureResolvedSpellChoices,
    invocationResolvedSpellChoices,
    growthChoiceDefinitions,
    ruleset: char?.ruleset,
  });

  return {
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
    classFeatureSpellChoiceOptions,
    invocationSpellChoiceOptions,
    growthOptionEntriesByKey,
  };
}
