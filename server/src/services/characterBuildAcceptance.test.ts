import assert from "node:assert/strict";
import test from "node:test";
import { withCharacterBuild } from "@beholden/shared/domain/characterBuildView";
import { applyCharacterBuildCommand, projectCharacterBuild } from "@beholden/shared/domain/characterBuild";
test("O9: high-level invocations cannot displace retained low-level powers into removed slots", () => {
  const detail = { levels: [{ level: 1, features: [{ id: "invocations", name: "Invocations", talent: { kind: "invocation", known: { 1: 1, 2: 3, 5: 5 } } }] }] };
  const talents = [{ id: "blast", prerequisite: { level: 2 } }, { id: "armor" }, { id: "ascendant", prerequisite: { level: 5 } }, { id: "sight", prerequisite: { level: 2 } }];
  const data = withCharacterBuild({ classes: [{ id: "warlock", classId: "warlock", level: 5 }], classSpellSelections: { warlock: { chosenInvocations: ["blast", "blast", "armor", "ascendant", "sight"] } } }, { classes: [{ owner: "warlock", level: 5, detail }], talents });
  const reduced = projectCharacterBuild({ characterBuild: applyCharacterBuildCommand(data.characterBuild, { type: "reduce-class", classEntryId: "warlock" }) });
  assert.equal(reduced.classSpellSelections.warlock.chosenInvocations.length, 3);
  assert.ok(reduced.classSpellSelections.warlock.chosenInvocations.includes("armor"));
  assert.ok(!reduced.classSpellSelections.warlock.chosenInvocations.includes("ascendant"));
});
for (const ruleset of ["5e", "5.5e"]) test(`O3: subclass cantrips use explicit cantrip milestones, not level-one spell slots (${ruleset})`, () => {
  const detail = { subclasses: { level: 3, options: { ek: { name: "Eldritch Knight", spellcasting: { progression: [{ level: 3, cantrips: 2, slots: [2] }, { level: 4, slots: [3] }, { level: 10, cantrips: 3, slots: [4, 3] }] } } } }, levels: [{ level: 3, features: [{ id: "casting", name: "Spellcasting", subclass: "ek" }] }] };
  const data = withCharacterBuild({ classes: [{ id: "fighter", classId: "fighter", level: 10, subclass: "ek" }], classSpellSelections: { fighter: { chosenCantrips: ["light", "hand", "illusion"] } } }, { classes: [{ owner: "fighter", detail, level: 10 }] });
  const reduced = projectCharacterBuild({ characterBuild: applyCharacterBuildCommand(data.characterBuild, { type: "reduce-class", classEntryId: "fighter" }) });
  assert.equal(reduced.classSpellSelections.fighter.chosenCantrips.length, 2);
});
test("O5: a mastery swap plus new capacity saves exactly the selected picks and reduction restores the old pick", () => {
  const detail = { levels: [{ level: 1, features: [{ id: "mastery", name: "Mastery", choices: [{ kind: "weapon_mastery", known: { 1: 3, 4: 4 } }] }] }] };
  const original = withCharacterBuild({ classes: [{ id: "fighter", classId: "fighter", level: 3 }], chosenFeatureChoices: { "classmasteries:fighter": ["Battleaxe", "Blowgun", "Club"] } }, { classes: [{ owner: "fighter", detail, level: 3 }] });
  const advanced = withCharacterBuild({ ...projectCharacterBuild(original), classes: [{ id: "fighter", classId: "fighter", level: 4 }], chosenFeatureChoices: { "classmasteries:fighter": ["Battleaxe", "Blowgun", "Dagger", "Flail"] } }, { classes: [{ owner: "fighter", detail, level: 4 }] });
  assert.deepEqual(projectCharacterBuild(advanced).proficiencies.weaponMasteries, ["Battleaxe", "Blowgun", "Dagger", "Flail"]);
  const reduced = projectCharacterBuild({ characterBuild: applyCharacterBuildCommand(advanced.characterBuild, { type: "reduce-class", classEntryId: "fighter" }) });
  assert.deepEqual(reduced.proficiencies.weaponMasteries.slice().sort(), ["Battleaxe", "Blowgun", "Club"].sort());
});

test("B1: undoing an invocation swap restores every slot before a second reduction", () => {
  const detail = { levels: [{ level: 1, features: [{ id: 'invocations', name: 'Invocations', talent: { kind: 'invocation', known: { 1: 1, 2: 3, 5: 5 } } }] }] };
  const talents = [{ id: 'lessons', prerequisite: { level: 2 }, effects: [{ type: 'feat_choice', choiceId: 'lesson-feat', count: 1 }] }, { id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }, { id: 'replacement', prerequisite: { level: 5 } }];
  const defs = (level: number) => ({ classes: [{ owner: 'warlock', level, detail }], talents });
  const original = withCharacterBuild({ classes: [{ id: 'warlock', classId: 'warlock', level: 5 }], classSpellSelections: { warlock: { chosenInvocations: ['lessons', 'a', 'b', 'c', 'd'] } }, chosenFeatOptions: { 'invocation:lesson-feat': ['alert'] }, extraFeatIds: ['alert'] }, defs(5));
  const advanced = withCharacterBuild({ ...projectCharacterBuild(original), classes: [{ id: 'warlock', classId: 'warlock', level: 6 }], classSpellSelections: { warlock: { chosenInvocations: ['replacement', 'a', 'b', 'c', 'd'] } }, chosenFeatOptions: {}, extraFeatIds: [] }, defs(6));
  const persisted = withCharacterBuild(projectCharacterBuild(advanced), defs(6));
  const back = applyCharacterBuildCommand(persisted.characterBuild, { type: 'reduce-class', classEntryId: 'warlock' });
  const slots = (build: typeof back) => build.records.filter(r => r.kind === 'invocation').map(r => [r.id, r.source.classLevel]).sort();
  assert.deepEqual(slots(back), slots(original.characterBuild));
  const reduced = projectCharacterBuild({ characterBuild: applyCharacterBuildCommand(back, { type: 'reduce-class', classEntryId: 'warlock' }) });
  const control = projectCharacterBuild({ characterBuild: applyCharacterBuildCommand(original.characterBuild, { type: 'reduce-class', classEntryId: 'warlock' }) });
  assert.deepEqual(reduced.classSpellSelections, control.classSpellSelections);
  assert.deepEqual(reduced.extraFeatIds, ['alert']);
});
