// @vitest-environment jsdom
import { act } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { renderHook, deferred } from "@beholden/shared/tests/renderHook";
import { useCombatFightActions } from "./useCombatFightActions";
const h = vi.hoisted(() => ({ put: vi.fn(), combatant: vi.fn(), navigate: vi.fn() }));
vi.mock("@/services/encounterApi", () => ({ putEncounter: h.put, putEncounterCombatant: h.combatant }));
vi.mock("react-router-dom", () => ({ useNavigate: () => h.navigate }));
beforeEach(() => { h.put.mockReset(); h.combatant.mockReset(); h.navigate.mockReset(); });
const args = () => ({ campaignId: "campaign", encounterId: "encounter", orderedCombatants: [], setRound: vi.fn(), setActiveId: vi.fn(), setTargetId: vi.fn(), persistCombatState: vi.fn() });
it("saves completion and cleared turn together, and only leaves the fight after the server accepts it", async () => {
  const saved = deferred<unknown>(); h.put.mockReturnValue(saved.promise);
  const inputs = args(); const hook = await renderHook(useCombatFightActions, inputs);
  let pending!: Promise<void>;
  act(() => { pending = hook.result.endCombat(); });
  expect(h.put).toHaveBeenCalledWith("encounter", { status: "Complete", combat: { round: 1, activeCombatantId: null } });
  expect(h.navigate).not.toHaveBeenCalled();
  await act(async () => { saved.resolve({}); await pending; });
  expect(h.navigate).toHaveBeenCalledWith("/campaign/campaign");
  expect(inputs.persistCombatState).not.toHaveBeenCalled();
});
it("rejects a failed completion instead of navigating away and hiding it", async () => {
  h.put.mockRejectedValue(new Error("offline"));
  const hook = await renderHook(useCombatFightActions, args());
  await act(async () => { await expect(hook.result.endCombat()).rejects.toThrow("offline"); });
  expect(h.navigate).not.toHaveBeenCalled();
});
