// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import { classGrandToPlayerView } from "@/services/compendiumApi";
import type { LevelUpClassDetail } from "./LevelUpTypes";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { useLevelUpDerivedState } from "./useLevelUpDerivedState";
import { FeatSelectionSection } from "./LevelUpFeatSelectionSection";
import { GrantedFeatChoicesSection } from "./GrantedFeatChoicesSection";
vi.mock("@beholden/shared/i18n/useUiTranslation", () => ({ useUiTranslation: () => (text: string) => text, useUiMessages: () => (text: string) => text }));
vi.mock("@/services/api", () => ({ api: async () => [] }));

it("offers and records Elemental Adept's damage type on the actual level-up choice screen", async () => {
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  let selected: Record<string, string[]> = {};
  function Harness() {
    const [options, setOptions] = React.useState<Record<string, string[]>>({}); selected = options;
    const feat = { id: "elemental", name: "Elemental Adept", parsed: { grants: { skills: [], tools: [], languages: [], armor: [], weapons: [], savingThrows: [], spells: [], cantrips: [], abilityIncreases: {} }, choices: [{ id: "damage", type: "damage_type" as const, count: 1, options: ["Acid", "Fire"] }] } };
    const derived = useLevelUpDerivedState({ char: null, classDetail: null, ownedClassDetails: {}, mergedAutolevels: [], nextLevel: 4, nextClassLevel: 4, primaryClassEntry: null, subclass: "", chosenCantrips: [], chosenInvocations: [], chosenFeatOptions: options, chosenFeatureChoices: {}, chosenFeatDetail: feat, featSummaries: [], classCantrips: [], classInvocations: [] });
    return <FeatSelectionSection accentColor="#fff" featSearch="" onFeatSearchChange={() => {}} chosenFeatId="elemental" filteredFeatSummaries={[]} onChooseFeat={() => {}} chosenFeatDetail={feat} featPrereqsMet featRepeatableValid featChoiceEntries={derived.featChoiceEntries} featChoiceOptionsByKey={{}} featSpellChoiceOptions={{}} chosenFeatOptions={options} nextLevel={4} onToggleFeatOption={(key, option) => setOptions({ [key]: [option] })} />;
  }
  try {
    await act(async () => root.render(<Harness />));
    const fire = [...host.querySelectorAll("button")].find((button) => button.textContent === "Fire");
    expect(fire).toBeTruthy(); await act(async () => fire!.click());
    expect(selected).toEqual({ "levelupfeat:4:elemental:damage": ["Fire"] });
  } finally { await act(async () => root.unmount()); host.remove(); }
});

it("asks for a Fighting Style when adding Fighter 1 to a Barbarian", async () => {
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  let selected: Record<string, string[]> = {};
  function Harness() {
    const [options, setOptions] = React.useState<Record<string, string[]>>({}); selected = options;
    const source = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), "../shared/src/srd/default_compendium_5.5e.json"), "utf8"));
    const fighter = classGrandToPlayerView(source.classes.find((entry: { name: string }) => entry.name === "Fighter")) as unknown as LevelUpClassDetail;
    const levels = fighter.autolevels;
    const derived = useLevelUpDerivedState({ char: { level: 5, className: "Barbarian", characterData: { classes: [{ id: "barbarian", classId: "barbarian", level: 5 }] } } as never, classDetail: fighter, ownedClassDetails: {}, mergedAutolevels: levels, nextLevel: 6, nextClassLevel: 1, primaryClassEntry: { id: "new-fighter", classId: "fighter" }, subclass: "", chosenCantrips: [], chosenInvocations: [], chosenFeatOptions: options, chosenFeatureChoices: {}, chosenFeatDetail: null, featSummaries: [{ id: "defense", name: "Defense", category: "F" }, { id: "alert", name: "Alert", category: "O" }], classCantrips: [], classInvocations: [] });
    return <GrantedFeatChoicesSection choices={derived.invocationFeatChoices} selectedOptions={options} setSelectedOptions={setOptions} accentColor="#fff" />;
  }
  try {
    await act(async () => root.render(<Harness />));
    expect(host.textContent).toContain("Fighting Style");
    expect([...host.querySelectorAll("button")].some((button) => button.textContent === "Alert")).toBe(false);
    const defense = [...host.querySelectorAll("button")].find((button) => button.textContent === "Defense");
    expect(defense).toBeTruthy(); await act(async () => defense!.click());
    expect(Object.values(selected)).toEqual([["defense"]]);
  } finally { await act(async () => root.unmount()); host.remove(); }
});
it.each([7,14])('offers Cleric Blessed Strikes at seven and does not ask again at fourteen (next %i)',async(nextLevel)=>{
 const fixture=JSON.parse(fs.readFileSync(path.resolve('../shared/src/testing/fixtures/subclassOptionProgression.json'),'utf8'));
 const cleric=classGrandToPlayerView(fixture.c_cleric) as unknown as LevelUpClassDetail;
 const host=document.createElement('div'),root=createRoot(host);let groups:Array<{key:string}>=[];
 function Harness(){const derived=useLevelUpDerivedState({char:{level:nextLevel-1,className:'Cleric',ruleset:'5.5e',characterData:{classes:[{id:'cleric',classId:cleric.id,level:nextLevel-1}],chosenFeatureChoices:nextLevel===14?{'classchoice:c_cleric:cc_blessed_strikes':['cco_divine_strike']}: {}}} as never,classDetail:cleric,ownedClassDetails: {}, mergedAutolevels:cleric.autolevels,nextLevel,nextClassLevel:nextLevel,primaryClassEntry:{id:'cleric',classId:cleric.id},subclass:'',chosenCantrips:[],chosenInvocations:[],chosenFeatOptions:{},chosenFeatureChoices:{},chosenFeatDetail:null,featSummaries:[],classCantrips:[],classInvocations:[]});groups=derived.classChoiceGroups;return null;}
 try{await act(async()=>root.render(<Harness/>));expect(groups.some(group=>group.key==='classchoice:c_cleric:cc_blessed_strikes')).toBe(nextLevel===7);}finally{await act(async()=>root.unmount());}
});

it("offers a new skill for Skill Expert and excludes the Fighter's existing Athletics", async () => {
  const host = document.createElement("div"), root = createRoot(host); let selected: Record<string,string[]> = {};
  function Harness() {
    const [options, setOptions] = React.useState<Record<string,string[]>>({}); selected = options;
    const feat = { id: "expert", name: "Skill Expert", parsed: { grants: { skills: [], tools: [], languages: [], armor: [], weapons: [], savingThrows: [], spells: [], cantrips: [], abilityIncreases: {} }, choices: [{ id: "skill", type: "proficiency" as const, count: 1, options: ["Athletics", "History"] }] } };
    const char = { characterData: { proficiencies: { skills: [{ name: "Athletics", source: "Fighter" }] } } } as never;
    const derived = useLevelUpDerivedState({ char, classDetail: null, ownedClassDetails: {}, mergedAutolevels: [], nextLevel: 4, nextClassLevel: 4, primaryClassEntry: null, subclass: "", chosenCantrips: [], chosenInvocations: [], chosenFeatOptions: options, chosenFeatureChoices: {}, chosenFeatDetail: feat, featSummaries: [], classCantrips: [], classInvocations: [] });
    return <FeatSelectionSection accentColor="#fff" featSearch="" onFeatSearchChange={() => {}} chosenFeatId="expert" filteredFeatSummaries={[]} onChooseFeat={() => {}} chosenFeatDetail={feat} featPrereqsMet featRepeatableValid featChoiceEntries={derived.featChoiceEntries} featChoiceOptionsByKey={{}} featSpellChoiceOptions={{}} chosenFeatOptions={options} nextLevel={4} onToggleFeatOption={(key, value) => setOptions({ [key]: [value] })} />;
  }
  try {
    await act(async () => root.render(<Harness />));
    expect([...host.querySelectorAll("button")].some((button) => button.textContent === "Athletics")).toBe(false);
    const history = [...host.querySelectorAll("button")].find((button) => button.textContent === "History"); expect(history).toBeTruthy();
    await act(async () => history!.click()); expect(selected).toEqual({ "levelupfeat:4:expert:skill": ["History"] });
  } finally { await act(async () => root.unmount()); }
});
