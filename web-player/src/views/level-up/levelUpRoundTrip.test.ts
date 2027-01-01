import { projectCharacterBuild } from "@beholden/shared/domain/characterBuild";
import { expect, it } from "vitest";
import { buildClassLevelReduction } from "@beholden/shared/domain/progressionReduction";
import { buildLevelUpPayload } from "./buildLevelUpPayload";
import { withCharacterBuild } from "@beholden/shared/domain/characterBuildView";

function input(start = 20, maximum = 20, amount = 1): Parameters<typeof buildLevelUpPayload>[0] {
  return {
    char: { className: "Fighter", hpMax: 15, hpCurrent: 11, characterData: {
      classes: [{ id: "fighter", level: 1 }], extraFeatIds: ["sheet-feat"],
      hpProgressionHistory: [{ characterLevelBefore: 0, characterLevelAfter: 1, classEntryId: "fighter", classLevelAfter: 1,
        baseHpMaxBefore: 0, baseHpMaxAfter: 15, levelHpGain: 15, hpMethod: "manual", hitDieResult: null,
        constitutionBefore: start, constitutionAfter: start, constitutionHpAdjustment: 0 }],
    } },
    nextLevel: 2, nextClassLevel: 2, targetClassEntryId: "fighter", hpGain: 6, featHpBonus: 0,
    classDetail: { id: "fighter", levels: [{ level: 1, features: [{ id: "style", name: "Fighting Style", choices: [{ kind: "feat", category: "F" }] }] }] },
    subclass: "", chosenCantrips: [], chosenSpells: [], chosenInvocations: [], chosenExpertise: {},
    chosenFeatOptions: { "levelupfeat:2:feat:increase": ["con"] }, chosenFeatureChoices: {}, expertiseChoices: [],
    featChoiceEntries: [{ id: "increase", type: "ability_score", count: 1, options: ["con"], amount, maximum }],
    chosenFeatDetail: { id: "feat", name: "Feat", parsed: { grants: { skills: [], tools: [], languages: [], armor: [], weapons: [], savingThrows: [], spells: [], cantrips: [], abilityIncreases: {} }, choices: [] } },
    featSourceLabel: "Feat", newFeatures: [], selectedCantripEntries: [], selectedSpellEntries: [], selectedInvocationEntries: [],
    baseScores: { con: start }, asiMode: "feat", asiStats: {}, featAbilityBonuses: { con: amount },
  };
}

it('distinguishes a real new invocation grant from an older build with unknown acquisition history',()=>{
 const args=input(10);
 args.char.className='Warlock';
 args.char.characterData={...args.char.characterData,classes:[{id:'fighter',classId:'c_warlock',className:'Warlock',level:1}],classSpellSelections:{fighter:{chosenInvocations:['old']}},
  progressionSelectionOccurrences:[{occurrenceId:'old',kind:'invocation',valueId:'old',sourceKey:'class:fighter:invocations',classEntryId:'fighter',classLevel:null,characterLevel:null}],proficiencies:{invocations:[{id:'old',name:'Old',source:'Warlock',level:null}]}};
 args.chosenInvocations=['old','new'];args.asiMode=null;args.chosenFeatDetail=null;args.featAbilityBonuses={};
 args.char.characterData=withCharacterBuild(args.char.characterData!,{classes:[],talents:[{id:'old'}]});
 args.classDetailName='Warlock';args.selectedInvocationEntries=[{id:'old',name:'Old',source:'Warlock'},{id:'new',name:'New',source:'Warlock'}];
 const payload=buildLevelUpPayload(args),data=payload.characterData as Record<string,any>;
 expect(data.progressionSelectionOccurrences.find((entry:any)=>entry.valueId==='new')).toMatchObject({classLevel:2,acquisitionSource:'level-up'});
 expect(data.progressionSelectionOccurrences.find((entry:any)=>entry.valueId==='old').classLevel).toBeNull();
 const back=buildClassLevelReduction({classEntryId:'fighter',classes:data.classes,characterData:data,level:2,hpMax:Number(payload.hpMax),hpCurrent:Number(payload.hpCurrent)});if('error'in back)throw Error(back.error);
 expect((back.characterData.classSpellSelections as any).fighter.chosenInvocations).toEqual(['old']);
 expect((back.characterData.proficiencies as any).invocations.map((entry:any)=>entry.id)).toEqual(['old']);
});
function reduce(payload: ReturnType<typeof buildLevelUpPayload>) {
  const data = payload.characterData as Record<string, any>;
  return buildClassLevelReduction({ classEntryId: "fighter", classes: data.classes, characterData: data,
    level: payload.level as number, hpMax: payload.hpMax as number, hpCurrent: payload.hpCurrent as number,
    abilityScores: { con: payload.conScore as number },
  });
}

it.each([[20, 20, 1, 20], [19, 20, 2, 20], [20, 30, 1, 21], [29, 30, 2, 30], [30, 30, 1, 30]])(
  "round-trips CON %i with maximum %i and bonus %i (result %i), recording only the applied increase",
  (start, maximum, amount, after) => {
    const payload = buildLevelUpPayload(input(start, maximum, amount));
    expect(payload.conScore).toBe(after);
    const data = payload.characterData as Record<string, any>;
    expect(data.chosenLevelUpFeats.at(-1).abilityBonuses.con ?? 0).toBe(after - start);
    expect(payload.hpMax).toBe(21 + (Math.floor((after - 10) / 2) - Math.floor((start - 10) / 2)) * 2);
    const back = reduce(payload);
    expect(back).not.toHaveProperty("error");
    if ("error" in back) throw new Error(back.error);
    expect(back.abilityScores.con).toBe(start);
    expect(back.hpMax).toBe(15);
    expect(back.hpCurrent).toBe(11);
    expect(back.characterData.extraFeatIds).toEqual(["sheet-feat"]);
  },
);

it("removes a real ASI on reduction, while preserving unrelated sheet feats", () => {
  const args = input(19);
  const payload = buildLevelUpPayload({ ...args, asiMode: "asi", asiStats: { con: 1, str: 1 }, baseScores: { con: 19, str: 19 } });
  const data = payload.characterData as Record<string, any>;
  const back = buildClassLevelReduction({ classEntryId: "fighter", classes: data.classes, characterData: data,
    level: 2, hpMax: payload.hpMax as number, hpCurrent: payload.hpCurrent as number, abilityScores: { con: 20, str: 20 } });
  expect(back).not.toHaveProperty("error");
  if ("error" in back) throw new Error(back.error);
  expect(back.abilityScores).toEqual({ con: 19, str: 19 });
  expect(back.characterData.extraFeatIds).toEqual(["sheet-feat"]);
});

it("records invocation-granted feats so reduction removes that grant, retaining sheet feats", () => {
  const args = input();
  const payload = buildLevelUpPayload({ ...args, asiMode: null, chosenFeatDetail: null,
    chosenInvocations: ["lessons"], invocationDefinitions: [{ id: "lessons", prerequisite: { level: 2 }, effects: [{ type: "feat_choice", mode: "learn", choiceId: "lesson", count: { value: 1 } }] }],
    invocationFeatChoices: [{ key: "invocation:lesson", title: "Origin Feat", sourceLabel: "Lessons", count: 1, options: [{ id: "lesson-feat", name: "Alert" }] }],
    chosenFeatOptions: { "invocation:lesson": ["lesson-feat"] },
  });
  const data = payload.characterData as Record<string, any>;
  expect(new Set(data.extraFeatIds)).toEqual(new Set(["sheet-feat", "lesson-feat"]));
  expect(data.progressionSelectionOccurrences).toContainEqual(expect.objectContaining({ kind: "extra-feat", valueId: "lesson-feat", classEntryId: "fighter", classLevel: 2 }));
  const back = reduce(payload);
  if ("error" in back) throw new Error(back.error);
  expect(back.characterData.extraFeatIds).toEqual(["sheet-feat"]);
});

it("adds feat HP to current HP without folding it into stored base HP", () => {
  const initial=input();
  const feat={...initial.chosenFeatDetail!,parsed:{...initial.chosenFeatDetail!.parsed,grants:{...initial.chosenFeatDetail!.parsed.grants,
    effects:[{type:"hit_points",mode:"max_bonus",amount:{kind:"fixed",value:4}}]}}};
  const payload = buildLevelUpPayload({ ...initial, chosenFeatDetail:feat as typeof initial.chosenFeatDetail, featHpBonus: 4, featAbilityBonuses: {} });
  expect(payload.hpMax).toBe(21);
  expect(payload.hpCurrent).toBe(21);
});

it.each([true,false])("preserves damage when a current Tough grant grows, including an older missing HP cache (%s)", (cached) => {
  const args=input(10),tough={...args.chosenFeatDetail!,id:"tough",name:"Tough",parsed:{...args.chosenFeatDetail!.parsed,grants:{...args.chosenFeatDetail!.parsed.grants,
    effects:[{type:"hit_points",mode:"max_bonus",amount:{kind:"character_level",multiplier:2}}]}}};
  const choice={key:"invocation:lesson",title:"Lessons",sourceLabel:"Lessons",count:1,options:[{id:"tough",name:"Tough"}]};
  const invocation={id:"lessons",effects:[{type:"feat_choice",choiceId:"lesson",mode:"learn",count:1}]};
  args.char.characterData=withCharacterBuild({...args.char.characterData,extraFeatIds:["tough"],...(cached?{progressionHpEffects:[{sourceKey:"sheet:tough",featId:"tough",flat:0,multiplier:2}]}:{})},{classes:[]});
  args.char.hpCurrent=13; // 15 base + 2 Tough, with 4 damage.
  const payload=buildLevelUpPayload({...args,asiMode:null,chosenFeatDetail:null,featAbilityBonuses:{},chosenInvocations:["lessons"],chosenFeatOptions:{[choice.key]:["tough"]},invocationFeatChoices:[choice],
    invocationDefinitions:[invocation],grantedFeatDetails:[tough]});
  expect(payload.hpMax).toBe(21);expect(payload.hpCurrent).toBe(21); // 25 effective, same 4 damage.
  const back=reduce(payload);if("error"in back)throw Error(back.error);
  expect(back.hpMax).toBe(15);expect(back.hpCurrent).toBe(13);
  expect(back.characterData.extraFeatIds).toEqual(["tough"]);
});

// Blessed Warrior taken at a level-up: the cantrips were remembered, but never reached the sheet.
it("puts what a class-granted feat gives on the sheet, once, and takes it off again", () => {
  const args = input(), base = args.chosenFeatDetail!;
  const choices = [{ id: "cantrips", type: "spell", count: 1, options: ["Cleric"], level: 0 }, { id: "tool", type: "proficiency", count: 1, options: ["Drum"] }];
  const feat = { ...base, id: "blessed", name: "Blessed Warrior", parsed: { ...base.parsed, choices, grants: { ...base.parsed.grants, abilityIncreases: {}, skills: ["Arcana"] } } } as typeof base;
  const choice = { key: "invocation:lesson", title: "Lessons", sourceLabel: "Lessons", count: 1, options: [{ id: "blessed", name: "Blessed Warrior" }, { id: "plain", name: "Plain" }] };
  const invocation = { id: "lessons", prerequisite: { level: 2 }, effects: [{ type: "feat_choice", mode: "learn", choiceId: "lesson", count: { value: 1 } }] };
  const up = (char: typeof args.char, cantrip: string, details = [feat], picked = "blessed") => buildLevelUpPayload({ ...args, char, asiMode: null, chosenFeatDetail: null, featAbilityBonuses: {},
    chosenInvocations: ["lessons"], invocationFeatChoices: [choice], invocationDefinitions: [invocation], classGrantedFeats: details,
    chosenFeatOptions: { [choice.key]: [picked], ...(picked === "blessed" ? { "extra:blessed:cantrips": [cantrip], "extra:blessed:tool": ["Drum"] } : {}) },
    classGrantedFeatSpellOptions: { "extra:blessed:cantrips": [{ id: "s_light", name: "Light" }, { id: "s_mending", name: "Mending" }] } });
  const granted = (data: any) => Object.fromEntries(["spells", "skills", "tools"].map((category) => [category,
    data.proficiencies[category].filter((entry: any) => entry.featId === "blessed").map((entry: any) => entry.name)]));

  const first = up(args.char, "s_light");
  expect(granted(first.characterData)).toEqual({ spells: ["Light"], skills: ["Arcana"], tools: ["Drum"] });
  const after = { ...args.char, characterData: first.characterData } as typeof args.char;
  expect(granted(up(after, "s_mending").characterData)).toEqual({ spells: ["Mending"], skills: ["Arcana"], tools: ["Drum"] });
  expect(granted(up(after, "", [], "plain").characterData)).toEqual({ spells: [], skills: [], tools: [] });

  const back = reduce(first);
  if ("error" in back) throw Error(back.error);
  expect(granted(projectCharacterBuild(back.characterData))).toEqual({ spells: [], skills: [], tools: [] });
});

it("applies a fixed Epic Boon increase above 20 and records a reversible increase", () => {
  const args = input(20);
  const detail = { ...args.chosenFeatDetail!, parsed: { ...args.chosenFeatDetail!.parsed, category: "E", grants: { ...args.chosenFeatDetail!.parsed.grants, abilityIncreases: { constitution: 1 } } } };
  const payload = buildLevelUpPayload({ ...args, chosenFeatDetail: detail, featChoiceEntries: [], chosenFeatOptions: {} });
  expect(payload.conScore).toBe(21);
  const back = reduce(payload);
  if ("error" in back) throw new Error(back.error);
  expect(back.abilityScores.con).toBe(20);
});

it("tracks a multiclass Fighter's granted style separately, keeps it on the next level, and removes it with Fighter 1", () => {
  const base = input();
  const choice = { key: "classfeatgrant:new-fighter:1:style:0", title: "Fighting Style", sourceLabel: "Fighting Style", count: 1, sourceKind: "class-feature" as const, classLevel: 1, options: [{ id: "defense", name: "Defense" }] };
  const char = { ...base.char, className: "Barbarian", characterData: { ...base.char.characterData, classes: [{ id: "barbarian", classId: "barbarian", className: "Barbarian", level: 5 }], hpProgressionHistory: [{ characterLevelBefore: 0, characterLevelAfter: 5, classEntryId: "barbarian", classLevelAfter: 5, baseHpMaxBefore: 0, baseHpMaxAfter: 15, levelHpGain: 15, hpMethod: "manual" as const, hitDieResult: null, constitutionBefore: 20, constitutionAfter: 20, constitutionHpAdjustment: 0 }] } };
  const first = buildLevelUpPayload({ ...base, char, nextLevel: 6, nextClassLevel: 1, targetClassEntryId: "new-fighter", targetClassId: "fighter", classDetailName: "Fighter", isAddingClass: true, asiMode: null, chosenFeatDetail: null, invocationFeatChoices: [choice], chosenFeatOptions: { [choice.key]: ["defense"] } });
  const data = first.characterData as Record<string, any>;
  expect(data.extraFeatIds).toContain("defense");
  expect(data.progressionSelectionOccurrences).toContainEqual(expect.objectContaining({ kind: "extra-feat", valueId: "defense", classEntryId: "new-fighter", classLevel: 1 }));
  const grant = data.characterBuild.records.find((entry:any)=>entry.kind==='feat'&&entry.value.featId==='defense');
  expect(data.characterBuild.records.find((entry:any)=>entry.id===grant.parentId).slot.key).toBe(choice.key);
  const next = buildLevelUpPayload({ ...base, char: { ...char, hpMax: first.hpMax as number, hpCurrent: first.hpCurrent as number, characterData: data }, nextLevel: 7, nextClassLevel: 2, targetClassEntryId: "new-fighter", targetClassId: "fighter", asiMode: null, chosenFeatDetail: null, invocationFeatChoices: [choice], chosenFeatOptions: { [choice.key]: ["defense"] } });
  expect((next.characterData as any).progressionSelectionOccurrences.find((entry: any) => entry.valueId === "defense").classLevel).toBe(1);
  const reduced = buildClassLevelReduction({ classEntryId: "new-fighter", classes: data.classes, characterData: data, level: 6, hpMax: first.hpMax as number, hpCurrent: first.hpCurrent as number });
  if ("error" in reduced) throw new Error(reduced.error);
  expect(reduced.characterData.extraFeatIds).toEqual(["sheet-feat"]);
});
it("takes a second class's armor, tools and skills away again with that class", () => {
  const base = input();
  const char = { ...base.char, className: "Barbarian", characterData: { ...base.char.characterData, classes: [{ id: "barbarian", classId: "barbarian", className: "Barbarian", level: 5 }],
    proficiencies: { armor: [{ name: "Shields", source: "Barbarian", classEntryId: "barbarian" }] },
    hpProgressionHistory: [{ characterLevelBefore: 0, characterLevelAfter: 5, classEntryId: "barbarian", classLevelAfter: 5, baseHpMaxBefore: 0, baseHpMaxAfter: 15, levelHpGain: 15, hpMethod: "manual" as const, hitDieResult: null, constitutionBefore: 20, constitutionAfter: 20, constitutionHpAdjustment: 0 }] } };
  const added = buildLevelUpPayload({ ...base, char, nextLevel: 6, nextClassLevel: 1, targetClassEntryId: "new-fighter", targetClassId: "fighter", classDetailName: "Fighter", isAddingClass: true, asiMode: null, chosenFeatDetail: null,
    multiclassProficiencies: { skills: ["Perception"], tools: ["Tinker's Tools"], armor: ["Medium Armor"], weapons: ["Martial Weapons"] } } as never);
  const data = added.characterData as Record<string, any>;
  const names = (from: any) => (["skills", "tools", "armor", "weapons"] as const).flatMap((kind) => (from.proficiencies[kind] ?? []).map((entry: any) => entry.name));
  expect(names(data)).toEqual(expect.arrayContaining(["Perception", "Tinker's Tools", "Medium Armor", "Martial Weapons", "Shields"]));
  const reduced = buildClassLevelReduction({ classEntryId: "new-fighter", classes: data.classes, characterData: data, level: 6, hpMax: added.hpMax as number, hpCurrent: added.hpCurrent as number });
  if ("error" in reduced) throw new Error(reduced.error);
  expect(names(reduced.characterData)).toEqual(["Shields"]);
});
it("restores the earlier style and exact occurrence after a later-level swap", () => {
  const args = input(10), key = "classfeatgrant:fighter:1:style:0";
  const occurrence = { occurrenceId: "original", kind: "extra-feat", valueId: "unarmed", sourceKey: "class:fighter:class-feature-feats", featSource: "class-feature", classEntryId: "fighter", classLevel: 1, characterLevel: 1 };
  const choice = { key, title: "Fighting Style", sourceLabel: "Fighting Style", count: 1, sourceKind: "class-feature" as const, classLevel: 1, options: [{ id: "unarmed", name: "Unarmed Fighting" }, { id: "defense", name: "Defense" }] };
  const char = { ...args.char, characterData: withCharacterBuild({ ...args.char.characterData, chosenFeatOptions: { [key]: ["unarmed"] }, extraFeatIds: ["sheet-feat", "unarmed"], progressionSelectionOccurrences: [occurrence] }, { classes: [{ owner: "fighter", level: 1, detail: args.classDetail! }] }) };
  const payload = buildLevelUpPayload({ ...args, char, asiMode: null, chosenFeatDetail: null, featAbilityBonuses: {}, invocationFeatChoices: [choice], chosenFeatOptions: { [key]: ["defense"] } });
  expect((payload.characterData as any).chosenFeatOptions[key]).toEqual(["defense"]);
  expect((payload.characterData as any).progressionSelectionOccurrences).toContainEqual(expect.objectContaining({ valueId: "defense", classLevel: 1 }));
  const back = reduce(payload);
  if ("error" in back) throw Error(back.error);
  expect((back.characterData.chosenFeatOptions as any)[key]).toEqual(["unarmed"]);
  expect(new Set(back.characterData.extraFeatIds as string[])).toEqual(new Set(["sheet-feat", "unarmed"]));
  expect([...(back.characterData.progressionSelectionOccurrences as any[])].sort((a,b)=>a.occurrenceId.localeCompare(b.occurrenceId)))
    .toEqual([...char.characterData.progressionSelectionOccurrences].sort((a,b)=>a.occurrenceId.localeCompare(b.occurrenceId)));
});
it("reverses a migrated 2014 optional style swap without creating conflicting saved formats", () => {
  const base = input(10), groupKey = "classchoice:fighter:style";
  const choice = { key: "classchoicereplacement:style", groupId: "style", groupName: "Fighting Style", currentOptionId: "unarmed", currentSelectionNames: ["Unarmed Fighting"], options: [{ id: "unarmed", name: "Unarmed Fighting", selectionNames: ["Unarmed Fighting"] }, { id: "defense", name: "Defense", selectionNames: ["Defense"] }] };
  const detail = { id: "fighter", choices: [{ id: "style", name: "Fighting Style", options: [{ id: "unarmed", features: ["unarmed"] }, { id: "defense", features: ["defense"] }] }], levels: [{ level: 1, features: [{ id: "unarmed", name: "Unarmed Fighting" }, { id: "defense", name: "Defense" }] }] };
  const occurrence = { occurrenceId: "old-style", kind: "optional", valueId: "Unarmed Fighting", sourceKey: "class:fighter:optionals", classEntryId: "fighter", classLevel: 1, characterLevel: 1 };
  const before = withCharacterBuild({ ...base.char.characterData, chosenOptionals: ["Unarmed Fighting"], chosenFeatureChoices: { [groupKey]: ["unarmed"] }, progressionSelectionOccurrences: [occurrence] }, { classes: [{ detail, owner: "fighter", level: 1 }] });
  const payload = buildLevelUpPayload({ ...base, classDetail: detail, asiMode: null, chosenFeatDetail: null, featAbilityBonuses: {},
    char: { ...base.char, characterData: before },
    fightingStyleReplacementChoice: choice, chosenFeatureChoices: { [choice.key]: ["defense"] } });
  expect((payload.characterData as any).classOptionChoiceConflicts).toEqual({});
  expect((payload.characterData as any).chosenFeatureChoices[groupKey]).toEqual(["defense"]);
  const back = reduce(payload);
  if ("error" in back) throw Error(back.error);
  expect(back.characterData.chosenOptionals).toEqual(["Unarmed Fighting"]);
  expect((back.characterData.chosenFeatureChoices as any)[groupKey]).toEqual(["unarmed"]);
  expect(back.characterData.progressionSelectionOccurrences).toEqual(before.progressionSelectionOccurrences);
});

it('B3: a sheet-added Tough without an editor save grows once and reverses without losing current HP', () => {
  const args=input(10);
  const tough={...args.chosenFeatDetail!,id:'tough',name:'Tough',parsed:{...args.chosenFeatDetail!.parsed,grants:{...args.chosenFeatDetail!.parsed.grants,effects:[{type:'hit_points',mode:'max_bonus',amount:{kind:'character_level',multiplier:2}}]}}};
  args.char.characterData=withCharacterBuild({...args.char.characterData,extraFeatIds:['tough']},{classes:[]});
  args.char.hpCurrent=13; // 17 effective maximum, 4 damage.
  const payload=buildLevelUpPayload({...args,asiMode:null,chosenFeatDetail:null,featAbilityBonuses:{},grantedFeatDetails:[tough]});
  expect(payload.hpCurrent).toBe(21); // Six base HP plus two from Tough.
  const back=reduce(payload);if('error'in back)throw Error(back.error);
  expect(back.hpCurrent).toBe(13);
  expect(back.characterData.extraFeatIds).toEqual(['tough']);
});

// Bardic Versatility trades one expertise for another. It used to add the new one and keep the old.
it.each([["saved with its choice", { sourceKey: "classexpertise:3:Expertise", classEntryId: "fighter" }], ["saved without its choice, as level-up used to", {}]])(
  "swaps an expertise %s and gives the old one back on levelling down", (_label, link) => {
    const levels = [
      { level: 3, features: [{ id: "expertise", name: "Expertise", choices: [{ kind: "expertise", known: { 3: 2, 10: 4 } }] }] },
      { level: 4, features: [{ id: "versatility", name: "Bardic Versatility", choices: [{ kind: "expertise", known: { 4: 1 }, replace: true }] }] },
    ];
    const args = input(10);
    args.char = { className: "Bard", hpMax: 15, hpCurrent: 15, characterData: withCharacterBuild({
      classes: [{ id: "fighter", classId: "c_bard", className: "Bard", level: 3 }],
      chosenFeatOptions: { "classexpertise:3:Expertise": ["Stealth", "Deception"] },
      proficiencies: { expertise: ["Stealth", "Deception"].map((name) => ({ name, source: "Expertise", ...link })) },
    }, { classes: [{ owner: "fighter", detail: { id: "c_bard", levels } }], talents: [] } as never) };
    Object.assign(args, { nextLevel: 4, nextClassLevel: 4, asiMode: null, chosenFeatDetail: null, chosenFeatOptions: {}, featAbilityBonuses: {},
      classDetailName: "Bard", classDetail: { id: "c_bard", levels },
      expertiseReplacementChoices: [{ key: "classexpertise:4:Bardic Versatility", source: "Bardic Versatility" }],
      chosenExpertise: { "classexpertise:3:Expertise": ["Stealth", "Deception"], "classexpertise:4:Bardic Versatility:target": ["Deception"], "classexpertise:4:Bardic Versatility": ["Insight"] } });
    const payload = buildLevelUpPayload(args), data = payload.characterData as Record<string, any>;
    const names = (value: Record<string, any>) => value.proficiencies.expertise.map((entry: { name: string }) => entry.name).sort();
    expect(names(data)).toEqual(["Insight", "Stealth"]);
    expect(data.chosenFeatOptions).toEqual({ "classexpertise:3:Expertise": ["Stealth", "Insight"] });
    const back = buildClassLevelReduction({ classEntryId: "fighter", classes: data.classes, characterData: data, level: 4,
      hpMax: Number(payload.hpMax), hpCurrent: Number(payload.hpCurrent) });
    if ("error" in back) throw new Error(back.error);
    expect(names(back.characterData)).toEqual(["Deception", "Stealth"]);
  });

it("takes back the expertise a level gave when that level is removed", () => {
  const levels = [{ level: 2, features: [{ id: "expertise", name: "Level 2: Expertise", choices: [{ kind: "expertise", known: { 2: 2 } }] }] }];
  const key = "classexpertise:2:Level 2: Expertise", args = input(10);
  Object.assign(args, { asiMode: null, chosenFeatDetail: null, chosenFeatOptions: {}, featAbilityBonuses: {}, classDetail: { id: "c_bard", levels },
    expertiseChoices: [{ key, source: "Level 2: Expertise" }], chosenExpertise: { [key]: ["Stealth", "Insight"] } });
  const payload = buildLevelUpPayload(args), data = payload.characterData as Record<string, any>;
  expect(data.proficiencies.expertise).toHaveLength(2);
  const back = buildClassLevelReduction({ classEntryId: "fighter", classes: data.classes, characterData: data, level: 2,
    hpMax: Number(payload.hpMax), hpCurrent: Number(payload.hpCurrent) });
  if ("error" in back) throw new Error(back.error);
  expect((back.characterData.proficiencies as any).expertise).toEqual([]);
});

// The spells in a Pact of the Tome can be picked anew at a level-up; the old ones stayed on the sheet.
it("replaces the spells of an invocation that were swapped out, whoever saved them", () => {
  const args = input(), source = "Invocation: Pact of the Tome", key = "invocation:tome";
  const spells = [
    { id: "s_light", name: "Light", source, invocationId: "tome", classEntryId: "fighter", sourceKey: "class:fighter" }, // from the creator
    { id: "s_mending", name: "Mending", source, classEntryId: "fighter", sourceKey: key }, // from an earlier level-up
    { id: "s_bane", name: "Bane", source: "Fighter", classEntryId: "fighter", sourceKey: "class:fighter" },
  ];
  const char = { ...args.char, characterData: { ...args.char.characterData, proficiencies: { spells } } } as typeof args.char;
  const up = (picked: Array<{ id: string; name: string }>) => {
    const payload = buildLevelUpPayload({ ...args, char, asiMode: null, chosenFeatDetail: null, featAbilityBonuses: {},
      chosenInvocations: ["tome"], invocationDefinitions: [{ id: "tome", effects: [] }],
      selectedInvocationSpellEntries: picked.map((spell) => ({ ...spell, source, sourceKey: key })) });
    return (payload.characterData as any).proficiencies.spells.map((entry: any) => entry.name).sort();
  };
  expect(up([{ id: "s_mending", name: "Mending" }, { id: "s_druidcraft", name: "Druidcraft" }])).toEqual(["Bane", "Druidcraft", "Mending"]);
  // A level in another class submits no invocation spells, and leaves them alone.
  expect(up([])).toEqual(["Bane", "Light", "Mending"]);
});

it("takes the skill picked for an invocation's feat away when that feat is swapped for another", () => {
  const args = input(), key = "invocation:lesson";
  const choice = { key, title: "Lessons", sourceLabel: "Lessons", count: 1, options: [{ id: "rook", name: "Rook" }, { id: "plain", name: "Plain" }] };
  const invocation = { id: "lessons", effects: [{ type: "feat_choice", mode: "learn", choiceId: "lesson", count: { value: 1 } }] };
  const pickKey = "extra:rook:skill";
  const data = withCharacterBuild({ ...args.char.characterData, classSpellSelections: { fighter: { chosenInvocations: ["lessons"] } }, extraFeatIds: ["rook"],
    chosenFeatOptions: { [key]: ["rook"], [pickKey]: ["Persuasion"] },
    proficiencies: { skills: [{ name: "Persuasion", source: "Rook", featId: "rook", sourceKey: pickKey }] } }, { classes: [], talents: [invocation] });
  const payload = buildLevelUpPayload({ ...args, char: { ...args.char, characterData: data } as typeof args.char, asiMode: null, chosenFeatDetail: null, featAbilityBonuses: {},
    chosenInvocations: ["lessons"], invocationDefinitions: [invocation], invocationFeatChoices: [choice], chosenFeatOptions: { [key]: ["plain"], [pickKey]: ["Persuasion"] } });
  const next = payload.characterData as any;
  expect(next.extraFeatIds).toEqual(["plain"]);
  expect(next.chosenFeatOptions).not.toHaveProperty(pickKey);
  expect(next.proficiencies.skills.map((entry: any) => entry.name)).not.toContain("Persuasion");
});
