import { expect, it } from "vitest";
import { currencyCodeForName, itemModifierBonus, totalInventoryWeight } from "./items";

it("recognises coins by code or by name, and nothing else", () => {
  expect(["gp", "Gold Pieces", "Silver Piece (SP)", "Electrum Piece"].map(currencyCodeForName)).toEqual(["GP", "GP", "SP", "EP"]);
  expect(["Gold Piece (SP)", "Zandria Rescue Payment (Gold Piece)", "", null].map(currencyCodeForName)).toEqual([null, null, null, null]);
});

it("adds up weight by quantity, leaving out containers that hold it for free", () => {
  const items = [{ weight: 2, quantity: 3 }, { weight: "1.5" }, { weight: 50, quantity: 1, containerId: "bag" }, null];
  expect(totalInventoryWeight(items, [{ id: "bag", ignoreWeight: true }])).toBe(7.5);
  expect(totalInventoryWeight(items, [{ id: "bag" }])).toBe(57.5);
});

it("applies an unarmored bonus only when it is known that no armor is worn", () => {
  const modifiers = [{ target: "ac", amount: 2, requiresNoArmor: true }, { target: "ac", amount: 1 }] as Parameters<typeof itemModifierBonus>[0];
  expect(itemModifierBonus(modifiers, "ac")).toBe(1);
  expect(itemModifierBonus(modifiers, "ac", { armorEquipped: false, shieldEquipped: false })).toBe(3);
  expect(itemModifierBonus(modifiers, "ac", { armorEquipped: true, shieldEquipped: false })).toBe(1);
});
