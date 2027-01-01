import { expect, it } from "vitest";
import { buildSelectedFeatSpellcastingAbilityChoices, resolveFeatSpellEntries } from "./FeatSpellcastingUtils";
import type { ParsedFeatDetailLike } from "./FeatChoiceTypes";

const abilities = ["Intelligence", "Wisdom", "Charisma"];
function feat(name: string, choiceType: "spellcasting_ability" | "ability_score"): ParsedFeatDetailLike {
  return {
    id: "f_test", name,
    parsed: {
      grants: { cantrips: ["Mending"], spells: ["Magic Weapon"] },
      choices: [{ id: "ability", type: choiceType, count: 1, options: abilities }],
      spellcastingAbilityFromChoiceId: "ability",
    },
  } as unknown as ParsedFeatDetailLike;
}

it("asks for the spellcasting ability of a feat, and gives its spells that ability", () => {
  const mark = feat("Mark of Making", "spellcasting_ability"), key = "bg:Mark of Making:ability";
  const ask = (selectedChoices: Record<string, string[]>) => buildSelectedFeatSpellcastingAbilityChoices({ selectedChoices, bgOriginFeatDetail: mark });
  expect(ask({})).toEqual([expect.objectContaining({ key, title: "Spellcasting Ability", options: abilities, chosen: [], max: 1 })]);
  expect(ask({ [key]: ["Wisdom"] })[0]!.chosen).toEqual(["Wisdom"]);

  const spells = (selectedChoices: Record<string, string[]>) => resolveFeatSpellEntries({ feat: mark, selectedChoices, getChoiceKey: (choice) => `bg:Mark of Making:${choice.id}` })
    .map((entry) => [entry.name, entry.ability]);
  expect(spells({ [key]: ["Wisdom"] })).toEqual([["Mending", "wis"], ["Magic Weapon", "wis"]]);
  // Nothing is assumed while the choice is open; the sheet uses the class's ability until then.
  expect(spells({})).toEqual([["Mending", null], ["Magic Weapon", null]]);
});

it("does not ask twice when the ability score increase decides it", () => {
  expect(buildSelectedFeatSpellcastingAbilityChoices({ levelUpFeatDetails: [{ level: 4, featId: "f_test", feat: feat("Cold Caster", "ability_score") }] })).toEqual([]);
});
