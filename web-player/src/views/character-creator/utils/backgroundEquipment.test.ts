import { describe, expect, it } from "vitest";
import { hasOpenEquipmentChoice } from "../shared/EquipmentItemChoices";
import { buildEquipmentItems, collectEquipmentLookupIds, collectEquipmentLookupNames, mergeCurrencyItems } from "./CharacterCreatorEquipmentUtils";
import { parseStartingEquipmentOptions } from "./CharacterCreatorEquipmentParseUtils";

const structured = [
  {
    id: "A",
    entries: [
      { kind: "item" as const, itemId: "i_dagger", quantity: 2, sourceLabel: "Dagger" },
      { kind: "choiceRef" as const, choiceKey: "background.tools" as const, quantity: 1, sourceLabel: "Gaming Set (any)" },
      { kind: "itemChoice" as const, choiceKey: "background.equipment.A.2", itemIds: ["i_crystal", "i_wand"], quantity: 1, sourceLabel: "Arcane Focus" },
      { kind: "currency" as const, denomination: "GP" as const, amount: 15 },
    ],
  },
  { id: "B", entries: [{ kind: "currency" as const, denomination: "GP" as const, amount: 50 }] },
];

describe("a pick between bundles", () => {
  const options = [{ id: "A", entries: [
    { kind: "packageChoice" as const, choiceKey: "k", packages: [
      { id: "a", entries: [{ kind: "item" as const, itemId: "i_light_crossbow", name: "Light Crossbow", quantity: 1 }, { kind: "item" as const, itemId: "i_bolt", quantity: 20, sourceLabel: "Bolts" }] },
      { id: "b", entries: [{ kind: "itemChoice" as const, choiceKey: "k.b.0", itemIds: ["i_club", "i_mace"], quantity: 1, sourceLabel: "Any Simple Weapon" }] },
    ] },
    { kind: "item" as const, itemId: "i_shield", name: "Shield", quantity: 1 },
  ] }];
  const items = [["i_light_crossbow", "Light Crossbow"], ["i_bolt", "Bolt"], ["i_club", "Club"], ["i_mace", "Mace"], ["i_shield", "Shield"]].map(([id, name]) => ({ id, name, type: null }));
  const inventory = (chosen: Record<string, string[]>) => buildEquipmentItems("A", "class", [], items, options, chosen).map((item) => `${item.quantity} ${item.name}`);
  const open = (chosen: Record<string, string[]>) => hasOpenEquipmentChoice(parseStartingEquipmentOptions(options), "A", chosen);

  it("shows every bundle and looks up all their items", () => {
    expect(parseStartingEquipmentOptions(options)[0]!.entries).toEqual(["Light Crossbow, 20× Bolts / Any Simple Weapon", "Shield"]);
    expect(collectEquipmentLookupIds("A", options)).toEqual(["i_light_crossbow", "i_bolt", "i_club", "i_mace", "i_shield"]);
  });

  it("gives only the picked bundle", () => {
    expect(inventory({ k: ["a"] })).toEqual(["1 Light Crossbow", "20 Bolt", "1 Shield"]);
    // A weapon picked before switching back to the crossbow does not come along.
    expect(inventory({ k: ["a"], "k.b.0": ["i_mace"] })).toEqual(["1 Light Crossbow", "20 Bolt", "1 Shield"]);
    expect(inventory({ k: ["b"], "k.b.0": ["i_mace"] })).toEqual(["1 Mace", "1 Shield"]);
  });

  it("stays open until the bundle and the picks inside it are made", () => {
    expect([open({}), open({ k: ["a"] }), open({ k: ["b"] }), open({ k: ["b"], "k.b.0": ["i_club"] })]).toEqual([true, false, true, false]);
  });
});

describe("structured background equipment", () => {
  it("projects canonical equipment options for display", () => {
    expect(parseStartingEquipmentOptions(structured)).toEqual([
      {
        id: "A",
        entries: ["2× Dagger", "Gaming Set (any)", "Arcane Focus", "15 GP"],
        text: "2× Dagger, Gaming Set (any), Arcane Focus, 15 GP",
        structuredEntries: structured[0].entries,
      },
      { id: "B", entries: ["50 GP"], text: "50 GP", structuredEntries: structured[1].entries },
    ]);
  });

  it("looks up direct IDs, choices, and referenced tools without guessing item names", () => {
    expect(collectEquipmentLookupNames("A", ["Dice Set"], structured)).toEqual(["Dice Set"]);
    expect(collectEquipmentLookupIds("A", structured)).toEqual(["i_dagger", "i_crystal", "i_wand"]);
  });

  it("creates canonical items, the selected focus, referenced tool, and currency", () => {
    expect(buildEquipmentItems(
      "A", "bg", ["Dice Set"],
      [
        { id: "i_dagger", name: "Dagger", type: "Melee Weapon", dmg1: "1d4" },
        { id: "i_crystal", name: "Crystal", type: "Adventuring Gear" },
        { id: "dice", name: "Dice Set", type: "Gaming Set" },
      ],
      structured,
      { "background.equipment.A.2": ["i_crystal"] },
    )).toEqual([
      // Weapons with quantity > 1 are split into separate quantity-1 rows (not stacked) —
      // this is the only way to get two independently-equippable starting weapons into
      // inventory, since there's no stack-splitting UI. See pushItem() in
      // CharacterCreatorEquipmentUtils.ts.
      expect.objectContaining({ name: "Dagger", quantity: 1, itemId: "i_dagger" }),
      expect.objectContaining({ name: "Dagger", quantity: 1, itemId: "i_dagger" }),
      expect.objectContaining({ name: "Dice Set", quantity: 1 }),
      expect.objectContaining({ name: "Crystal", quantity: 1, itemId: "i_crystal" }),
      expect.objectContaining({ name: "GP", currencyCode: "GP", quantity: 15, source: "custom" }),
    ]);
  });
});

describe("mergeCurrencyItems", () => {
  it("folds class and background coins of the same kind into one stack", () => {
    // What a Wizard with 50 GP from class equipment and 8 GP from a background used to end up with.
    const merged = mergeCurrencyItems([
      { id: "class-eq-6", name: "GP", currencyCode: "GP", quantity: 50 },
      { id: "class-eq-1", name: "Quarterstaff", quantity: 1 },
      { id: "bg-eq-6", name: "GP", currencyCode: "GP", quantity: 8 },
      { id: "bg-eq-2", name: "SP", currencyCode: "SP", quantity: 5 },
    ]);
    expect(merged).toEqual([
      { id: "class-eq-6", name: "GP", currencyCode: "GP", quantity: 58 },
      { id: "class-eq-1", name: "Quarterstaff", quantity: 1 },
      { id: "bg-eq-2", name: "SP", currencyCode: "SP", quantity: 5 },
    ]);
  });

  it("leaves ordinary items untouched, however they are named", () => {
    const items = [{ id: "a", name: "Gold Ring", quantity: 1 }, { id: "b", name: "Gold Ring", quantity: 1 }];
    expect(mergeCurrencyItems(items)).toEqual(items);
  });
});
