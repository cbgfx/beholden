// @vitest-environment jsdom
import { buildCreatorSubmissionBody } from "../character-creator/creatorSubmission";
import { initForm } from "../character-creator/utils/CharacterCreatorFormUtils";
import type { ClassDetail } from "../character-creator/utils/CharacterCreatorTypes";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { LevelUpView } from "./LevelUpView";
import { LevelDownClassSection } from "./LevelDownClassSection";
import type { LevelUpClassDetail } from "./LevelUpTypes";
import fs from "node:fs";
import path from "node:path";
import { classGrandToPlayerView } from "@/services/compendiumApi";
import { buildInitialHpProgressionHistory } from "@beholden/shared/domain/progressionHp";
import { buildClassLevelReduction } from "@beholden/shared/domain/progressionReduction";
import { withCharacterBuild } from "@beholden/shared/domain/characterBuildView";
import { projectCharacterBuild } from "@beholden/shared/domain/characterBuild";
const mocks = vi.hoisted(() => ({ character: vi.fn(), detail: vi.fn(), api: vi.fn(), feats: vi.fn() }));
vi.mock("@/services/actorApi", () => ({ fetchMyCharacter: mocks.character }));
vi.mock("@/services/api", async (actual) => ({ ...await actual<object>(), api: mocks.api }));
vi.mock("@/services/compendiumApi", async (actual) => ({ ...await actual<object>(), fetchGrandClassDetail: mocks.detail, fetchClassCatalog: async () => [], fetchFeatCatalog: async () => mocks.feats() ?? [] }));
vi.mock("@beholden/shared/i18n/useUiTranslation", () => ({ useUiTranslation: () => (text: string) => text, useUiMessages: () => (text: string) => text }));

it("keeps level reduction disabled until class details and invocation prerequisites load", async () => {
  const entry = { id: "scholar", classId: "c_scholar", className: "Scholar", level: 2 };
  const detail = classGrandToPlayerView({
    id: entry.classId, name: entry.className, hitDie: 8,
    levels: [{ level: 1, features: [{ id: "talents", name: "Studies", talent: { kind: "invocation", known: { 1: 1 } } }] }],
  });
  const char = {
    id: "hero", name: "Hero", className: entry.className, ruleset: "5.5e" as const, level: 2, hpMax: 13, hpCurrent: 13,
    strScore: 10, dexScore: 10, conScore: 10, intScore: 10, wisScore: 10, chaScore: 10,
    characterData: {
      classes: [entry],
      hpProgressionHistory: buildInitialHpProgressionHistory({ level: 2, hitDie: 8, constitution: 10, hpMax: 13, classEntryId: entry.id, hpMethod: "average" }),
    },
  };
  let finishInvocations!: (rows: []) => void;
  mocks.api.mockReset();
  mocks.api.mockReturnValue(new Promise<[]>((resolve) => { finishInvocations = resolve; }));
  const host = document.createElement("div");
  const root = createRoot(host);
  const callbacks = { onDone: vi.fn(), onError: vi.fn(), onCancel: vi.fn() };
  const confirm = () => [...host.querySelectorAll("button")].find((button) => button.textContent === "Reduce level");
  try {
    await act(async () => root.render(<LevelDownClassSection char={char} classDetails={{}} {...callbacks} />));
    expect(confirm()?.disabled).toBe(true);
    expect(mocks.api).not.toHaveBeenCalled();
    await act(async () => root.render(<LevelDownClassSection char={char} classDetails={{ [entry.id]: detail as LevelUpClassDetail }} {...callbacks} />));
    expect(confirm()?.disabled).toBe(true);
    expect(mocks.api).toHaveBeenCalledWith(expect.stringContaining("kind=invocation"));
    await act(async () => finishInvocations([]));
    expect(confirm()?.disabled).toBe(false);
  } finally {
    await act(async () => root.unmount());
  }
});

it("chooses Tough through Lessons on the full page and sends its HP gain in the real wire payload",async()=>{
  const detail=classGrandToPlayerView({id:"warlock",name:"Warlock",hitDie:8,levels:[{level:1,features:[{id:"invocations",name:"Eldritch Invocations",talent:{kind:"invocation",known:{1:1,2:3,5:5}}}]}]});
  const tough={id:"tough",name:"Tough",parsed:{choices:[],grants:{skills:[],tools:[],languages:[],armor:[],weapons:[],savingThrows:[],spells:[],cantrips:[],abilityIncreases:{},effects:[{type:"hit_points",mode:"max_bonus",amount:{kind:"character_level",multiplier:2}}]}}};
  const invocations=["Armor","Mind","Sight","Lessons","Mask"].map(name=>({id:name.toLowerCase(),name,level:0,text:"",...(name==="Lessons"?{effects:[{type:"feat_choice",mode:"learn",choiceId:"lesson-feat",category:"origin",count:{kind:"fixed",value:1}}]}:{})}));
  const data=withCharacterBuild({classes:[{id:"warlock",classId:"warlock",className:"Warlock",level:4}],classSpellSelections:{warlock:{chosenInvocations:["armor","mind","sight"]}},
    hpProgressionHistory:buildInitialHpProgressionHistory({level:4,hitDie:8,constitution:10,hpMax:23,classEntryId:"warlock",hpMethod:"average"})},{classes:[{owner:"warlock",detail,level:4}],talents:invocations});
  mocks.api.mockReset();mocks.feats.mockResolvedValue([{id:"tough",name:"Tough",category:"O"}]);mocks.detail.mockResolvedValue(detail);
  mocks.api.mockImplementation(async(url:string,init?:RequestInit)=>init?.method==="PUT"?{}:url.includes("/class-talents/search")?invocations:url.includes("/feats/lookup")?{rows:[{id:"tough",feat:tough}]}:{rows:[],total:0});
  mocks.character.mockResolvedValue({id:"hero",name:"Warlock",className:"Warlock",ruleset:"5.5e",level:4,hpMax:23,hpCurrent:19,updatedAt:42,
    strScore:10,dexScore:10,conScore:10,intScore:10,wisScore:10,chaScore:10,characterData:data});
  const host=document.createElement("div"),root=createRoot(host);
  const click=async(text:string)=>act(async()=>{const button=[...host.querySelectorAll<HTMLButtonElement>("button")].find(entry=>entry.textContent?.trim()===text||entry.firstElementChild?.textContent?.trim()===text||entry.textContent?.includes(text));expect(button,text).toBeTruthy();expect(button!.disabled,text).toBe(false);button!.click();});
  try {
    await act(async()=>root.render(<MemoryRouter initialEntries={["/characters/hero/levelup"]}><Routes><Route path="/characters/:id/levelup" element={<LevelUpView/>}/><Route path="/characters/:id" element={<p>Saved</p>}/></Routes></MemoryRouter>));
    await click("2. Choices");await click("Take average");await click("Lessons");await click("Mask");await click("Tough");await click("Review changes");
    expect(host.textContent).toContain("23 → 38");
    await click("⬆ Level Up");
    const call=mocks.api.mock.calls.find(([,init])=>init?.method==="PUT");expect(call).toBeTruthy();
    const wire=JSON.parse(call![1].body);expect(wire).toMatchObject({hpMax:28,hpCurrent:34,expectedCharacterRevision:42});
    const saved=projectCharacterBuild(wire.characterData);
    expect(saved.progressionHpEffects).toEqual([expect.objectContaining({featId:"tough",flat:0,multiplier:2})]);
    expect(host.textContent).toBe("Saved");
  } finally {await act(async()=>root.unmount());mocks.feats.mockReset();}
});

it("renders the full Level Up route before the character arrives and after it loads", async () => {
  let resolve!: (character: unknown) => void;
  mocks.api.mockResolvedValue({ rows: [], total: 0 });
  mocks.detail.mockResolvedValue({ id: "barbarian", name: "Barbarian", hd: 12, autolevels: [{ level: 2, features: [] }] });
  mocks.character.mockReturnValue(new Promise((done) => { resolve = done; }));
  const host = document.createElement("div"); const root = createRoot(host);
  try {
    await act(async () => root.render(<MemoryRouter initialEntries={["/characters/hero/levelup"]}><Routes><Route path="/characters/:id/levelup" element={<LevelUpView />} /></Routes></MemoryRouter>));
    expect(host.textContent).toContain("Loading");
    await act(async () => resolve({ id: "hero", name: "Hero", ruleset: "5.5e", className: "Barbarian", level: 1, hpMax: 12, hpCurrent: 12,
      strScore: 16, dexScore: 14, conScore: 10, intScore: 10, wisScore: 10, chaScore: 10,
      characterData: withCharacterBuild({ classes: [{ id: "barbarian", classId: "barbarian", className: "Barbarian", level: 1 }] }, { classes: [] }) }));
    expect(host.textContent).toContain("Barbarian");
    expect(host.textContent).toContain("Class");
    expect(host.textContent).not.toContain("Loading");
  } finally { await act(async () => root.unmount()); }
});

it("requires rebuilding an old-format character before changing levels", async () => {
  mocks.api.mockResolvedValue({ rows: [], total: 0 });
  mocks.detail.mockResolvedValue({id:'fighter',name:'Fighter',hd:10,autolevels:[]});
  mocks.character.mockResolvedValue({id:'hero',name:'Hero',ruleset:'5e',className:'Fighter',level:3,hpMax:25,hpCurrent:25,strScore:16,dexScore:14,conScore:10,intScore:10,wisScore:10,chaScore:14,
    characterData:{classes:[{id:'fighter',classId:'fighter',className:'Fighter',level:1},{id:'paladin',classId:'paladin',className:'Paladin',level:2}],chosenOptionals:['Fighting Style: Dueling'],unresolvedClassOptionNames:['Fighting Style: Dueling']}});
  const host=document.createElement('div'),root=createRoot(host);
  try {
    await act(async()=>root.render(<MemoryRouter initialEntries={['/characters/hero/levelup']}><Routes><Route path='/characters/:id/levelup' element={<LevelUpView/>}/><Route path='/characters/:id/edit' element={<p>Editor opened</p>}/></Routes></MemoryRouter>));
    expect(host.querySelector('[role=alert]')?.textContent).toContain('old save format');
    expect(host.textContent).not.toContain('Reduce level');
    expect(mocks.api.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(false);
  }finally{await act(async()=>root.unmount());}
});

it("advances Ranger 5 through the full page, saves in the editor, then reverses selections and language", async () => {
  mocks.api.mockReset(); mocks.api.mockResolvedValue({ rows: [], total: 0 });
  const fixtures = JSON.parse(fs.readFileSync(path.resolve("../shared/src/testing/fixtures/characterChoices.json"), "utf8"));
  const ranger = classGrandToPlayerView(fixtures["5e"].find((entry: any) => entry.name === "Ranger"));
  mocks.detail.mockResolvedValue(ranger);
  mocks.character.mockResolvedValue({ id: "hero", name: "Ranger", ruleset: "5e", className: "Ranger", level: 5, updatedAt: 10, hpMax: 34, hpCurrent: 24,
    strScore: 16, dexScore: 14, conScore: 10, intScore: 10, wisScore: 14, chaScore: 10,
    characterData: withCharacterBuild({ classes: [{ id: "ranger", classId: ranger.id, className: "Ranger", level: 5, subclass: "Hunter" }],
      chosenOptionals: ["Favored Enemy", "Natural Explorer"], chosenFeatureChoices: { "classchoice:c_ranger:cc_ranger_favored_enemy": ["cco_ranger_favored_enemy_original"], "classchoice:c_ranger:cc_ranger_natural_explorer": ["cco_ranger_natural_explorer_original"], "classfeature:fc_ranger_favored_enemy_1": ["Undead"], "classfeature:fc_ranger_favored_terrain_1": ["Forest"] },
      proficiencies: { languages: [{ name: "Common", source: "Core Rules" }] },
      hpProgressionHistory: buildInitialHpProgressionHistory({ level: 5, hitDie: 10, constitution: 10, hpMax: 34, hpMethod: "average", classEntryId: "ranger" }) }, { classes: [{ owner: "ranger", detail: ranger, level: 5 }] }) });
  const host = document.createElement("div"), root = createRoot(host);
  const click = async (text: string) => act(async () => {
    const button = [...host.querySelectorAll<HTMLButtonElement>("button")].find((entry) => entry.textContent?.includes(text));
    expect(button, text).toBeTruthy(); expect(button!.disabled, text).toBe(false); button!.click();
  });
  try {
    await act(async () => root.render(<MemoryRouter initialEntries={["/characters/hero/levelup"]}><Routes><Route path="/characters/:id/levelup" element={<LevelUpView />} /><Route path="/characters/:id" element={<p>Saved</p>} /></Routes></MemoryRouter>));
    await click("2. Choices"); await click("Take average");
    expect([...host.querySelectorAll("button")].some((entry) => entry.textContent === "Undead")).toBe(false);
    expect([...host.querySelectorAll("button")].some((entry) => entry.textContent === "Forest")).toBe(false);
    await click("Fey"); await click("Coast"); await click("Elvish"); await click("Review changes"); await click("⬆ Level Up");
    const call = mocks.api.mock.calls.find(([, init]) => init?.method === "PUT"); expect(call).toBeTruthy();
    const payload = JSON.parse(call![1].body);
    payload.characterData = projectCharacterBuild(payload.characterData);
    expect(payload.characterData.chosenFeatureChoices["classfeature:fc_ranger_favored_enemy_6"]).toEqual(["Fey"]);
    const data = payload.characterData;
    const edit = await buildCreatorSubmissionBody({ form: { ...initForm(null, new URLSearchParams()), ruleset: "5e", classId: ranger.id, classEntryId: "ranger", level: 6, subclass: "Hunter", hpMax: String(payload.hpMax), chosenFeatureChoices: data.chosenFeatureChoices, chosenOptionals: data.chosenOptionals },
      classDetail: ranger as unknown as ClassDetail, selectedClassSummary: null,
      raceDetail: { id: "sp_human", name: "Human", size: "Medium", speed: 30, traits: [], parsedChoices: { hasChosenSize: false, skillChoice: null, toolChoice: null, languageChoice: null, hasFeatChoice: false, spellcastingAbilityChoice: null, abilityScoreChoice: null, coreLanguageChoice: { fixed: ["Common"], count: 2, from: ["Elvish", "Dwarvish"] } } },
      bgDetail: null, featDetailCache: {}, resolvedRaceFeatDetail: null, resolvedBgOriginFeatDetail: null, classFeatDetails: {}, levelUpFeatDetails: [], featSpellChoiceOptions: {}, growthOptionEntriesByKey: {}, classCantrips: [], classSpells: [], classInvocations: [], isEditing: true,
      existingExtraFeatIds: [], existingInvocationFeatIds: [], existingClasses: data.classes, existingProficiencies: data.proficiencies, existingHpCurrent: payload.hpCurrent, existingHpMax: payload.hpMax, existingHpProgressionHistory: data.hpProgressionHistory, classifyFeatSelection: () => null, api: mocks.api });
    const edited = { ...data, ...edit.body.characterData };
    expect(edited.proficiencies.languages.find((entry: any) => entry.name === "Elvish")).toMatchObject({ classEntryId: "ranger", level: 6 });
    const reduced = buildClassLevelReduction({ classEntryId: "ranger", classes: edited.classes, characterData: edited, level: 6, hpMax: payload.hpMax, hpCurrent: payload.hpCurrent });
    if ("error" in reduced) throw Error(reduced.error);
    expect((reduced.characterData.proficiencies as any).languages.map((entry:any)=>({name:entry.name,source:entry.source}))).toEqual([{ name: "Common", source: "Core Rules" }]);
    expect(reduced.characterData.chosenFeatureChoices).toEqual({ "classfeature:fc_ranger_favored_enemy_1": ["Undead"], "classfeature:fc_ranger_favored_terrain_1": ["Forest"], "classchoice:c_ranger:cc_ranger_favored_enemy": ["cco_ranger_favored_enemy_original"], "classchoice:c_ranger:cc_ranger_natural_explorer": ["cco_ranger_natural_explorer_original"] });
  } finally { await act(async () => root.unmount()); }
});
it("keeps the current Fighting Style when choosing and changing the level-up feat on the full page", async () => {
  const fixture=JSON.parse(fs.readFileSync(path.resolve('../shared/src/testing/fixtures/subclassOptionProgression.json'),'utf8'));
  const fighter=classGrandToPlayerView(fixture.c_fighter);
  const rawStyle=fixture.c_fighter.levels.find((row:any)=>row.level===1).features.find((feature:any)=>feature.choices?.some((choice:any)=>choice.kind==='feat'));
  const styleKey=`classfeatgrant:fighter:1:${rawStyle.id}:0`;
  mocks.detail.mockResolvedValue(fighter);
  mocks.feats.mockResolvedValue([{id:'defense',name:'Defense',category:'F'},{id:'alert',name:'Alert',category:'O'},{id:'lucky',name:'Lucky',category:'O'}]);
  let resolveLucky!: (value: unknown) => void;
  const pendingLucky = new Promise((resolve) => { resolveLucky = resolve; });
  const featDetail = (id: string) => ({ id, name: id === 'lucky' ? 'Lucky' : 'Alert', parsed: { grants: { skills: [], tools: [], languages: [], armor: [], weapons: [], savingThrows: [], spells: [], cantrips: [], abilityIncreases: {} }, choices: [] } });
  mocks.api.mockImplementation(async (url:string)=>url.includes('/compendium/feats/lucky') ? pendingLucky : url.includes('/compendium/feats/') ? featDetail('alert') : {rows:[],total:0});
  mocks.character.mockResolvedValue({id:'hero',name:'Fighter',ruleset:'5.5e',className:'Fighter',level:5,hpMax:34,hpCurrent:24,strScore:16,dexScore:14,conScore:10,intScore:10,wisScore:10,chaScore:10,
    characterData:withCharacterBuild({classes:[{id:'fighter',classId:fighter.id,className:'Fighter',level:5,subclass:'Champion'}],chosenFeatOptions:{[styleKey]:['defense']},extraFeatIds:['defense'],hpProgressionHistory:buildInitialHpProgressionHistory({level:5,hitDie:10,constitution:10,hpMax:34,hpMethod:'average',classEntryId:'fighter'})}, { classes: [{ owner: 'fighter', detail: fighter, level: 5 }] })});
  const host=document.createElement('div'),root=createRoot(host);
  const click=async(text:string)=>act(async()=>{const button=[...host.querySelectorAll<HTMLButtonElement>('button')].find(entry=>entry.textContent?.trim()===text||entry.textContent?.includes(text));expect(button,text).toBeTruthy();button!.click();});
  try{
    await act(async()=>root.render(<MemoryRouter initialEntries={['/characters/hero/levelup']}><Routes><Route path="/characters/:id/levelup" element={<LevelUpView/>}/></Routes></MemoryRouter>));
    await click('2. Choices'); await click('Take average');
    const style = () => [...host.querySelectorAll('div')].find(element=>element.firstElementChild?.textContent?.includes('Fighting Style') && element.querySelector('button')?.textContent==='Defense');
    expect(host.textContent).toContain('1 / 1');
    await click('Take a Feat');await click('Alert');
    expect(host.textContent).not.toContain('0 / 1');expect(host.textContent).toContain('1 / 1');
    await click('Lucky');expect(host.textContent).not.toContain('0 / 1');
    await act(async () => resolveLucky(featDetail('lucky')));
    await click('Improve Abilities');expect(host.textContent).not.toContain('0 / 1');
    await click('Take a Feat');expect(host.textContent).not.toContain('0 / 1');
    expect(style()).toBeTruthy();
  }finally{await act(async()=>root.unmount());mocks.feats.mockReset();}
});

it.each(["5e", "5.5e"])("replaces one invocation through the full page and reverses it on reduction (%s)", async (ruleset) => {
  const detail = classGrandToPlayerView({ id: "warlock", name: "Warlock", hitDie: 8, levels: [{ level: 1, features: [{ id: "invocations", name: "Invocations", talent: { kind: "invocation", known: { 1: 2 } } }] }] });
  const invocations = ["Armor", "Mind", "Sight"].map(name => ({ id: name.toLowerCase(), name, text: "", level: 0 }));
  const data = withCharacterBuild({ classes: [{ id: "warlock", classId: "warlock", className: "Warlock", level: 2 }], classSpellSelections: { warlock: { chosenInvocations: ["armor", "mind"] } }, hpProgressionHistory: buildInitialHpProgressionHistory({ level: 2, hitDie: 8, constitution: 10, hpMax: 13, classEntryId: "warlock", hpMethod: "average" }) }, { classes: [{ owner: "warlock", detail, level: 2 }], talents: invocations });
  mocks.api.mockReset(); mocks.feats.mockResolvedValue([]); mocks.detail.mockResolvedValue(detail);
  mocks.api.mockImplementation(async (url: string, init?: RequestInit) => init?.method === "PUT" ? {} : url.includes("class-talents/search") ? invocations : { rows: [], total: 0 });
  mocks.character.mockResolvedValue({ id: "hero", name: "Hero", className: "Warlock", ruleset, level: 2, hpMax: 13, hpCurrent: 10, updatedAt: 42, strScore: 10, dexScore: 10, conScore: 10, intScore: 10, wisScore: 10, chaScore: 10, characterData: data });
  const host = document.createElement("div"), root = createRoot(host);
  const click = async (text: string) => act(async () => { const button = [...host.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent?.includes(text)); expect(button, text).toBeTruthy(); expect(button!.disabled).toBe(false); button!.click(); });
  try {
    await act(async () => root.render(<MemoryRouter initialEntries={["/characters/hero/levelup"]}><Routes><Route path="/characters/:id/levelup" element={<LevelUpView />} /><Route path="/characters/hero" element={<div>Saved</div>} /></Routes></MemoryRouter>));
    await click("2. Choices"); await click("Take average");
    const select = host.querySelector<HTMLSelectElement>('select[aria-label="Replace an invocation (optional)"]');
    expect(select).toBeTruthy();
    await act(async () => { select!.value = "0"; select!.dispatchEvent(new Event("change", { bubbles: true })); });
    await click("Sight");
    await click("Review changes");
    const confirm = [...host.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent?.includes("Level Up"));
    expect(confirm).toBeTruthy(); await act(async () => confirm!.click());
    const call = mocks.api.mock.calls.find(([, init]) => init?.method === "PUT"); expect(call).toBeTruthy();
    const wire = JSON.parse(call![1].body), saved = projectCharacterBuild(wire.characterData);
    expect(saved.classSpellSelections.warlock.chosenInvocations).toEqual(["mind", "sight"]);
    const back = buildClassLevelReduction({ ...wire, classEntryId: "warlock", classes: saved.classes, abilityScores: { con: 10 }, characterData: saved });
    expect("error" in back).toBe(false);
    if (!("error" in back)) expect(projectCharacterBuild(back.characterData).classSpellSelections.warlock.chosenInvocations.slice().sort()).toEqual(["armor", "mind"]);
  } finally { await act(async () => root.unmount()); }
});

it.each([["Fighter", 3], ["Barbarian", 2]] as const)("requests and persists the new level-four mastery for %s", async (name, initialCount) => {
  const detail = classGrandToPlayerView({ id: "martial", name, hitDie: 10, weaponMasteryOptions: ["Club", "Dagger", "Longsword", "Spear"], proficiencies: { weapons: ["Simple Weapons", "Martial Weapons"] }, levels: [{ level: 1, features: [{ id: "mastery", name: "Weapon Mastery", choices: [{ kind: "weapon_mastery", known: { 1: initialCount, 4: initialCount + 1 } }] }] }, { level: 4, abilityScoreImprovement: true }] });
  const initial = ["Club", "Dagger", "Spear"].slice(0, initialCount);
  const data = withCharacterBuild({ classes: [{ id: "martial", classId: "martial", className: name, level: 3 }], chosenWeaponMasteries: initial, hpProgressionHistory: buildInitialHpProgressionHistory({ level: 3, hitDie: 10, constitution: 10, hpMax: 22, classEntryId: "martial", hpMethod: "average" }) }, { classes: [{ owner: "martial", detail, level: 3 }] });
  mocks.api.mockReset(); mocks.feats.mockResolvedValue([]); mocks.detail.mockResolvedValue(detail);
  mocks.api.mockImplementation(async (_url: string, init?: RequestInit) => init?.method === "PUT" ? {} : { rows: [], total: 0 });
  mocks.character.mockResolvedValue({ id: "hero", name: "Hero", className: name, ruleset: "5.5e", level: 3, hpMax: 22, hpCurrent: 19, updatedAt: 42, strScore: 10, dexScore: 10, conScore: 10, intScore: 10, wisScore: 10, chaScore: 10, characterData: data });
  const host = document.createElement("div"), root = createRoot(host);
  const click = async (text: string) => act(async () => { const button = [...host.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent?.includes(text)); expect(button, text).toBeTruthy(); expect(button!.disabled).toBe(false); button!.click(); });
  try {
    await act(async () => root.render(<MemoryRouter initialEntries={["/characters/hero/levelup"]}><Routes><Route path="/characters/:id/levelup" element={<LevelUpView />} /><Route path="/characters/hero" element={<div>Saved</div>} /></Routes></MemoryRouter>));
    await click("2. Choices"); await click("Take average"); await click("Improve Abilities"); await click("STR"); await click("STR");
    expect(host.textContent).toContain(`${initialCount} / ${initialCount + 1}`);
    await click("Longsword"); await click("Review changes");
    const confirm = [...host.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent?.includes("Level Up")); expect(confirm?.disabled).toBe(false);
    await act(async () => confirm!.click());
    const call = mocks.api.mock.calls.find(([,init]) => init?.method === "PUT"); expect(call).toBeTruthy();
    const wire = JSON.parse(call![1].body), saved = projectCharacterBuild(wire.characterData);
    expect(saved.proficiencies.weaponMasteries).toEqual([...initial, "Longsword"]);
    const edited = withCharacterBuild(saved, { classes: [{ owner: "martial", detail, level: 4 }] });
    const back = buildClassLevelReduction({ ...wire, classEntryId: "martial", classes: edited.classes, characterData: edited, abilityScores: { str: 12, con: 10 } });
    expect("error" in back).toBe(false);
    if (!("error" in back)) expect(projectCharacterBuild(back.characterData).proficiencies.weaponMasteries).toEqual(initial);
  } finally { await act(async () => root.unmount()); }
});

it("O2: a saved lowercase land survives delayed class loading on the full Level Up page", async () => {
  const source = JSON.parse(fs.readFileSync(path.resolve("../shared/src/srd/default_compendium_5.5e.json"), "utf8"));
  const detail = classGrandToPlayerView(source.classes.find((entry: any) => entry.id === "c_druid"));
  const key = "classfeature:level_3_feature_3:prepared-spell-progression:type-of-land";
  const spells = source.spells.filter((entry: any) => ["Guidance", "Mending", "Starry Wisp"].includes(entry.name));
  const data = withCharacterBuild({ classes: [{ id: "druid", classId: "c_druid", className: "Druid", level: 5, subclass: "Circle of the Land" }], chosenFeatureChoices: { [key]: ["arid"], "classchoice:c_druid:cc_primal_order": ["cco_warden"] }, classSpellSelections: { druid: { chosenCantrips: spells.map((entry: any) => entry.id) } } }, { classes: [{ owner: "druid", level: 5, detail }] });
  let resolve!: (value: any) => void;
  mocks.detail.mockReturnValue(new Promise(done => { resolve = done; })); mocks.feats.mockResolvedValue([]);
  mocks.api.mockImplementation(async (url: string, init?: RequestInit) => init?.method === "PUT" ? {} : url.includes("spells/search") ? { rows: spells, total: spells.length } : { rows: [], total: 0 });
  mocks.character.mockResolvedValue({ id: "hero", name: "Land", className: "Druid", ruleset: "5.5e", level: 5, hpMax: 28, hpCurrent: 24, updatedAt: 42, strScore: 10, dexScore: 10, conScore: 10, intScore: 10, wisScore: 10, chaScore: 10, characterData: data });
  const host = document.createElement("div"), root = createRoot(host);
  try {
    await act(async () => root.render(<MemoryRouter initialEntries={["/characters/hero/levelup"]}><Routes><Route path="/characters/:id/levelup" element={<LevelUpView />} /></Routes></MemoryRouter>));
    await act(async () => resolve(detail));
    await act(async () => [...host.querySelectorAll("button")].find(button => button.textContent?.includes("2. Choices"))!.click());
    await act(async () => [...host.querySelectorAll("button")].find(button => button.textContent?.includes("Take average"))!.click());
    expect(host.textContent).toContain("Ready to review and apply.");
    expect([...host.querySelectorAll("button")].find(button => button.textContent?.includes("Review changes"))?.disabled).toBe(false);
  } finally { await act(async () => root.unmount()); }
});

it("O10: saved Metamagic survives the period before class details arrive", async () => {
  const detail = classGrandToPlayerView({ id: "sorcerer", name: "Sorcerer", hitDie: 6, subclasses: { level: 1, options: { draconic: { name: "Draconic Bloodline" } } }, levels: [{ level: 3, features: [{ id: "metamagic", name: "Metamagic", talent: { kind: "metamagic", known: { 3: 2, 10: 3 }, replace: true } }] }, { level: 4, abilityScoreImprovement: true }] });
  const key = "class:sorcerer:subclass:draconic-bloodline:feature:metamagic:metamagic";
  const talents = [{ id: "careful", name: "Careful Spell" }, { id: "distant", name: "Distant Spell" }, { id: "quickened", name: "Quickened Spell" }];
  const data = withCharacterBuild({ classes: [{ id: "sorcerer", classId: "sorcerer", className: "Sorcerer", level: 3, subclass: "Draconic Bloodline" }], chosenFeatureChoices: { [key]: ["careful", "distant"] } }, { classes: [{ owner: "sorcerer", detail, level: 3 }] });
  let resolve!: (value: any) => void;
  mocks.detail.mockReturnValue(new Promise(done => { resolve = done; })); mocks.feats.mockResolvedValue([]);
  mocks.api.mockImplementation(async (url: string) => url.includes("class-talents/search") ? talents : { rows: [], total: 0 });
  mocks.character.mockResolvedValue({ id: "hero", name: "Sorcerer", className: "Sorcerer", ruleset: "5e", level: 3, hpMax: 18, hpCurrent: 14, updatedAt: 42, strScore: 10, dexScore: 10, conScore: 10, intScore: 10, wisScore: 10, chaScore: 10, characterData: data });
  const host = document.createElement("div"), root = createRoot(host);
  const click = async (text: string) => act(async () => [...host.querySelectorAll("button")].find(button => button.textContent?.includes(text))!.click());
  try {
    await act(async () => root.render(<MemoryRouter initialEntries={["/characters/hero/levelup"]}><Routes><Route path="/characters/:id/levelup" element={<LevelUpView />} /></Routes></MemoryRouter>));
    await act(async () => resolve(detail));
    await click("2. Choices"); await click("Take average"); await click("Improve Abilities"); await click("STR"); await click("STR");
    expect(host.textContent).toContain("Ready to review and apply.");
    expect(host.textContent).not.toContain("0 / 2");
  } finally { await act(async () => root.unmount()); }
});

it.each(['Cleric','Druid','Warlock'])('B4: %s can replace the first cantrip while gaining a new slot at level 4',async(className)=>{
 const owner='caster',old=['first','second','third'];
 const detail=classGrandToPlayerView({id:owner,name:className,hitDie:8,levels:[{level:1,cantripsKnown:3,spellSlots:{'1':2}},{level:4,cantripsKnown:4,spellSlots:{'1':4,'2':3},abilityScoreImprovement:true,features:[{id:'versatility',name:'Cantrip Versatility',choices:[{id:'replace',kind:'spell',lists:['sl_cleric'],count:1,level:0,mode:'known',replace:true}]}]}]});
 const data=withCharacterBuild({classes:[{id:owner,classId:owner,className,level:3}],classSpellSelections:{[owner]:{chosenCantrips:old}},proficiencies:{spells:old.map(id=>({id,name:id,source:className,classEntryId:owner}))},hpProgressionHistory:buildInitialHpProgressionHistory({level:3,hitDie:8,constitution:10,hpMax:18,classEntryId:owner,hpMethod:'average'})},{classes:[{owner,level:3,detail}]});
 const spells=[...old,'replacement','new'].map(id=>({id,name:id,level:0,text:''}));
 mocks.api.mockReset();mocks.feats.mockResolvedValue([]);mocks.detail.mockResolvedValue(detail);
 mocks.api.mockImplementation(async(url:string,init?:RequestInit)=>init?.method==='PUT'?{}:url.includes('/spells/search')?{rows:url.includes('&level=0')?spells:[],total:url.includes('&level=0')?spells.length:0}:url.includes('/class-talents')?[]:{rows:[],total:0});
 mocks.character.mockResolvedValue({id:'hero',name:className,className,ruleset:'5e',level:3,hpMax:18,hpCurrent:14,updatedAt:42,strScore:10,dexScore:10,conScore:10,intScore:10,wisScore:10,chaScore:10,characterData:data});
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 const click=async(text:string)=>act(async()=>{const b=[...host.querySelectorAll('button')].find(b=>b.textContent?.trim()===text||b.textContent?.includes(text));expect(b,text).toBeTruthy();expect(b!.disabled).toBe(false);b!.click();});
 try{
  await act(async()=>root.render(<MemoryRouter initialEntries={['/characters/hero/levelup']}><Routes><Route path='/characters/:id/levelup' element={<LevelUpView/>}/><Route path='/characters/:id' element={<p>Saved</p>}/></Routes></MemoryRouter>));
  await click('2. Choices');await click('Take average');await click('Improve Abilities');await click('STR');await click('STR');
  const select=host.querySelector<HTMLSelectElement>('select[aria-label="Replace a cantrip (optional)"]');expect(select).toBeTruthy();
  await act(async()=>{Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value')!.set!.call(select,'0');select!.dispatchEvent(new Event('change',{bubbles:true}));});
  await click('replacement');await click('new');await click('Review changes');await click('Level Up');
  const wire=JSON.parse(mocks.api.mock.calls.find(([,init])=>init?.method==='PUT')![1].body);const saved=projectCharacterBuild(wire.characterData);
  expect(saved.classSpellSelections[owner].chosenCantrips.sort()).toEqual(['second','third','replacement','new'].sort());
  const reduced=buildClassLevelReduction({classEntryId:owner,classes:saved.classes,characterData:saved,level:4,hpMax:wire.hpMax,hpCurrent:wire.hpCurrent,abilityScores:{str:wire.strScore}});if('error'in reduced)throw Error(reduced.error);
  expect((reduced.characterData.classSpellSelections as Record<string,{chosenCantrips:string[]}>)[owner].chosenCantrips.sort()).toEqual(old.sort());
 }finally{await act(async()=>root.unmount());host.remove();}
});

it("lets a Sorcerer trade one known spell on gaining a level, and undoes it when that level is removed", async () => {
  const owner = "caster", old = ["first", "second"];
  const detail = classGrandToPlayerView({ id: owner, name: "Sorcerer", hitDie: 6,
    spellcasting: { ability: "cha", list: "sl_sorcerer", slotRecovery: "long_rest" }, spellLists: { sl_sorcerer: "Sorcerer" },
    levels: [{ level: 1, spellSlots: { "1": 2 }, spellsPrepared: 2 }, { level: 2, spellSlots: { "1": 3 }, spellsPrepared: 3 }] });
  const data = withCharacterBuild({ classes: [{ id: owner, classId: owner, className: "Sorcerer", level: 1 }], classSpellSelections: { [owner]: { chosenSpells: old } },
    proficiencies: { spells: old.map((id) => ({ id, name: id, source: "Sorcerer", classEntryId: owner })) },
    hpProgressionHistory: buildInitialHpProgressionHistory({ level: 1, hitDie: 6, constitution: 10, hpMax: 6, classEntryId: owner, hpMethod: "average" }) }, { classes: [{ owner, level: 1, detail }] });
  const spells = [...old, "replacement", "new"].map((id) => ({ id, name: id, level: 1, text: "" }));
  mocks.api.mockReset(); mocks.feats.mockResolvedValue([]); mocks.detail.mockResolvedValue(detail);
  mocks.api.mockImplementation(async (url: string, init?: RequestInit) => init?.method === "PUT" ? {} : url.includes("/spells/search") && url.includes("minLevel=1") ? { rows: spells, total: spells.length } : url.includes("/class-talents") ? [] : { rows: [], total: 0 });
  mocks.character.mockResolvedValue({ id: "hero", name: "Sorcerer", className: "Sorcerer", ruleset: "5.5e", level: 1, hpMax: 6, hpCurrent: 6, updatedAt: 42, strScore: 10, dexScore: 10, conScore: 10, intScore: 10, wisScore: 10, chaScore: 10, characterData: data });
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  const click = async (text: string) => act(async () => { const b = [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === text || b.textContent?.includes(text)); expect(b, text).toBeTruthy(); expect(b!.disabled, text).toBe(false); b!.click(); });
  try {
    await act(async () => root.render(<MemoryRouter initialEntries={["/characters/hero/levelup"]}><Routes><Route path="/characters/:id/levelup" element={<LevelUpView />} /><Route path="/characters/:id" element={<p>Saved</p>} /></Routes></MemoryRouter>));
    await click("2. Choices"); await click("Take average");
    const select = host.querySelector<HTMLSelectElement>('select[aria-label="Replace a spell (optional)"]'); expect(select).toBeTruthy();
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, "first"); select!.dispatchEvent(new Event("change", { bubbles: true })); });
    await click("replacement"); await click("new"); await click("Review changes"); await click("Level Up");
    const wire = JSON.parse(mocks.api.mock.calls.find(([, init]) => init?.method === "PUT")![1].body); const saved = projectCharacterBuild(wire.characterData);
    expect(saved.classSpellSelections[owner].chosenSpells.sort()).toEqual(["new", "replacement", "second"]);
    expect(saved.proficiencies.spells.map((spell: { name: string }) => spell.name).sort()).toEqual(["new", "replacement", "second"]);
    const reduced = buildClassLevelReduction({ classEntryId: owner, classes: saved.classes, characterData: saved, level: 2, hpMax: wire.hpMax, hpCurrent: wire.hpCurrent, abilityScores: { str: wire.strScore } }); if ("error" in reduced) throw Error(reduced.error);
    expect((reduced.characterData.classSpellSelections as Record<string, { chosenSpells: string[] }>)[owner].chosenSpells.sort()).toEqual(old);
  } finally { await act(async () => root.unmount()); host.remove(); }
});
