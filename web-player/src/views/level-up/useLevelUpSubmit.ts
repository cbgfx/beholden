import React from "react";
import { type NavigateFunction } from "react-router-dom";
import { api, jsonInit } from "@/services/api";
import { resolveSelectedSpellOptionEntries } from "@/views/character-creator/utils/SpellChoiceUtils";
import { buildAcquisitionLevelIndex, tagAcquisitionLevel } from "@/domain/character/spellAcquisition";
import { buildLevelUpPayload } from "@/views/level-up/buildLevelUpPayload";
import type { BuildLevelUpPayloadArgs } from "@/views/level-up/LevelUpUtils";
import type { ExclusiveGroupReplacementChoice } from "@/views/level-up/LevelUpExclusiveChoiceUtils";
import type {
  AsiMode,
  HpChoice,
  LevelUpCharacter as Character,
  LevelUpFeatDetail as FeatDetail,
  LevelUpResolvedSpellChoiceEntry,
  LevelUpSpellSummary as SpellSummary,
} from "@/views/level-up/LevelUpTypes";

type NamedEntry = { id: string; name: string };
type FeatureProficiencyChoice = { key: string; category: "skill" | "tool" | "language" | "armor" | "weapon" | "saving_throw" | "selection"; sourceLabel: string };
type ManeuverChoiceEntry = {
  definition: { category: "maneuver" | "metamagic" | "infusion" | "plan"; sourceLabel: string; sourceKey?: string | null };
  chosenEntries: Array<{ id: string; name: string }>;
  selectedAbility: "str" | "dex" | "con" | "int" | "wis" | "cha" | null;
};
type PlanChoiceEntry = {
  definition: { key: string; sourceLabel: string; sourceKey?: string | null };
  chosen: string[];
};

type GrowthOptionEntry = { id: string; name: string };

export function useLevelUpSubmit(args: {
  char: Character | null;
  canConfirm: boolean;
  extraFeatSpellSelectionsValid: boolean;
  navigate: NavigateFunction;
  setError: React.Dispatch<React.SetStateAction<string | null>>;
  nextLevel: number;
  nextClassLevel: number;
  targetClassEntryId: string;
  targetClassId: string | null;
  isAddingClass: boolean;
  multiclassProficiencies: { skills: string[]; tools: string[]; armor: string[]; weapons: string[] };
  hpGain: number | null;
  hpChoice: HpChoice;
  physicalDieResult: number | null;
  featHpBonus: number;
  subclass: string;
  chosenCantrips: string[];
  chosenSpells: string[];
  chosenInvocations: string[];
  chosenExpertise: Record<string, string[]>;
  chosenFeatOptions: Record<string, string[]>;
  invocationFeatChoices: import("@/domain/character/invocationFeatChoices").InvocationFeatChoiceEntry[];
  allInvocationFeatChoices: import("@/domain/character/invocationFeatChoices").InvocationFeatChoiceEntry[];
  grantedFeatDetails?: BuildLevelUpPayloadArgs["grantedFeatDetails"];
  classGrantedFeats?: BuildLevelUpPayloadArgs["classGrantedFeats"];
  classGrantedFeatSpellOptions?: BuildLevelUpPayloadArgs["classGrantedFeatSpellOptions"];
  chosenFeatureChoices: Record<string, string[]>;
  expertiseChoices: Array<{ key: string; source: string }>;
  expertiseReplacementChoices: Array<{ key: string; source: string }>;
  fightingStyleReplacementChoice: ExclusiveGroupReplacementChoice | null;
  pactBoonReplacementChoice: ExclusiveGroupReplacementChoice | null;
  featChoiceEntries: BuildLevelUpPayloadArgs["featChoiceEntries"];
  chosenFeatDetail: FeatDetail | null;
  featSourceLabel: string;
  featSpellChoiceOptions: Record<string, Array<{ id: string; name: string }>>;
  newFeatures: Array<{ name: string; text?: string }>;
  usesFlexiblePreparedSpellsModel?: boolean;
  classDetailName?: string | null;
  classDetail?: Record<string, any> | null;
  ownedClassDetails?: Record<string, Record<string, any>>;
  classCantrips: SpellSummary[];
  classSpells: SpellSummary[];
  classInvocations: SpellSummary[];
  effectiveChosenCantrips: string[];
  effectiveChosenSpells: string[];
  effectiveChosenInvocations: string[];
  classFeatureResolvedSpellChoices: LevelUpResolvedSpellChoiceEntry[];
  classFeatureSpellChoiceOptions: Record<string, Array<{ id: string; name: string }>>;
  classFeatureProficiencyChoices: FeatureProficiencyChoice[];
  invocationResolvedSpellChoices: LevelUpResolvedSpellChoiceEntry[];
  invocationSpellChoiceOptions: Record<string, Array<{ id: string; name: string }>>;
  maneuverChoiceEntries: ManeuverChoiceEntry[];
  planChoiceEntries: PlanChoiceEntry[];
  growthOptionEntriesByKey: Record<string, GrowthOptionEntry[]>;
  baseScores: Record<string, number>;
  asiMode: AsiMode;
  asiStats: Record<string, number>;
  featAbilityBonuses: Record<string, number>;
}) {
  const [saving, setSaving] = React.useState(false);
  const submitting = React.useRef(false);
  const onPage = React.useRef(true);
  React.useEffect(() => {
    onPage.current = true;
    return () => { onPage.current = false; };
  }, []);

  const confirm = React.useCallback(async () => {
    const {
      char,
      canConfirm,
      extraFeatSpellSelectionsValid,
      classCantrips,
      classSpells,
      classInvocations,
      effectiveChosenCantrips,
      effectiveChosenSpells,
      effectiveChosenInvocations,
      classDetailName,
      classFeatureResolvedSpellChoices,
      chosenFeatOptions,
      invocationFeatChoices,
      allInvocationFeatChoices,
      classFeatureSpellChoiceOptions,
      classFeatureProficiencyChoices,
      chosenFeatureChoices,
      invocationResolvedSpellChoices,
      invocationSpellChoiceOptions,
      maneuverChoiceEntries,
      planChoiceEntries,
      growthOptionEntriesByKey,
      nextLevel,
      nextClassLevel,
      targetClassEntryId,
      targetClassId,
      isAddingClass,
      multiclassProficiencies,
      hpGain,
      hpChoice,
      physicalDieResult,
      featHpBonus,
      subclass,
      chosenExpertise,
      expertiseChoices,
      expertiseReplacementChoices,
      fightingStyleReplacementChoice,
      pactBoonReplacementChoice,
      featChoiceEntries,
      chosenFeatDetail,
      featSourceLabel,
      featSpellChoiceOptions,
      newFeatures,
      baseScores,
      asiMode,
      asiStats,
      featAbilityBonuses,
      navigate,
      setError,
    } = args;

    if (!char || !canConfirm || !extraFeatSpellSelectionsValid || submitting.current) return;

    submitting.current = true;
    setError(null);
    setSaving(true);
    try {
      // Preserve each entry's original acquisition level across saves instead of re-stamping
      // everything with this level-up's level -- effectiveChosen* already mixes carried-forward
      // ids with newly-picked ones, so without this every existing pick would look "just learned."
      const existingSpellsById = buildAcquisitionLevelIndex(char.characterData?.proficiencies?.spells);
      const existingInvocationsById = buildAcquisitionLevelIndex(char.characterData?.proficiencies?.invocations);

      const selectedCantripEntries = tagAcquisitionLevel(
        classCantrips
          .filter((spell) => effectiveChosenCantrips.includes(spell.id))
          .map((spell) => ({ id: spell.id, name: spell.name, source: classDetailName ?? char.className })),
        existingSpellsById,
        nextClassLevel,
      );

      const selectedSpellEntries = tagAcquisitionLevel(
        classSpells
          .filter((spell) => effectiveChosenSpells.includes(spell.id))
          .map((spell) => ({ id: spell.id, name: spell.name, source: classDetailName ?? char.className })),
        existingSpellsById,
        nextClassLevel,
      );

      const selectedClassFeatureSpellEntries = tagAcquisitionLevel(
        classFeatureResolvedSpellChoices.flatMap((choice) => {
          const selected = resolveSelectedSpellOptionEntries(
            chosenFeatOptions[choice.key] ?? [],
            classFeatureSpellChoiceOptions[choice.key] ?? [],
          );
          return selected.map((spell) => ({ id: String(spell.id), name: spell.name, source: choice.sourceLabel ?? choice.title, sourceKey: choice.key }));
        }),
        existingSpellsById,
        nextClassLevel,
      );

      const selectedFeatureProficiencyEntries = classFeatureProficiencyChoices.reduce<Partial<Record<"skills" | "tools" | "languages" | "armor" | "weapons" | "saves", Array<{ name: string; source: string }>>>>((acc, choice) => {
        const selected = (chosenFeatureChoices[choice.key] ?? []).map((name) => ({ name, source: choice.sourceLabel,
          classEntryId: args.targetClassEntryId, level: args.nextClassLevel ?? nextLevel, sourceKey: choice.key }));
        if (selected.length === 0) return acc;
        if (choice.category === "skill") acc.skills = [...(acc.skills ?? []), ...selected];
        if (choice.category === "tool") acc.tools = [...(acc.tools ?? []), ...selected];
        if (choice.category === "language") acc.languages = [...(acc.languages ?? []), ...selected];
        if (choice.category === "armor") acc.armor = [...(acc.armor ?? []), ...selected];
        if (choice.category === "weapon") acc.weapons = [...(acc.weapons ?? []), ...selected];
        if (choice.category === "saving_throw") acc.saves = [...(acc.saves ?? []), ...selected];
        return acc;
      }, {});

      const selectedInvocationSpellEntries = tagAcquisitionLevel(
        invocationResolvedSpellChoices.flatMap((choice) => {
          if (choice.grantsSpell === false) return [];
          const selected = resolveSelectedSpellOptionEntries(
            chosenFeatOptions[choice.key] ?? [],
            invocationSpellChoiceOptions[choice.key] ?? [],
          );
          return selected.map((spell) => ({ id: String(spell.id), name: spell.name, source: choice.sourceLabel ?? choice.title, sourceKey: choice.key }));
        }),
        existingSpellsById,
        nextClassLevel,
      );

      const selectedInvocationEntries = tagAcquisitionLevel(
        classInvocations
          .filter((spell) => effectiveChosenInvocations.includes(spell.id))
          .map((spell) => ({ id: spell.id, name: spell.name, source: classDetailName ?? char.className })),
        existingInvocationsById,
        nextClassLevel,
      );

      const selectedManeuverEntries = maneuverChoiceEntries
        .filter((entry) => entry.definition.category === "maneuver")
        .flatMap((entry) =>
          entry.chosenEntries.map((spell) => ({
            id: String(spell.id),
            name: spell.name,
            source: entry.definition.sourceLabel,
            ability: entry.selectedAbility,
            sourceKey: entry.definition.sourceKey,
          }))
        );

      const selectedMetamagicEntries = maneuverChoiceEntries
        .filter((entry) => entry.definition.category === "metamagic")
        .flatMap((entry) =>
          entry.chosenEntries.map((spell) => ({
            id: String(spell.id),
            name: spell.name,
            source: entry.definition.sourceLabel,
            ability: entry.selectedAbility,
            sourceKey: entry.definition.sourceKey,
          }))
        );

      const selectedInfusionEntries = maneuverChoiceEntries
        .filter((entry) => entry.definition.category === "infusion")
        .flatMap((entry) =>
          entry.chosenEntries.map((spell) => ({
            id: String(spell.id),
            name: spell.name,
            source: entry.definition.sourceLabel,
            ability: entry.selectedAbility,
            sourceKey: entry.definition.sourceKey,
          }))
        );

      const selectedPlanEntries = planChoiceEntries.flatMap((entry) => {
        const byId = new Map((growthOptionEntriesByKey[entry.definition.key] ?? []).map((item) => [String(item.id), item]));
        return entry.chosen
          .map((id) => byId.get(String(id)))
          .filter((item): item is NamedEntry => Boolean(item))
          .map((item) => ({
            id: String(item.id),
            name: item.name,
            source: entry.definition.sourceLabel,
            sourceKey: entry.definition.sourceKey,
          }));
      });

      const grantedFeatDetails = [...(args.grantedFeatDetails ?? [])];
      const missingFeatIds = [...new Set<string>(char.characterData?.extraFeatIds ?? [])].filter(id => !grantedFeatDetails.some(feat => feat.id === id));
      grantedFeatDetails.push(...await Promise.all(missingFeatIds.map(id => api<FeatDetail>(`/api/compendium/feats/${encodeURIComponent(id)}?ruleset=${char.ruleset}`))));
      const payload = buildLevelUpPayload({
        char,
        nextLevel,
        nextClassLevel,
        targetClassEntryId,
        targetClassId,
        isAddingClass,
        multiclassProficiencies,
        hpGain: hpGain ?? 0,
        hpMethod: hpChoice ?? undefined,
        hitDieResult: hpChoice === "roll" || hpChoice === "manual" ? physicalDieResult : null,
        featHpBonus,
        subclass,
        chosenCantrips: effectiveChosenCantrips,
        chosenSpells: effectiveChosenSpells,
        chosenInvocations: effectiveChosenInvocations,
        chosenExpertise,
        chosenFeatOptions,
        invocationFeatChoices,
        allInvocationFeatChoices,
        grantedFeatDetails,
        classGrantedFeats: args.classGrantedFeats,
        classGrantedFeatSpellOptions: args.classGrantedFeatSpellOptions,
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
        usesFlexiblePreparedSpellsModel: args.usesFlexiblePreparedSpellsModel,
        classDetailName,
        classDetail: args.classDetail,
        ownedClassDetails: args.ownedClassDetails,
        invocationDefinitions: classInvocations,
        selectedCantripEntries,
        selectedSpellEntries,
        selectedClassFeatureSpellEntries,
        selectedFeatureProficiencyEntries,
        selectedInvocationSpellEntries,
        selectedInvocationEntries,
        selectedManeuverEntries,
        selectedMetamagicEntries,
        selectedInfusionEntries,
        selectedPlanEntries,
        baseScores,
        asiMode,
        asiStats,
        featAbilityBonuses,
      });

      await api(`/api/me/characters/${char.id}`, jsonInit("PUT", payload));
      // The save finished after the player moved on, so leave them where they are.
      if (onPage.current) navigate(`/characters/${char.id}`);
    } catch (e) {
      setError(String(e));
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }, [args]);

  return { saving, confirm };
}
