/** The 2014 Bard's Magical Secrets are part of the number in the Spells Known column. */
import { expect, it } from "vitest";
import { getPreparedSpellCount } from "./CharacterCreatorSpellcastingUtils";

const secrets = (level: number, includedInKnown?: true) => ({ name: "Magical Secrets", choices: [
  { id: `secrets_${level}`, kind: "spell" as const, lists: ["sl_wizard"], count: 2, maxLevel: 5, mode: "known" as const, includedInKnown }] });
const bard = (includedInKnown?: true) => ({ name: "Bard", autolevels: [
  { level: 9, slots: null, features: [], counters: [], spellsPrepared: 12 },
  { level: 10, slots: null, features: [secrets(10, includedInKnown)], counters: [], spellsPrepared: 14 },
  { level: 14, slots: null, features: [secrets(14, includedInKnown)], counters: [], spellsPrepared: 18 },
] }) as never;

it("leaves room in the known spells for the picks that count toward them", () => {
  expect([9, 10, 14].map((level) => getPreparedSpellCount(bard(true), level))).toEqual([12, 12, 14]);
});

it("leaves the number alone for picks that come on top (College of Lore)", () => {
  expect(getPreparedSpellCount(bard(), 10)).toBe(14);
});
