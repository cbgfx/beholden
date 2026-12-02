// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { renderSkillsFromContext } from "./CharacterCreatorSkillsStep";
import { getStep5ChoiceState } from "../utils/CharacterCreatorStep5Utils";
import { initForm, type FormState } from "../utils/CharacterCreatorFormUtils";
import type { CharacterCreatorStepRenderContext } from "./CharacterCreatorStepContext";
vi.mock("@beholden/shared/i18n/useUiTranslation", () => ({ UiText: ({ text }: { text: string }) => <>{text}</>, useUiTranslation: () => (text: string) => text }));
vi.mock("../shared/CharacterCreatorParts", () => ({ NavButtons: ({ nextDisabled }: { nextDisabled: boolean }) => <button disabled={nextDisabled}>Next</button> }));

it.each([
  { type: "ability_score", options: ["Strength", "Dexterity"], selected: "Strength" },
  { type: "damage_type", options: ["Acid", "Fire"], selected: "Fire" },
  { type: "proficiency", anyOf: ["tool"], options: ["Drum", "Lute"], selected: "Drum" },
  { type: "proficiency", anyOf: ["language"], options: ["Giant", "Elvish"], selected: "Giant" },
])("renders and completes a level-up feat's $type choice by clicking its control", async (choice) => {
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  let form!: FormState;
  function Harness() {
    const [value, setForm] = React.useState(() => initForm(null, new URLSearchParams())); form = value;
    const state = getStep5ChoiceState({ form, bgDetail: null, bgOriginFeatDetail: null, bgSkillFixed: [], bgToolFixed: [], classToolProficiency: null, classFeatChoices: [], classFeatDetails: {}, raceFeatDetail: null, levelUpFeatDetails: [{ level: 19, featId: "boon", feat: { id: "boon", name: "Boon", parsed: { grants: { skills: [], tools: [], languages: [], armor: [], weapons: [], savingThrows: [], spells: [], cantrips: [], abilityIncreases: {} }, choices: [{ id: "choice", count: 1, ...choice } as never] } } }], classLanguages: null, coreLanguageChoice: null, classExpertiseChoices: [], weaponMasteryChoice: null, weaponOptions: [] });
    const ctx = { form, setForm, step: 7, skillOverlaps: [], step5SkillList: [], step5NumSkills: 0, step5ClassToolProficiency: null, step5BgLangChoice: { fixed: [], choose: 0, from: null }, step5CoreLanguageChoice: null, step5ClassLanguages: null, step5ClassFeatChoices: [], step5ClassExpertiseChoices: [], selectedClassFeatureProficiencyChoices: [], step5ChoiceState: state, step5WeaponMasteryChoice: null, step5WeaponOptions: [], getClassFeatChoiceLabel: (text: string) => text, getClassFeatOptionLabel: (text: string) => text, sideSummary: null };
    return renderSkillsFromContext(ctx as unknown as CharacterCreatorStepRenderContext).main;
  }
  try {
    await act(async () => root.render(<Harness />));
    expect([...host.querySelectorAll("button")].find((button) => button.textContent === "Next")!.disabled).toBe(true);
    await act(async () => [...host.querySelectorAll("button")].find((button) => button.textContent === choice.selected)!.click());
    expect(form.chosenFeatOptions["levelupfeat:19:boon:choice"]).toEqual([choice.selected]);
    expect([...host.querySelectorAll("button")].find((button) => button.textContent === "Next")!.disabled).toBe(false);
  } finally { await act(async () => root.unmount()); host.remove(); }
});
