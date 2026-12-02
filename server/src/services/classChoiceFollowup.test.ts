import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import Database from 'better-sqlite3';
import { normalizeClassFeatChoiceFormat, migrateClassFeatChoiceFormat } from './classFeatChoiceFormat.js';
import { classFeatChoiceDefinitions } from '@beholden/shared/domain/classFeatChoices';
import { normalizeClassOptionChoices } from '@beholden/shared/domain/classFeatureChoices';
const fixture = JSON.parse(fs.readFileSync(new URL('../../../shared/src/testing/fixtures/subclassOptionProgression.json',import.meta.url),'utf8'));
test('raw Champion subclass IDs retain both grants for a saved subclass name through migration',()=>{
 const db=new Database(':memory:');
 try{db.exec('CREATE TABLE compendium_classes(id TEXT,ruleset TEXT,data_json TEXT)');db.prepare('INSERT INTO compendium_classes VALUES (?,?,?)').run('c_fighter','5.5e',JSON.stringify(fixture.c_fighter));
 const definitions=classFeatChoiceDefinitions(fixture.c_fighter,'fighter');
 const first=definitions.find(d=>d.classLevel===1)!,second=definitions.find(d=>d.classLevel===7)!;
 const result=normalizeClassFeatChoiceFormat(db,{classes:[{id:'fighter',classId:'c_fighter',level:7,subclass:'Champion'}],chosenClassFeatIds:{},chosenFeatOptions:{[first.key]:['defense'],[second.key]:['archery']},extraFeatIds:['defense','archery']},'5.5e');
 assert.deepEqual(result.extraFeatIds,['defense','archery']);assert.deepEqual(result.chosenFeatOptions[second.key],['archery']);assert.equal(result.progressionSelectionOccurrences.length,2);
 }finally{db.close();}
});
test('Blessed Strikes exists at seven and retains its granting level at fourteen',()=>{
 const key='classchoice:c_cleric:cc_blessed_strikes';
 for(const level of [7,13,14]){
  const result:Record<string,any>=normalizeClassOptionChoices({chosenFeatureChoices:{[key]:['cco_divine_strike']},chosenOptionals:[]},fixture.c_cleric,'cleric',level);
  assert.equal(result.classFeatureChoiceSources?.[key]?.classLevel,7);
  assert.ok(result.chosenOptionals.includes('Level 7: Blessed Strikes: Divine Strike'));
 }
});
import { classOptionGroups, projectClassOptionChoices } from '@beholden/shared/domain/classFeatureChoices';
import { classFeatureSubclassMatch } from '@beholden/shared/domain/classFeatChoices';
import { buildClassLevelReduction } from '@beholden/shared/domain/progressionReduction';
const optionFixture = JSON.parse(fs.readFileSync(new URL('../../../shared/src/testing/fixtures/classOptionGroups.json',import.meta.url),'utf8'))['5e'];
for (const [firstName,secondName] of [['Fighter','Paladin'],['Fighter','Ranger'],['Paladin','Ranger']]) for (const styles of [['Dueling','Defense'],['Defense','Defense'],['Defense','Dueling'],...(firstName==='Fighter'?[['Archery','Defense']]:[])]) {
 test(`${firstName}/${secondName} ${styles.join('/')} keep independent choices through migration, projection and reduction`,()=>{
  const db = new Database(':memory:');
  try {
   db.exec('CREATE TABLE compendium_classes(id TEXT,ruleset TEXT,data_json TEXT)');
   const details=[firstName,secondName].map(name=>optionFixture.find((entry:any)=>entry.name===name));
   const classes=details.map((detail:any,index:number)=>({id:`owner${index}`,classId:detail.id,className:detail.name,level:2}));
   const groups=details.map((detail:any)=>classOptionGroups(detail,2).find((group:any)=>group.name==='Fighting Style')!);
   const selected=groups.map((group:any,index:number)=>group.options.find((option:any)=>option.name===styles[index])!);
   const keys=groups.map((group:any)=>group.key);
   const original:Record<string,any>={classes,chosenFeatureChoices:Object.fromEntries(keys.map((key:string,index:number)=>[key,[selected[index].id]])),chosenOptionals:[...new Set(selected.flatMap((option:any)=>option.names))],classOptionChoiceConflicts:{'Fighting Style':['obsolete-false-flag']},
    hpProgressionHistory:[{characterLevelBefore:3,characterLevelAfter:4,classEntryId:'owner1',classLevelAfter:2,baseHpMaxBefore:30,baseHpMaxAfter:36,levelHpGain:6,hpMethod:'average',hitDieResult:null,constitutionBefore:10,constitutionAfter:10,constitutionHpAdjustment:0}]};
   details.forEach((detail:any)=>db.prepare('INSERT INTO compendium_classes VALUES (?,?,?)').run(detail.id,'5e',JSON.stringify(detail)));
   const normalized=normalizeClassFeatChoiceFormat(db,original,'5e');
   assert.deepEqual(normalized.classOptionChoiceConflicts,{});
   assert.deepEqual(normalized.chosenFeatureChoices,original.chosenFeatureChoices);
   assert.deepEqual(new Set(normalized.chosenOptionals),new Set(original.chosenOptionals));
   const projected=projectClassOptionChoices(normalized,details[0],'owner0',2);
   for(const option of groups[0]!.options)assert.equal(option.names.every((name:string)=>projected.chosenOptionals.includes(name)),option.id===selected[0].id);
   const edit=normalizeClassOptionChoices(projected,details[0],'owner0',2,true);
   const saved=normalizeClassFeatChoiceFormat(db,edit,'5e');
   assert.deepEqual(saved.chosenFeatureChoices,original.chosenFeatureChoices);assert.deepEqual(saved.classOptionChoiceConflicts,{});
   const back=buildClassLevelReduction({classEntryId:'owner1',classes,characterData:saved,level:4,hpMax:36,hpCurrent:26});
   if('error'in back)throw Error(back.error);
   assert.deepEqual((back.characterData.chosenFeatureChoices as any)[keys[0]],[selected[0].id]);
   assert.equal((back.characterData.chosenFeatureChoices as any)[keys[1]],undefined);
   assert.deepEqual(new Set(back.characterData.chosenOptionals as string[]),new Set(selected[0].names));
  } finally {db.close();}
 });
}
for(const selected of ['Champion','sc_fighter_champion',{name:'Champion'}])test(`subclass identity ${JSON.stringify(selected)} matches raw IDs`,()=>{
 assert.equal(classFeatureSubclassMatch(fixture.c_fighter,'sc_fighter_champion',selected),true);
 assert.equal(classFeatureSubclassMatch(fixture.c_fighter,'sc_fighter_champion','Battle Master'),false);
 assert.equal(classFeatureSubclassMatch(fixture.c_fighter,'sc_fighter_eldritch_knight','Eldritch Knight'),true);
 assert.equal(classFeatureSubclassMatch(fixture.c_fighter,'sc_fighter_champion','Unknown Custom Subclass'),undefined);
 const defs=classFeatChoiceDefinitions(fixture.c_fighter,'fighter','Unknown Custom Subclass');assert.ok(defs.some(def=>def.classLevel===7));
});
test('Blessed Strikes repairs level-fourteen sources and reduces only with level seven',()=>{
 const detail=fixture.c_cleric,key='classchoice:c_cleric:cc_blessed_strikes';
 const classes=[{id:'cleric',classId:detail.id,className:'Cleric',level:14}];
 const original:Record<string,any>={classes,chosenFeatureChoices:{[key]:['cco_divine_strike']},chosenOptionals:[],classFeatureChoiceSources:{[key]:{classEntryId:'cleric',classLevel:14}},hpProgressionHistory:[{characterLevelBefore:13,characterLevelAfter:14,classEntryId:'cleric',classLevelAfter:14,baseHpMaxBefore:80,baseHpMaxAfter:85,levelHpGain:5,hpMethod:'average',hitDieResult:null,constitutionBefore:10,constitutionAfter:10,constitutionHpAdjustment:0}]};
 const normalized=normalizeClassOptionChoices(original,detail,'cleric',14);
 assert.equal(normalized.classFeatureChoiceSources[key].classLevel,7);
 const back=buildClassLevelReduction({classEntryId:'cleric',classes,characterData:normalized,level:14,hpMax:85,hpCurrent:75});
 if('error'in back)throw Error(back.error);assert.deepEqual((back.characterData.chosenFeatureChoices as any)[key],['cco_divine_strike']);
 const at13:Record<string,any>=normalizeClassOptionChoices(back.characterData,detail,'cleric',13);
 assert.ok(!at13.chosenOptionals.some((name:string)=>name.startsWith('Level 14:')));
 const at7=normalizeClassOptionChoices({...normalized,classes:[{...classes[0]!,level:7}],hpProgressionHistory:[{characterLevelBefore:6,characterLevelAfter:7,classEntryId:'cleric',classLevelAfter:7,baseHpMaxBefore:40,baseHpMaxAfter:45,levelHpGain:5,hpMethod:'average',hitDieResult:null,constitutionBefore:10,constitutionAfter:10,constitutionHpAdjustment:0}]},detail,'cleric',7);
 const reduced=buildClassLevelReduction({classEntryId:'cleric',classes:at7.classes,characterData:at7,level:7,hpMax:45,hpCurrent:35});if('error'in reduced)throw Error(reduced.error);assert.equal((reduced.characterData.chosenFeatureChoices as any)[key],undefined);
});
test('ambiguous legacy multiclass styles are preserved until ownership can be inferred or chosen',()=>{
 const db=new Database(':memory:');try{
 db.exec('CREATE TABLE compendium_classes(id TEXT,ruleset TEXT,data_json TEXT)');
 const details=['Fighter','Paladin'].map(name=>optionFixture.find((entry:any)=>entry.name===name));details.forEach((detail:any)=>db.prepare('INSERT INTO compendium_classes VALUES (?,?,?)').run(detail.id,'5e',JSON.stringify(detail)));
 const classes=details.map((detail:any,index:number)=>({id:`owner${index}`,classId:detail.id,className:detail.name,level:2}));
 const groups=details.map((detail:any)=>classOptionGroups(detail,2).find(group=>group.name==='Fighting Style')!);
 const dueling=groups[0]!.options.find((option:any)=>option.name==='Dueling'),defense=groups[1]!.options.find((option:any)=>option.name==='Defense');
 const original={classes,chosenOptionals:[...dueling.names,...defense.names],chosenFeatureChoices:{[groups[1]!.key]:[defense.id]}};
 const inferred=normalizeClassFeatChoiceFormat(db,original,'5e');
 assert.ok(inferred.chosenOptionals.includes(dueling.names[0]));assert.deepEqual(inferred.chosenFeatureChoices[groups[0]!.key],[dueling.id]);
 const ambiguous=normalizeClassFeatChoiceFormat(db,{classes,chosenOptionals:dueling.names,chosenFeatureChoices:{},progressionSelectionOccurrences:[{occurrenceId:'repair-dueling',kind:'optional',valueId:dueling.names[0],sourceKey:'baseline:beta-repair',classEntryId:null,classLevel:null}]},'5e');
 assert.ok(ambiguous.chosenOptionals.includes(dueling.names[0]));assert.ok(Object.keys(ambiguous.classOptionChoiceConflicts??{}).length>0);
 const fighterDefense=groups[0]!.options.find((pick:any)=>pick.name==='Defense');
 const explicit=normalizeClassOptionChoices({...ambiguous,chosenOptionals:fighterDefense.names},details[0],'owner0',2,true,details.map((detail:any,index:number)=>({detail,owner:`owner${index}`,level:2})));
 const resolved=normalizeClassFeatChoiceFormat(db,explicit,'5e');
 const paladinDueling=groups[1]!.options.find((pick:any)=>pick.name==='Dueling');
 assert.deepEqual(resolved.chosenFeatureChoices[groups[0]!.key],[fighterDefense.id]);assert.deepEqual(resolved.chosenFeatureChoices[groups[1]!.key],[paladinDueling.id]);assert.deepEqual(resolved.unresolvedClassOptionNames,[]);
 assert.equal(resolved.progressionSelectionOccurrences.filter((entry:any)=>entry.valueId===dueling.names[0]).length,1);
 assert.equal(resolved.progressionSelectionOccurrences.find((entry:any)=>entry.valueId===dueling.names[0]).classEntryId,'owner1');
 const reducible={...resolved,hpProgressionHistory:[{characterLevelBefore:3,characterLevelAfter:4,classEntryId:'owner1',classLevelAfter:2,baseHpMaxBefore:30,baseHpMaxAfter:36,levelHpGain:6,hpMethod:'average',hitDieResult:null,constitutionBefore:10,constitutionAfter:10,constitutionHpAdjustment:0}]};
 const reduced=buildClassLevelReduction({classEntryId:'owner1',classes,characterData:reducible,level:4,hpMax:36,hpCurrent:26});if('error'in reduced)throw Error(reduced.error);
 const reopened=normalizeClassFeatChoiceFormat(db,reduced.characterData,'5e');
 assert.ok(!reopened.chosenOptionals.includes(dueling.names[0]));assert.deepEqual(reopened.unresolvedClassOptionNames,[]);

 db.exec('CREATE TABLE user_characters(id TEXT,ruleset TEXT,character_data_json TEXT)');
 db.prepare('INSERT INTO user_characters VALUES (?,?,?)').run('legacy','5e',JSON.stringify({classes,chosenOptionals:dueling.names,chosenFeatureChoices:{}}));
 migrateClassFeatChoiceFormat(db);
 const migrated=JSON.parse((db.prepare("SELECT character_data_json FROM user_characters WHERE id='legacy'").get() as any).character_data_json);
 assert.ok(migrated.chosenOptionals.includes(dueling.names[0]));assert.ok(migrated.unresolvedClassOptionNames.includes(dueling.names[0]));

 }finally{db.close();}
});
test('removing every owned Warlock invocation clears its canonical selection too',()=>{
 const classes=[{id:'warlock',classId:'c_warlock',className:'Warlock',level:5}];
 const data={classes,classSpellSelections:{warlock:{chosenInvocations:['ascendant']}},progressionSelectionOccurrences:[{occurrenceId:'ascendant',kind:'invocation',valueId:'ascendant',sourceKey:'class:warlock:invocations',classEntryId:'warlock',classLevel:5}],hpProgressionHistory:[{characterLevelBefore:4,characterLevelAfter:5,classEntryId:'warlock',classLevelAfter:5,baseHpMaxBefore:30,baseHpMaxAfter:35,levelHpGain:5,hpMethod:'average',hitDieResult:null,constitutionBefore:10,constitutionAfter:10,constitutionHpAdjustment:0}]};
 const result=buildClassLevelReduction({classEntryId:'warlock',classes,characterData:data,level:5,hpMax:35,hpCurrent:25});if('error'in result)throw Error(result.error);
 assert.deepEqual((result.characterData.classSpellSelections as any).warlock.chosenInvocations,[]);
});

test('resolving a single-class conflict discards rejected ownerless grants permanently',()=>{
 const detail=optionFixture.find((entry:any)=>entry.name==='Fighter');
 const group=classOptionGroups(detail,2).find(group=>group.name==='Fighting Style')!;
 const defense=group.options.find((option:any)=>option.name==='Defense'),archery=group.options.find((option:any)=>option.name==='Archery');
 const data={classes:[{id:'fighter',classId:detail.id,level:2}],chosenFeatureChoices:{[group.key]:[defense.id]},chosenOptionals:[...defense.names,...archery.names],unresolvedClassOptionNames:archery.names,
 progressionSelectionOccurrences:[{occurrenceId:'legacy-archery',kind:'optional',valueId:archery.names[0],sourceKey:'baseline:beta-repair',classEntryId:null,classLevel:null}]};
 const resolved=normalizeClassOptionChoices<Record<string,any>>({...data,chosenOptionals:defense.names},detail,'fighter',2,true);
 const reopened=normalizeClassOptionChoices(resolved,detail,'fighter',2);
 assert.deepEqual(reopened.chosenOptionals,defense.names);
 assert.deepEqual(reopened.unresolvedClassOptionNames,[]);
 assert.deepEqual(reopened.classOptionChoiceConflicts,{});
 assert.ok(!reopened.progressionSelectionOccurrences.some((entry:any)=>entry.valueId===archery.names[0]));
});

test('Warlock reduction revokes sheet powers and keeps other class grants',()=>{
 const classes=[{id:'warlock',classId:'c_warlock',className:'Warlock',level:5},{id:'wizard',classId:'c_wizard',className:'Wizard',level:1}];
 const history=[{characterLevelBefore:5,characterLevelAfter:6,classEntryId:'warlock',classLevelAfter:5,baseHpMaxBefore:36,baseHpMaxAfter:41,levelHpGain:5,hpMethod:'average',hitDieResult:null,constitutionBefore:10,constitutionAfter:10,constitutionHpAdjustment:0}];
 const data={classes,hpProgressionHistory:history,classSpellSelections:{warlock:{chosenInvocations:['ascendant','agonizing']},wizard:{chosenInvocations:['other']}},
 progressionSelectionOccurrences:[{occurrenceId:'ascendant',kind:'invocation',valueId:'ascendant',sourceKey:'class:warlock:invocations',classEntryId:'warlock',classLevel:5},{occurrenceId:'agonizing',kind:'invocation',valueId:'agonizing',sourceKey:'class:warlock:invocations',classEntryId:'warlock',classLevel:5}],
 proficiencies:{invocations:[{id:'ascendant',name:'Ascendant Step',source:'Warlock',level:5},{id:'agonizing',name:'Agonizing Blast',source:'Warlock',level:5},{id:'other',name:'Other',source:'Wizard',classEntryId:'wizard',level:1}],spells:[{id:'levitate',name:'Levitate',source:'Ascendant Step'},{id:'shield',name:'Shield',source:'Wizard'}]}};
 const back=buildClassLevelReduction({classEntryId:'warlock',classes,characterData:data,level:6,hpMax:41,hpCurrent:31});if('error'in back)throw Error(back.error);
 assert.deepEqual((back.characterData.proficiencies as any).invocations.map((entry:any)=>entry.id),['other']);
 assert.deepEqual((back.characterData.proficiencies as any).spells.map((entry:any)=>entry.id),['shield']);
 assert.deepEqual((back.characterData.classSpellSelections as any).wizard,{chosenInvocations:['other']});
 const unknown={...data,progressionSelectionOccurrences:data.progressionSelectionOccurrences.map(entry=>({...entry,classLevel:null}))};
 const retained=buildClassLevelReduction({classEntryId:'warlock',classes,characterData:unknown,level:6,hpMax:41,hpCurrent:31,invocationDetails:[{id:'ascendant',prerequisite:{level:5}},{id:'agonizing',prerequisite:{level:2}}]});if('error'in retained)throw Error(retained.error);
 assert.deepEqual((retained.characterData.classSpellSelections as any).warlock.chosenInvocations,['agonizing']);
 assert.deepEqual((retained.characterData.proficiencies as any).invocations.map((entry:any)=>entry.id),['agonizing','other']);
 assert.equal((retained.characterData.proficiencies as any).invocations[0].level,null);
});
