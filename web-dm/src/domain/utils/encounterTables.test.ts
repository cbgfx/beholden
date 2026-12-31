import { describe, expect, it } from "vitest";
import { calcEncounterDifficulty } from "./difficulty";
import { getMonsterXp } from "./xp";

// The tables of the Dungeon Master's Guides, written out so a single wrong number is noticed.
const XP_BY_CR: Record<string, number> = {
  0: 10, "1/8": 25, "1/4": 50, "1/2": 100, 1: 200, 2: 450, 3: 700, 4: 1_100, 5: 1_800, 6: 2_300, 7: 2_900, 8: 3_900, 9: 5_000, 10: 5_900,
  11: 7_200, 12: 8_400, 13: 10_000, 14: 11_500, 15: 13_000, 16: 15_000, 17: 18_000, 18: 20_000, 19: 22_000, 20: 25_000,
  21: 33_000, 22: 41_000, 23: 50_000, 24: 62_000, 25: 75_000, 26: 90_000, 27: 105_000, 28: 120_000, 29: 135_000, 30: 155_000,
};
const BUDGET_2024 = [
  [50, 75, 100], [100, 150, 200], [150, 225, 400], [250, 375, 500], [500, 750, 1_100], [600, 1_000, 1_400], [750, 1_300, 1_700],
  [1_000, 1_700, 2_100], [1_300, 2_000, 2_600], [1_600, 2_300, 3_100], [1_900, 2_900, 4_100], [2_200, 3_700, 4_700], [2_600, 4_200, 5_400],
  [2_900, 4_900, 6_200], [3_300, 5_400, 7_800], [3_800, 6_100, 9_800], [4_500, 7_200, 11_700], [5_000, 8_700, 14_200], [5_500, 10_700, 17_200], [6_400, 13_200, 22_000],
];
const THRESHOLDS_2014 = [
  [25, 50, 75, 100], [50, 100, 150, 200], [75, 150, 225, 400], [125, 250, 375, 500], [250, 500, 750, 1_100], [300, 600, 900, 1_400], [350, 750, 1_100, 1_700],
  [450, 900, 1_400, 2_100], [550, 1_100, 1_600, 2_400], [600, 1_200, 1_900, 2_800], [800, 1_600, 2_400, 3_600], [1_000, 2_000, 3_000, 4_500], [1_100, 2_200, 3_400, 5_100],
  [1_250, 2_500, 3_800, 5_700], [1_400, 2_800, 4_300, 6_400], [1_600, 3_200, 4_800, 7_200], [2_000, 3_900, 5_900, 8_800], [2_100, 4_200, 6_300, 9_500], [2_400, 4_900, 7_300, 10_900], [2_800, 5_700, 8_500, 12_700],
];

describe("experience for a monster", () => {
  it("follows its Challenge Rating when it has no XP of its own", () => {
    for (const [cr, xp] of Object.entries(XP_BY_CR)) expect([cr, getMonsterXp({ cr } as never)]).toEqual([cr, xp]);
    expect([getMonsterXp({ cr: "CR 1/4" } as never), getMonsterXp({ cr: 0.125 } as never), getMonsterXp({ cr: .33 } as never)]).toEqual([50, 25, 50]);
  });

  it("uses the monster's own XP first, wherever an import put it", () => {
    expect(getMonsterXp({ cr: 5, xp: "1,234" } as never)).toBe(1_234);
    expect(getMonsterXp({ cr: 5, raw_json: { xp: 0 } } as never)).toBe(0);
    expect([getMonsterXp(null), getMonsterXp({} as never), getMonsterXp({ cr: "unknown" } as never)]).toEqual([null, null, null]);
  });
});

describe("encounter difficulty", () => {
  it("has the 2024 budget of every level", () => {
    BUDGET_2024.forEach((row, index) => {
      const result = calcEncounterDifficulty({ partyHpMax: 1, hostileDpr: 0, playerLevels: [index + 1] });
      expect([index + 1, result.lowBudget, result.moderateBudget, result.highBudget]).toEqual([index + 1, ...row]);
    });
  });

  // Three to five characters against one monster: experience counts as it is.
  const rate = (level: number, xp: number, hostileCount = 1, size = 4) => calcEncounterDifficulty({
    partyHpMax: 1, hostileDpr: 0, totalXp: xp, playerLevels: Array(size).fill(level), hostileCount, ruleset: "5e",
  }).officialDifficulty;

  it("reaches each 2014 difficulty exactly at its threshold, at every level", () => {
    THRESHOLDS_2014.forEach(([, medium, hard, deadly], index) => {
      const level = index + 1;
      expect([level, rate(level, 1), rate(level, medium! * 4 - 1), rate(level, medium! * 4), rate(level, hard! * 4 - 1), rate(level, hard! * 4), rate(level, deadly! * 4 - 1), rate(level, deadly! * 4)])
        .toEqual([level, "Easy", "Easy", "Medium", "Medium", "Hard", "Hard", "Deadly"]);
    });
  });

  it("rates the example in the 2014 Dungeon Master's Guide as the book does", () => {
    // A bugbear and three hobgoblins (500 XP, doubled) against three 3rd-level and one 2nd-level character.
    expect(calcEncounterDifficulty({ partyHpMax: 1, hostileDpr: 0, totalXp: 500, playerLevels: [3, 3, 3, 2], hostileCount: 4, ruleset: "5e" }).officialDifficulty).toBe("Hard");
  });

  it("multiplies 2014 experience by the number of monsters, one step along for small and large parties", () => {
    /** The multiplier, found from the least experience that is Deadly for the party. */
    const multiplier = (hostileCount: number, size: number) => {
      const deadly = 1_100 * size;
      return [.5, 1, 1.5, 2, 2.5, 3, 4, 5].find((step) => rate(5, Math.ceil(deadly / step), hostileCount, size) === "Deadly" && rate(5, Math.ceil(deadly / step) - 1, hostileCount, size) !== "Deadly");
    };
    const counts = [1, 2, 3, 6, 7, 10, 11, 14, 15];
    expect(counts.map((count) => multiplier(count, 4))).toEqual([1, 1.5, 2, 2, 2.5, 2.5, 3, 3, 4]);
    expect(counts.map((count) => multiplier(count, 2))).toEqual([1.5, 2, 2.5, 2.5, 3, 3, 4, 4, 5]);
    expect(counts.map((count) => multiplier(count, 6))).toEqual([.5, 1, 1.5, 1.5, 2, 2, 2.5, 2.5, 3]);
  });
});
