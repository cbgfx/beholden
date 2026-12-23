// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { withCharacterBuild } from "@beholden/shared/domain/characterBuildView";
import { useCharacterData } from './useCharacterData';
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
