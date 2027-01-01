import { deriveFeatHitPointMaxParts, recordedFeatHpBonus, withMissingFeatHpEffects } from "@/domain/character/featEffects";
import { readClassSpellSelection } from "@/domain/character/classSpellSelections";
import { levelUpConstitutionHp } from "@beholden/shared/domain/progressionHp";
import { normalizeSpellTrackingKey } from "@/views/character/CharacterSheetUtils";
import { carryPreparedSpells } from "@beholden/shared/domain/spellPreparation";
import { isClassExpertiseKey, normalizeChoiceKey } from "@/views/character-creator/utils/CharacterCreatorUtils";
import { collectFeatTaggedEntries } from "@/views/character-creator/utils/FeatGrantUtils";
import { resolveFeatSpellEntries } from "@/views/character-creator/utils/FeatSpellcastingUtils";
import { deriveFeatAbilityMaximums, type BuildLevelUpPayloadArgs } from "./LevelUpUtils";
import { appendMissingFeatureNotes } from "@/domain/character/featureNoteTemplates";
import type { PlayerNote } from "@/views/character/CharacterSheetTypes";
import { selectedInvocationFeatIds } from "@/domain/character/invocationFeatChoices";
import { dedupeTaggedEntriesByKey } from "@/domain/character/spellAcquisition";
import { applyExclusiveGroupReplacement } from "@/views/level-up/LevelUpExclusiveChoiceUtils";
import { withCharacterBuild } from "@beholden/shared/domain/characterBuildView";
import { projectCharacterBuild } from "@beholden/shared/domain/characterBuild";

// This builds `characterData.proficiencies` by patching deltas onto the character's EXISTING
// map, category by category -- deliberately not the same strategy as the character creator's
// `buildProficiencyMap` (CharacterCreatorProficiencyUtils.ts), which rebuilds the whole map from
// scratch every save. That's not an oversight: `buildProficiencyMap` needs `raceDetail`/`bgDetail`/
// `bgOriginFeatDetail`/`raceFeatDetail`/a full `classFeatDetails` record to do a from-scratch
// rebuild, and level-up has never loaded any of those -- race and background can never change
// after character creation, so there's nothing for level-up to re-derive there. Making level-up
// fetch that data just to reuse the creator's rebuild strategy would add real complexity (new
// compendium fetches, slower saves) to remove a duplication problem, not fix one. The two
// strategies share their low-level dedup primitive (`dedupeTaggedEntriesByKey`, used by both this
// file's `mergeTaggedEntries` and the creator's `dedupeTaggedItems`) and are tested per-category
// below so a fix to one path's category logic doesn't silently leave the other one wrong.
export function buildLevelUpPayload(args: BuildLevelUpPayloadArgs): Record<string, unknown> {
  const {
    char, nextLevel, hpGain, featHpBonus, subclass, chosenCantrips, chosenSpells, chosenInvocations,
    chosenExpertise, chosenFeatOptions, invocationFeatChoices = [], allInvocationFeatChoices = invocationFeatChoices, chosenFeatureChoices, expertiseChoices, expertiseReplacementChoices = [],
    fightingStyleReplacementChoice = null, pactBoonReplacementChoice = null,
    chosenFeatDetail, featSourceLabel,
    featSpellChoiceOptions = {},
    newFeatures, classDetailName, selectedCantripEntries, selectedSpellEntries, selectedInvocationEntries,
    selectedClassFeatureSpellEntries = [],
    selectedFeatureProficiencyEntries = {},
    selectedInvocationSpellEntries = [],
    selectedManeuverEntries = [],
    selectedMetamagicEntries = [],
    selectedInfusionEntries = [],
    selectedPlanEntries = [],
    baseScores, asiMode, asiStats, featAbilityBonuses,
  } = args;
  const targetClassLevel = args.nextClassLevel ?? nextLevel;
  const targetClassEntryId = args.targetClassEntryId ?? char.characterData?.classes?.[0]?.id
    ?? `class_${String(char.className ?? "").trim().toLowerCase().replace(/\s+/g, "_") || "primary"}`;

  // hpMax stores base HP. Deterministic feat bonuses are derived from the
  // current compendium definition when the sheet loads.
  const abilityMaximums = deriveFeatAbilityMaximums({ chosenFeatDetail, chosenFeatOptions, featChoiceEntries: args.featChoiceEntries, nextLevel });
  const appliedBonuses = (bonuses: Record<string, number>, feat: boolean) => Object.fromEntries(Object.entries(bonuses)
    .map(([ability, bonus]) => [ability, Math.max(0, Math.min(feat ? abilityMaximums[ability] ?? 20 : 20, (baseScores[ability] ?? 10) + bonus) - (baseScores[ability] ?? 10))] as const)
    .filter(([, bonus]) => bonus > 0));
  const constitutionBefore = baseScores.con ?? 10;
  const constitutionChange = levelUpConstitutionHp({ constitution: constitutionBefore, nextLevel, mode: asiMode, asi: asiStats, feat: featAbilityBonuses, featMaximum: abilityMaximums.con });
  const newHpMax = char.hpMax + hpGain + constitutionChange.adjustment;
  const proficiencies = { ...(char.characterData?.proficiencies ?? {}) } as NonNullable<NonNullable<typeof char.characterData>["proficiencies"]>;
  const _arr = <T = { source: string; sourceKey?: string | null; name?: string }>(v: unknown): T[] => Array.isArray(v) ? v as T[] : [];
  const existingSpells = _arr(proficiencies?.spells);
  const existingInvocations = _arr(proficiencies?.invocations);
  const existingExpertiseEntries = _arr(proficiencies?.expertise);
  const existingSkillEntries = _arr(proficiencies?.skills);
  const existingToolEntries = _arr(proficiencies?.tools);
  const existingLanguageEntries = _arr(proficiencies?.languages);
  const existingArmorEntries = _arr(proficiencies?.armor);
  const existingWeaponEntries = _arr(proficiencies?.weapons);
  const existingSaveEntries = _arr(proficiencies?.saves);
  const existingManeuverEntries = _arr(proficiencies?.maneuvers);
  const existingMetamagicEntries = _arr(proficiencies?.metamagic);
  const existingInfusionEntries = _arr(proficiencies?.infusions);
  const existingPlanEntries = _arr(proficiencies?.plans);
  const classSource = classDetailName ?? char.className;
  const multiclassProficiencies = args.isAddingClass ? args.multiclassProficiencies : undefined;
  // They belong to the new class, so they leave again when that class is removed.
  const multiclassTagged = (names: string[] | undefined) => (names ?? []).map((name) => ({ name, source: classSource, sourceKey: `class:${targetClassEntryId}`, classEntryId: targetClassEntryId }));
  const selectedExpertiseEntries = expertiseChoices.flatMap((choice) =>
    (chosenExpertise[choice.key] ?? []).map((name) => ({ name, source: choice.source, sourceKey: choice.key, classEntryId: targetClassEntryId }))
  );
  // A swapped expertise (Bardic Versatility) takes the old skill's place in the choice it was made
  // with. Kept as a pick of its own, it would come on top of the old one.
  const expertiseSwaps = expertiseReplacementChoices.flatMap((choice) => {
    const from = chosenExpertise[`${choice.key}:target`]?.[0], to = chosenExpertise[choice.key]?.[0];
    return from && to && normalizeChoiceKey(from) !== normalizeChoiceKey(to) ? [{ from, to }] : [];
  });
  const swapExpertise = (name: string) =>
    expertiseSwaps.find((swap) => normalizeChoiceKey(swap.from) === normalizeChoiceKey(name))?.to ?? name;
  const existingChosenOptionals = Array.isArray(char.characterData?.chosenOptionals) ? char.characterData.chosenOptionals : [];
  const nextChosenOptionals = [fightingStyleReplacementChoice, pactBoonReplacementChoice].reduce(
    (optionals, choice) => applyExclusiveGroupReplacement({
      chosenOptionals: optionals,
      choice,
      selectedOptionId: choice ? chosenFeatureChoices[choice.key]?.[0] ?? null : null,
    }),
    existingChosenOptionals,
  );
  const replacementGroupPicks = Object.fromEntries([fightingStyleReplacementChoice, pactBoonReplacementChoice].flatMap((choice) => {
    const selected = choice ? chosenFeatureChoices[choice.key]?.[0] : null;
    if (!choice || !selected) return [];
    return [[`classchoice:${args.classDetail?.id ?? args.targetClassId}:${choice.groupId}`, [selected]]];
  }));
  const mergeTaggedEntries = <T extends { name?: string; source?: string }>(...groups: T[][]): T[] =>
    dedupeTaggedEntriesByKey(groups.flat(), (entry) => {
      const name = String(entry.name ?? "").trim().toLowerCase();
      if (!name) return "";
      const grant = entry as T & Record<string, unknown>;
      return JSON.stringify([name, grant.classEntryId, grant.featureId, grant.featId, grant.invocationId, grant.sourceKind, grant.featureId || grant.featId || grant.invocationId ? grant.sourceKey : null, entry.source]);
    }, { onConflict: "keep-last" });

  // The "drop this category's prior grant from featSourceLabel" filter is the same one-liner
  // repeated across every proficiency category below -- named once so it reads as one idea.
  const dropFeatSource = <T extends { source?: string }>(entries: T[]): T[] =>
    entries.filter((entry) => entry.source !== featSourceLabel);

  // The picks of an invocation (the spells in a Pact of the Tome) are submitted in full every time,
  // so the saved ones make way. Otherwise a spell that was swapped out stayed on the sheet. The
  // creator saves these spells with the invocation's id, a level-up with the key of the choice.
  const invocationsWithSpellPicks = new Set(selectedInvocationSpellEntries.map((entry): string | undefined => entry.source));
  const isInvocationSpellChosenAgain = (entry: { source?: string; sourceKey?: string | null; classEntryId?: string | null; invocationId?: string | null }): boolean =>
    invocationsWithSpellPicks.has(entry.source)
    && (Boolean(entry.invocationId) || String(entry.sourceKey ?? "").startsWith("invocation:"))
    && (!entry.classEntryId || entry.classEntryId === targetClassEntryId);

  const selectedFeatEntries = chosenFeatDetail
    ? collectFeatTaggedEntries({
        feat: chosenFeatDetail,
        sourceLabel: featSourceLabel,
        selectedChoices: chosenFeatOptions,
        getChoiceKey: (choice) => `levelupfeat:${nextLevel}:${chosenFeatDetail.id}:${choice.id}`,
        resolveSelectedValue: (choice, key, value) =>
          choice.type === "spell"
            ? featSpellChoiceOptions[key]?.find((spell) => spell.id === value || spell.name === value)?.name ?? value
            : value,
      })
    : null;
  const selectedFeatSpellEntries = chosenFeatDetail
    ? resolveFeatSpellEntries({
        feat: chosenFeatDetail,
        sourceLabel: featSourceLabel,
        selectedChoices: chosenFeatOptions,
        getChoiceKey: (choice) => `levelupfeat:${nextLevel}:${chosenFeatDetail.id}:${choice.id}`,
        spellChoiceOptionsByKey: featSpellChoiceOptions,
      })
    : [];

  const nextChosenFeatOptions = {
    ...((char.characterData?.chosenFeatOptions ?? {}) as Record<string, string[]>),
    ...chosenExpertise,
    ...chosenFeatOptions,
  };
  for (const choice of expertiseReplacementChoices) {
    delete nextChosenFeatOptions[choice.key];
    delete nextChosenFeatOptions[`${choice.key}:target`];
  }
  for (const [key, names] of Object.entries(nextChosenFeatOptions)) {
    if (expertiseSwaps.length > 0 && isClassExpertiseKey(key)) nextChosenFeatOptions[key] = names.map(swapExpertise);
  }
  const activeInvocationFeatChoiceKeys = new Set(invocationFeatChoices.map((choice) => choice.key));
  for (const choice of allInvocationFeatChoices) {
    if (!activeInvocationFeatChoiceKeys.has(choice.key)) delete nextChosenFeatOptions[choice.key];
  }
  const invocationGrantedFeatIds = selectedInvocationFeatIds(invocationFeatChoices, nextChosenFeatOptions);
  const previousInvocationGrantedFeatIds = selectedInvocationFeatIds(
    allInvocationFeatChoices,
    (char.characterData?.chosenFeatOptions ?? {}) as Record<string, string[]>,
  );
  const nextExtraFeatIds = Array.from(new Set([
    ...((char.characterData?.extraFeatIds ?? []) as string[]).filter((id) => !previousInvocationGrantedFeatIds.includes(id)),
    ...invocationGrantedFeatIds,
  ]));
  // The picks inside a feat that was swapped out go with it. They kept its skill on the sheet before.
  for (const id of previousInvocationGrantedFeatIds) if (!nextExtraFeatIds.includes(id))
    for (const key of Object.keys(nextChosenFeatOptions)) if (key.startsWith(`extra:${id}:`)) delete nextChosenFeatOptions[key];

  // What those feats give (Blessed Warrior's cantrips, Skilled's proficiencies) goes onto the sheet
  // here. Their old entries are replaced, so a changed pick or a feat that was given up disappears.
  const entriesOfClassGrantedFeats = (args.classGrantedFeats ?? []).filter((feat) => invocationGrantedFeatIds.includes(feat.id)).map((feat) => {
    const getChoiceKey = (choice: { id: string }) => `extra:${feat.id}:${choice.id}`;
    const { spells: _spells, ...grants } = collectFeatTaggedEntries({ feat, selectedChoices: nextChosenFeatOptions, getChoiceKey });
    return { ...grants, spells: resolveFeatSpellEntries({ feat, selectedChoices: nextChosenFeatOptions, getChoiceKey, spellChoiceOptionsByKey: args.classGrantedFeatSpellOptions }) };
  });
  const replacedFeatIds = new Set([
    ...previousInvocationGrantedFeatIds.filter((id) => !invocationGrantedFeatIds.includes(id)),
    ...(args.classGrantedFeats ?? []).map((feat) => feat.id),
  ]);
  type GrantedCategory = keyof (typeof entriesOfClassGrantedFeats)[number];
  const withClassGrantedFeats = <T extends object>(category: GrantedCategory, entries: T[]): T[] => [
    ...entries.filter((entry) => !replacedFeatIds.has(String((entry as { featId?: string }).featId ?? ""))),
    ...entriesOfClassGrantedFeats.flatMap((feat) => feat[category] as unknown as T[]),
  ];

  const existingLevelUpFeats = Array.isArray(char.characterData?.chosenLevelUpFeats) ? char.characterData?.chosenLevelUpFeats : [];
  const asiAbilityBonuses = appliedBonuses(asiStats, false);
  const featGrantedAbilityBonuses = appliedBonuses(featAbilityBonuses, true);
  const nextLevelUpEntry =
    asiMode === "asi"
      ? { level: targetClassLevel, classEntryId: targetClassEntryId, classLevel: targetClassLevel, characterLevel: nextLevel, sourceFeatureId: `class:${targetClassEntryId}:asi:${targetClassLevel}`, type: "asi" as const, abilityBonuses: asiAbilityBonuses }
      : asiMode === "feat" && chosenFeatDetail
        ? { level: targetClassLevel, classEntryId: targetClassEntryId, classLevel: targetClassLevel, characterLevel: nextLevel, sourceFeatureId: `class:${targetClassEntryId}:asi:${targetClassLevel}`, type: "feat" as const, featId: chosenFeatDetail.id, abilityBonuses: featGrantedAbilityBonuses, hitPointMaxBonusPerLevel: deriveFeatHitPointMaxParts([chosenFeatDetail]).multiplier }
        : null;
  const nextLevelUpFeats = nextLevelUpEntry
    ? [
        ...existingLevelUpFeats.filter((entry) =>
          entry.classEntryId
            ? !(entry.classEntryId === targetClassEntryId && Number(entry.classLevel ?? entry.level) === targetClassLevel)
            : Number(entry?.level) !== nextLevel
        ),
        nextLevelUpEntry,
      ]
    : existingLevelUpFeats;
  const existingHpEffects = Array.isArray(char.characterData?.progressionHpEffects) ? char.characterData.progressionHpEffects : [];
  const previousExtraFeatIds = Array.isArray(char.characterData?.extraFeatIds) ? char.characterData.extraFeatIds : [];
  // Existing feats are not a new heal when their cached mechanics are missing.
  const priorHpEffects = withMissingFeatHpEffects(existingHpEffects,
    (args.grantedFeatDetails ?? []).filter(feat => previousExtraFeatIds.includes(feat.id)));
  const hpEffectsWithoutTargetChoice = existingHpEffects.filter((effect: any) => !(effect.classEntryId === targetClassEntryId && Number(effect.classLevel) === targetClassLevel && String(effect.sourceKey ?? "").startsWith("level-feat:")));
  const nextHpEffects = chosenFeatDetail && featHpBonus > 0
    ? [...hpEffectsWithoutTargetChoice, { sourceKey: `level-feat:${targetClassEntryId}:${targetClassLevel}:${chosenFeatDetail.id}`, featId: chosenFeatDetail.id, ...deriveFeatHitPointMaxParts([chosenFeatDetail]), classEntryId: targetClassEntryId, classLevel: targetClassLevel }]
    : hpEffectsWithoutTargetChoice;
  for (const feat of args.grantedFeatDetails ?? []) {
    if (!nextExtraFeatIds.includes(feat.id)) continue;
    const parts = deriveFeatHitPointMaxParts([feat]);
    const existingIndex = nextHpEffects.findIndex((effect: any) => effect.featId === feat.id);
    if (existingIndex >= 0) nextHpEffects[existingIndex] = { ...nextHpEffects[existingIndex], ...parts };
    else if (parts.flat || parts.multiplier) nextHpEffects.push({ sourceKey: invocationGrantedFeatIds.includes(feat.id) ? `invocation-feat:${targetClassEntryId}:${feat.id}` : `sheet:${feat.id}`, featId: feat.id,
      ...parts, ...(invocationGrantedFeatIds.includes(feat.id) ? { classEntryId: targetClassEntryId, classLevel: targetClassLevel } : {}) });
  }
  const existingFeatureNames = Array.isArray(char.characterData?.selectedFeatureNames) ? char.characterData.selectedFeatureNames : [];
  const featureNames = new Set(existingFeatureNames);
  for (const feature of newFeatures) {
    featureNames.add(feature.name);
  }
  if (chosenFeatDetail) {
    featureNames.add(chosenFeatDetail.name);
  }
  const newNoteTemplates = newFeatures.map((feature) => feature.noteTemplate).filter(Boolean);
  const nextPlayerNotes = newNoteTemplates.length > 0
    ? appendMissingFeatureNotes(char.characterData?.playerNotesList as PlayerNote[] | undefined, newNoteTemplates)
    : null;

  const primaryClassEntryId = char.characterData?.classes?.[0]?.id ?? targetClassEntryId;
  const previousTargetSelection = readClassSpellSelection(char.characterData, targetClassEntryId);
  const classSpellSelections = {
    [primaryClassEntryId]: readClassSpellSelection(char.characterData, primaryClassEntryId),
    ...char.characterData?.classSpellSelections,
    [targetClassEntryId]: {
      ...previousTargetSelection,
      chosenCantrips, chosenSpells, chosenInvocations,
    },
  };
  // Preparation is a flag on each spell's entry: the rebuilt list keeps every spell prepared that
  // was, and a class that prepares exactly the spells it learns gets this level's picks prepared.
  const newlyPreparedKeys = !args.usesFlexiblePreparedSpellsModel && classDetailName && chosenSpells.length > 0 && args.classDetail?.prepareNewSpells !== false
    ? selectedSpellEntries.map((entry) => normalizeSpellTrackingKey(entry.name))
    : [];
  // Deliberately not spreading `...char.characterData` here: it's a snapshot fetched once when
  // the level-up screen opened, and any field we don't explicitly list below should come from
  // whatever's currently on the server (the PUT handler merges this patch onto a fresh read),
  // not from a stale copy that could clobber concurrent edits (inventory, notes, etc.).
  const nextCharacterData = {
    progressionSchemaVersion: 3,
    // Known facts from this transition only; do not invent earlier die rolls.
    hpProgressionHistory: [
      ...(Array.isArray(char.characterData?.hpProgressionHistory) ? char.characterData.hpProgressionHistory : []),
      {
        characterLevelBefore: nextLevel - 1, characterLevelAfter: nextLevel,
        classEntryId: targetClassEntryId, classLevelAfter: targetClassLevel,
        baseHpMaxBefore: char.hpMax, baseHpMaxAfter: newHpMax, levelHpGain: hpGain,
        hpMethod: args.hpMethod ?? null,
        hitDieResult: args.hpMethod === "roll" || args.hpMethod === "manual" ? args.hitDieResult ?? null : null,
        constitutionBefore, constitutionAfter: constitutionChange.constitutionAfter,
        constitutionHpAdjustment: constitutionChange.adjustment,
      },
    ],
    classes: Array.isArray(char.characterData?.classes) && char.characterData.classes.length > 0
      ? [
          ...char.characterData.classes.map((entry) =>
          entry.id === targetClassEntryId
            ? {
                ...entry,
                level: targetClassLevel,
                subclass: subclass || null,
              }
            : entry
          ),
          ...(args.isAddingClass ? [{
            id: targetClassEntryId,
            classId: args.targetClassId ?? null,
            className: classDetailName ?? "Class",
            level: 1,
            subclass: null,
          }] : []),
        ]
      : [{
          id: `class_${String(char.className ?? "").trim().toLowerCase().replace(/\s+/g, "_") || "primary"}`,
          classId: null,
          className: char.className,
          level: targetClassLevel,
          subclass: subclass || null,
        }],
    chosenLevelUpFeats: nextLevelUpFeats,
    classSpellSelections,
    extraFeatIds: nextExtraFeatIds,
    progressionHpEffects: nextHpEffects,
    chosenFeatOptions: nextChosenFeatOptions,
    chosenFeatureChoices: {
      ...((char.characterData?.chosenFeatureChoices ?? {}) as Record<string, string[]>),
      ...chosenFeatureChoices,
      ...replacementGroupPicks,
    },
    chosenOptionals: nextChosenOptionals,
    selectedFeatureNames: Array.from(featureNames),
    ...(nextPlayerNotes ? { playerNotesList: nextPlayerNotes } : {}),
    proficiencies: {
      ...(proficiencies ?? {}),
      skills: [
        ...dropFeatSource(existingSkillEntries),
        ...multiclassTagged(multiclassProficiencies?.skills),
        ...(selectedFeatEntries?.skills ?? []),
        ...(selectedFeatureProficiencyEntries.skills ?? []),
      ],
      tools: [
        ...dropFeatSource(existingToolEntries),
        ...multiclassTagged(multiclassProficiencies?.tools),
        ...(selectedFeatEntries?.tools ?? []),
        ...(selectedFeatureProficiencyEntries.tools ?? []),
      ],
      languages: [
        ...dropFeatSource(existingLanguageEntries),
        ...(selectedFeatEntries?.languages ?? []),
        ...(selectedFeatureProficiencyEntries.languages ?? []),
      ],
      armor: [
        ...dropFeatSource(existingArmorEntries),
        ...multiclassTagged(multiclassProficiencies?.armor),
        ...(selectedFeatEntries?.armor ?? []),
        ...(selectedFeatureProficiencyEntries.armor ?? []),
      ],
      weapons: [
        ...dropFeatSource(existingWeaponEntries),
        ...multiclassTagged(multiclassProficiencies?.weapons),
        ...(selectedFeatEntries?.weapons ?? []),
        ...(selectedFeatureProficiencyEntries.weapons ?? []),
      ],
      saves: [
        ...dropFeatSource(existingSaveEntries),
        ...(selectedFeatEntries?.saves ?? []),
        ...(selectedFeatureProficiencyEntries.saves ?? []),
      ],
      spells: carryPreparedSpells([
        ...mergeTaggedEntries(
          // Class spell proficiencies are the character's accumulated spellbook/known-spell
          // history, not merely the currently prepared selection. Removing the class source
          // here caused Wizards to forget every unprepared spell on level-up.
          dropFeatSource(existingSpells).filter((entry) => !isInvocationSpellChosenAgain(entry)),
          selectedCantripEntries.map((entry) => ({ ...entry, classEntryId: targetClassEntryId, sourceKey: `class:${targetClassEntryId}` })),
          selectedSpellEntries.map((entry) => ({ ...entry, classEntryId: targetClassEntryId, sourceKey: `class:${targetClassEntryId}` })),
          selectedClassFeatureSpellEntries,
          selectedInvocationSpellEntries,
          selectedFeatSpellEntries,
        ),
      ], existingSpells, newlyPreparedKeys),
      invocations: [
        ...existingInvocations.filter((entry) => entry.source !== classSource),
        ...selectedInvocationEntries.map((entry) => ({ ...entry, classEntryId: targetClassEntryId, sourceKey: `class:${targetClassEntryId}` })),
      ],
      expertise: [
        ...existingExpertiseEntries
          .filter((entry) => !expertiseChoices.some((choice) => choice.key === entry.sourceKey) && entry.source !== featSourceLabel)
          .map((entry) => {
            const name = String(entry.name ?? ""), next = swapExpertise(name);
            // The link to the old skill's record goes with the old skill.
            return next === name ? entry : { ...entry, name: next, buildSelectionValue: undefined };
          }),
        ...selectedExpertiseEntries,
        ...(selectedFeatEntries?.expertise ?? []),
      ],
      maneuvers: selectedManeuverEntries.length > 0 || (selectedFeatEntries?.maneuvers.length ?? 0) > 0
        ? [
            ...existingManeuverEntries.filter((entry) => !selectedManeuverEntries.some((selected) => selected.sourceKey && entry.sourceKey === selected.sourceKey)),
            ...selectedManeuverEntries,
            ...(selectedFeatEntries?.maneuvers ?? []),
          ]
        : existingManeuverEntries,
      metamagic: selectedMetamagicEntries.length > 0
        ? [
            ...existingMetamagicEntries.filter((entry) => !selectedMetamagicEntries.some((selected) => selected.sourceKey && entry.sourceKey === selected.sourceKey)),
            ...selectedMetamagicEntries,
          ]
        : existingMetamagicEntries,
      infusions: selectedInfusionEntries.length > 0
        ? [
            ...existingInfusionEntries.filter((entry) => !selectedInfusionEntries.some((selected) => selected.sourceKey && entry.sourceKey === selected.sourceKey)),
            ...selectedInfusionEntries,
          ]
        : existingInfusionEntries,
      plans: selectedPlanEntries.length > 0
        ? [
            ...existingPlanEntries.filter((entry) => !selectedPlanEntries.some((selected) => selected.sourceKey && entry.sourceKey === selected.sourceKey)),
            ...selectedPlanEntries,
          ]
        : existingPlanEntries,
    },
  };
  const nextProficiencies = nextCharacterData.proficiencies as Record<string, object[]>;
  for (const category of ["skills", "tools", "languages", "armor", "weapons", "saves", "expertise", "maneuvers"] as const)
    nextProficiencies[category] = withClassGrantedFeats(category, nextProficiencies[category] ?? []);
  nextProficiencies.spells = carryPreparedSpells(
    withClassGrantedFeats("spells", nextCharacterData.proficiencies.spells), nextCharacterData.proficiencies.spells);

  const payload: Record<string, unknown> = {
    progressionClassEntryId: targetClassEntryId,
    expectedCharacterRevision: char.updatedAt,
    level: nextLevel,
    hpMax: newHpMax,
    hpCurrent: char.hpCurrent + hpGain + constitutionChange.adjustment + featHpBonus,
    characterData: nextCharacterData,
  };

  if (asiMode === "asi") {
    for (const k of Object.keys(asiStats)) {
      const scoreKey = `${k}Score`;
      payload[scoreKey] = (baseScores[k] ?? 10) + (asiAbilityBonuses[k] ?? 0);
    }
  } else if (asiMode === "feat") {
    for (const k of Object.keys(featAbilityBonuses)) {
      const scoreKey = `${k}Score`;
      payload[scoreKey] = (baseScores[k] ?? 10) + (featGrantedAbilityBonuses[k] ?? 0);
    }
  }

  if (payload.characterData) payload.characterData = withCharacterBuild({
    ...(char.characterData?.characterBuild ? projectCharacterBuild({ characterBuild: char.characterData.characterBuild }) : {}),
    ...(payload.characterData as Record<string, any>),
    ...(char.characterData?.characterBuild ? { characterBuild: char.characterData.characterBuild } : {}),
  }, {
    classes: [...(args.classDetail ? [{ detail: args.classDetail, owner: targetClassEntryId, level: targetClassLevel }] : []), ...Object.entries(args.ownedClassDetails ?? {})
      .filter(([owner]) => owner !== targetClassEntryId).map(([owner, detail]) => ({ owner, detail, level: (payload.characterData as any).classes.find((entry: any) => entry.id === owner)?.level ?? 0 }))],
    talents: args.invocationDefinitions,
  });
  // Base HP stays separate. Current HP follows the complete bonus delta, which
  // includes invocation/class-granted feats and growth of existing per-level feats.
  const nextEffects = (payload.characterData as Record<string, any>).progressionHpEffects ?? [];
  payload.hpCurrent = Math.max(0, char.hpCurrent + hpGain + constitutionChange.adjustment
    + recordedFeatHpBonus(nextEffects, nextLevel) - recordedFeatHpBonus(priorHpEffects, nextLevel - 1));
  return payload;
}
