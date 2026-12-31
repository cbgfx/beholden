// @vitest-environment jsdom
import React, { act } from "react";
import { expect, it, vi } from "vitest";
import { renderHook } from "@beholden/shared/tests/renderHook";
import { useLevelUpActions } from "./useLevelUpActions";

type Args = Parameters<typeof useLevelUpActions>[0];
type Spell = Args["classSpells"][number];

/** The hook with real state behind the ability points, so clicks can be repeated like a player's. */
function useSetup(overrides: Partial<Args>) {
  const [asiStats, setAsiStats] = React.useState<Record<string, number>>({});
  const actions = useLevelUpActions({
    baseScores: {}, hd: 8, conMod: 2, classCantrips: [], classSpells: [], classInvocations: [],
    lockedCantripIds: new Set(), lockedSpellIds: new Set(), lockedInvocationIds: new Set(),
    preparedSpellProgressionGrantedKeys: new Set(), maxSpellLevel: 2, allowedInvocationIds: new Set(),
    setHpChoice: vi.fn(), setPhysicalDieResult: vi.fn(), setManualHp: vi.fn(), setAsiMode: vi.fn(), setAsiStats,
    ...overrides,
  });
  return { ...actions, asiStats };
}
const names = (spells: Spell[]) => spells.map((spell) => spell.name);

it("offers only class spells that can be cast and are not known or granted already", async () => {
  const spell = (name: string, level: number) => ({ id: name, name, level });
  const hook = await renderHook(useSetup, {
    classCantrips: [spell("Light", 0), spell("Guidance", 0)], lockedCantripIds: new Set(["Light"]),
    classSpells: [spell("Light", 0), spell("Bless", 1), spell("Aid", 2), spell("Haste", 3), spell("Known", 1), spell("Granted Spell", 2)],
    lockedSpellIds: new Set(["Known"]), preparedSpellProgressionGrantedKeys: new Set(["grantedspell"]),
    // Only what the character qualifies for is allowed; a repeatable one may be taken again.
    classInvocations: [{ id: "new", name: "New" }, { id: "had", name: "Had" }, { id: "again", name: "Again", repeatable: true }, { id: "high", name: "Too High" }],
    lockedInvocationIds: new Set(["had", "again"]), allowedInvocationIds: new Set(["new", "had", "again"]),
  });
  expect(names(hook.result.availableCantripChoices)).toEqual(["Guidance"]);
  expect(names(hook.result.availableSpellChoices)).toEqual(["Bless", "Aid"]);
  expect(names(hook.result.availableInvocationChoices)).toEqual(["New", "Again"]);
});

it("spends exactly two ability points and never raises a score above 20", async () => {
  const hook = await renderHook(useSetup, { baseScores: { str: 16, dex: 19, con: 20 } });
  const click = (key: string, mode: "asi" | "feat" = "asi") => act(async () => hook.result.toggleAsiPoint(key, mode));
  const spent = () => Object.fromEntries(Object.entries(hook.result.asiStats).filter(([, value]) => value > 0));

  await click("con");
  expect(spent()).toEqual({});
  await click("str", "feat");
  expect(spent()).toEqual({});
  await click("str"); await click("str");
  expect(spent()).toEqual({ str: 2 });
  // Both points are used, so another ability gets nothing until one is taken back.
  await click("dex");
  expect(spent()).toEqual({ str: 2 });
  await click("str"); await click("dex");
  expect(spent()).toEqual({ str: 1, dex: 1 });
  await click("dex");
  expect(spent()).toEqual({ str: 1 });
});
