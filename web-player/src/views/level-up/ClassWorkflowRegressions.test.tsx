// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { classGrandToPlayerView } from "@/services/compendiumApi";
import { useLevelUpInitialData } from "./useLevelUpInitialData";
import { useLevelUpDerivedState } from "./useLevelUpDerivedState";
import { GrantedFeatChoicesSection } from "./GrantedFeatChoicesSection";
import { buildLevelUpPayload } from "./buildLevelUpPayload";
import { buildClassLevelReduction } from "@beholden/shared/domain/progressionReduction";
import type { LevelUpCharacter } from "./LevelUpTypes";

const mocks = vi.hoisted(() => ({ character: vi.fn(), detail: vi.fn() }));
vi.mock("@/services/actorApi", () => ({ fetchMyCharacter: mocks.character }));
vi.mock("@/services/api", () => ({ api: async () => ({ rows: [], total: 0 }) }));
vi.mock("@/services/compendiumApi", async (original) => ({ ...await original<object>(), fetchGrandClassDetail: mocks.detail, fetchClassCatalog: async () => [], fetchFeatCatalog: async () => [{ id: "defense", name: "Defense", category: "F" }] }));
vi.mock("@beholden/shared/i18n/useUiTranslation", () => ({ useUiTranslation: () => (text: string) => text, useUiMessages: () => (text: string) => text }));

const source = JSON.parse(fs.readFileSync(path.resolve("../shared/src/srd/default_compendium_5.5e.json"), "utf8"));
const host = document.createElement("div");
let root = createRoot(host);
afterEach(async () => { await act(async () => root.unmount()); root = createRoot(host); vi.clearAllMocks(); });

it("adds Fighter through the real class selector, reaches Fighter 2, then removes both Fighter levels", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const barbarian = { id: "class_c_barbarian", classId: "c_barbarian", className: "Barbarian", level: 5 };
  let character = { id: "start", name: "Multiclass", ruleset: "5.5e", className: "Barbarian", level: 5, hpMax: 40, hpCurrent: 30, conScore: 10,
    characterData: { progressionSchemaVersion: 3, classes: [barbarian], extraFeatIds: ["sheet-alert"],
      hpProgressionHistory: [{ characterLevelBefore: 0, characterLevelAfter: 5, classEntryId: barbarian.id, classLevelAfter: 5, baseHpMaxBefore: 0, baseHpMaxAfter: 40, levelHpGain: 40, hpMethod: "manual", hitDieResult: null, constitutionBefore: 10, constitutionAfter: 10, constitutionHpAdjustment: 0 }] } } as unknown as LevelUpCharacter;
  mocks.character.mockImplementation(async () => character);
  mocks.detail.mockImplementation(async (id: string) => classGrandToPlayerView(source.classes.find((entry: { id: string }) => entry.id === id)));
  let result!: ReturnType<typeof useLevelUpInitialData>;
  let payload!: ReturnType<typeof buildLevelUpPayload>;
  function Harness({ id }: { id: string }) {
    const initial = useLevelUpInitialData(id); result = initial;
    const [options, setOptions] = React.useState<Record<string, string[]>>({});
    React.useEffect(() => setOptions(initial.char?.characterData?.chosenFeatOptions ?? {}), [initial.char]);
    const derived = useLevelUpDerivedState({ ...initial, chosenFeatOptions: options });
    return <><button onClick={() => initial.setTargetClassKey("new:c_fighter")}>Add Fighter</button>
      <GrantedFeatChoicesSection choices={derived.invocationFeatChoices} selectedOptions={options} setSelectedOptions={setOptions} accentColor="#fff" />
      <button onClick={() => { payload = buildLevelUpPayload({ char: initial.char!, nextLevel: initial.nextLevel, nextClassLevel: initial.nextClassLevel,
        targetClassEntryId: initial.primaryClassEntry!.id, targetClassId: initial.targetClassId!, isAddingClass: initial.isAddingClass,
        classDetail: initial.classDetail, ownedClassDetails: initial.ownedClassDetails, classDetailName: initial.classDetail!.name, hpGain: 6, featHpBonus: 0, subclass: "", chosenCantrips: [], chosenSpells: [], chosenInvocations: [], chosenExpertise: {}, chosenFeatOptions: options,
        chosenFeatureChoices: {}, expertiseChoices: [], featChoiceEntries: derived.featChoiceEntries, newFeatures: derived.newFeatures, selectedCantripEntries: [], selectedSpellEntries: [], selectedInvocationEntries: [],
        invocationFeatChoices: derived.invocationFeatChoices, allInvocationFeatChoices: derived.allInvocationFeatChoices,
        baseScores: { con: 10 }, asiMode: null, asiStats: {}, featAbilityBonuses: {}, chosenFeatDetail: null, featSourceLabel: "" }); }}>Save</button></>;
  }
  const click = async (text: string) => act(async () => [...host.querySelectorAll("button")].find((button) => button.textContent === text)!.click());
  await act(async () => root.render(<Harness id="start" />));
  await click("Add Fighter");
  expect(result.primaryClassEntry?.id).toBe("class_fighter");
  await click("Defense"); await click("Save");
  let data = payload.characterData as Record<string, any>;
  expect(Object.keys(data.chosenFeatOptions)).toContain("classfeatgrant:class_fighter:1:level_1_feature_3:0");
  character = { ...character, ...payload, id: "second" } as LevelUpCharacter;
  await act(async () => root.render(<Harness key="second" id="second" />));
  await act(async () => result.setTargetClassKey("class_fighter"));
  await click("Save");
  data = payload.characterData as Record<string, any>;
  expect(data.progressionSelectionOccurrences).toContainEqual(expect.objectContaining({ valueId: "defense", classEntryId: "class_fighter", classLevel: 1 }));
  let reduced = buildClassLevelReduction({ classEntryId: "class_fighter", classes: data.classes, characterData: data, level: 7, hpMax: payload.hpMax as number, hpCurrent: payload.hpCurrent as number, abilityScores: { con: 10 } });
  if ("error" in reduced) throw Error(reduced.error);
  expect(new Set(reduced.characterData.extraFeatIds as string[])).toEqual(new Set(["sheet-alert", "defense"]));
  reduced = buildClassLevelReduction({ ...reduced, classEntryId: "class_fighter", classes: reduced.characterData.classes as never });
  if ("error" in reduced) throw Error(reduced.error);
  expect(reduced.characterData.extraFeatIds).toEqual(["sheet-alert"]);
  expect(Object.keys(reduced.characterData.chosenFeatOptions as object).some((key) => key.startsWith("classfeatgrant:class_fighter:"))).toBe(false);
  expect(reduced.hpMax).toBe(40); expect(reduced.hpCurrent).toBe(30);
});

// Picks used to be checked against the previous class's lists for a moment. A new Druid then took
// over the Bard's spells, and a Warlock lost its invocations when it wasn't the first class.
it("never offers one class's lists as loaded while another class is picked", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const classes = ["barbarian", "fighter"].map((name) => ({ id: `class_${name}`, classId: `c_${name}`, className: name, level: 2 }));
  mocks.character.mockResolvedValue({ id: "hero", ruleset: "5.5e", level: 4, characterData: { classes } });
  mocks.detail.mockImplementation(async (id: string) => ({ ...classGrandToPlayerView(source.classes.find((entry: { id: string }) => entry.id === id)), id }));
  const seen: Array<[string | null, string | undefined, boolean]> = [];
  let choose!: (key: string) => void;
  function Harness() {
    const state = useLevelUpInitialData("hero");
    choose = state.setTargetClassKey;
    React.useEffect(() => { seen.push([state.targetClassId, state.classDetail?.id, state.classSpellOptionsLoaded]); });
    return null;
  }
  await act(async () => root.render(<Harness />));
  for (const key of ["class_fighter", "class_barbarian", "new:c_wizard"]) await act(async () => choose(key));
  for (const [picked, shown, loaded] of seen) {
    if (shown !== undefined) expect(shown).toBe(picked);
    if (loaded) expect(shown).toBe(picked);
  }
  expect(new Set(seen.filter((entry) => entry[2]).map((entry) => entry[0]))).toEqual(new Set(["c_barbarian", "c_fighter", "c_wizard"]));
});

it("lets a first Rogue level give Expertise to the skill that comes with it, and asks for no more skills than there are", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.character.mockResolvedValue({ id: "hero", ruleset: "5.5e", level: 2, characterData: {
    classes: [{ id: "class_bard", classId: "c_bard", className: "Bard", level: 2 }],
    proficiencies: { skills: [{ name: "Arcana", source: "Bard" }], expertise: [{ name: "Arcana", source: "Level 2: Expertise" }] } } });
  mocks.detail.mockImplementation(async (id: string) => classGrandToPlayerView(source.classes.find((entry: { id: string }) => entry.id === id)));
  let choose!: (key: string) => void;
  let derived!: ReturnType<typeof useLevelUpDerivedState>;
  const picked = ["Stealth"], noOptions = {};
  function Harness() {
    const state = useLevelUpInitialData("hero");
    choose = state.setTargetClassKey;
    derived = useLevelUpDerivedState({ ...state, chosenFeatOptions: noOptions, chosenMulticlassSkills: picked });
    return null;
  }
  await act(async () => root.render(<Harness />));
  await act(async () => choose("new:c_rogue"));
  expect(derived.expertiseSkills).toEqual(["Arcana", "Stealth"]);
  expect(derived.expertiseChoices.map((choice) => choice.count)).toEqual([1]);
});

it("Champion's additional style excludes a creator style while the original grant can keep its own choice", async () => {
  const fixtures = JSON.parse(fs.readFileSync(path.resolve("../shared/src/testing/fixtures/characterChoices.json"), "utf8"));
  const fighter = classGrandToPlayerView(fixtures["5.5e"].find((entry: any) => entry.name === "Fighter")) as any;
  let choices!: ReturnType<typeof useLevelUpDerivedState>["invocationFeatChoices"];
  function Harness() {
    const [options, setOptions] = React.useState<Record<string, string[]>>({});
    const derived = useLevelUpDerivedState({ char: { className: "Fighter", level: 6, characterData: {
      chosenClassFeatIds: { "Fighting Style": "unarmed" }, classes: [{ id: "fighter", classId: fighter.id, className: "Fighter", level: 6, subclass: "Champion" }] } } as unknown as LevelUpCharacter,
      classDetail: fighter, ownedClassDetails: {}, mergedAutolevels: fighter.autolevels, nextLevel: 7, nextClassLevel: 7, primaryClassEntry: { id: "fighter", classId: fighter.id, subclass: "Champion" },
      subclass: "Champion", chosenCantrips: [], chosenInvocations: [], chosenFeatOptions: options, chosenFeatureChoices: {}, chosenFeatDetail: null,
      featSummaries: [{ id: "unarmed", name: "Unarmed Fighting", category: "F" }, { id: "archery", name: "Archery", category: "F" }], classCantrips: [], classInvocations: [] });
    choices = derived.invocationFeatChoices;
    return <GrantedFeatChoicesSection choices={choices.filter((choice) => choice.classLevel === 7)} selectedOptions={options} setSelectedOptions={setOptions} accentColor="#fff" />;
  }
  await act(async () => root.render(<Harness />));
  expect(choices.find((choice) => choice.classLevel === 7)?.options.map((option) => option.id)).toEqual(["archery"]);
  expect(host.textContent).not.toContain("Unarmed Fighting");
  expect(host.textContent).toContain("Archery");
});
