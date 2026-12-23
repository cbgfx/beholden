// @vitest-environment jsdom
import { act } from "react";
import { expect, it, vi, beforeEach } from "vitest";
import { renderHook } from "@beholden/shared/tests/renderHook";
import { useCombatInitiativeActions } from "./hooks/actions/useCombatInitiativeActions";
import type { EncounterActor } from "@/domain/types/domain";
const mocks = vi.hoisted(() => ({ api: vi.fn(), put: vi.fn() }));
vi.mock("@/services/api", () => ({ api: mocks.api }));
vi.mock("@/services/encounterApi", () => ({ putEncounterCombatant: mocks.put }));
beforeEach(() => { mocks.api.mockReset(); mocks.put.mockReset(); });
const args = (orderedCombatants: EncounterActor[]) => ({ encounterId: "enc", orderedCombatants, inpcsById: {}, monsterCache: {}, setMonsterCache: vi.fn(), campaignRuleset: "5e" as const, refresh: vi.fn().mockResolvedValue(undefined) });
it("explains a no-op roll", async () => {
  const hook = await renderHook(useCombatInitiativeActions, args([]));
  await act(async () => { await hook.result!.rollInitiativeForMonsters(); });
  expect(hook.result!.initiativeFeedback).toContain("Add combatants");
  expect(hook.result!.initiativeBusy).toBe(false);
});
it("reports how many players were prompted", async () => {
  mocks.api.mockResolvedValue({ prompted: 2 });
  const hook = await renderHook(useCombatInitiativeActions, args([{ baseType: "player", initiative: null } as EncounterActor]));
  await act(async () => { await hook.result!.rollInitiativeForMonsters(); });
  expect(hook.result!.initiativeFeedback).toContain("Asked 2 players to roll");
  expect(hook.result!.initiativeError).toBe(false);
});
it("reports failed rolls instead of silently succeeding", async () => {
  mocks.put.mockRejectedValue(new Error("offline"));
  const hook = await renderHook(useCombatInitiativeActions, args([{ id: "world", baseType: "world", initiative: null } as EncounterActor]));
  await act(async () => { await hook.result!.rollInitiativeForMonsters(); });
  expect(hook.result!.initiativeFeedback).toContain("1 initiative action failed");
  expect(hook.result!.initiativeError).toBe(true);
});
it("fetches the full statblock when only the roster's metrics summary is cached", async () => {
  // The summary has no DEX; using it would roll every monster at -5.
  mocks.api.mockResolvedValue({ id: "m_bodak", dex: 16 });
  mocks.put.mockResolvedValue(undefined);
  const random = vi.spyOn(Math, "random").mockReturnValue(0); // d20 roll of 1
  try {
    const hook = await renderHook(useCombatInitiativeActions, {
      ...args([{ id: "b1", baseType: "monster", baseId: "m_bodak", initiative: null } as EncounterActor]),
      monsterCache: { "/api/compendium/monsters/m_bodak?preferRuleset=5e": { id: "m_bodak", cr: 6, _summaryOnly: true } as never },
    });
    await act(async () => { await hook.result!.rollInitiativeForMonsters(); });
    expect(mocks.api).toHaveBeenCalledWith("/api/compendium/monsters/m_bodak?preferRuleset=5e");
    expect(mocks.put).toHaveBeenCalledWith("enc", "b1", { initiative: 4 }); // 1 + DEX +3
  } finally { random.mockRestore(); }
});
it("treats a missing DEX score as +0, not as a score of 0", async () => {
  const { dexModFromMonster } = await import("./utils/combat");
  expect(dexModFromMonster({ id: "x" } as never)).toBe(0);
  expect(dexModFromMonster({ id: "x", dex: 8 } as never)).toBe(-1);
});
