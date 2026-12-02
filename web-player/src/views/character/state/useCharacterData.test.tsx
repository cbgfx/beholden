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
