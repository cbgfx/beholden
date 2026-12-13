// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { classGrandToPlayerView } from "@/services/compendiumApi";
import { useCharacterCreatorDerivedState } from "./useCharacterCreatorDerivedState";
import { useCreatorSelectedCompendium } from "./useCreatorSelectedCompendium";
import { renderLevelFromContext } from "./steps/CharacterCreatorPanelLevelStep";
import { renderSkillsFromContext } from "./steps/CharacterCreatorSkillsStep";
import { SpellPicker } from "./shared/CharacterCreatorSpellPicker";
import { initForm, type FormState } from "./utils/CharacterCreatorFormUtils";
import { buildCreatorSubmissionBody, type CreatorSubmissionArgs } from "./creatorSubmission";
import type { ClassDetail } from "./utils/CharacterCreatorTypes";
import type { CharacterCreatorStepRenderContext } from "./steps/CharacterCreatorStepContext";
import { getCantripCount } from "./utils/CharacterCreatorSpellcastingUtils";
import { renderSpellsFromContext } from "./steps/CharacterCreatorSpellsStep";
import { classFeatChoiceDefinitions, projectClassFeatChoices } from "@beholden/shared/domain/classFeatChoices";
import { getInvocationFeatChoices } from "@/domain/character/invocationFeatChoices";
import { ClassOptionOwnership } from "./ClassOptionOwnership";
import { withCharacterBuild } from "@beholden/shared/domain/characterBuildView";
import { sheetSpellChanges } from "../character/combat/sheetSpellChanges";
import { buildCharacterExportV2 } from "@beholden/shared/domain/characterExport";
import { addSheetFeat } from "@beholden/shared/domain/featOrigins";
import { projectCharacterBuild } from "@beholden/shared/domain/characterBuild";

const mocks = vi.hoisted(() => ({ detail: vi.fn(), api: vi.fn() }));
vi.mock("@/services/api", () => ({ api: mocks.api }));
vi.mock("@/services/compendiumApi", async (original) => ({ ...await original<object>(), fetchGrandClassDetail: mocks.detail }));
vi.mock("@beholden/shared/i18n/useUiTranslation", () => ({ UiText: ({ text }: { text: string }) => <>{text}</>, useUiTranslation: () => (text: string) => text, useUiMessages: () => (text: string) => text }));
vi.mock("./shared/CharacterCreatorParts", async (original) => ({ ...await original<object>(), NavButtons: ({ nextDisabled }: { nextDisabled: boolean }) => <button disabled={nextDisabled}>Next</button> }));
const fixtures = JSON.parse(fs.readFileSync(path.resolve("../shared/src/testing/fixtures/characterChoices.json"), "utf8"));
const host = document.createElement("div");
let root = createRoot(host);
afterEach(async () => { await act(async () => root.unmount()); root = createRoot(host); vi.clearAllMocks(); });
const click = async (text: string) => act(async () => {
  const button = [...host.querySelectorAll("button")].find((entry) => entry.textContent?.trim() === text || entry.firstElementChild?.textContent?.trim() === text);
  expect(button, `button ${text}`).toBeTruthy(); button!.click();
});
async function body(form: FormState, classDetail: ClassDetail, overrides: Partial<CreatorSubmissionArgs> = {}) {
  return (await buildCreatorSubmissionBody({ form, classDetail, selectedClassSummary: null, raceDetail: null, bgDetail: null,
    featDetailCache: {}, resolvedRaceFeatDetail: null, resolvedBgOriginFeatDetail: null, classFeatDetails: {}, levelUpFeatDetails: [],
    featSpellChoiceOptions: {}, growthOptionEntriesByKey: {}, classCantrips: [], classSpells: [], classInvocations: [], isEditing: false,
    existingExtraFeatIds: [], existingInvocationFeatIds: [], classifyFeatSelection: () => null, api: mocks.api, ...overrides })).body;
}

it.each([{damage:0,sheetCopy:false},{damage:7,sheetCopy:false},{damage:0,sheetCopy:true},{damage:7,sheetCopy:true}])('adds Tough through Lessons and preserves damage $damage and sheet copy $sheetCopy through the full roundtrip',async({damage,sheetCopy})=>{
  const detail=classGrandToPlayerView({id:"warlock",name:"Warlock",hitDie:8,levels:[{level:1,features:[{id:"invocations",name:"Eldritch Invocations",talent:{kind:"invocation",known:{1:1,2:3,5:5}}}]}]}) as ClassDetail;
  const tough:any={id:"tough",name:"Tough",parsed:{choices:[],grants:{skills:[],tools:[],languages:[],armor:[],weapons:[],savingThrows:[],spells:[],cantrips:[],abilityIncreases:{},effects:[{type:"hit_points",mode:"max_bonus",amount:{kind:"character_level",multiplier:2}}]}}};
  const invocations=["armor","mind","sight","lessons","mask"].map(id=>({id,name:id,level:0,school:null,classes:"Warlock",text:"",...(id==="lessons"?{effects:[{type:"feat_choice",mode:"learn",choiceId:"lesson-feat",count:{kind:"fixed",value:1}}]}:{})}));
  let initial:Record<string,any>=withCharacterBuild({classes:[{id:"warlock",classId:"warlock",className:"Warlock",level:4}],classSpellSelections:{warlock:{chosenInvocations:["armor","mind","sight"]}},
    hpProgressionHistory:buildInitialHpProgressionHistory({level:4,hitDie:8,constitution:10,hpMax:23,classEntryId:"warlock",hpMethod:"average"})},{classes:[{owner:"warlock",detail,level:4}],talents:invocations});
  if(sheetCopy) {
    initial=addSheetFeat(initial,"tough",[],4);
    initial=withCharacterBuild({...initial,progressionHpEffects:[{sourceKey:"sheet-feat:tough",featId:"tough",flat:0,multiplier:2}]},{classes:[{owner:"warlock",detail,level:4}],talents:invocations});
  }
  const choice={key:"invocation:lesson-feat",title:"Lessons",sourceLabel:"Lessons",count:1,options:[{id:"tough",name:"Tough"}]};
  const payload=buildLevelUpPayload({char:{className:"Warlock",hpMax:23,hpCurrent:23+(sheetCopy?8:0)-damage,characterData:initial},nextLevel:5,nextClassLevel:5,targetClassEntryId:"warlock",classDetail:detail,classDetailName:"Warlock",hpGain:5,featHpBonus:0,
    subclass:"",chosenCantrips:[],chosenSpells:[],chosenInvocations:invocations.map(entry=>entry.id),invocationDefinitions:invocations,invocationFeatChoices:[choice],grantedFeatDetails:[tough],chosenExpertise:{},chosenFeatOptions:{[choice.key]:["tough"]},chosenFeatureChoices:{},expertiseChoices:[],featChoiceEntries:[],chosenFeatDetail:null,featSourceLabel:"",newFeatures:[],selectedCantripEntries:[],selectedSpellEntries:[],selectedInvocationEntries:invocations.map(entry=>({id:entry.id,name:entry.name,source:"Warlock"})),baseScores:{con:10},asiMode:null,asiStats:{},featAbilityBonuses:{}});
  expect(payload.hpMax).toBe(28);expect(payload.hpCurrent).toBe(38-damage);
  const data=payload.characterData as any;
  expect(data.progressionHpEffects).toEqual([expect.objectContaining({featId:"tough",flat:0,multiplier:2})]);
  const form={...initForm(null,new URLSearchParams()),ruleset:"5.5e" as const,characterName:"Warlock",classId:"warlock",classEntryId:"warlock",level:5,hpMax:"28",characterBuild:data.characterBuild,
    abilityMethod:"rolled" as const,rolledScores:{str:10,dex:10,con:10,int:10,wis:10,cha:10},chosenInvocations:invocations.map(entry=>entry.id),chosenFeatOptions:data.chosenFeatOptions};
  const edit=await body(form,detail,{isEditing:true,classInvocations:invocations,featDetailCache:{tough},existingClasses:data.classes,existingExtraFeatIds:data.extraFeatIds,existingInvocationFeatIds:["tough"],existingHpMax:28,existingHpCurrent:payload.hpCurrent as number,existingHpProgressionHistory:data.hpProgressionHistory,existingProgressionHpEffects:data.progressionHpEffects});
  expect(edit.hpCurrent).toBe(38-damage);
  const exported=buildCharacterExportV2({...edit,color:edit.color??null});
  const restored=JSON.parse(JSON.stringify(exported)).character;
  const restoredData=projectCharacterBuild(restored.characterData);
  expect(restoredData.characterBuild).toEqual((edit.characterData as any).characterBuild);
  const back=buildClassLevelReduction({classEntryId:"warlock",classes:restoredData.classes,characterData:restoredData,level:5,hpMax:restored.hpMax,hpCurrent:restored.hpCurrent});
  if("error"in back)throw Error(back.error);
  expect(back.hpMax).toBe(23);expect(back.hpCurrent).toBe(23+(sheetCopy?8:0)-damage);
  expect(back.characterData.extraFeatIds).toEqual(sheetCopy?["tough"]:[]);
  expect((back.characterData.progressionHpEffects as any[]).length).toBe(sheetCopy?1:0);
  if(sheetCopy) {
    const edited=edit.characterData as any;
    const withoutLessons={...form,characterBuild:edited.characterBuild,chosenInvocations:["armor","mind","sight","mask","alternate"],chosenFeatOptions:{}};
    const changed=await body(withoutLessons,detail,{isEditing:true,classInvocations:[...invocations,{id:"alternate",name:"Alternate",level:0,school:null,classes:"Warlock",text:""}],featDetailCache:{tough},
      existingClasses:edited.classes,existingExtraFeatIds:edited.extraFeatIds,existingInvocationFeatIds:["tough"],existingHpMax:28,existingHpCurrent:38-damage,existingHpProgressionHistory:edited.hpProgressionHistory,existingProgressionHpEffects:edited.progressionHpEffects});
    const changedData=changed.characterData as any;
    expect(changed.hpCurrent).toBe(38-damage);expect(changedData.extraFeatIds).toEqual(["tough"]);
    expect(changedData.progressionHpEffects).toHaveLength(1);
    const parent=changedData.characterBuild.records.find((record:any)=>record.id===changedData.progressionHpEffects[0].parentId);
    expect(parent.source.kind).toBe("sheet");
  }
});

it.each([{flat:40,multiplier:0,damage:0},{flat:40,multiplier:0,damage:10},{flat:0,multiplier:2,damage:0},{flat:0,multiplier:2,damage:10}])(
 'keeps flat $flat and per-level $multiplier HP through Level Up, editor save and reduction (damage $damage)',async({flat,multiplier,damage})=>{
  const detail=classGrandToPlayerView({id:"barbarian",name:"Barbarian",hitDie:12,levels:[{level:19,abilityScoreImprovement:true,features:[]}]}) as ClassDetail;
  const feat:any={id:"hp-feat",name:"HP Feat",parsed:{choices:[],grants:{skills:[],tools:[],languages:[],armor:[],weapons:[],savingThrows:[],spells:[],cantrips:[],abilityIncreases:{},effects:[{type:"hit_points",mode:"max_bonus",amount:flat?{kind:"fixed",value:flat}:{kind:"character_level",multiplier}}]}}};
  const initial=withCharacterBuild({classes:[{id:"barbarian",classId:"barbarian",className:"Barbarian",level:18}],
    hpProgressionHistory:buildInitialHpProgressionHistory({level:18,hitDie:12,constitution:10,hpMax:131,classEntryId:"barbarian",hpMethod:"average"})},{classes:[{owner:"barbarian",detail,level:18}]});
  const payload=buildLevelUpPayload({char:{className:"Barbarian",hpMax:131,hpCurrent:131-damage,characterData:initial},nextLevel:19,nextClassLevel:19,targetClassEntryId:"barbarian",classDetail:detail,classDetailName:"Barbarian",hpGain:7,featHpBonus:flat+19*multiplier,
    subclass:"",chosenCantrips:[],chosenSpells:[],chosenInvocations:[],chosenExpertise:{},chosenFeatOptions:{},chosenFeatureChoices:{},expertiseChoices:[],featChoiceEntries:[],chosenFeatDetail:feat,featSourceLabel:"HP Feat",newFeatures:[],selectedCantripEntries:[],selectedSpellEntries:[],selectedInvocationEntries:[],baseScores:{con:10},asiMode:"feat",asiStats:{},featAbilityBonuses:{}});
  const data=payload.characterData as any;
  expect(data.progressionHpEffects[0]).toMatchObject({flat,multiplier});
  const form={...initForm(null,new URLSearchParams()),ruleset:"5.5e" as const,classId:"barbarian",classEntryId:"barbarian",level:19,hpMax:String(payload.hpMax),characterBuild:data.characterBuild,
    abilityMethod:"rolled" as const,rolledScores:{str:10,dex:10,con:10,int:10,wis:10,cha:10},chosenLevelUpFeats:data.chosenLevelUpFeats};
  const edit=await body(form,detail,{isEditing:true,existingClasses:data.classes,existingHpMax:payload.hpMax as number,existingHpCurrent:payload.hpCurrent as number,existingHpProgressionHistory:data.hpProgressionHistory,
    existingProgressionHpEffects:data.progressionHpEffects,featDetailCache:{"hp-feat":feat},levelUpFeatDetails:[{level:19,featId:feat.id,feat}]});
  const edited=edit.characterData as any;
  expect(edited.progressionHpEffects[0]).toMatchObject({flat,multiplier});
  const back=buildClassLevelReduction({classEntryId:"barbarian",classes:edited.classes,characterData:edited,level:19,hpMax:Number(edit.hpMax),hpCurrent:Number(edit.hpCurrent)});
  if("error"in back)throw Error(back.error);
  expect(back.hpMax).toBe(131);expect(back.hpCurrent).toBe(131-damage);
 });

it("a spell added on the sheet survives the actual creator editor payload",async()=>{
  const detail=classGrandToPlayerView({id:"cleric",name:"Cleric",hitDie:8,levels:[{level:1,features:[]}]}) as ClassDetail;
  const base=withCharacterBuild({classes:[{id:"cleric",classId:"cleric",className:"Cleric",level:1}]},{classes:[{owner:"cleric",detail,level:1}]});
  const patch=sheetSpellChanges(base,[{id:"cure",name:"Cure Wounds",source:"Cleric",classEntryId:"cleric",prepared:true}]);
  const data={...base,...patch};
  const form={...initForm(null,new URLSearchParams()),ruleset:"5.5e" as const,classId:"cleric",classEntryId:"cleric",level:1,hpMax:"8",characterBuild:data.characterBuild};
  const edit=await body(form,detail,{isEditing:true,existingClasses:data.classes,existingProficiencies:data.proficiencies,existingSpells:data.proficiencies.spells});
  expect((edit.characterData as any).proficiencies.spells).toEqual(expect.arrayContaining([expect.objectContaining({id:"cure",sourceKind:"sheet",prepared:true})]));
});

it('keeps eligible creator invocations through reduction and permits the same picks after a legacy reduction',async()=>{
 mocks.api.mockResolvedValue([]);
 const raw=optionFixtures['5e'].find((entry:any)=>entry.name==='Warlock');
 const detail=classGrandToPlayerView(raw) as ClassDetail;
 const invocations=[{id:'agonizing',name:'Agonizing Blast',prerequisite:{level:2}},{id:'armor',name:'Armor of Shadows'}].map(entry=>({...entry,level:0,school:null,classes:'Warlock',text:''}));
 const form={...initForm(null,new URLSearchParams()),ruleset:'5e' as const,classId:detail.id,level:4,hpMax:'23',abilityMethod:'rolled' as const,rolledScores:{str:10,dex:10,con:10,int:10,wis:10,cha:10},chosenInvocations:invocations.map(entry=>entry.id)};
 const created=await body(form,detail,{classInvocations:invocations});
 const original=created.characterData as Record<string,any>,owner=original.classes[0].id;
 expect(original.progressionSelectionOccurrences.filter((entry:any)=>entry.kind==='invocation').map((entry:any)=>entry.classLevel)).toEqual([null,null]);
 const back=buildClassLevelReduction({classEntryId:owner,classes:original.classes,characterData:original,level:4,hpMax:23,hpCurrent:13,invocationDetails:invocations});if('error'in back)throw Error(back.error);
 const data=back.characterData as Record<string,any>;
 expect(data.classSpellSelections[owner].chosenInvocations).toEqual(['agonizing','armor']);
 expect(data.proficiencies.invocations.map((entry:any)=>entry.id)).toEqual(['agonizing','armor']);
 const edited=await body({...form,level:3,hpMax:'18'},detail,{isEditing:true,classInvocations:invocations,existingClasses:data.classes,existingClassSpellSelections:{[owner]:{chosenInvocations:[],chosenCantrips:[],chosenSpells:[]}},existingInvocations:invocations.map(entry=>({...entry,level:4})),existingProficiencies:{invocations:invocations.map(entry=>({...entry,source:'Warlock',level:4}))},existingProgressionSelectionOccurrences:[],existingHpMax:18,existingHpCurrent:8,existingHpProgressionHistory:data.hpProgressionHistory});
 expect(progressionOwnershipProblem(edited.characterData)).toBeNull();
 expect((edited.characterData as any).classSpellSelections[owner].chosenInvocations).toEqual(['agonizing','armor']);
 expect((edited.characterData as any).proficiencies.invocations.every((entry:any)=>entry.classEntryId===owner)).toBe(true);
 expect((edited.characterData as any).characterBuild.records.filter((entry:any)=>entry.kind==='invocation').every((entry:any)=>!entry.acquiredAt)).toBe(true);
});

it.each(['Dueling','Defense'])('edits each class independently through the class option controls: %s',async(choice)=>{
 const details=['Fighter','Paladin'].map(name=>classGrandToPlayerView(optionFixtures['5e'].find((entry:any)=>entry.name===name)) as ClassDetail);
 const classes=details.map((detail,index)=>({id:`owner${index}`,classId:detail.id,className:detail.name,level:2}));
 const contexts=details.map((detail,index)=>({detail,owner:classes[index]!.id,level:2}));
 const groups=details.map(detail=>classOptionGroups(detail,2).find(group=>group.name==='Fighting Style')!);
 const name=groups[0]!.options.find((entry:any)=>entry.name==='Dueling').names[0];
 let form!:FormState;
 function Harness(){const[value,setForm]=React.useState<FormState>({...initForm(null,new URLSearchParams()),ruleset:'5e' as const,classId:details[0]!.id,classEntryId:'owner0',level:2,hpMax:'30',classes,classOptionContexts:contexts,classOptionOwnershipReview:true,chosenOptionals:[],unresolvedClassOptionNames:[],chosenFeatureChoices:{}});form=value;return <ClassOptionOwnership form={value} setForm={setForm}/>;}
 await act(async()=>root.render(<Harness/>));
 expect(host.textContent).toContain('Class options');
 for(const [index,chosen]of[[0,choice],[1,'Defense']] as const){
  const option=groups[index]!.options.find((entry:any)=>entry.name===chosen);
  const select=host.querySelector<HTMLSelectElement>(`select[aria-label="${details[index]!.name}: Fighting Style"]`)!;
  await act(async()=>{select.value=option.id;select.dispatchEvent(new Event('change',{bubbles:true}));});
 }
 expect(form.unresolvedClassOptionNames).toEqual([]);
 const saved=await body(form,details[0]!,{isEditing:true,existingClasses:classes,existingProgressionSelectionOccurrences:[],existingSelectedFeatureNames:[]});
 const data=saved.characterData as Record<string,any>;
 expect(data.classOptionChoiceConflicts).toEqual({});expect(data.unresolvedClassOptionNames).toEqual([]);
 expect(data.chosenOptionals.includes(name)).toBe(choice==='Dueling');
 if(choice==='Dueling')expect(data.progressionSelectionOccurrences.find((entry:any)=>entry.valueId===name).classEntryId).toBe('owner0');
});

it.each([1, 5])("offers the selected 5e Ranger's choices in the creator and submits canonical keys at level %i", async (level) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); mocks.api.mockResolvedValue([]);
  const classDetail = classGrandToPlayerView(fixtures["5e"].find((entry: any) => entry.name === "Ranger")) as unknown as ClassDetail;
  let form!: FormState;
  function Harness() {
    const [value, setForm] = React.useState(() => ({ ...initForm(null, new URLSearchParams()), ruleset: "5e" as const,
      classId: classDetail.id, level, characterName: "Ranger", age: "30", gender: "male" as const, hpMax: "40" })); form = value;
    const [step, setStep] = React.useState(6);
    const derived = useCharacterCreatorDerivedState({ form, classDetail, classes: [], featSummaries: [], raceDetail: null, bgDetail: null,
      resolvedRaceFeatDetail: null, resolvedBgOriginFeatDetail: null, classFeatDetails: {}, levelUpFeatDetails: [], classCantrips: [], classInvocations: [] });
    const ctx = { ...derived, form, setForm, classDetail, raceDetail: null, bgDetail: null, step, sideSummary: null, setLevel: () => {}, setField: () => {}, t: (text: string) => text } as unknown as CharacterCreatorStepRenderContext;
    return <><button onClick={() => setStep(7)}>Skills</button><button onClick={() => setStep(6)}>Details</button>{(step === 6 ? renderLevelFromContext(ctx) : renderSkillsFromContext(ctx)).main}</>;
  }
  await act(async () => root.render(<Harness />));
  await click("Favored Enemy"); await click("Natural Explorer"); await click("Skills");
  await click("Undead"); await click("Forest");
  expect(form.chosenFeatureChoices["classfeature:fc_ranger_favored_enemy_1"]).toEqual(["Undead"]);
  expect(form.chosenFeatureChoices["classfeature:fc_ranger_favored_terrain_1"]).toEqual(["Forest"]);
  const submitted = await body(form, classDetail);
  expect(submitted.characterData.chosenFeatureChoices).toMatchObject(form.chosenFeatureChoices);
  expect(submitted.characterData.chosenOptionals).toEqual(expect.arrayContaining(["Favored Enemy", "Natural Explorer"]));
  await click("Details"); await click("Favored Foe"); await click("Deft Explorer"); await click("Skills");
  expect([...host.querySelectorAll("button")].some((entry) => entry.textContent === "Undead")).toBe(false);
});

it.each(["5e", "5.5e"] as const)("loads Wizard cantrips and allows selection for both third-caster subclasses in %s", async (ruleset) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const queries: string[] = [];
  const cantrips = [{ id: "fire-bolt", name: "Fire Bolt", level: 0 }, { id: "light", name: "Light", level: 0 }];
  mocks.api.mockImplementation(async (url: string) => {
    queries.push(url);
    if (!url.startsWith("/api/spells/search?")) return [];
    const params = new URL(url, "http://test").searchParams;
    const rows = params.get("classes") === "sl_wizard" && params.get("level") === "0" ? cantrips : [];
    return { rows, total: rows.length };
  });
  for (const [className, subclass] of [["Fighter", "Eldritch Knight"], ["Rogue", "Arcane Trickster"]]) {
    const classDetail = classGrandToPlayerView(fixtures[ruleset].find((entry: any) => entry.name === className)) as unknown as ClassDetail;
    mocks.detail.mockResolvedValue(classDetail);
    let form!: FormState;
    let selected!: ReturnType<typeof useCreatorSelectedCompendium>;
    function Harness() {
      const [value, setForm] = React.useState<FormState>(() => ({ ...initForm(null, new URLSearchParams()), ruleset, classId: classDetail.id, level: 3, subclass: subclass!, hpMax: "20" })); form = value;
      selected = useCreatorSelectedCompendium({ form, setForm, isEditing: false });
      return <SpellPicker title="Cantrips" spells={selected.classCantrips} chosen={form.chosenCantrips} max={getCantripCount(classDetail, 3, subclass)} emptyMsg="No cantrips" onToggle={(id) => setForm((old) => ({ ...old, chosenCantrips: [...old.chosenCantrips, id] }))} />;
    }
    await act(async () => root.render(<Harness key={className} />));
    expect(selected.classSpellOptionsLoaded).toBe(true);
    expect(selected.classCantrips).toEqual(cantrips);
    await click("Fire Bolt"); await click("Light");
    expect(form.chosenCantrips).toEqual(["fire-bolt", "light"]);
    const submitted = await body(form, classDetail);
    expect(Object.values(submitted.characterData.classSpellSelections)[0].chosenCantrips).toEqual(["fire-bolt", "light"]);
    expect(queries.some((query) => query.includes("classes=sl_wizard") && query.includes(`ruleset=${ruleset}`))).toBe(true);
  }
});

it("leaves old Ranger keys for explicit conversion instead of repairing saves while loading the editor", async () => {
  mocks.api.mockResolvedValue({ rows: [], total: 0 });
  const classDetail = classGrandToPlayerView(fixtures["5e"].find((entry: any) => entry.name === "Ranger")) as unknown as ClassDetail;
  mocks.detail.mockResolvedValue(classDetail);
  let form!: FormState;
  function Harness() {
    const [value, setForm] = React.useState<FormState>(() => ({ ...initForm(null, new URLSearchParams()), ruleset: "5e", classId: classDetail.id,
      chosenFeatureChoices: { "classfeature:cf_ranger_1_favored_enemy:choice:0": ["Undead"], "classfeature:cf_ranger_1_natural_explorer:choice:0": ["Forest"] } }));
    form = value; useCreatorSelectedCompendium({ form, setForm, isEditing: true }); return null;
  }
  await act(async () => root.render(<Harness />));
  expect(form.chosenFeatureChoices).toEqual({ "classfeature:cf_ranger_1_favored_enemy:choice:0": ["Undead"], "classfeature:cf_ranger_1_natural_explorer:choice:0": ["Forest"] });
});

it("stamps the actual creator class feat with its owning class and granting level", async () => {
  mocks.api.mockResolvedValue({ rows: [] });
  const fighter = classGrandToPlayerView(fixtures["5.5e"].find((entry: any) => entry.name === "Fighter")) as unknown as ClassDetail;
  const feature = fighter.autolevels.find((row) => row.level === 1)!.features.find((entry) => entry.choices?.some((choice) => choice.kind === "feat"))!;
  const form = { ...initForm(null, new URLSearchParams()), ruleset: "5.5e" as const, classId: fighter.id, level: 1, hpMax: "10", chosenClassFeatIds: { [feature.name]: "defense" } };
  const submitted = await body(form, fighter);
  const key = `classfeatgrant:class_${fighter.id}:1:${feature.id}:0`;
  expect(submitted.characterData.chosenFeatOptions[key]).toEqual(["defense"]);
  expect(submitted.characterData.chosenClassFeatIds).toEqual({});
  expect(submitted.characterData.progressionSelectionOccurrences).toContainEqual(expect.objectContaining({ valueId: "defense", classEntryId: `class_${fighter.id}`, classLevel: 1, featSource: "class-feature" }));
});

it.each(["Agonizing Blast", "Repelling Blast", "Eldritch Spear", "Lessons of the First Ones"])("completes %s through the real creator controls", async (name) => {
  const srd = JSON.parse(fs.readFileSync(path.resolve("../shared/src/srd/default_compendium_5.5e.json"), "utf8"));
  const warlock = classGrandToPlayerView(srd.classes.find((entry: any) => entry.name === "Warlock")) as unknown as ClassDetail;
  const cantrips = srd.spells.filter((entry: any) => ["s_eldritch_blast", "s_chill_touch"].includes(entry.id)).map((entry: any) => ({ ...entry, text: entry.description.join("\n") }));
  const invocation = srd.classTalents.find((entry: any) => entry.name === `Invocation: ${name}`);
  const invocations = [{ ...invocation, text: invocation.description.join("\n") }];
  const resources = { classes: [], featSummaries: [], raceDetail: null, bgDetail: null, resolvedRaceFeatDetail: null, resolvedBgOriginFeatDetail: null, classFeatDetails: {}, levelUpFeatDetails: [] };
  mocks.api.mockResolvedValue(cantrips);
  let form!: FormState;
  function Harness() {
    const [value, setForm] = React.useState<FormState>(() => ({ ...initForm(null, new URLSearchParams()), ruleset: "5.5e", classId: warlock.id, level: 2, chosenCantrips: cantrips.map((entry: any) => entry.id), chosenInvocations: [invocation.id] })); form = value;
    const derived = useCharacterCreatorDerivedState({ ...resources, form, classDetail: warlock, classCantrips: cantrips, classInvocations: invocations });
    return renderSpellsFromContext({ ...derived, form, setForm, classDetail: warlock, raceDetail: null, classCantrips: cantrips, classSpells: [], classInvocations: invocations,
      invocationFeatChoices: getInvocationFeatChoices(invocations, form.chosenInvocations, srd.feats), invocationGrantedFeatChoices: { groups: [], spellChoices: [] }, getGrowthChoiceSelectedAbility: () => null, t: (text: string) => text, sideSummary: null } as unknown as CharacterCreatorStepRenderContext).main;
  }
  await act(async () => root.render(<Harness />));
  if (name === "Lessons of the First Ones") {
    expect(host.textContent).not.toContain("f_alert");
    await click("Alert");
    expect(form.chosenFeatOptions["invocation:lessons_origin_feat"]).toEqual(["f_alert"]);
    return;
  }
  const controls = [...host.querySelectorAll<HTMLButtonElement>("button")].filter((entry) => entry.textContent?.includes("Eldritch Blast"));
  expect(controls.length).toBe(2);
  await act(async () => controls[1]!.click());
  expect(form.chosenFeatOptions[`invocation:${invocation.effects.find((effect: any) => effect.type === "spell_choice").choiceId}`]).toEqual(["s_eldritch_blast"]);
  expect(form.chosenCantrips).toEqual(cantrips.map((entry: any) => entry.id));
});

it("hydrates a Paladin's Level Up style in the real editor controls without granting a second style", async () => {
  const srd = JSON.parse(fs.readFileSync(path.resolve("../shared/src/srd/default_compendium_5.5e.json"), "utf8"));
  const detail = classGrandToPlayerView(srd.classes.find((entry: any) => entry.name === "Paladin")) as unknown as ClassDetail;
  const definition = classFeatChoiceDefinitions(detail, "paladin").find((entry) => entry.classLevel === 2)!;
  const resources = { classes: [], featSummaries: [{ id: "defense", name: "Defense", category: "Fighting Style" }, { id: "archery", name: "Archery", category: "Fighting Style" }], raceDetail: null, bgDetail: null, resolvedRaceFeatDetail: null, resolvedBgOriginFeatDetail: null, classFeatDetails: {}, levelUpFeatDetails: [], classCantrips: [], classInvocations: [] };
  mocks.detail.mockResolvedValue(detail); mocks.api.mockResolvedValue({ rows: [], total: 0 });
  let form!: FormState, missing = true;
  function Harness() {
    const [value, setForm] = React.useState<FormState>(() => ({ ...initForm(null, new URLSearchParams()), ruleset: "5.5e", classEntryId: "paladin", classId: detail.id, level: 2, hpMax: "20", chosenFeatOptions: { [definition.key]: ["defense"] } })); form = value;
    const selected = useCreatorSelectedCompendium({ form, setForm, isEditing: true });
    const derived = useCharacterCreatorDerivedState({ ...resources, form, classDetail: selected.classDetail }); missing = derived.step5ChoiceState.missingClassFeatChoices;
    return renderSkillsFromContext({ ...derived, form, setForm, classDetail: selected.classDetail, bgDetail: null, step: 7, getClassFeatChoiceLabel: (text: string) => text, getClassFeatOptionLabel: (text: string) => text, sideSummary: null } as unknown as CharacterCreatorStepRenderContext).main;
  }
  await act(async () => root.render(<Harness />));
  expect(missing).toBe(false); expect(form.chosenClassFeatIds[definition.featureName]).toBe("defense");
  const selected = [...host.querySelectorAll("button")].find((button) => button.textContent === "Defense"); expect(selected?.getAttribute("aria-pressed")).toBe("true");
  const saved = await body(form, detail, { isEditing: true, existingClasses: [{ id: "paladin", classId: detail.id, className: "Paladin", level: 2 }], existingExtraFeatIds: ["defense"] });
  expect(saved.characterData.chosenClassFeatIds).toEqual({}); expect(saved.characterData.extraFeatIds).toEqual(["defense"]);
  expect(Object.keys(saved.characterData.chosenFeatOptions).filter((key) => key.startsWith("classfeatgrant:"))).toEqual([definition.key]);
});

it("prevents a Champion creator from selecting the first Fighting Style for its additional grant", async () => {
  const detail = classGrandToPlayerView(fixtures["5.5e"].find((entry: any) => entry.name === "Fighter")) as unknown as ClassDetail;
  const definitions = classFeatChoiceDefinitions(detail, "fighter"), first = definitions.find((entry) => entry.classLevel === 1)!, additional = definitions.find((entry) => entry.classLevel === 7)!;
  const resources = { classes: [], featSummaries: [{ id: "defense", name: "Defense", category: "Fighting Style" }, { id: "archery", name: "Archery", category: "Fighting Style" }], raceDetail: null, bgDetail: null, resolvedRaceFeatDetail: null, resolvedBgOriginFeatDetail: null, classFeatDetails: {}, levelUpFeatDetails: [], classCantrips: [], classInvocations: [] };
  let form!: FormState;
  function Harness() {
    const [value, setForm] = React.useState<FormState>(() => ({ ...initForm(null, new URLSearchParams()), ruleset: "5.5e", classId: detail.id, level: 7, subclass: "Champion", hpMax: "50", chosenClassFeatIds: { [first.featureName]: "defense" } })); form = value;
    const derived = useCharacterCreatorDerivedState({ ...resources, form, classDetail: detail });
    return renderSkillsFromContext({ ...derived, form, setForm, classDetail: detail, bgDetail: null, step: 7, getClassFeatChoiceLabel: (text: string) => text, getClassFeatOptionLabel: (text: string) => text, sideSummary: null } as unknown as CharacterCreatorStepRenderContext).main;
  }
  await act(async () => root.render(<Harness />));
  expect([...host.querySelectorAll("button")].filter((button) => button.textContent === "Defense").length).toBe(1);
  const archery = [...host.querySelectorAll<HTMLButtonElement>("button")].filter((button) => button.textContent === "Archery");
  await act(async () => archery.at(-1)!.click()); expect(form.chosenClassFeatIds[additional.featureName]).toBe("archery");
});

it("projects a level-up style into the editor and saves one canonical grant", async () => {
  const fighter = classGrandToPlayerView(fixtures["5.5e"].find((entry: any) => entry.name === "Fighter")) as unknown as ClassDetail;
  const definition = classFeatChoiceDefinitions(fighter, "fighter")[0]!;
  const form = projectClassFeatChoices({ ...initForm(null, new URLSearchParams()), ruleset: "5.5e", classId: fighter.id, chosenFeatOptions: { [definition.key]: ["defense"] } }, [definition]) as FormState;
  expect(form.chosenClassFeatIds[definition.featureName]).toBe("defense");
  mocks.api.mockResolvedValue({ rows: [] });
  const saved = await body(form, fighter, { isEditing: true, existingClasses: [{ id: "fighter", classId: fighter.id, className: "Fighter", level: 1 }], existingExtraFeatIds: ["defense"] });
  expect(saved.characterData.chosenClassFeatIds).toEqual({});
  expect(saved.characterData.extraFeatIds).toEqual(["defense"]);
  expect(Object.keys(saved.characterData.chosenFeatOptions).filter((key) => key.startsWith("classfeatgrant:"))).toEqual([definition.key]);
});
import { buildLevelUpPayload } from "../level-up/buildLevelUpPayload";
import { buildClassLevelReduction } from "@beholden/shared/domain/progressionReduction";
const optionFixtures = JSON.parse(fs.readFileSync(path.resolve("../shared/src/testing/fixtures/classOptionGroups.json"), "utf8"));
const groupCases = Object.entries(optionFixtures).flatMap(([ruleset, classes]) => (classes as any[]).flatMap((raw) => raw.choices.map((group: any) => ({ ruleset, raw, group }))));
it.each(groupCases)("keeps $ruleset $raw.name $group.name through Level Up, editor controls/save and reduction", async ({ ruleset, raw, group }) => {
  const detail = classGrandToPlayerView(raw) as unknown as ClassDetail;
  const featureById = new Map<string, any>(raw.levels.flatMap((row: any) => row.features.map((feature: any) => [feature.id, { ...feature, level: row.level }])));
  const options = group.options.filter((option: any) => option.features.every((id: string) => featureById.has(id)));
  const level = Math.min(...options.map((option: any) => Math.min(...option.features.map((id: string) => featureById.get(id).level))));
  const option = options.find((entry: any) => entry.features.some((id: string) => featureById.get(id).level <= level));
  const key = `classchoice:${raw.id}:${group.id}`, owner = "primary";
  const classes = [{ id: owner, classId: raw.id, className: raw.name, level: Math.max(0, level - 1) }, { id: "other", classId: "other", className: "Other", level: 1 }];
  const payload = buildLevelUpPayload({ char: { className: raw.name, hpMax: 40, hpCurrent: 30, characterData: { classes, chosenOptionals: [], chosenFeatureChoices: {} } },
    nextLevel: level + 1, nextClassLevel: level, targetClassEntryId: owner, classDetail: detail, hpGain: 6, featHpBonus: 0,
    subclass: "", chosenCantrips: [], chosenSpells: [], chosenInvocations: [], chosenExpertise: {}, chosenFeatOptions: {},
    chosenFeatureChoices: { [key]: [option.id] }, expertiseChoices: [], featChoiceEntries: [], chosenFeatDetail: null, featSourceLabel: "",
    newFeatures: [], selectedCantripEntries: [], selectedSpellEntries: [], selectedInvocationEntries: [], baseScores: { con: 10 }, asiMode: null, asiStats: {}, featAbilityBonuses: {} });
  const data = payload.characterData as Record<string, any>;
  const names = option.features.filter((id: string) => featureById.get(id).level <= level).map((id: string) => featureById.get(id).name);
  expect(data.chosenOptionals).toEqual(expect.arrayContaining(names));
  mocks.detail.mockResolvedValue(detail); mocks.api.mockResolvedValue({ rows: [], total: 0 });
  const resources = { classes: [], featSummaries: [], raceDetail: null, bgDetail: null, resolvedRaceFeatDetail: null, resolvedBgOriginFeatDetail: null, classFeatDetails: {}, levelUpFeatDetails: [], classCantrips: [], classInvocations: [] };
  let form!: FormState;
  function Harness() {
    const [value, setForm] = React.useState<FormState>(() => ({ ...initForm(null, new URLSearchParams()), ruleset: ruleset as "5e" | "5.5e", classEntryId: owner, classId: raw.id, level, hpMax: String(payload.hpMax), chosenFeatureChoices: data.chosenFeatureChoices, chosenOptionals: data.chosenOptionals })); form = value;
    const selected = useCreatorSelectedCompendium({ form: value, setForm, isEditing: true });
    const derived = useCharacterCreatorDerivedState({ ...resources, form: value, classDetail: selected.classDetail });
    return selected.classDetail ? renderLevelFromContext({ ...derived, form: value, setForm, classDetail: selected.classDetail, step: 6, sideSummary: null, setField: () => {}, setLevel: () => {} } as unknown as CharacterCreatorStepRenderContext).main : null;
  }
  await act(async () => root.render(<Harness key={`${ruleset}:${raw.id}:${group.id}`} />));
  expect(form.chosenOptionals).toEqual(expect.arrayContaining(names));
  const saved = await body(form, detail, { isEditing: true, existingClasses: data.classes, existingHpCurrent: payload.hpCurrent as number, existingHpMax: payload.hpMax as number, existingHpProgressionHistory: data.hpProgressionHistory });
  const savedData: Record<string, any> = { ...data, ...saved.characterData };
  expect(savedData.chosenFeatureChoices[key]).toEqual([option.id]);
  expect(savedData.chosenOptionals.filter((name: string) => options.flatMap((entry: any) => entry.features.map((id: string) => featureById.get(id).name)).includes(name))).toEqual(names);
  const back = buildClassLevelReduction({ classEntryId: owner, classes: savedData.classes, characterData: savedData, level: level + 1, hpMax: payload.hpMax as number, hpCurrent: payload.hpCurrent as number });
  if ("error" in back) throw Error(back.error);
  expect((back.characterData.chosenFeatureChoices as any)?.[key]).toBeUndefined();
  expect((back.characterData.chosenOptionals as string[]).some((name) => names.includes(name))).toBe(false);
});
import { selectClass } from "./utils/creatorFoundationChanges";
import { canonicalizeClassFeatChoices } from "@beholden/shared/domain/classFeatChoices";
it.each(["class", "subclass"])("revokes inactive class feat grants when changing %s, preserving a sheet feat", async (change) => {
  const detail = classGrandToPlayerView(fixtures["5.5e"].find((entry: any) => entry.name === "Fighter")) as unknown as ClassDetail;
  const definitions = classFeatChoiceDefinitions(detail, "fighter", "Champion");
  const first = definitions.find((definition) => definition.classLevel === 1)!, additional = definitions.find((definition) => definition.classLevel === 7)!;
  const original: Record<string, any> = canonicalizeClassFeatChoices({ chosenClassFeatIds: { [first.featureName]: "unarmed", [additional.featureName]: "archery" }, chosenFeatOptions: {}, extraFeatIds: ["sheet"], progressionSelectionOccurrences: [{ occurrenceId: "sheet", kind: "extra-feat", valueId: "sheet", sourceKey: "sheet", featSource: "sheet", classEntryId: null }] }, definitions, true);
  const base = projectClassFeatChoices({ ...initForm(null, new URLSearchParams()), ruleset: "5.5e", classId: detail.id, classEntryId: "fighter", level: 7, subclass: "Champion", hpMax: "50", chosenFeatOptions: original.chosenFeatOptions, chosenClassFeatIds: {} }, definitions) as FormState;
  const barbarian = { ...detail, id: "barbarian", name: "Barbarian", autolevels: [{ level: 1, scoreImprovement: false, slots: null, counters: [], features: [] }], choices: [] };
  const form = change === "class" ? selectClass(base, "barbarian") : { ...base, subclass: "Battle Master" };
  const saved = await body(form, change === "class" ? barbarian : detail, { isEditing: true, existingClasses: [{ id: "fighter", classId: detail.id, className: "Fighter", level: 7, subclass: "Champion" }], existingExtraFeatIds: original.extraFeatIds, existingProgressionSelectionOccurrences: original.progressionSelectionOccurrences });
  expect(new Set(saved.characterData.extraFeatIds)).toEqual(new Set(change === "class" ? ["sheet"] : ["sheet", "unarmed"]));
  expect(saved.characterData.chosenClassFeatIds).toEqual({});
  const owned = saved.characterData.progressionSelectionOccurrences.filter((entry: any) => entry.classEntryId);
  expect(owned.map((entry: any) => [entry.valueId, entry.classLevel])).toEqual(change === "class" ? [] : [["unarmed", 1]]);
  expect(saved.characterData.progressionSelectionOccurrences.filter((entry: any) => entry.valueId === "sheet")).toHaveLength(1);
});
it("keeps a style swap reversible through an actual editor save", async () => {
  const detail = classGrandToPlayerView(fixtures["5.5e"].find((entry: any) => entry.name === "Fighter")) as unknown as ClassDetail;
  const definition = classFeatChoiceDefinitions(detail, "fighter", "Champion").find((entry) => entry.classLevel === 1)!;
  const initial: Record<string, any> = canonicalizeClassFeatChoices({ chosenClassFeatIds: { [definition.featureName]: "unarmed" }, chosenFeatOptions: {}, extraFeatIds: [] }, [definition], true);
  initial.classes = [{ id: "fighter", classId: detail.id, className: "Fighter", level: 4, subclass: "Champion" }];
  Object.assign(initial, withCharacterBuild(initial, { classes: [{ detail, owner: "fighter", level: 4 }] }));
  const choice = { key: definition.key, title: definition.featureName, sourceLabel: definition.featureName, count: 1, sourceKind: "class-feature" as const, classLevel: 1, options: [{ id: "unarmed", name: "Unarmed Fighting" }, { id: "defense", name: "Defense" }] };
  const payload = buildLevelUpPayload({ char: { className: "Fighter", hpMax: 40, hpCurrent: 30, characterData: initial }, nextLevel: 5, nextClassLevel: 5, targetClassEntryId: "fighter", classDetail: detail, hpGain: 6, featHpBonus: 0,
    subclass: "Champion", chosenCantrips: [], chosenSpells: [], chosenInvocations: [], chosenExpertise: {}, chosenFeatOptions: { [definition.key]: ["defense"] }, invocationFeatChoices: [choice], chosenFeatureChoices: {}, expertiseChoices: [], featChoiceEntries: [], chosenFeatDetail: null, featSourceLabel: "", newFeatures: [], selectedCantripEntries: [], selectedSpellEntries: [], selectedInvocationEntries: [], baseScores: { con: 10 }, asiMode: null, asiStats: {}, featAbilityBonuses: {} });
  const data = payload.characterData as Record<string, any>;
  const form = projectClassFeatChoices({ ...initForm(null, new URLSearchParams()), ruleset: "5.5e", classId: detail.id, classEntryId: "fighter", level: 5, subclass: "Champion", hpMax: String(payload.hpMax), characterBuild: data.characterBuild, chosenFeatOptions: data.chosenFeatOptions, chosenClassFeatIds: {} }, [definition]) as FormState;
  const edit = await body(form, detail, { isEditing: true, existingClasses: data.classes, existingExtraFeatIds: data.extraFeatIds, existingProgressionSelectionOccurrences: data.progressionSelectionOccurrences, existingProgressionReplacementEvents: data.progressionReplacementEvents, existingHpCurrent: payload.hpCurrent as number, existingHpMax: payload.hpMax as number, existingHpProgressionHistory: data.hpProgressionHistory });
  const edited: Record<string, any> = { ...data, ...edit.characterData };
  const back = buildClassLevelReduction({ classEntryId: "fighter", classes: edited.classes, characterData: edited, level: 5, hpMax: payload.hpMax as number, hpCurrent: payload.hpCurrent as number });
  if ("error" in back) throw Error(back.error);
  expect((back.characterData.chosenFeatOptions as any)[definition.key]).toEqual(["unarmed"]);
  expect(back.characterData.extraFeatIds).toEqual(["unarmed"]);
  expect(back.characterData.progressionSelectionOccurrences).toEqual(initial.progressionSelectionOccurrences);
});
import { classOptionGroups, normalizeClassOptionChoices, projectClassOptionChoices } from '@beholden/shared/domain/classFeatureChoices';
it.each([['Fighter','Paladin'],['Fighter','Ranger'],['Paladin','Ranger']])('keeps %s/%s styles separate through real editor controls, save and reopen',async(firstName,secondName)=>{
 const raw=[firstName,secondName].map(name=>optionFixtures['5e'].find((entry:any)=>entry.name===name));
 const details=raw.map((entry:any)=>classGrandToPlayerView(entry) as unknown as ClassDetail);
 const groups=details.map(detail=>classOptionGroups(detail,2).find(group=>group.name==='Fighting Style')!);
 const picks=groups.map((group,index)=>group.options.find((option:any)=>option.name===(index===0?'Dueling':'Defense')));
 const classes=details.map((detail,index)=>({id:`owner${index}`,classId:detail.id,className:detail.name,level:2}));
 const contexts=details.map((detail,index)=>({detail,owner:`owner${index}`,level:2}));
 const original:Record<string,any>={classes,chosenOptionals:picks.flatMap(option=>option.names),chosenFeatureChoices:Object.fromEntries(groups.map((group,index)=>[group.key,[picks[index].id]])),classOptionChoiceConflicts:{'Fighting Style':['obsolete']}};
 let savedData=withCharacterBuild(original,{classes:contexts});
 const resources={classes:[],featSummaries:[],raceDetail:null,bgDetail:null,resolvedRaceFeatDetail:null,resolvedBgOriginFeatDetail:null,classFeatDetails:{},levelUpFeatDetails:[],classCantrips:[],classInvocations:[]};
 let form!:FormState;
 function Harness(){const[value,setForm]=React.useState<FormState>(()=>projectClassOptionChoices({...initForm(null,new URLSearchParams()),ruleset:'5e',classId:details[0]!.id,classEntryId:'owner0',level:2,hpMax:'30',classes,classOptionContexts:contexts,characterBuild:savedData.characterBuild,chosenOptionals:savedData.chosenOptionals,chosenFeatureChoices:savedData.chosenFeatureChoices},details[0]!, 'owner0',2) as FormState);form=value;
 const derived=useCharacterCreatorDerivedState({...resources,form:value,classDetail:details[0]!});return renderLevelFromContext({...derived,form:value,setForm,classDetail:details[0],step:6,sideSummary:null,setField:()=>{},setLevel:()=>{}} as unknown as CharacterCreatorStepRenderContext).main;}
 await act(async()=>root.render(<Harness/>));
 expect(form.classOptionChoiceConflicts).toEqual({});expect(host.textContent).not.toContain('Multiple options were saved');
 const foreign=savedData.characterBuild.records.find((entry:any)=>entry.kind==='feature'&&entry.source.ownerId==='owner1'&&entry.value.optional);
 const unchanged=await body(form,details[0]!,{isEditing:true,existingClasses:classes,existingProgressionSelectionOccurrences:savedData.progressionSelectionOccurrences,existingAcquisitionLevels:savedData.acquisitionLevels});
 expect((unchanged.characterData as Record<string,any>).characterBuild.records).toContainEqual(foreign);

 const alternate=groups[0]!.options.find((option:any)=>option.name==='Defense');await click(alternate.name);
 const bodyResult=await body(form,details[0]!,{isEditing:true,existingClasses:classes});
 savedData=contexts.reduce((data,context)=>normalizeClassOptionChoices(data,context.detail,context.owner,context.level,false,contexts),{...savedData,...bodyResult.characterData});
 expect(savedData.chosenFeatureChoices[groups[0]!.key]).toEqual([alternate.id]);expect(savedData.chosenFeatureChoices[groups[1]!.key]).toEqual([picks[1].id]);expect(savedData.classOptionChoiceConflicts).toEqual({});
 const reopened=projectClassOptionChoices({...form,chosenFeatureChoices:savedData.chosenFeatureChoices,chosenOptionals:savedData.chosenOptionals},details[0]!, 'owner0',2);
 expect(reopened.classOptionChoiceConflicts).toEqual({});expect(reopened.chosenOptionals).toContain(alternate.names[0]);
});
import { progressionOwnershipProblem } from '@beholden/shared/domain/progressionOwnership';
import { classOptionGroups as lifecycleGroups } from '@beholden/shared/domain/classFeatureChoices';
it.each(groupCases)('saves $ruleset $raw.name $group.name in the editor after creating above its grant and reducing',async({ruleset,raw,group})=>{
 const detail=classGrandToPlayerView(raw) as unknown as ClassDetail;
 const grant=lifecycleGroups(detail,20).find(candidate=>candidate.id===group.id)!;
 const level=grant.level+2,owner=`class_${raw.id}`;
 const hd=Number(detail.hd),hp=hd+(level-1)*(Math.floor(hd/2)+1);
 const names=lifecycleGroups(detail,level).find(candidate=>candidate.id===group.id)!.options[0].names;
 const initialForm={...initForm(null,new URLSearchParams()),ruleset:ruleset as '5e'|'5.5e',classId:raw.id,level,hpMax:String(hp),abilityMethod:'rolled' as const,rolledScores:{str:10,dex:10,con:10,int:10,wis:10,cha:10},chosenOptionals:names};
 const initial=await body(initialForm,detail);
 const data=initial.characterData as Record<string,any>;
 const back=buildClassLevelReduction({classEntryId:owner,classes:data.classes,characterData:data,level,hpMax:initial.hpMax,hpCurrent:initial.hpCurrent});if('error'in back)throw Error(back.error);
 const reduced=back.characterData as Record<string,any>;
 const editForm=projectClassOptionChoices({...initialForm,level:back.level,hpMax:String(back.hpMax),chosenOptionals:reduced.chosenOptionals,chosenFeatureChoices:reduced.chosenFeatureChoices},detail,owner,back.level) as FormState;
 const saved=await body(editForm,detail,{isEditing:true,existingClasses:reduced.classes,existingAcquisitionLevels:reduced.acquisitionLevels,existingProgressionSelectionOccurrences:reduced.progressionSelectionOccurrences,existingHpProgressionHistory:reduced.hpProgressionHistory,existingHpCurrent:back.hpCurrent,existingHpMax:back.hpMax});
 expect(progressionOwnershipProblem(saved.characterData)).toBeNull();
 for(const name of names){expect(saved.characterData.acquisitionLevels[`optional:${name}`]).toBe(grant.level);expect(saved.characterData.progressionSelectionOccurrences).toContainEqual(expect.objectContaining({kind:'optional',valueId:name,classEntryId:owner,classLevel:grant.level}));}
 let current={level:back.level,hpMax:back.hpMax,hpCurrent:back.hpCurrent,characterData:{...reduced,...saved.characterData} as Record<string,any>};
 while(current.level>Math.max(1,grant.level-1)){
  const next=buildClassLevelReduction({classEntryId:owner,classes:current.characterData.classes,characterData:current.characterData,level:current.level,hpMax:current.hpMax,hpCurrent:current.hpCurrent});if('error'in next)throw Error(next.error);current={...next,characterData:next.characterData as Record<string,any>};
 }
 expect(progressionOwnershipProblem(current.characterData)).toBeNull();
 if(grant.level>1){expect(current.characterData.chosenFeatureChoices[grant.key]).toBeUndefined();for(const name of names)expect(current.characterData.acquisitionLevels[`optional:${name}`]).toBeUndefined();}
});
import { buildInitialHpProgressionHistory } from '@beholden/shared/domain/progressionHp';
it.each(groupCases)('saves $ruleset $raw.name $group.name after Level Up, another level, reduction and editor save',async({ruleset,raw,group})=>{
 const detail=classGrandToPlayerView(raw) as unknown as ClassDetail,definition=lifecycleGroups(detail,20).find(candidate=>candidate.id===group.id)!;
 const grant=definition.level,owner='new-owner',hd=Number(detail.hd),gain=Math.floor(hd/2)+1;
 const startLevel=grant===1?1:grant-1,startHp=grant===1?8:hd+(startLevel-1)*gain;
 const startOwner=grant===1?'other':owner;
 const classes=[{id:startOwner,classId:grant===1?'other':raw.id,className:grant===1?'Other':raw.name,level:startLevel}];
 const history=buildInitialHpProgressionHistory({level:startLevel,hitDie:grant===1?8:hd,constitution:10,hpMax:startHp,hpMethod:'average',classEntryId:startOwner});
 const base:Parameters<typeof buildLevelUpPayload>[0]={char:{className:classes[0]!.className,hpMax:startHp,hpCurrent:startHp-3,characterData:{classes,hpProgressionHistory:history}},nextLevel:startLevel+1,nextClassLevel:grant,targetClassEntryId:owner,targetClassId:raw.id,classDetail:detail,classDetailName:raw.name,isAddingClass:grant===1,hpGain:gain,featHpBonus:0,subclass:'',chosenCantrips:[],chosenSpells:[],chosenInvocations:[],chosenExpertise:{},chosenFeatOptions:{},chosenFeatureChoices:{[definition.key]:[definition.options[0].id]},expertiseChoices:[],featChoiceEntries:[],chosenFeatDetail:null,featSourceLabel:'',newFeatures:[],selectedCantripEntries:[],selectedSpellEntries:[],selectedInvocationEntries:[],baseScores:{con:10},asiMode:null,asiStats:{},featAbilityBonuses:{}};
 const first=buildLevelUpPayload(base),firstData=first.characterData as Record<string,any>;
 const second=buildLevelUpPayload({...base,char:{className:base.char.className,hpMax:first.hpMax as number,hpCurrent:first.hpCurrent as number,characterData:firstData},nextLevel:(first.level as number)+1,nextClassLevel:grant+1,isAddingClass:false,chosenFeatureChoices:{}});
 const secondData=second.characterData as Record<string,any>;
 const back=buildClassLevelReduction({classEntryId:owner,classes:secondData.classes,characterData:secondData,level:second.level as number,hpMax:second.hpMax as number,hpCurrent:second.hpCurrent as number});if('error'in back)throw Error(back.error);
 const reduced=back.characterData as Record<string,any>,primary=reduced.classes[0];
 const editorDetail=grant===1?{...detail,id:'other',name:'Other',hd:8,subclasses:null,choices:[],autolevels:[{level:1,features:[],scoreImprovement:false,slots:null,counters:[]}]}:detail;
 const form=projectClassOptionChoices({...initForm(null,new URLSearchParams()),ruleset:ruleset as '5e'|'5.5e',classId:primary.classId,classEntryId:primary.id,level:primary.level,hpMax:String(back.hpMax),characterBuild:reduced.characterBuild,classOptionContexts:grant===1?[{detail:editorDetail,owner:primary.id,level:primary.level},{detail,owner,level:grant}]:[{detail,owner,level:grant}],abilityMethod:'rolled',rolledScores:{str:10,dex:10,con:10,int:10,wis:10,cha:10},chosenOptionals:reduced.chosenOptionals,chosenFeatureChoices:reduced.chosenFeatureChoices},editorDetail,primary.id,primary.level) as FormState;
 const saved=await body(form,editorDetail,{isEditing:true,existingClasses:reduced.classes,existingAcquisitionLevels:reduced.acquisitionLevels,existingProgressionSelectionOccurrences:reduced.progressionSelectionOccurrences,existingHpProgressionHistory:reduced.hpProgressionHistory,existingHpCurrent:back.hpCurrent,existingHpMax:back.hpMax});
 let edited:Record<string,any>={...reduced,...saved.characterData};
 edited=normalizeClassOptionChoices(edited,detail,owner,grant);
 expect(progressionOwnershipProblem(edited)).toBeNull();
 for(const name of lifecycleGroups(detail,grant).find(candidate=>candidate.id===group.id)!.options[0].names){expect(edited.acquisitionLevels[`optional:${name}`]).toBe(grant);expect(edited.progressionSelectionOccurrences).toContainEqual(expect.objectContaining({kind:'optional',valueId:name,classEntryId:owner,classLevel:grant}));}
 const below=buildClassLevelReduction({classEntryId:owner,classes:edited.classes,characterData:edited,level:back.level,hpMax:back.hpMax,hpCurrent:back.hpCurrent});if('error'in below)throw Error(below.error);
 expect((below.characterData.chosenFeatureChoices as any)[definition.key]).toBeUndefined();
 for(const name of lifecycleGroups(detail,grant).find(candidate=>candidate.id===group.id)!.options[0].names)expect((below.characterData.acquisitionLevels as any)[`optional:${name}`]).toBeUndefined();
});
