import { describe, expect, it } from "vitest";
import { deriveMulticlassSpellSlots, levelUpSpellSlots, type MulticlassSpellcastingClass } from "./multiclassSpellcasting";

function caster(id: string, level: number, progression: "full" | "half" | "third" | "pact", rounding?: "down" | "up", slots: number[] | null = null): MulticlassSpellcastingClass {
  return {
    entry: { id: `${id}-entry`, level },
    detail: {
      id,
      name: id,
      autolevels: [{ level, slots }],
      multiclass: { spellcasting: { progression, ...(rounding ? { rounding } : {}) } },
    },
  };
}

describe("levelUpSpellSlots", () => {
  it("shows the combined slots of a Wizard who takes a first Artificer level, and leaves Pact Magic alone", () => {
    const artificer = caster("artificer", 1, "half", "up", [2, 2]);
    const warlock = caster("warlock", 1, "pact", undefined, [2, 1]);
    const wizard = caster("wizard", 1, "full", undefined, [3, 2]);
    expect(levelUpSpellSlots([2, 2], artificer, [])).toEqual([2, 2]);
    expect(levelUpSpellSlots([2, 2], artificer, [wizard])).toEqual([2, 3]);
    expect(levelUpSpellSlots([2, 1], warlock, [wizard])).toEqual([2, 1]);
    expect(levelUpSpellSlots(null, artificer, [wizard])).toBeNull();
  });
});

describe("deriveMulticlassSpellSlots", () => {
  it("combines full, half, and third caster levels using their rules", () => {
    const result = deriveMulticlassSpellSlots([
      caster("wizard", 3, "full"),
      caster("paladin", 5, "half"),
      caster("fighter", 4, "third"),
    ]);
    expect(result.casterLevel).toBe(6);
    expect(result.sharedSlots).toEqual([0, 4, 3, 3]);
  });

  it("rounds Artificer-style half casting up", () => {
    const result = deriveMulticlassSpellSlots([
      caster("artificer", 3, "half", "up"),
      caster("wizard", 1, "full"),
    ]);
    expect(result.casterLevel).toBe(3);
  });

  it("uses a lone spellcasting class's own progression even on a multiclass character", () => {
    const result = deriveMulticlassSpellSlots([caster("paladin", 3, "half", "down", [0, 3])]);
    expect(result.sharedSlots).toEqual([0, 3]);
  });

  it("keeps Pact Magic separate from shared slots", () => {
    const result = deriveMulticlassSpellSlots([
      caster("bard", 4, "full", undefined, [0, 4, 3]),
      caster("warlock", 2, "pact", undefined, [2, 0, 2]),
    ]);
    expect(result.sharedSlots).toEqual([0, 4, 3]);
    expect(result.pactPools).toEqual([{ key: "pact:warlock-entry", classEntryId: "warlock-entry", className: "warlock", slots: [2, 0, 2] }]);
  });

  it("uses a lone third-caster subclass's own slot progression", () => {
    const result = deriveMulticlassSpellSlots([{
      entry: { id: "fighter-entry", level: 4, subclass: "sc_eldritch_knight" },
      detail: {
        id: "fighter",
        name: "Fighter",
        autolevels: [{ level: 4, slots: null }],
        subclassDetails: {
          sc_eldritch_knight: {
            name: "Eldritch Knight",
            spellcasting: { contribution: "third", progression: [{ level: 3, slots: [2] }, { level: 7, slots: [4, 2] }] },
          },
        },
      },
    }]);
    expect(result.sharedSlots).toEqual([0, 2]);
  });

  it("counts a subclass with its own spellcasting as a third caster without a mark in the data", () => {
    const rogue = (level: number): MulticlassSpellcastingClass => ({
      entry: { id: "rogue-entry", level, subclass: "Arcane Trickster" },
      detail: { id: "rogue", name: "Rogue", autolevels: [], subclassDetails: {
        sc_trickster: { name: "Arcane Trickster", spellcasting: { progression: [{ level: 3, slots: [2] }, { level: 7, slots: [4, 2] }, { level: 8 }] } },
      } },
    });
    expect(deriveMulticlassSpellSlots([rogue(9)]).sharedSlots).toEqual([0, 4, 2]);
    expect(deriveMulticlassSpellSlots([rogue(6), caster("wizard", 1, "full")])).toMatchObject({ casterLevel: 3, sharedSlots: [0, 4, 2] });
  });
});

// The Multiclass Spellcaster table from the Player's Handbook, spelled out so that one wrong digit
// anywhere in the app's table is noticed. Columns are spell levels 1 to 9.
describe("the Multiclass Spellcaster table", () => {
  it.each([
    [2, "3"], [3, "42"], [4, "43"], [5, "432"], [6, "433"], [7, "4331"], [8, "4332"], [9, "43331"], [10, "43332"],
    [11, "433321"], [12, "433321"], [13, "4333211"], [14, "4333211"], [15, "43332111"], [16, "43332111"],
    [17, "433321111"], [18, "433331111"], [19, "433332111"], [20, "433332211"],
  ])("gives combined caster level %i the book's slots", (level, row) => {
    const { casterLevel, sharedSlots } = deriveMulticlassSpellSlots([caster("wizard", level - 1, "full"), caster("cleric", 1, "full")]);
    expect(casterLevel).toBe(level);
    expect(sharedSlots).toEqual([0, ...[...row].map(Number)]);
  });

  it("rounds each class on its own before adding, so odd half and third levels are lost", () => {
    const level = (...classes: MulticlassSpellcastingClass[]) => deriveMulticlassSpellSlots(classes).casterLevel;
    expect(level(caster("paladin", 3, "half"), caster("ranger", 3, "half"))).toBe(2);
    expect(level(caster("fighter", 5, "third"), caster("rogue", 5, "third"))).toBe(2);
    expect(level(caster("paladin", 1, "half", "up"), caster("wizard", 1, "full"))).toBe(2);
  });
});
