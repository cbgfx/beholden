import { expect, it } from "vitest";
import { foldLegacyHitDice, hitDicePools, hitDiceText, hitDiceSpentWithCurrent } from "./hitDice";

const maximum = new Map([[8, 3], [10, 2]]);

it("works out what is left from what was spent, within the maximum", () => {
  const pools = hitDicePools(maximum, { "8": 1, "10": 9 });
  expect(pools).toEqual([{ dieSize: 8, max: 3, current: 2 }, { dieSize: 10, max: 2, current: 0 }]);
  expect(hitDiceSpentWithCurrent(pools, 10, 2)).toEqual({ "8": 1 });
  expect(hitDicePools(maximum, null).map((pool) => pool.current)).toEqual([3, 2]);
});

it("turns the old counts of dice left into dice spent, once", () => {
  expect(foldLegacyHitDice({ hitDiceCurrentBySize: { "8": 1 }, hitDiceCurrent: 3 }, maximum)).toEqual({ hitDiceSpent: { "8": 2 } });
  expect(foldLegacyHitDice({ hitDiceSpent: { "8": 2 } }, maximum)).toBeNull();
});

it("uses an old total only when all the dice are the same size", () => {
  expect(foldLegacyHitDice({ hitDiceCurrent: 1 }, new Map([[8, 3]]))).toEqual({ hitDiceSpent: { "8": 2 } });
  // With two sizes nobody can say which dice the total meant, so nothing counts as spent.
  expect(foldLegacyHitDice({ hitDiceCurrent: 1 }, maximum)?.hitDiceSpent ?? {}).toEqual({});
});

it("writes each class's own dice, not the level with the first class's die", () => {
  expect(hitDiceText(hitDicePools(maximum, { "8": 1 }))).toBe("3d8 + 2d10");
  expect(hitDiceText([])).toBe("");
});
