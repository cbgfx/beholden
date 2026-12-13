// The catalog API reports a feat's category as a label ("Origin"), not the compendium's code ("O").
// Comparing against the code alone left both origin-feat pickers empty.
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { renderBackgroundFromContext } from "./CharacterCreatorBackgroundStep";
import { initForm } from "../utils/CharacterCreatorFormUtils";
import type { CharacterCreatorStepRenderContext } from "./CharacterCreatorStepContext";

vi.mock("@beholden/shared/i18n/useUiTranslation", () => ({ UiText: ({ text }: { text: string }) => <>{text}</>, useUiTranslation: () => (text: string) => text }));
vi.mock("../shared/CharacterCreatorParts", async (original) => ({ ...await original<object>(), NavButtons: () => null }));

function renderPicker(chosenBgOriginFeatId: string | null): string {
  const ctx = {
    form: { ...initForm(null, new URLSearchParams()), bgId: "bg_test", chosenBgOriginFeatId },
    setForm: () => {}, bgs: [], bgSearch: "", setBgSearch: () => {}, bgOriginFeatSearch: "", setBgOriginFeatSearch: () => {},
    bgDetail: { id: "bg_test", name: "Test", traits: [], proficiencies: {
      skills: { fixed: [], choose: 0, from: null }, tools: { fixed: [], choose: 0, from: null }, languages: { fixed: [], choose: 0, from: null },
      feats: [], featChoice: 1, abilityScores: [],
    } },
    raceDetail: null,
    featSummaries: [
      { id: "f_alert", name: "Alert", category: "Origin" },
      { id: "f_origin_alert", name: "Origin: Alert", category: "Origin", aliasOf: "f_alert" },
      { id: "f_actor", name: "Actor", category: "General" },
    ],
  };
  return renderToStaticMarkup(renderBackgroundFromContext(ctx as unknown as CharacterCreatorStepRenderContext).main as React.ReactElement);
}

it("offers each Origin feat once", () => {
  const html = renderPicker(null);
  expect(html).toContain("Alert");
  expect(html).not.toContain("Origin: Alert");
  expect(html).not.toContain("Actor");
});

it("still shows a duplicate record that the character already has", () => {
  expect(renderPicker("f_origin_alert")).toContain("Origin: Alert");
});
