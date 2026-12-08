import { describe, it, expect } from "vitest";
import { restPreparationLimit, validRestPreparation } from "./LongRestSpellPreparation";
import type { CharacterClassDetailSelection } from "../CharacterViewTypes";
const selection = (name: string, recovery?: "long_rest", limit?: number) => ({ detail: { name, preparedSpellChanges: recovery, preparedSpellChangeLimit: limit } } as CharacterClassDetailSelection);
describe("long-rest spell preparation", () => {
  it("uses compendium eligibility and edition-specific replacement rules", () => {
    expect(restPreparationLimit(selection("Ranger"), "5e")).toBeNull();
    expect(restPreparationLimit(selection("Ranger", "long_rest"), "5.5e")).toBe(1);
    expect(restPreparationLimit(selection("Paladin", "long_rest"), "5.5e")).toBe(1);
    expect(restPreparationLimit(selection("Paladin", "long_rest"), "5e")).toBe(Infinity);
    expect(restPreparationLimit(selection("Cleric", "long_rest"), "5.5e")).toBe(Infinity);
    expect(restPreparationLimit(selection("Custom", "long_rest", 2), "5.5e")).toBe(2);
  });
  it("allows one replacement but refuses two or dropping spells without replacing them", () => {
    expect(validRestPreparation(["a", "b"], ["a", "c"], 2, 1)).toBe(true);
    expect(validRestPreparation(["a", "b"], ["c", "d"], 2, 1)).toBe(false);
    expect(validRestPreparation(["a", "b"], ["a"], 2, 1)).toBe(false);
    expect(validRestPreparation(["a", "b"], ["a", "b", "c"], 2, Infinity)).toBe(false);
    expect(validRestPreparation(["a", "b"], ["c", "d"], 2, Infinity)).toBe(true);
  });
});
