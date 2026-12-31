// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { withCharacterBuild } from "@beholden/shared/domain/characterBuildView";
import { useCharacterData } from './useCharacterData';
import { buildDisplayPlayerFeatures } from '@/domain/character/characterFeatures';
const mocks=vi.hoisted(()=>({char:null as any,api:vi.fn()}));
vi.mock('./useCharacterSnapshot',()=>({useCharacterSnapshot:()=>({char:mocks.char,loading:false})}));
vi.mock('@/services/api',()=>({api:mocks.api}));
vi.mock('@/services/compendiumApi',()=>({fetchGrandClassDetail:async()=>({id:'c_warlock',name:'Warlock',autolevels:[]}),fetchGrandSpeciesDetail:async()=>null,fetchGrandBackgroundDetail:async()=>null}));

it('does not load removed invocation effects from stale sheet proficiency tags',async()=>{
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 const data={classes:[{id:'warlock',classId:'c_warlock',className:'Warlock',level:4}],classSpellSelections:{warlock:{chosenInvocations:['armor']}},proficiencies:{invocations:[{id:'ascendant',name:'Ascendant Step',source:'Warlock',level:5},{id:'agonizing',name:'Agonizing Blast',source:'Warlock',level:5},{id:'armor',name:'Armor of Shadows',source:'Warlock',level:2}]}};
 const current=withCharacterBuild({...data,proficiencies:{invocations:[{id:'armor',name:'Armor of Shadows',source:'Warlock',classEntryId:'warlock'}]}},{classes:[]});
 mocks.char={id:'hero',level:4,ruleset:'5.5e',characterData:{...current,proficiencies:data.proficiencies}};
 mocks.api.mockResolvedValue([{id:'ascendant',name:'Ascendant Step',text:'At-will Levitate',effects:[{type:'spell',spell:'Levitate'}]},{id:'agonizing',name:'Agonizing Blast',text:'Add Charisma to Eldritch Blast',effects:[{type:'damage_bonus',amount:3}]},{id:'armor',name:'Armor of Shadows',text:'At-will Mage Armor'}]);
 let result!:ReturnType<typeof useCharacterData>;
 function Harness(){result=useCharacterData('hero');return null;}
 const root=createRoot(document.createElement('div'));
 try{await act(async()=>root.render(<Harness/>));expect(result.invocationDetails.map(entry=>entry.id)).toEqual(['armor']);}
 finally{await act(async()=>root.unmount());vi.unstubAllGlobals();}
});

it('says the details are ready only when every load succeeded, so a half-loaded sheet is never reported',async()=>{
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 let answer!:(value:unknown)=>void;let refuse!:(cause:unknown)=>void;
 mocks.api.mockImplementation(()=>new Promise((yes,no)=>{answer=yes;refuse=no;}));
 mocks.char={id:'hero',level:4,ruleset:'5.5e',characterData:{extraFeatIds:['tough']}};
 let result!:ReturnType<typeof useCharacterData>;
 function Harness(){result=useCharacterData('hero');return null;}
 const root=createRoot(document.createElement('div'));
 try{
  await act(async()=>root.render(<Harness/>));
  expect(result.detailsReady).toBe(false);
  await act(async()=>refuse(new Error('offline')));
  expect(result.detailsReady).toBe(false);
  mocks.char={...mocks.char,characterData:{extraFeatIds:['tough','alert']}};
  await act(async()=>root.render(<Harness/>));
  await act(async()=>answer({rows:[{id:'tough',feat:{name:'Tough'}}]}));
  expect(result.detailsReady).toBe(true);
  expect(result.extraFeatDetails).toHaveLength(1);
 }finally{await act(async()=>root.unmount());vi.unstubAllGlobals();}
});

it("reads invocations of the character's own edition, with their effects, again when the edition changes",async()=>{
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 // Both editions have an invocation with this id, and they do different things.
 const effects={'5e':[{type:'damage_bonus',amount:'cha'}],'5.5e':[{type:'damage_bonus',amount:'cha',spell:'chosen'}]};
 mocks.api.mockReset().mockImplementation(async(url:string)=>{
  const edition=new URL(url,'http://x').searchParams.get('ruleset') as '5e'|'5.5e';
  return [{id:'agonizing',name:'Agonizing Blast',text:'Text of '+edition,effects:effects[edition]}];
 });
 const characterData={classSpellSelections:{warlock:{chosenInvocations:['agonizing']}}};
 let result!:ReturnType<typeof useCharacterData>;
 function Harness(){result=useCharacterData('hero');return null;}
 const root=createRoot(document.createElement('div'));
 try{
  for(const ruleset of ['5e','5.5e'] as const){
   mocks.char={id:'hero',level:4,ruleset,characterData};
   await act(async()=>root.render(<Harness/>));
   expect(result.invocationDetails).toEqual([{id:'agonizing',name:'Agonizing Blast',text:'Text of '+ruleset,effects:effects[ruleset]}]);
   expect(result.detailsReady).toBe(true);
  }
  const params=mocks.api.mock.calls.map(([url])=>Object.fromEntries(new URL(url,'http://x').searchParams));
  expect(params).toEqual(['5e','5.5e'].map((ruleset)=>({kind:'invocation',limit:'1000',includeText:'1',ruleset})));
 }finally{await act(async()=>root.unmount());vi.unstubAllGlobals();}
});

it('gives every picked Metamagic option its own card, with its rules, and no card to the others',async()=>{
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 mocks.api.mockReset().mockImplementation(async(url:string)=>{
  expect(new URL(url,'http://x').searchParams.get('kind')).toBe('metamagic');
  return ['Careful','Subtle','Twinned'].map((name)=>({id:`ct_${name.toLowerCase()}`,name:`Metamagic: ${name} Spell`,text:`Rules of ${name}`}));
 });
 mocks.char={id:'hero',level:3,ruleset:'5e',characterData:{chosenFeatureChoices:{'class:c-sorcerer:subclass:wild-magic:feature:metamagic:metamagic':['ct_careful','ct_twinned']}}};
 let result!:ReturnType<typeof useCharacterData>;
 function Harness(){result=useCharacterData('hero');return null;}
 const root=createRoot(document.createElement('div'));
 try{
  await act(async()=>root.render(<Harness/>));
  expect(result.detailsReady).toBe(true);
  const cards=buildDisplayPlayerFeatures({charData:result.characterData,characterLevel:3,classLevel:3,classDetail:null,raceDetail:null,backgroundDetail:null,bgOriginFeatDetail:null,raceFeatDetail:null,levelUpFeatDetails:[],invocationDetails:result.invocationDetails});
  expect(cards.map(({id,name,text})=>({id,name,text}))).toEqual([
   {id:'metamagic:ct_careful',name:'Metamagic: Careful Spell',text:'Rules of Careful'},
   {id:'metamagic:ct_twinned',name:'Metamagic: Twinned Spell',text:'Rules of Twinned'},
  ]);
 }finally{await act(async()=>root.unmount());vi.unstubAllGlobals();}
});

it('gives picked maneuvers their own cards, those of a feat too, once each',async()=>{
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 mocks.api.mockReset().mockImplementation(async(url:string)=>{
  expect(new URL(url,'http://x').searchParams.get('kind')).toBe('maneuver');
  return ['Parry','Rally','Riposte'].map((name)=>({id:`ct_${name.toLowerCase()}`,name,text:`Rules of ${name}`}));
 });
 // The Battle Master's pick is saved by id with a copy of its name; Martial Adept saves names only.
 mocks.char={id:'hero',level:4,ruleset:'5e',characterData:{
  chosenFeatureChoices:{'class:c-fighter:subclass:battle-master:feature:combat-superiority:maneuvers':['ct_parry'],'class:c-fighter:subclass:battle-master:feature:combat-superiority:maneuvers:ability':['str']},
  proficiencies:{maneuvers:[{id:'ct_parry',name:'Parry',source:'Combat Superiority'},{name:'Riposte',source:'Martial Adept'}]}}};
 let result!:ReturnType<typeof useCharacterData>;
 function Harness(){result=useCharacterData('hero');return null;}
 const root=createRoot(document.createElement('div'));
 try{
  await act(async()=>root.render(<Harness/>));
  expect(result.detailsReady).toBe(true);
  expect(result.invocationDetails.map(({id,text,talentKind})=>[id,text,talentKind])).toEqual([['ct_parry','Rules of Parry','maneuver'],['ct_riposte','Rules of Riposte','maneuver']]);
 }finally{await act(async()=>root.unmount());vi.unstubAllGlobals();}
});
