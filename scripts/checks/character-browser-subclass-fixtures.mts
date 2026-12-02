import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { buildInitialHpProgressionHistory } from "../../shared/src/domain/progressionHp.ts";
const origin=process.argv[2]!;
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const login=await fetch(`${origin}/api/auth/login`,{method:"POST",headers:{"content-type":"application/json",origin},body:JSON.stringify({username:"browser-tester",password:"disposable-browser-test"})});
assert.equal(login.status,200);const auth=await login.json() as any,cookie=login.headers.get("set-cookie")!.split(";")[0]!;
async function api(url:string,body?:any){const r=await fetch(origin+url,{method:body?"POST":"GET",headers:{cookie,origin,"content-type":"application/json","X-Beholden-CSRF":auth.csrfToken},...(body?{body:JSON.stringify(body)}:{})});const d=await r.json() as any;if(!r.ok)throw Error(`${r.status} ${url} ${JSON.stringify(d)}`);return d}
const list=await api("/api/me/characters");
let baseline=list.find((c:any)=>c.sheet.name==='Chrome Warlock baseline');
if (!baseline && process.argv[3]) { const saved=JSON.parse(fs.readFileSync(process.argv[3],"utf8")); baseline=await api("/api/me/characters",{...saved.sheet,...saved.live,characterData:saved.characterData}); }
const base=await api(`/api/me/characters/${baseline.id}`);
const source=JSON.parse(fs.readFileSync(path.resolve('shared/src/srd/default_compendium_5.5e.json'),'utf8'));
const spell=(name:string)=>source.spells.find((entry:any)=>entry.name===name);
const choices=JSON.parse(fs.readFileSync(path.resolve('shared/src/testing/fixtures/characterChoices.json'),'utf8'));
const classes:any[]=[];
for(const [rule,cid] of [['5e','c_fighter'],['5e','c_rogue'],['5.5e','c_fighter']]) {
 const cls=structuredClone(choices[rule].find((entry:any)=>entry.id===cid));cls.id=`c_acceptance_${cid}_${rule.replace('.','_')}`;cls.ruleset=rule;cls.descriptions=['Subclass spell capacity acceptance fixture'];cls.proficiencies=source.classes.find((entry:any)=>entry.id===cid).proficiencies;
 for(const [id,sub] of Object.entries(cls.subclasses.options) as Array<[string,any]>) if(id.includes('eldritch_knight')||id.includes('arcane_trickster')) {
   // The existing regression fixture ends at five. Add the rules' level-ten
   // milestone so a level-one spell-slot row cannot impersonate a cantrip grant.
   sub.spellcasting.progression.push({level:7,prepared:5,slots:[4,2]},{level:10,cantrips:3,prepared:7,slots:[4,3]});
 }
 for (const row of cls.levels) row.features=(row.features??[]).filter((feature:any)=>!feature.subclass || cls.subclasses.options[feature.subclass]);
 classes.push(cls);
}
const form=new FormData();form.append('file',new Blob([JSON.stringify({...source,classes,monsters:[],items:[],spells:source.spells.filter((entry:any)=>['Mage Hand','Minor Illusion','Prestidigitation'].includes(entry.name)).map((entry:any)=>({...entry,ruleset:'5e'})),classTalents:[],species:[],backgrounds:[],feats:[]})],{type:'application/json'}),'subclass-capacity-fixtures.json');
const imported=await fetch(origin+'/api/compendium/native/import',{method:'POST',headers:{cookie,origin,'X-Beholden-CSRF':auth.csrfToken},body:form});assert.equal(imported.status,200,await imported.clone().text());
const results:any[]=[];
for(const cls of classes){
 const level=10,owner=`class_${cls.id}`,subclass=Object.keys(cls.subclasses.options).find(key=>key.includes('eldritch_knight')||key.includes('arcane_trickster'))!;
 const spells=['Mage Hand','Minor Illusion','Prestidigitation'].map(name=>spell(name));
 const hpMax=cls.hitDie+(level-1)*(Math.floor(cls.hitDie/2)+1)+level*3;
 const data:any={...base.characterData,characterBuild:undefined,classes:[{id:owner,classId:cls.id,className:cls.name,level,subclass}],chosenFeatureChoices:{},chosenFeatOptions:{},chosenClassFeatIds:{},chosenBgOriginFeatId:null,chosenRaceFeatId:null,chosenLevelUpFeats:[],chosenSkills:[],chosenCantrips:spells.map((s:any)=>s.id),chosenInvocations:[],chosenSpells:[],chosenWeaponMasteries:[],classSpellSelections:{[owner]:{chosenCantrips:spells.map((s:any)=>s.id),chosenSpells:[],chosenInvocations:[]}},progressionSelectionOccurrences:[],progressionHpEffects:[],extraFeatIds:[],classFeatureChoiceSources:{},hpProgressionHistory:buildInitialHpProgressionHistory({level,hitDie:cls.hitDie,constitution:16,hpMax,classEntryId:owner,hpMethod:'average'}),proficiencies:{spells:spells.map((s:any)=>({id:s.id,name:s.name,level:0,source:cls.name,classEntryId:owner})),languages:[]}};
 const created=await api('/api/me/characters',{...base.sheet,name:`Chrome ${cls.ruleset} ${subclass}`,ruleset:cls.ruleset,className:cls.name,level,hpMax,hpCurrent:hpMax-4,characterData:data});results.push({id:created.id,ruleset:cls.ruleset,owner,subclass});
}
console.log(JSON.stringify(results));
