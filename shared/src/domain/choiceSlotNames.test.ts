// Choices are found again by name. When the name changed with the subclass, or differed between the
// level-up page and the editor, picks were asked for twice and stayed behind when levelling down.
import { expect, it } from "vitest";
import { projectCharacterBuild } from "./characterBuild";
import { encodeBuildClassForm, projectBuildClassForm } from "./characterBuildForms";
import { withCharacterBuild } from "./characterBuildView";
import { buildClassLevelReduction } from "./progressionReduction";

const metamagic = "class:c-sorcerer:subclass:sorcerer:feature:level-2-metamagic:metamagic";
const sorcerer = { id: "c_sorcerer", name: "Sorcerer", subclasses: { level: 3, options: { sc_clockwork: { name: "Clockwork Sorcery" } } },
  levels: [{ level: 2, features: [{ id: "meta", name: "Level 2: Metamagic", talent: { kind: "metamagic", known: { 2: 2, 10: 4 } } }] }] };
const savant = { id: "c_wizard", name: "Wizard", subclasses: { level: 3, options: { sc_evoker: { name: "Evoker" } } },
  levels: [{ level: 3, features: [{ id: "savant", name: "Level 3: Evocation Savant (Evoker)", subclass: "sc_evoker",
    choices: [{ id: "savant_spells", kind: "spell", lists: ["sl_wizard"], count: 2, perNewSlotLevel: true }] }] }] };
const hp = (level: number) => Array.from({ length: level }, (_, index) => ({ characterLevelBefore: index, characterLevelAfter: index + 1,
  classEntryId: "own", classLevelAfter: index + 1, baseHpMaxBefore: index * 5, baseHpMaxAfter: index * 5 + 5, levelHpGain: 5, hpMethod: "average",
  hitDieResult: null, constitutionBefore: 10, constitutionAfter: 10, constitutionHpAdjustment: 0 }));
const build = (detail: any, level: number, subclass: string | null, data: object) => withCharacterBuild(
  { classes: [{ id: "own", classId: detail.id, className: detail.name, level, subclass }], hpProgressionHistory: hp(level), ...data },
  { classes: [{ owner: "own", detail, level }], talents: [] } as never) as any;

it("keeps Metamagic under one name before and after the subclass is chosen", () => {
  for (const [level, subclass] of [[2, null], [3, "sc_clockwork"]] as const) {
    const data = build(sorcerer, level, subclass, { chosenFeatureChoices: { [metamagic]: ["quickened", "subtle"] } });
    const record = data.characterBuild.records.find((entry: any) => entry.slot?.key === metamagic);
    expect(record).toMatchObject({ source: { kind: "class", classLevel: 2 }, limits: { known: { 2: 2, 10: 4 } } });
  }
});

it("reads Metamagic saved under the old subclass name, where the later pick counts", () => {
  const data = build(sorcerer, 3, "sc_clockwork", { chosenFeatureChoices: { [metamagic]: ["quickened", "subtle"] } });
  const current = data.characterBuild.records.find((entry: any) => entry.slot?.key === metamagic);
  const old = { ...current, id: "selection:old", value: ["subtle", "twinned"], slot: { ...current.slot, key: metamagic.replace("subclass:sorcerer", "subclass:clockwork-sorcery") } };
  data.characterBuild.records.push(old);
  expect(projectCharacterBuild(data).chosenFeatureChoices).toEqual({ [metamagic]: ["subtle", "twinned"] });
});

it("takes a Savant spell away with the level that gave it, and knows both old names", () => {
  const key = "slotgrowth:3:5:3:level-3-evocation-savant-evoker";
  const data = build(savant, 5, "sc_evoker", { chosenFeatOptions: { [key]: ["fireball"] } });
  const record = data.characterBuild.records.find((entry: any) => entry.slot?.key === key);
  expect(record.source).toMatchObject({ kind: "class", ownerId: "own", classLevel: 5 });

  const reduced = buildClassLevelReduction({ classEntryId: "own", classes: data.classes, characterData: data, level: 5, hpMax: 25, hpCurrent: 25 });
  if ("error" in reduced) throw new Error(reduced.error);
  expect(projectCharacterBuild(reduced.characterData).chosenFeatOptions).toEqual({});

  for (const old of [`levelupslotgrowth:5:${key}`, `creator:${key}`]) {
    record.slot.key = old;
    expect(projectCharacterBuild(data).chosenFeatOptions).toEqual({ [key]: ["fireball"] });
  }
});

// Blessed Warrior: the editor asked for its cantrips again after they were picked at a level-up.
it("shows a fighting style's cantrips in the editor, and saves them under the shared name", () => {
  const paladin = { id: "c_paladin", name: "Paladin", levels: [{ level: 2, features: [{ id: "style", name: "Level 2: Fighting Style", choices: [{ kind: "feat", category: "F" }] }] }] };
  const saved = { "classfeatgrant:own:2:style:0": ["f_blessed"], "extra:f_blessed:cantrips": ["mending", "light"], "extra:f_other:tool": ["Drum"] };
  const editor = "classfeat:Level 2: Fighting Style:cantrips";
  const form = projectBuildClassForm({ chosenFeatOptions: saved }, paladin, "own", 2) as any;
  expect(form.chosenFeatOptions).toEqual({ "classfeatgrant:own:2:style:0": ["f_blessed"], [editor]: ["mending", "light"], "extra:f_other:tool": ["Drum"] });
  expect(projectBuildClassForm(form, paladin, "own", 2).chosenFeatOptions).toEqual(form.chosenFeatOptions);

  form.chosenFeatOptions[editor] = ["mending", "guidance"];
  const encoded = encodeBuildClassForm(form, paladin, "own", 2) as any;
  expect(encoded.chosenFeatOptions).toEqual({ ...saved, "extra:f_blessed:cantrips": ["mending", "guidance"] });

  // A character the editor saved before this still has the old name in its record.
  const data = build(paladin, 2, null, encoded);
  const record = data.characterBuild.records.find((entry: any) => entry.slot?.key === "extra:f_blessed:cantrips");
  record.slot.key = editor;
  expect(projectCharacterBuild(data).chosenFeatOptions).toMatchObject({ "extra:f_blessed:cantrips": ["mending", "guidance"] });
  expect(Object.keys(projectCharacterBuild(data).chosenFeatOptions)).not.toContain(editor);
});

it("gives back the first Eldritch Spear cantrip when the second copy is levelled away", () => {
  const warlock = { id: "c_warlock", name: "Warlock", levels: [{ level: 1, features: [{ id: "inv", name: "Eldritch Invocations", talent: { kind: "invocation", known: { 1: 1, 2: 2 } } }] }] };
  const talents = [{ id: "spear", name: "Eldritch Spear", effects: [{ type: "spell_choice", choiceId: "spear_cantrip" }] }];
  const at = (level: number, before: object, picks: number, cantrips: string[]) => withCharacterBuild({ ...before,
    classes: [{ id: "own", classId: "c_warlock", className: "Warlock", level }], hpProgressionHistory: hp(level),
    classSpellSelections: { own: { chosenInvocations: Array(picks).fill("spear"), chosenCantrips: [], chosenSpells: [] } },
    chosenFeatOptions: { "invocation:spear_cantrip": cantrips } }, { classes: [{ owner: "own", detail: warlock, level }], talents } as never) as any;
  const one = at(1, {}, 1, ["eldritch_blast"]);
  const two = at(2, projectCharacterBuild(one), 2, ["eldritch_blast", "mind_sliver"]);
  const back = buildClassLevelReduction({ classEntryId: "own", classes: two.classes, characterData: two, level: 2, hpMax: 10, hpCurrent: 10 });
  if ("error" in back) throw new Error(back.error);
  const data = projectCharacterBuild(back.characterData) as any;
  expect(data.classSpellSelections.own.chosenInvocations).toEqual(["spear"]);
  expect(data.chosenFeatOptions).toEqual({ "invocation:spear_cantrip": ["eldritch_blast"] });
});
