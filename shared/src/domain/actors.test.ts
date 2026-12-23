import { expect, it } from "vitest";
import { overridesAfterLongRest, resolveActorDamage, resolveActorHealing } from "./actors";

const none = { tempHp: 0, acBonus: 0, hpMaxBonus: 0 };

it("takes damage from temporary HP first and never goes below 0", () => {
  expect(resolveActorDamage({ hpCurrent: 10, overrides: { ...none, tempHp: 4 } }, 6)).toEqual({ hpCurrent: 8, overrides: none });
  expect(resolveActorDamage({ hpCurrent: 10, overrides: none }, 99)?.hpCurrent).toBe(0);
  expect(resolveActorDamage({ hpCurrent: 10, overrides: none }, 0)).toBeNull();
  expect(resolveActorDamage({ hpCurrent: null, overrides: none }, 5)).toBeNull();
});

it("ends a polymorph at 0 HP and carries the rest of the damage to the original body", () => {
  const bear = {
    hpCurrent: 5, overrides: { tempHp: 0, acBonus: 3, hpMaxBonus: 24 },
    conditions: [{ key: "poisoned" }, { key: "polymorphed", originalHpCurrent: 12, originalAcBonus: 1, originalHpMaxBonus: 2 }],
  };
  expect(resolveActorDamage(bear, 4)).toEqual({ hpCurrent: 1, overrides: bear.overrides });
  expect(resolveActorDamage(bear, 8)).toEqual({
    hpCurrent: 9, overrides: { tempHp: 0, acBonus: 1, hpMaxBonus: 2 }, conditions: [{ key: "poisoned" }],
  });
});

it("heals up to the maximum, counting a bonus to it", () => {
  expect(resolveActorHealing({ hpCurrent: 5, hpMax: 10, overrides: none }, 20)?.hpCurrent).toBe(10);
  expect(resolveActorHealing({ hpCurrent: 5, hpMax: 10, overrides: { ...none, hpMaxBonus: 5 } }, 20)?.hpCurrent).toBe(15);
});

it("a long rest keeps only the bonuses marked permanent", () => {
  expect(overridesAfterLongRest({ tempHp: 5, acBonus: 2, hpMaxBonus: 4, permanent: { hpMaxBonus: true } }))
    .toMatchObject({ tempHp: 0, acBonus: 0, hpMaxBonus: 4 });
});
