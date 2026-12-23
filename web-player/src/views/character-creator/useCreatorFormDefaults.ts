import { dropUnavailableFoundations, moveLegacyClassLanguages, recoverBackgroundChoices } from "./utils/creatorFoundationChanges";
import React from "react";
import { parseStartingEquipmentOptions } from "@/views/character-creator/utils/CharacterCreatorUtils";
import { type FormState } from "@/views/character-creator/utils/CharacterCreatorFormUtils";
import type { useCreatorCompendiumCatalogs } from "@/views/character-creator/useCreatorCompendiumCatalogs";
import type { useCharacterCreatorDerivedState } from "@/views/character-creator/useCharacterCreatorDerivedState";
import type { useCreatorSelectedCompendium } from "@/views/character-creator/useCreatorSelectedCompendium";
import type { CreatorEditSummary } from "@/views/character-creator/creatorEditSummary";

type Args = Pick<ReturnType<typeof useCharacterCreatorDerivedState>,
  "selectedClassFeatureProficiencyChoices"
> & Pick<ReturnType<typeof useCreatorSelectedCompendium>,
  "classDetail" | "bgDetail"
> & Pick<ReturnType<typeof useCreatorCompendiumCatalogs>,
  "classes" | "races" | "bgs" | "featSummaries" | "loadStates"
> & {
  form: FormState;
  setForm: React.Dispatch<React.SetStateAction<FormState>>;
  isEditing: boolean;
  editLoading: boolean;
  editSummaryFallback: CreatorEditSummary | null;
};

/** Picks that follow from others: drops ones a new ruleset lacks, recovers old ones, and fills in what a background or class grants outright. */
export function useCreatorFormDefaults({
  form, setForm, isEditing, editLoading, editSummaryFallback, classDetail, bgDetail, classes, races, bgs,
  featSummaries, loadStates, selectedClassFeatureProficiencyChoices,
}: Args) {
  // After a ruleset change, drop a class, species or background that ruleset doesn't have.
  React.useEffect(() => {
    if (isEditing) return;
    setForm((current) => dropUnavailableFoundations(current, {
      classes: loadStates.classes === "complete" ? classes : null,
      species: loadStates.species === "complete" ? races : null,
      backgrounds: loadStates.backgrounds === "complete" ? bgs : null,
    }));
  }, [isEditing, loadStates, classes, races, bgs, setForm]);

  // Characters saved before background picks were stored: recover them, or saving would remove them.
  React.useEffect(() => {
    if (!bgDetail || !editSummaryFallback?.backgroundChoicesUnsaved || bgDetail.id !== editSummaryFallback.original.bgId) return;
    setForm((current) => current.bgId !== bgDetail.id ? current
      : { ...current, ...recoverBackgroundChoices(bgDetail, editSummaryFallback.existingProficiencies) });
  }, [bgDetail, editSummaryFallback, setForm]);

  // Class languages now have one picker, under their feature. Move picks from the retired one.
  React.useEffect(() => {
    if (!classDetail || editLoading) return;
    const choices = selectedClassFeatureProficiencyChoices.flatMap((choice) =>
      choice.choice?.optionCategory === "language" && choice.choice.count.kind === "fixed"
        ? [{ key: `classfeature:${choice.choiceId ?? choice.id}`, count: choice.choice.count.value }] : []);
    setForm((current) => moveLegacyClassLanguages(current, choices));
  }, [classDetail, editLoading, form.chosenClassLanguages, selectedClassFeatureProficiencyChoices, setForm]);

  // Auto-select directly-granted background feats (e.g. Charlatan → Skilled)
  React.useEffect(() => {
    if (!bgDetail) return;
    const prof = bgDetail.proficiencies;
    if (!prof || prof.featChoice > 0 || prof.feats.length === 0) {
      return;
    }
    const fixedFeatId = prof.feats[0]?.id;
    if (!fixedFeatId) return;
    setForm((f) => (f.chosenBgOriginFeatId === fixedFeatId ? f : { ...f, chosenBgOriginFeatId: fixedFeatId }));
  }, [bgDetail, setForm]);

  // Auto-select the first feat for backgrounds that explicitly grant a feat choice.
  React.useEffect(() => {
    if (!bgDetail) return;
    const prof = bgDetail.proficiencies;
    if (!prof || prof.featChoice <= 0 || prof.feats.length === 0) return;
    const grantedName = prof.feats[0]?.name;
    if (!grantedName) return;
    const match = featSummaries.find((f) =>
      f.name.toLowerCase().startsWith(grantedName.toLowerCase())
    );
    if (match) {
      setForm((f) => f.chosenBgOriginFeatId === match.id ? f : { ...f, chosenBgOriginFeatId: match.id });
    }
  }, [bgDetail, featSummaries, setForm]);

  // Auto-select the first equipment option when bgDetail loads
  React.useEffect(() => {
    if (!bgDetail?.equipment) return;
    const options = parseStartingEquipmentOptions(bgDetail.equipmentOptions);
    if (options.length > 0) {
      setForm(f => f.chosenBgEquipmentOption ? f : { ...f, chosenBgEquipmentOption: options[0].id });
    }
  }, [bgDetail, setForm]);

  // Auto-select the first equipment option when classDetail loads
  React.useEffect(() => {
    if (!classDetail) return;
    const options = parseStartingEquipmentOptions(classDetail.equipmentOptions);
    if (options.length > 0) {
      setForm(f => f.chosenClassEquipmentOption ? f : { ...f, chosenClassEquipmentOption: options[0].id });
    }
  }, [classDetail, setForm]);
}
