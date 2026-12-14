// @vitest-environment jsdom
/** Core-rules languages don't depend on species, but languages a species offers do. */
import { act, useState } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { renderHook } from "@beholden/shared/tests/renderHook";
import { initForm, type FormState } from "./utils/CharacterCreatorFormUtils";
import { selectSpecies } from "./utils/creatorFoundationChanges";
import { useCreatorSelectedCompendium } from "./useCreatorSelectedCompendium";

const mocks = vi.hoisted(() => ({ species: vi.fn() }));
vi.mock("@/services/compendiumApi", () => ({
  fetchGrandClassDetail: async () => ({ name: "Rogue", autolevels: [] }),
  fetchGrandSpeciesDetail: mocks.species,
  fetchGrandBackgroundDetail: async () => ({}),
}));
vi.mock("@/views/level-up/fetchLevelUpSpellOptions", () => ({ fetchLevelUpSpellOptions: async () => [] }));
vi.mock("@/services/spellLookup", () => ({ fetchSpellsByName: async () => [], mergeSpellsById: (base: unknown) => base }));

// Orcs and dwarves use the core-rules languages; warforged offer their own; the 5e half-orc only has fixed ones.
beforeEach(() => {
  mocks.species.mockReset().mockImplementation(async (id: string) => ({
    id, name: id, parsedChoices: id === "warforged" ? { languageChoice: { count: 1, from: null } }
      : id === "half-orc-5e" ? {} : { coreLanguageChoice: { fixed: ["Common"], count: 2, from: ["Dwarvish", "Elvish"] } },
  }));
});

async function setup(raceId: string, languages: string[], isEditing = false) {
  const hook = await renderHook(() => {
    const [form, setForm] = useState<FormState>({
      ...initForm(null, new URLSearchParams()), ruleset: "5.5e", raceId, chosenRaceLanguages: languages,
    });
    useCreatorSelectedCompendium({ form, setForm, isEditing });
    return { form, change: (id: string) => setForm((current) => selectSpecies(current, id)) };
  });
  return { languages: () => hook.result.form.chosenRaceLanguages, change: (id: string) => act(async () => hook.result.change(id)) };
}

it("keeps core languages between species that both use them", async () => {
  const creator = await setup("orc", ["Dwarvish", "Elvish"]);
  await creator.change("dwarf");
  expect(creator.languages()).toEqual(["Dwarvish", "Elvish"]);
});

it("clears them when either species offers its own", async () => {
  const toOwn = await setup("orc", ["Dwarvish", "Elvish"]);
  await toOwn.change("warforged");
  expect(toOwn.languages()).toEqual([]);
  // Editing starts from the saved character, so its own languages load first and are kept.
  const fromOwn = await setup("warforged", ["Giant"], true);
  expect(fromOwn.languages()).toEqual(["Giant"]);
  await fromOwn.change("orc");
  expect(fromOwn.languages()).toEqual([]);
});

it("clears core languages chosen before picking a species that offers its own", async () => {
  const creator = await setup("", ["Dwarvish", "Elvish"]);
  await creator.change("warforged");
  expect(creator.languages()).toEqual([]);
});

it("clears extra languages when the species only has fixed ones", async () => {
  const changed = await setup("orc", ["Dwarvish", "Elvish"]);
  await changed.change("half-orc-5e");
  expect(changed.languages()).toEqual([]);
  // Saved characters may still hold picks from when the species wrongly offered them.
  const saved = await setup("half-orc-5e", ["Dwarvish", "Elvish"], true);
  expect(saved.languages()).toEqual([]);
});

it("judges a quick change by the species the languages were chosen for", async () => {
  const creator = await setup("orc", ["Dwarvish", "Elvish"]);
  let finish!: (detail: unknown) => void;
  mocks.species.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  await creator.change("warforged");
  await creator.change("dwarf");
  await act(async () => finish({ parsedChoices: { languageChoice: { count: 1, from: null } } }));
  expect(creator.languages()).toEqual(["Dwarvish", "Elvish"]);
});
