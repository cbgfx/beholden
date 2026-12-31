// @vitest-environment jsdom
import { act } from "react";
import { expect, it, vi } from "vitest";
import { deferred, renderHook } from "@beholden/shared/tests/renderHook";

const mocks = vi.hoisted(() => ({ fetchEncounter: vi.fn(), fetchActors: vi.fn(), dispatch: vi.fn(), state: { encounters: [] as unknown[] } }));
vi.mock("@/services/encounterApi", () => ({ fetchEncounter: mocks.fetchEncounter }));
vi.mock("@/services/actorApi", () => ({ fetchEncounterActors: mocks.fetchActors }));
vi.mock("@/store", () => ({ useStore: () => ({ state: mocks.state, dispatch: mocks.dispatch }) }));
import type { State } from "@/store/state";
import { useCombatViewModel } from "./useCombatViewModel";
import { useEncounterCombatants } from "./useEncounterCombatants";
import { useLoadedEncounter } from "./useLoadedEncounter";

it("reads the encounter itself when its adventure is not open, and never shows another one's", async () => {
  mocks.fetchEncounter.mockImplementation((id: string) => (id === "e1" ? Promise.resolve({ id, name: "Ambush" }) : new Promise(() => {})));
  let id = "e1";
  const hook = await renderHook(() => useLoadedEncounter(id));
  await act(async () => {});
  expect(hook.result?.name).toBe("Ambush");
  id = "e2";
  await hook.rerender(undefined);
  expect(hook.result).toBeNull();
});

it("leaves out combatants of the fight that was open before", async () => {
  const state = { combatants: [{ id: "a", encounterId: "old" }, { id: "b", encounterId: "e1" }], players: [], inpcs: [], encounters: [] } as unknown as State;
  const hook = await renderHook(() => useCombatViewModel({ encounterId: "e1", state, targetId: "a" }));
  expect(hook.result.combatants.map((combatant) => combatant.id)).toEqual(["b"]);
  expect(hook.result.target).toBeNull();
});

it("ignores combatants that arrive after another fight was opened", async () => {
  const slow = deferred<unknown[]>();
  mocks.fetchActors.mockImplementation((id: string) => (id === "e1" ? slow.promise : Promise.resolve([{ id: "new" }])));
  mocks.dispatch.mockReset();
  let id = "e1";
  const hook = await renderHook(() => useEncounterCombatants(id, mocks.dispatch));
  id = "e2";
  await hook.rerender(undefined);
  await act(async () => { slow.resolve([{ id: "late" }]); });
  expect(mocks.dispatch.mock.calls).toEqual([[{ type: "setCombatants", combatants: [{ id: "new" }] }]]);
});
