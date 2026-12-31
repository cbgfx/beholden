import { expect, it } from "vitest";
import {
  buildGrantedSpellDataFromEffects, collectProficiencyChoiceEffectsFromEffects,
  deriveAttunementLimitFromEffects, isProficiencyChoiceOffered, parseFeatureEffects,
  withoutGrantedOptions,
} from "@/domain/character/parseFeatureEffects";
import { hasWeaponProficiency } from "@/views/character/inventory/CharacterInventory";
import { splitWeaponProficiencyNames } from "@/views/character/CharacterSheetUtils";
import { isCreatorProficiencyChoiceOffered } from "@/views/character-creator/utils/creatorProficiencyChoices";

const feature = (classEffects: unknown[], classChoices: unknown[] = []) => parseFeatureEffects({
  source: { id: "f", kind: "class", name: "Feature", rawFeatureId: "f" } as never, text: "", classEffects, classChoices,
});
const attunement = (value: number) => feature([{ type: "modifier", target: "attunement_limit", mode: "set_minimum", amount: { kind: "fixed", value } }]);
const scores = (int: number) => ({ str: 10, dex: 10, con: 10, int, wis: 10, cha: 10 });

it("raises the attunement limit to the highest one granted, and never below three", () => {
  expect(deriveAttunementLimitFromEffects([])).toBe(3);
  expect(deriveAttunementLimitFromEffects([attunement(2)])).toBe(3);
  expect(deriveAttunementLimitFromEffects([attunement(5), attunement(4)])).toBe(5);
});

it("counts uses as twice the Intelligence modifier, or one plus it, with their minimum", () => {
  const uses = (amount: object, int: number) => buildGrantedSpellDataFromEffects(
    [feature([{ type: "resource_grant", resourceKey: "k", label: "K", max: { kind: "ability_mod", ability: "int", ...amount }, reset: "long_rest" }])], scores(int),
  ).resources[0]?.max;
  expect([8, 10, 12, 16, 20].map((int) => uses({ multiplier: 2, min: 2 }, int))).toEqual([2, 2, 2, 6, 10]);
  expect([8, 10, 12, 16, 20].map((int) => uses({ add: 1, min: 2 }, int))).toEqual([2, 2, 2, 4, 6]);
});

it("offers another Artisan's Tools only to someone who already has the granted one", () => {
  const [choice] = collectProficiencyChoiceEffectsFromEffects([feature([], [
    { kind: "proficiency", category: "tool", count: 1, from: "artisan_tools", ifProficient: "Smith's Tools" },
  ])]);
  expect(choice!.choice?.options).toHaveLength(17);
  expect(choice!.choice?.options).not.toContain("Herbalism Kit");
  expect(isProficiencyChoiceOffered(choice!, ["Tinker's Tools"])).toBe(false);
  expect(isProficiencyChoiceOffered(choice!, ["smith's tools"])).toBe(true);

  const form = { chosenClassTools: [] as string[], chosenBgTools: [], chosenRaceTools: [], chosenFeatOptions: {}, chosenFeatureChoices: { "classfeature:f:choice:0": ["Mason's Tools"] } };
  // A pick left over from before the player changed their tools does not keep the choice open.
  expect(isCreatorProficiencyChoiceOffered(choice!, form, null, null)).toBe(false);
  expect(isCreatorProficiencyChoiceOffered(choice!, { ...form, chosenClassTools: ["Smith's Tools"] }, null, null)).toBe(true);
  expect(isCreatorProficiencyChoiceOffered(choice!, form, null, { proficiencies: { tools: { fixed: ["Smith's Tools"] } } })).toBe(true);
});

it("does not offer a tool that the same features grant", () => {
  const parsed = [feature([{ type: "proficiency_grant", category: "tool", grants: ["Calligrapher's Supplies", "Cartographer's Tools"] }],
    [{ kind: "proficiency", category: "tool", count: 1, from: "artisan_tools", ifProficient: "Calligrapher's Supplies" }])];
  const options = withoutGrantedOptions(collectProficiencyChoiceEffectsFromEffects(parsed)[0]!, parsed).choice?.options;
  expect(options).toHaveLength(15);
  expect(options).not.toContain("Cartographer's Tools");
});

it("reads Martial Ranged Weapons as a weapon proficiency", () => {
  // It is one proficiency, not "all martial weapons" plus "all ranged weapons".
  expect(splitWeaponProficiencyNames("Martial Ranged Weapons")).toEqual(["Martial Ranged Weapons"]);
  const prof = { weapons: [{ name: "Martial Ranged Weapons", source: "Artillerist" }] } as never;
  const weapon = (type: string, properties: string[]) => ({ id: "w", name: "W", quantity: 1, type, dmg1: "1d8", properties }) as never;
  expect(hasWeaponProficiency(weapon("Ranged Weapon", ["M", "A"]), prof)).toBe(true);
  expect(hasWeaponProficiency(weapon("Melee Weapon", ["M"]), prof)).toBe(false);
  expect(hasWeaponProficiency(weapon("Ranged Weapon", ["A"]), prof)).toBe(false);
});
