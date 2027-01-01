import assert from "node:assert/strict";
import test from "node:test";
import { applyCharacterBuildCommand, characterBuildProblem, projectCharacterBuild, reconcileCharacterBuild, stripCharacterBuildViews, type CharacterBuild } from "@beholden/shared/domain/characterBuild";
import { characterBuildFromView, withCharacterBuild } from "@beholden/shared/domain/characterBuildView";
import fs from "node:fs";
import { buildClassLevelReduction } from "@beholden/shared/domain/progressionReduction";

function fixture(): CharacterBuild {
  return { version: 1, classes: [{ id: "fighter", classId: "c_fighter", level: 7, subclass: "champion" }, { id: "paladin", classId: "c_paladin", level: 2 }], hpHistory: [], changes: [], records: [
    { id: "fighter-style", kind: "selection", source: { kind: "class", ownerId: "fighter", featureId: "style", classLevel: 1 }, slot: { field: "chosenFeatOptions", key: "fighter-style" }, value: ["defense"] },
    { id: "fighter-defense", kind: "feat", source: { kind: "class", ownerId: "fighter", featureId: "style", classLevel: 1 }, parentId: "fighter-style", parentValue: "defense", value: { featId: "defense" } },
    { id: "champion-style", kind: "feat", source: { kind: "class", ownerId: "fighter", featureId: "extra-style", classLevel: 7, subclassId: "champion" }, value: { featId: "archery" } },
    { id: "paladin-style", kind: "feat", source: { kind: "class", ownerId: "paladin", featureId: "style", classLevel: 2 }, value: { featId: "defense" } },
    { id: "sheet-feat", kind: "feat", source: { kind: "sheet", ownerId: "sheet" }, value: { featId: "alert" } },
  ] };
}
test("one class's reduction and removal never revoke another class's copy or sheet feat", () => {
  let build = applyCharacterBuildCommand(fixture(), { type: "reduce-class", classEntryId: "fighter" });
  assert.ok(!build.records.some((entry) => entry.id === "champion-style"));
  assert.ok(build.records.some((entry) => entry.id === "paladin-style"));
  for (let level = 6; level > 0; level--) build = applyCharacterBuildCommand(build, { type: "reduce-class", classEntryId: "fighter" });
  assert.deepEqual(build.records.map((entry) => entry.id), ["paladin-style", "sheet-feat"]);
  assert.deepEqual(projectCharacterBuild({ characterBuild: build }).extraFeatIds, ["defense", "alert"]);
});
test("changing a subclass revokes its grants, while renaming a display label changes no ownership", () => {
  const original = fixture();
  const build = applyCharacterBuildCommand(original, { type: "set-classes", classes: original.classes.map((entry) => entry.id === "fighter" ? { ...entry, className: "Renamed", subclass: "battle-master" } : entry) });
  assert.ok(!build.records.some((entry) => entry.id === "champion-style"));
  assert.ok(build.records.some((entry) => entry.id === "fighter-defense"));
});
test("swapping a style revokes its dependent powers and reduction restores the exact previous grant", () => {
  const original = fixture();
  const current = original.records[0]!;
  const swapped = applyCharacterBuildCommand(original, { type: "set-record", record: { ...current, value: ["dueling"] }, at: { classEntryId: "fighter", classLevel: 7 } });
  assert.ok(!swapped.records.some((entry) => entry.id === "fighter-defense"));
  const back = applyCharacterBuildCommand(swapped, { type: "reduce-class", classEntryId: "fighter" });
  assert.deepEqual(back.records.find((entry) => entry.id === "fighter-style")?.value, ["defense"]);
  assert.ok(back.records.some((entry) => entry.id === "fighter-defense"));
});
test("removing an invocation transitively removes its feat and proficiency effects", () => {
  const build = fixture();
  build.records.push({ id: "invocation", kind: "invocation", source: { kind: "class", ownerId: "fighter", classLevel: 5 }, value: "lessons" },
    { id: "learned-feat", kind: "feat", source: { kind: "class", ownerId: "fighter", classLevel: 5 }, parentId: "invocation", value: { featId: "skilled" } },
    { id: "skill", kind: "proficiency", source: { kind: "class", ownerId: "fighter", classLevel: 5 }, parentId: "learned-feat", value: { category: "skills", entry: { name: "Arcana", source: "Skilled" } } });
  const next = applyCharacterBuildCommand(build, { type: "remove-record", id: "invocation" });
  assert.ok(!next.records.some((entry) => ["invocation", "learned-feat", "skill"].includes(entry.id)));
});
test("persisted builds have no competing choice, proficiency or acquisition fields", () => {
  const data = { inventory: [{ name: "Sword" }], biography: "Keep", characterBuild: fixture(), chosenOptionals: ["bogus"], extraFeatIds: ["bogus"], proficiencies: { armor: ["bogus"] } };
  const stored = stripCharacterBuildViews(data);
  assert.deepEqual(Object.keys(stored).sort(), ["biography", "characterBuild", "inventory"]);
  const read = projectCharacterBuild(stored) as Record<string, any>;
  assert.deepEqual(read.extraFeatIds, ["defense", "archery", "alert"]);
  assert.deepEqual(read.inventory, data.inventory);
  assert.deepEqual(read.chosenOptionals, []);
});
test("dangling, inactive, cyclic and duplicate ownership is rejected instead of inferred", () => {
  for (const edit of [
    (build: CharacterBuild) => { build.records[0]!.parentId = "missing"; },
    (build: CharacterBuild) => { build.records[0]!.parentId = "fighter-defense"; },
    (build: CharacterBuild) => { build.records[1]!.parentValue = "not-selected"; },
    (build: CharacterBuild) => { build.records.push(build.records[0]!); },
    (build: CharacterBuild) => { build.records[0]!.source.ownerId = "missing"; },
  ]) { const build = fixture(); edit(build); assert.ok(characterBuildProblem(build)); }
});
test("view encoding uses option IDs and their first grant level, ignoring stale named copies", () => {
  const detail = { id: "cleric", levels: [{ level: 7, features: [{ id: "strike", name: "Divine Strike" }, { id: "potent", name: "Potent Spellcasting" }] }, { level: 14, features: [{ id: "improved", name: "Improved Divine Strike" }] }], choices: [{ id: "strikes", name: "Blessed Strikes", options: [{ id: "divine", features: ["strike", "improved"] }, { id: "potent", features: ["potent"] }] }] };
  const build = characterBuildFromView({ classes: [{ id: "cleric", classId: "cleric", level: 14 }], chosenFeatureChoices: { "classchoice:cleric:strikes": ["divine"] }, chosenOptionals: ["WRONG"], classFeatureChoiceSources: { "classchoice:cleric:strikes": { classLevel: 14 } } }, { classes: [{ owner: "cleric", detail, level: 14 }] });
  const decision = build.records.find((entry) => entry.kind === "selection")!;
  assert.equal(decision.source.classLevel, 7);
  const at13 = applyCharacterBuildCommand(build, { type: "reduce-class", classEntryId: "cleric" });
  assert.deepEqual((projectCharacterBuild({ characterBuild: at13 }) as any).chosenOptionals, ["Divine Strike"]);
  let at6 = at13;
  for (let level = 13; level > 6; level--) at6 = applyCharacterBuildCommand(at6, { type: "reduce-class", classEntryId: "cleric" });
  assert.deepEqual((projectCharacterBuild({ characterBuild: at6 }) as any).chosenOptionals, []);
});

test("reducing a repeated invocation removes only that instance's selected feat and powers", () => {
  const data = { classes: [{ id: "warlock", classId: "warlock", level: 3 }],
    classSpellSelections: { warlock: { chosenInvocations: ["lessons", "lessons"] } },
    chosenFeatOptions: { "invocation:lessons-feat": ["alert", "lucky"] }, extraFeatIds: ["alert", "lucky"],
    progressionSelectionOccurrences: [2,3].map(level=>({occurrenceId:`lessons-${level}`,kind:"invocation",valueId:"lessons",classEntryId:"warlock",classLevel:level,characterLevel:level,acquisitionSource:"level-up"})),
    proficiencies:{skills:[{name:"Arcana",source:"Lucky",featId:"lucky"}]},
  };
  const build = characterBuildFromView(data, { classes: [{ owner: "warlock", level: 3, detail: { id: "warlock", levels: [] } }],
    talents: [{ id: "lessons", prerequisite: { level: 2 }, repeatable: true, effects: [{ type: "feat_choice", mode: "learn", choiceId: "lessons-feat", count: { kind: "fixed", value: 1 } }] }] });
  const back = applyCharacterBuildCommand(build, { type: "reduce-class", classEntryId: "warlock" });
  const read = projectCharacterBuild({ characterBuild: back });
  assert.deepEqual(read.classSpellSelections.warlock.chosenInvocations, ["lessons"]);
  assert.deepEqual(read.chosenFeatOptions["invocation:lessons-feat"], ["alert"]);
  assert.deepEqual(read.extraFeatIds, ["alert"]);
  assert.ok(!read.proficiencies.skills?.length);
});

test("a high-level creator build occupies real invocation slots and retains the others on reduction and editing", () => {
  const detail = { id: "warlock", levels: [{ level: 1, features: [{ id: "invocations", name: "Eldritch Invocations", talent: { kind: "invocation", known: { 1: 1, 2: 3, 5: 5 } } }] }] };
  const definitions = { classes: [{ owner: "warlock", level: 5, detail }], talents: ["a","b","c","d","e"].map(id=>({id})) };
  const data = withCharacterBuild({ classes: [{ id: "warlock", classId: "warlock", level: 5 }],
    classSpellSelections: { warlock: { chosenInvocations: ["a","b","c","d","e"] } },
    proficiencies: { invocations: ["a","b","c","d","e"].map(id=>({id,name:id,source:"Warlock",classEntryId:"warlock"})) } }, definitions);
  assert.deepEqual(data.characterBuild.records.filter((record: any)=>record.kind==="invocation").map((record: any)=>record.source.classLevel), [1,2,2,5,5]);
  assert.ok(data.characterBuild.records.every((record: any)=>!record.acquiredAt));
  const back = projectCharacterBuild({ characterBuild: applyCharacterBuildCommand(data.characterBuild, { type: "reduce-class", classEntryId: "warlock" }) });
  assert.deepEqual(back.classSpellSelections.warlock.chosenInvocations, ["a","b","c"]);
  assert.deepEqual(back.proficiencies.invocations.map((entry:any)=>entry.id), ["a","b","c"]);
  const edited = withCharacterBuild(back, { ...definitions, classes: [{ owner: "warlock", level: 4, detail }] });
  assert.deepEqual(edited.classSpellSelections.warlock.chosenInvocations, ["a","b","c"]);
  assert.ok(edited.characterBuild.records.every((record:any)=>!record.acquiredAt));
});

test("undoing an invocation replacement restores its old powers and leaves another class unchanged", () => {
  const detail = { id: "warlock", levels: [{ level: 1, features: [{ id: "invocations", name: "Invocations", talent: { kind: "invocation", known: { 1: 1 } } }] }] };
  const definitions = { classes: [{ owner: "warlock", level: 3, detail }], talents: [{ id:"old" }, { id:"new" }] };
  const data = withCharacterBuild({ classes: [{ id:"warlock",classId:"warlock",level:3 }, { id:"fighter",level:1 }],
    classSpellSelections: { warlock: { chosenInvocations:["old"] } },
    proficiencies: { spells: [{ id:"levitate",name:"Levitate",source:"Old invocation",invocationId:"old" }], armor:[{ name:"Heavy Armor",source:"Fighter",classEntryId:"fighter" }] } }, definitions);
  const next = withCharacterBuild({ ...data, classes: data.classes.map((entry:any)=>entry.id==="warlock"?{...entry,level:4}:entry),
    classSpellSelections: { ...data.classSpellSelections, warlock: { chosenInvocations:["new"] } }, proficiencies: { ...data.proficiencies, spells:[{id:"invisible",name:"Invisibility",source:"New invocation",invocationId:"new"}] } }, { ...definitions,classes:[{owner:"warlock",level:4,detail}] });
  assert.deepEqual(next.proficiencies.spells.map((entry:any)=>entry.name),["Invisibility"]);
  const back = projectCharacterBuild({ characterBuild: applyCharacterBuildCommand(next.characterBuild,{type:"reduce-class",classEntryId:"warlock"}) });
  assert.deepEqual(back.classSpellSelections.warlock.chosenInvocations,["old"]);
  assert.deepEqual(back.proficiencies.spells.map((entry:any)=>entry.name),["Levitate"]);
  assert.deepEqual(back.proficiencies.armor.map((entry:any)=>entry.name),["Heavy Armor"]);
});

test("class growth choices and expertise keep the feature and level that grant them", () => {
  const detail = { id:"fighter",name:"Fighter",levels:[{level:3,features:[{id:"superiority",name:"Combat Superiority",subclass:"Battle Master",talent:{kind:"maneuver",known:{3:3}}},
    {id:"expertise",name:"Expertise",choices:[{kind:"expertise",known:{3:1,6:2}}]}]}] };
  const key="class:fighter:subclass:battle-master:feature:combat-superiority:maneuvers";
  const data=withCharacterBuild({classes:[{id:"fighter",classId:"fighter",level:6,subclass:"Battle Master"}],chosenFeatureChoices:{[key]:["trip"]},chosenFeatOptions:{"classexpertise:6:Expertise":["Athletics"]},
    proficiencies:{maneuvers:[{id:"trip",name:"Trip",source:"Combat Superiority",classEntryId:"fighter",sourceKey:key}],expertise:[{name:"Athletics",source:"Expertise",classEntryId:"fighter",sourceKey:"classexpertise:6:Expertise"}]}},
    {classes:[{owner:"fighter",detail,level:6}]});
  assert.equal(data.characterBuild.records.find((entry:any)=>entry.slot?.key==="classexpertise:6:Expertise").source.classLevel,6);
  const back=projectCharacterBuild({characterBuild:applyCharacterBuildCommand(data.characterBuild,{type:"reduce-class",classEntryId:"fighter"})});
  assert.deepEqual(back.proficiencies.expertise,[]);assert.equal(back.proficiencies.maneuvers.length,1);
  const changed=withCharacterBuild({...back,classes:back.classes.map((entry:any)=>({...entry,subclass:"Champion"}))},{classes:[{owner:"fighter",detail,level:5}]});
  assert.deepEqual(changed.proficiencies.maneuvers,[]);
});

test("maneuvers stay with a subclass that the compendium refers to by ID", () => {
  const detail = { id:"fighter",name:"Fighter",subclasses:{level:3,options:{sc_bm:"Battle Master"}},levels:[{level:3,features:[{id:"superiority",name:"Combat Superiority",subclass:"sc_bm",talent:{kind:"maneuver",known:{3:3}}}]}] };
  const key="class:fighter:subclass:battle-master:feature:combat-superiority:maneuvers";
  const data=withCharacterBuild({classes:[{id:"fighter",classId:"fighter",level:3,subclass:"Battle Master"}],chosenFeatureChoices:{[key]:["trip"]},
    proficiencies:{maneuvers:[{id:"trip",name:"Trip",source:"Combat Superiority",classEntryId:"fighter",sourceKey:key}]}},{classes:[{owner:"fighter",detail,level:3}]});
  assert.equal(data.characterBuild.records.find((entry:any)=>entry.slot?.key===key).source.featureId,"superiority");
  assert.deepEqual(projectCharacterBuild({characterBuild:data.characterBuild}).proficiencies.maneuvers.map((entry:any)=>entry.name),["Trip"]);
});

test("an explicit optional feature and its grants disappear together when deselected", () => {
  const detail={id:"fighter",levels:[{level:2,features:[{id:"optional",name:"Optional Training",optional:true}]}]};
  const definitions={classes:[{owner:"fighter",detail,level:3}]};
  const initial=withCharacterBuild({classes:[{id:"fighter",classId:"fighter",level:3}],chosenFeatureChoices:{"feature:optional":["optional"]},
    proficiencies:{skills:[{name:"Survival",source:"Optional Training",classEntryId:"fighter",featureId:"optional"}]}},definitions);
  assert.deepEqual(initial.chosenOptionals,["Optional Training"]);
  const changed=withCharacterBuild({...initial,chosenFeatureChoices:{"feature:optional":[]}},definitions);
  assert.deepEqual(changed.chosenOptionals,[]);assert.deepEqual(changed.proficiencies.skills,[]);
});

test("an independent sheet feat survives editing even when a class grants the same feat", () => {
  const detail={id:"fighter",levels:[{level:1,features:[{id:"style",name:"Fighting Style",choices:[{kind:"feat",category:"F"}]}]}]};
  const key="classfeatgrant:fighter:1:style:0";
  const data=withCharacterBuild({classes:[{id:"fighter",classId:"fighter",level:1},{id:"other",level:1}],chosenFeatOptions:{[key]:["defense"]}}, {classes:[{owner:"fighter",detail,level:1}]});
  const withSheet=projectCharacterBuild({characterBuild:applyCharacterBuildCommand(data.characterBuild,{type:"set-record",record:{id:"manual-defense",kind:"feat",source:{kind:"sheet",ownerId:"sheet"},value:{featId:"defense"}}})});
  const edited=withCharacterBuild(withSheet,{classes:[{owner:"fighter",detail,level:1}]});
  assert.ok(edited.characterBuild.records.some((record:any)=>record.id==="manual-defense"));
  const removed=projectCharacterBuild({characterBuild:applyCharacterBuildCommand(edited.characterBuild,{type:"reduce-class",classEntryId:"fighter"})});
  assert.deepEqual(removed.extraFeatIds,["defense"]);
  assert.equal(removed.progressionSelectionOccurrences.find((entry:any)=>entry.kind==="extra-feat").featSource,"sheet");
});

test("changing a class in the editor discards that class's old replacement history", () => {
  const build = applyCharacterBuildCommand(fixture(), { type:"set-record", at:{classEntryId:"fighter",classLevel:7},
    record:{...fixture().records[0]!,value:["archery"]} });
  assert.equal(build.changes.length,1);
  const data=projectCharacterBuild({characterBuild:build});
  const edited=withCharacterBuild({...data,classes:data.classes.map((entry:any)=>entry.id==="fighter"?{...entry,classId:"barbarian",className:"Barbarian",subclass:null}:entry),chosenFeatOptions:{},extraFeatIds:["alert"]},
    {classes:[{owner:"fighter",level:7,detail:{id:"barbarian",name:"Barbarian",levels:[]}}]});
  assert.deepEqual(edited.characterBuild.changes,[]);
  const reduced=projectCharacterBuild({characterBuild:applyCharacterBuildCommand(edited.characterBuild,{type:"reduce-class",classEntryId:"fighter"})});
  assert.deepEqual(reduced.extraFeatIds,["alert"]);
  assert.ok(!reduced.characterBuild.records.some((record:any)=>record.source.featureId==="style"));
});

test("no subclass is invented for blank choices, object options, multiclass additions or reductions below the grant", () => {
  const raw=JSON.parse(fs.readFileSync(new URL("../../../shared/src/testing/fixtures/subclassOptionProgression.json",import.meta.url),"utf8"));
  for(const detail of Object.values(raw) as any[]) {
    if(!detail.subclasses?.level || detail.subclasses.level<2)continue;
    const level=detail.subclasses.level-1, definitions={classes:[{owner:"owner",detail,level}]};
    for(const subclass of [null,"",undefined]) {
      const build=characterBuildFromView({classes:[{id:"owner",classId:detail.id,level,subclass}]},definitions);
      assert.equal(build.classes[0]!.subclass,null,detail.id);
    }
    const selected=Object.keys(detail.subclasses.options)[0]!;
    const atGrant=characterBuildFromView({classes:[{id:"owner",classId:detail.id,level:level+1,subclass:selected}]},{classes:[{owner:"owner",detail,level:level+1}]});
    const reduced=applyCharacterBuildCommand(atGrant,{type:"reduce-class",classEntryId:"owner"});
    assert.equal(reduced.classes[0]!.subclass,null);
    assert.equal(withCharacterBuild(projectCharacterBuild({characterBuild:reduced}),definitions).classes[0].subclass,null);
  }
});

test("legal higher-prerequisite invocations can replace powers in earlier slots", () => {
  for (const [level,known,minimums] of [[2,{1:1,2:3},[2,2,2]],[5,{1:1,2:3,5:5},[5,5,5,1,1]],[5,{2:2,5:3},[5,5,2]],[6,{2:2,5:3},[2,5,5]]] as const) {
    const detail={id:"warlock",levels:[{level:1,features:[{id:"invocations",name:"Invocations",talent:{kind:"invocation",known}}]}]};
    const ids=minimums.map((_,index)=>`invocation${index}`), talents=minimums.map((required,index)=>({id:ids[index],prerequisite:{level:required}}));
    const data=withCharacterBuild({classes:[{id:"warlock",classId:"warlock",level}],classSpellSelections:{warlock:{chosenInvocations:ids}}},{classes:[{owner:"warlock",detail,level}],talents});
    assert.deepEqual(data.classSpellSelections.warlock.chosenInvocations,ids);
    const edited=withCharacterBuild(data,{classes:[{owner:"warlock",detail,level}],talents});
    assert.deepEqual(edited.classSpellSelections.warlock.chosenInvocations,ids);
    const back=projectCharacterBuild({characterBuild:applyCharacterBuildCommand(edited.characterBuild,{type:"reduce-class",classEntryId:"warlock"})});
    assert.ok(back.characterBuild.records.filter((record:any)=>record.kind==="invocation").every((record:any)=>record.eligibleFrom<=level-1));
  }
});

test("removing Lessons does not delete a sheet copy omitted from the derived extra-feat list", () => {
  const initial=withCharacterBuild({classes:[{id:"warlock",level:2}],classSpellSelections:{warlock:{chosenInvocations:["lessons"]}},chosenFeatOptions:{"invocation:lesson-feat":["alert"]},extraFeatIds:["alert"]},
    {classes:[],talents:[{id:"lessons",effects:[{type:"feat_choice",choiceId:"lesson-feat",count:1}]}]});
  const withSheet=projectCharacterBuild({characterBuild:applyCharacterBuildCommand(initial.characterBuild,{type:"set-record",record:{id:"sheet-alert",kind:"feat",source:{kind:"sheet",ownerId:"sheet"},value:{featId:"alert"}}})});
  const edited=withCharacterBuild({...withSheet,classSpellSelections:{warlock:{chosenInvocations:[]}},chosenFeatOptions:{},extraFeatIds:[]},{classes:[]});
  assert.deepEqual(edited.extraFeatIds,["alert"]);
  assert.deepEqual(edited.characterBuild.records.filter((record:any)=>record.kind==="feat").map((record:any)=>record.id),["sheet-alert"]);
});

test("an old ambiguous HP bonus cannot be reduced as if it were a per-level bonus",()=>{
  const build=fixture();
  build.records.push({id:"old-fortitude",kind:"hp-effect",source:{kind:"sheet",ownerId:"sheet"},value:{multiplier:40}});
  const data=projectCharacterBuild({characterBuild:build});
  const result=buildClassLevelReduction({classEntryId:"fighter",classes:data.classes,characterData:data,level:9,hpMax:100,hpCurrent:90});
  assert.ok("error" in result);if("error"in result)assert.match(result.error,/older HP bonus records/);
});

test("creator cantrip capacity slots reduce immediately and preserve other classes and sheet powers", () => {
  const detail = { id: "warlock", levels: [{ level: 1, cantripsKnown: 2 }, { level: 4, cantripsKnown: 3 }] };
  const defs = { classes: [{ owner: "warlock", detail, level: 4 }] };
  const data = withCharacterBuild({ classes: [{ id: "warlock", classId: "warlock", level: 4 }, { id: "wizard", classId: "wizard", level: 1 }],
    classSpellSelections: { warlock: { chosenCantrips: ["blast", "hand", "illusion"] }, wizard: { chosenCantrips: ["fire"] } },
    proficiencies: { spells: [{ id: "light", name: "Light", sourceKind: "sheet", source: "Manual" }] } }, defs);
  const editor = withCharacterBuild(projectCharacterBuild(data), defs);
  const back = applyCharacterBuildCommand(editor.characterBuild, { type: "reduce-class", classEntryId: "warlock" });
  const view = projectCharacterBuild({ characterBuild: back });
  assert.deepEqual(view.classSpellSelections.warlock.chosenCantrips, ["blast", "hand"]);
  assert.deepEqual(view.classSpellSelections.wizard.chosenCantrips, ["fire"]);
  assert.ok(view.proficiencies.spells.some((entry: any) => entry.id === "light"));
});

test("mastery capacity belongs to each class and reduction preserves the other class's picks", () => {
  const detail = { levels: [{ level: 1, features: [{ id: "mastery", name: "Weapon Mastery", choices: [{ kind: "weapon_mastery", known: { 1: 2, 4: 3 } }] }] }] };
  const defs = { classes: [{ owner: "fighter", level: 4, detail }, { owner: "barbarian", level: 3, detail }] };
  const data = withCharacterBuild({ classes: [{ id: "fighter", classId: "fighter", level: 4 }, { id: "barbarian", classId: "barbarian", level: 3 }], chosenFeatureChoices: { "classmasteries:fighter": ["Club", "Dagger", "Spear"], "classmasteries:barbarian": ["Greataxe", "Maul"] } }, defs);
  const edited = withCharacterBuild(projectCharacterBuild(data), defs);
  const back = projectCharacterBuild({ characterBuild: applyCharacterBuildCommand(edited.characterBuild, { type: "reduce-class", classEntryId: "fighter" }) });
  assert.deepEqual(back.chosenFeatureChoices["classmasteries:fighter"], ["Club", "Dagger"]);
  assert.deepEqual(back.chosenFeatureChoices["classmasteries:barbarian"], ["Greataxe", "Maul"]);
  assert.deepEqual(back.chosenWeaponMasteries, ["Club", "Dagger"]);
});

test("reducing across a cantrip capacity increase also undoes that level's optional replacement", () => {
  const detail = { levels: [{ level: 1, cantripsKnown: 2 }, { level: 4, cantripsKnown: 3 }] };
  const initial = withCharacterBuild({ classes: [{ id: "warlock", classId: "warlock", level: 3 }], classSpellSelections: { warlock: { chosenCantrips: ["blast", "hand"] } } }, { classes: [{ owner: "warlock", detail, level: 3 }] });
  const advanced = withCharacterBuild({ ...projectCharacterBuild(initial), classes: [{ id: "warlock", classId: "warlock", level: 4 }], classSpellSelections: { warlock: { chosenCantrips: ["blast", "illusion", "light"] } } }, { classes: [{ owner: "warlock", detail, level: 4 }] });
  const back = projectCharacterBuild({ characterBuild: applyCharacterBuildCommand(advanced.characterBuild, { type: "reduce-class", classEntryId: "warlock" }) });
  assert.deepEqual(back.classSpellSelections.warlock.chosenCantrips.slice().sort(), ["blast", "hand"]);
});

test("reducing a level trims infusions to the number known and to those the level allows", () => {
  const detail = { id:"artificer",name:"Artificer",levels:[{level:2,features:[{id:"infuse",name:"Infuse Item",talent:{kind:"infusion",known:{2:2,14:3}}}]}] };
  const key="class:artificer:subclass:artificer:feature:infuse-item:infusions", picks=["propulsion","weapon","shot"];
  const data=withCharacterBuild({classes:[{id:"artificer",classId:"artificer",level:14}],chosenFeatureChoices:{[key]:picks},
    proficiencies:{infusions:picks.map(id=>({id,name:id,source:"Infuse Item",classEntryId:"artificer",sourceKey:key}))}},
    {classes:[{owner:"artificer",detail,level:14}],talents:[{id:"propulsion",prerequisite:{level:14}}]});
  assert.equal(data.proficiencies.infusions.length,3);
  const reduce=(build:any)=>applyCharacterBuildCommand(build,{type:"reduce-class",classEntryId:"artificer"});
  const back=projectCharacterBuild({characterBuild:reduce(data.characterBuild)});
  assert.deepEqual(back.chosenFeatureChoices[key],["weapon","shot"]);
  assert.deepEqual(back.proficiencies.infusions.map((entry:any)=>entry.id),["weapon","shot"]);
});

// The 2024 file numbers features per class, so two classes can both have a "level_1_feature_5".
test("a Rogue's extra language stays the Rogue's when a class with the same feature number joins", () => {
  const rogue = { id: "c_rogue", name: "Rogue", levels: [{ level: 1, features: [{ id: "level_1_feature_5", name: "Thieves' Cant", choices: [{ kind: "proficiency", category: "language", count: 1 }] }] }] };
  const joining = [
    { id: "c_barbarian", name: "Barbarian", levels: [{ level: 1, features: [{ id: "level_1_feature_5", name: "Weapon Mastery", choices: [{ kind: "weapon_mastery", known: { 1: 2 } }] }] }] },
    // This one has a real choice under the same number, but only at a level it has not reached.
    { id: "c_other", name: "Other", levels: [{ level: 9, features: [{ id: "level_1_feature_5", name: "Later", choices: [{ kind: "proficiency", category: "skill", count: 1 }] }] }] },
  ];
  const key = "classfeature:level_1_feature_5:choice:0";
  for (const detail of joining) {
    const data = withCharacterBuild({
      classes: [{ id: "rogue", classId: "c_rogue", level: 1 }, { id: "second", classId: detail.id, level: 1 }], chosenFeatureChoices: { [key]: ["Sylvan"] },
      proficiencies: { languages: [{ name: "Sylvan", source: "Thieves' Cant", sourceKey: key, classEntryId: "rogue", level: 1 }] },
    }, { classes: [{ owner: "rogue", level: 1, detail: rogue }, { owner: "second", level: 1, detail }] });
    assert.equal(data.characterBuild.records.find((entry: any) => entry.slot?.key === key)?.source.ownerId, "rogue", detail.name);
    const shown = projectCharacterBuild({ characterBuild: data.characterBuild });
    assert.deepEqual(shown.proficiencies.languages.map((entry: any) => entry.name), ["Sylvan"], detail.name);
    // Giving up the second class changes nothing for the Rogue.
    const alone = projectCharacterBuild({ characterBuild: applyCharacterBuildCommand(data.characterBuild, { type: "reduce-class", classEntryId: "second" }) });
    assert.deepEqual(alone.proficiencies.languages.map((entry: any) => entry.name), ["Sylvan"], detail.name);
  }
});

test("a spell swapped out of a Pact of the Tome does not come back when the level-up is merged", () => {
  const definitions = (level: number) => ({ classes: [{ owner: "warlock", level, detail: { id: "c_warlock", name: "Warlock", levels: [{ level: 1, features: [{ id: "inv", name: "Invocations", talent: { kind: "invocation", known: { 1: 1 } } }] }] } }],
    talents: [{ id: "tome", name: "Pact of the Tome", effects: [{ type: "spell_choice", choiceId: "tome_cantrips", count: 1 }] }] });
  const sheet = (level: number, spell: string, extra = {}) => withCharacterBuild({ classes: [{ id: "warlock", classId: "c_warlock", level }],
    classSpellSelections: { warlock: { chosenInvocations: ["tome"] } }, chosenFeatOptions: { "invocation:tome_cantrips": [`s_${spell}`] },
    proficiencies: { spells: [{ id: `s_${spell}`, name: spell, source: "Pact of the Tome", classEntryId: "warlock", ...extra }] } }, definitions(level)).characterBuild as CharacterBuild;
  // The creator ties the spell to the invocation itself, a level-up to the choice.
  const before = sheet(1, "light", { invocationId: "tome", sourceKey: "class:warlock" });
  const names = (build: CharacterBuild) => projectCharacterBuild({ characterBuild: build }).proficiencies.spells.map((entry: any) => entry.name);
  assert.deepEqual(names(before), ["light"]);
  const after = reconcileCharacterBuild(before, sheet(2, "mending", { sourceKey: "invocation:tome_cantrips" }));
  assert.deepEqual(names(after), ["mending"]);
  // Losing the level again brings the old spell back.
  assert.deepEqual(names(applyCharacterBuildCommand(after, { type: "reduce-class", classEntryId: "warlock" })), ["light"]);
});

test("undoing a level gives each copy of a repeated invocation its own feat back", () => {
  const selection = (copy: number, featId: string) => {
    const parent = `inv-${copy}`, id = `pick-${copy}`, source = { kind: "class" as const, ownerId: "warlock", classLevel: copy ? 3 : 2 };
    return [{ id, kind: "selection" as const, source, parentId: parent, slot: { field: "chosenFeatOptions", key: "invocation:lesson", mode: "append" as const }, value: [featId] },
      { id: `feat-${copy}-${featId}`, kind: "feat" as const, source, parentId: id, parentValue: featId, value: { featId } }];
  };
  const root = (copy: number) => ({ id: `inv-${copy}`, kind: "invocation" as const, source: { kind: "class" as const, ownerId: "warlock", classLevel: copy ? 3 : 2 }, value: "lessons" });
  const change = (copy: number, old: string, now: string) => ({ id: `change-${copy}`, classEntryId: "warlock", classLevel: 4, before: selection(copy, old), afterIds: [`pick-${copy}`, `feat-${copy}-${now}`] });
  const build: CharacterBuild = { version: 1, classes: [{ id: "warlock", classId: "c_warlock", level: 4 }], hpHistory: [],
    records: [root(0), root(1), ...selection(0, "new-a"), ...selection(1, "new-b")], changes: [change(0, "old-a", "new-a"), change(1, "old-b", "new-b")] };
  const back = applyCharacterBuildCommand(build, { type: "reduce-class", classEntryId: "warlock" });
  assert.deepEqual(projectCharacterBuild({ characterBuild: back }).chosenFeatOptions["invocation:lesson"], ["old-a", "old-b"]);
});
