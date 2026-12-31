// @vitest-environment jsdom
import { expect, it } from "vitest";
import { renderHook } from "@beholden/shared/tests/renderHook";
import { useCharacterSheetStats } from "./useCharacterSheetStats";

type Args = Parameters<typeof useCharacterSheetStats>[0];
const stats = async (combatant: object, more: { monster?: object; player?: object } = {}) => {
  const hook = await renderHook(() => useCharacterSheetStats({
    combatant: { overrides: {}, conditions: [], hpMax: 20, hpCurrent: 12, ac: 14, ...combatant },
    selectedMonster: more.monster ?? null, player: more.player ?? null,
  } as unknown as Args));
  return hook.result!;
};
const having = (...keys: string[]) => ({ conditions: keys.map((key) => ({ key })) });

it("adds the DM's changes to Armor Class and Hit Points", async () => {
  expect(await stats({ baseType: "monster", overrides: { acBonus: 2, hpMaxBonus: 5, tempHp: 7 } })).toMatchObject({ ac: 16, hpMax: 25, hpCur: 12, tempHp: 7 });
  expect(await stats({ baseType: "monster", overrides: { acBonus: -20, hpMaxBonus: -40, tempHp: -1 } })).toMatchObject({ ac: 0, hpMax: 1, tempHp: 0 });
  // A character's own sheet knows its Armor Class better than the copy in the encounter.
  expect((await stats({ baseType: "player" }, { player: { ac: 18 } })).ac).toBe(18);
});

it("works out a character's saving throws from proficiency and level", async () => {
  const player = { level: 9, str: 8, dex: 14, con: 15, int: 10, wis: 13, cha: 20, savingThrowProficiencies: ["Wisdom", "cha"] };
  expect((await stats({ baseType: "player" }, { player })).saves).toEqual({ str: -1, dex: 2, con: 2, int: 0, wis: 5, cha: 9 });
});

it("shows what conditions do to every way a monster can move", async () => {
  const monster = { speed: "30 ft., fly 40 ft. (hover), climb 5 ft.", str: 18 };
  expect(await stats({ baseType: "monster" }, { monster })).toMatchObject({ speed: 30, speedDisplay: monster.speed, abilities: { str: 18, cha: 10 } });
  expect(await stats({ baseType: "monster", ...having("slow") }, { monster })).toMatchObject({ speed: 20, speedDisplay: "20 ft., fly 30 ft. (hover), climb 0 ft." });
  expect(await stats({ baseType: "monster", ...having("slow", "paralyzed") }, { monster })).toMatchObject({ speed: 0, speedDisplay: "0 ft., fly 0 ft. (hover), climb 0 ft." });
  expect((await stats({ baseType: "monster", ...having("slow") }, { monster: { speed: { walk: 30, swim: "40 ft." } } })).speedDisplay).toBe("20, swim 30 ft.");
});

it("shows what conditions do to a character's speed", async () => {
  const speed = async (...keys: string[]) => (await stats({ baseType: "player", ...having(...keys) }, { player: { speed: 35 } })).speed;
  expect([await speed(), await speed("slow"), await speed("grappled")]).toEqual([35, 25, 0]);
});
