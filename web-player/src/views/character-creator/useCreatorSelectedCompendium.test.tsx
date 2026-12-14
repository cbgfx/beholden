// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { useCreatorSelectedCompendium } from "./useCreatorSelectedCompendium";
import type { FormState } from "./utils/CharacterCreatorFormUtils";
import fixture from "../../../../shared/src/testing/fixtures/classOptionGroups.json";

const mocks = vi.hoisted(() => ({ detail: vi.fn(), spells: vi.fn() }));
vi.mock("@/services/compendiumApi", () => ({ fetchGrandClassDetail: mocks.detail, fetchGrandSpeciesDetail: async () => ({}), fetchGrandBackgroundDetail: async () => ({}) }));
vi.mock("@/views/level-up/fetchLevelUpSpellOptions", () => ({ fetchLevelUpSpellOptions: mocks.spells }));
vi.mock("@/services/spellLookup", () => ({ fetchSpellsByName: async () => [], mergeSpellsById: (base: unknown) => base }));

it("keeps failed class options blocked, retries them, and preserves choices", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.detail.mockResolvedValue({ name: "Cleric", autolevels: [] });
  mocks.spells.mockRejectedValue(new Error("offline"));
  const root = createRoot(document.createElement("div"));
  let result!: ReturnType<typeof useCreatorSelectedCompendium>;
  let form!: FormState;
  function Harness() {
    const [value, setForm] = React.useState({ classId: "cleric", raceId: "human", bgId: "sage", ruleset: "5.5e", level: 8, subclass: "Light", chosenSpells: ["bless", "fireball"], chosenRaceLanguages: [] as string[], chosenFeatOptions: {} } as FormState);
    form = value;
    result = useCreatorSelectedCompendium({ form: value, setForm, isEditing: true });
    return null;
  }
  try {
    await act(async () => { root.render(<Harness />); });
    expect(result.classSpellOptionsLoaded).toBe(false);
    expect(result.loadRequirements.find((entry) => entry.id === "load:class-options")?.state).toBe("failed");
    expect(form.chosenSpells).toEqual(["bless", "fireball"]);
    mocks.spells.mockResolvedValue([]);
    await act(async () => { result.retryOptions(); });
    expect(result.classSpellOptionsLoaded).toBe(true);
    expect(result.loadRequirements.find((entry) => entry.id === "load:class-options")?.state).toBe("complete");
    expect(result.loadRequirements.every((entry) => entry.state === "complete")).toBe(true);
    expect(form.chosenSpells).toEqual(["bless", "fireball"]);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("waits for every multiclass detail and leaves an ownerless style for the player to resolve", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const details = fixture['5e'].filter((entry) => ['Fighter', 'Paladin'].includes(entry.name));
  const fighter = details.find((entry) => entry.name === 'Fighter')!, paladin = details.find((entry) => entry.name === 'Paladin')!;
  let finish!: (value: unknown) => void;
  mocks.detail.mockImplementation((id: string) => id === fighter.id ? Promise.resolve(fighter) : new Promise((done) => { finish = done; }));
  mocks.spells.mockResolvedValue([]);
  let result!: ReturnType<typeof useCreatorSelectedCompendium>, form!: FormState;
  function Harness() {
    const [value,setForm]=React.useState({classId:fighter.id,classEntryId:'fighter',classes:[{id:'fighter',classId:fighter.id,level:1},{id:'paladin',classId:paladin.id,level:2}],raceId:'human',bgId:'sage',ruleset:'5e',level:1,chosenOptionals:['Fighting Style: Dueling'],unresolvedClassOptionNames:['Fighting Style: Dueling'],chosenFeatureChoices:{},chosenRaceLanguages:[] as string[],chosenFeatOptions:{}} as FormState);
    form=value;result=useCreatorSelectedCompendium({form:value,setForm,isEditing:true});return null;
  }
  const root=createRoot(document.createElement('div'));
  try {
    await act(async()=>root.render(<Harness/>));
    expect(result.loadRequirements.find(entry=>entry.id==='load:class')?.state).toBe('loading');
    expect(form.chosenFeatureChoices).toEqual({});
    await act(async()=>finish(paladin));
    expect(result.loadRequirements.find(entry=>entry.id==='load:class')?.state).toBe('complete');
    expect(form.classOptionContexts).toHaveLength(2);
    expect(form.unresolvedClassOptionNames).toContain('Fighting Style: Dueling');
    expect(form.classOptionChoiceConflicts).toEqual({});
    expect(form.chosenOptionals).not.toContain('Fighting Style: Dueling');
    expect(form.chosenFeatureChoices).toEqual({});
  } finally {await act(async()=>root.unmount());vi.unstubAllGlobals();}
});
