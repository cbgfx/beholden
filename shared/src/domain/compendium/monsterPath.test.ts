import { expect, it } from "vitest";
import { monsterPath, monsterRowPath } from "./monsterPath";

it("always says which edition is wanted, and keeps the two editions of one ID apart", () => {
  expect(monsterPath("m_wolf", "5e")).toBe("/api/compendium/monsters/m_wolf?preferRuleset=5e");
  expect(monsterPath("m_wolf", undefined)).toBe("/api/compendium/monsters/m_wolf?preferRuleset=5.5e");
  expect(monsterPath("a/b?c", "5e")).toBe("/api/compendium/monsters/a%2Fb%3Fc?preferRuleset=5e");
  expect(monsterRowPath({ id: "m_wolf", ruleset: "5e" })).not.toBe(monsterRowPath({ id: "m_wolf", ruleset: "5.5e" }));
});
