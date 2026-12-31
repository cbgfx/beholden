// Goliaths and Dragonborn pick an ancestry and nothing else. The page only drew its choices when the
// species had another kind of pick as well, so the creator asked for an ancestry it never showed.
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { renderSpeciesFromContext } from "./CharacterCreatorSpeciesStep";
import { initForm } from "../utils/CharacterCreatorFormUtils";
import { speciesProblems } from "../utils/creatorStepProblems";
import type { CharacterCreatorStepRenderContext } from "./CharacterCreatorStepContext";

vi.mock("@beholden/shared/i18n/useUiTranslation", () => ({ UiText: ({ text }: { text: string }) => <>{text}</>, useUiTranslation: () => (text: string) => text }));
vi.mock("../shared/CharacterCreatorParts", async (original) => ({ ...await original<object>(), NavButtons: () => null }));

it("shows the ancestry of a species that has nothing else to choose", () => {
  const raceDetail = {
    id: "r_goliath", name: "Goliath", speed: 35, size: "M",
    traits: [{ name: "Giant Ancestry", text: "", modifier: [], effects: [{ type: "choice_bundle", options: [
      { optionId: "cloud", label: "Cloud's Jaunt", effects: [] },
      { optionId: "fire", label: "Fire's Burn", effects: [] },
    ] }] }],
  };
  const form = { ...initForm(null, new URLSearchParams()), raceId: "r_goliath" };
  const ctx = { form, setForm: () => {}, races: [], raceSearch: "", setRaceSearch: () => {}, raceFeatSearch: "", setRaceFeatSearch: () => {},
    raceDetail, raceFeatDetail: null, bgDetail: null, classDetail: null, featSummaries: [] } as unknown as CharacterCreatorStepRenderContext;

  expect(speciesProblems(form, raceDetail as never).map((problem) => problem.message)).toContain("Choose your species trait options.");
  const html = renderToStaticMarkup(renderSpeciesFromContext(ctx).main as React.ReactElement);
  expect(html).toContain("Fire&#x27;s Burn");
});
