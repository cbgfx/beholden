// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { initForm, type FormState } from "../utils/CharacterCreatorFormUtils";
import { useCharacterCreatorDerivedState } from "../useCharacterCreatorDerivedState";
import { renderLevelFromContext } from "./CharacterCreatorPanelLevelStep";
import type { CharacterCreatorStepRenderContext } from "./CharacterCreatorStepContext";
vi.mock("@beholden/shared/i18n/useUiTranslation", () => ({ UiText: ({ text }: { text: string }) => <>{text}</>, useUiTranslation: () => (text: string) => text, useUiMessages: () => (text: string) => text }));
vi.mock("../shared/CharacterCreatorParts", () => ({ NavButtons: () => null }));
vi.mock("@/services/api", () => ({ api: async () => [] }));

it("keeps a character-level-19 boon available at class level 16 after changing the choice", async () => {
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  let form!: FormState;
  function Harness() {
    const [value, setForm] = React.useState<FormState>(() => ({ ...initForm(null, new URLSearchParams()), ruleset: "5.5e", level: 16, chosenLevelUpFeats: [{ level: 16, classLevel: 16, classEntryId: "barbarian", characterLevel: 19, type: "feat", featId: "boon" }] })); form = value;
    const derived = useCharacterCreatorDerivedState({ classes: [], featSummaries: [{ id: "boon", name: "Boon of Combat Prowess" }, { id: "alert", name: "Alert" }], form, classDetail: null, raceDetail: null, bgDetail: null, resolvedRaceFeatDetail: null, resolvedBgOriginFeatDetail: null, classFeatDetails: {}, levelUpFeatDetails: [], classCantrips: [], classInvocations: [] });
    return renderLevelFromContext({ ...derived, form, setForm, classDetail: null, raceDetail: null, levelUpFeatLevels: [16], minimumClassLevel: 1, setLevel: () => {}, setField: () => {}, sideSummary: null } as unknown as CharacterCreatorStepRenderContext).main;
  }
  const click = async (text: string) => act(async () => [...host.querySelectorAll("button")].find((button) => button.textContent === text)!.click());
  const select = async (id: string) => {
    const element = host.querySelector("select")!;
    expect(element.querySelector(`option[value="${id}"]`)).toBeTruthy();
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(element, id); element.dispatchEvent(new Event("change", { bubbles: true })); });
  };
  try {
    await act(async () => root.render(<Harness />));
    expect(host.querySelector("select")!.value).toBe("boon");
    await click("Ability Score Improvement"); await click("Level-Up Feat");
    expect(form.chosenLevelUpFeats[0].characterLevel).toBe(19);
    await select("alert"); await select("boon");
    expect(form.chosenLevelUpFeats[0]).toMatchObject({ featId: "boon", characterLevel: 19, classLevel: 16, classEntryId: "barbarian" });
  } finally { await act(async () => root.unmount()); host.remove(); }
});
