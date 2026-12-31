// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderHook } from "@beholden/shared/tests/renderHook";

const mocks = vi.hoisted(() => ({ api: vi.fn(), listener: { current: (_message: unknown) => {} } }));
vi.mock("@/services/api", () => ({ api: mocks.api }));
vi.mock("@/services/ws", () => ({ useWs: (listener: (message: unknown) => void) => { mocks.listener.current = listener; } }));
import { useCharacterLiveUpdates } from "./useCharacterLiveUpdates";

const combat = { encounterId: "fight", combatantId: "me", activeCombatantId: null, usedReaction: false, engagedEnemies: [], allies: [] };
const onXp = vi.fn(), onConcentration = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  onXp.mockReset(); onConcentration.mockReset();
  mocks.api.mockReset().mockImplementation(async (url: string) => url.endsWith("/bastions") ? { bastions: [{ id: "old", name: "Old", campaignId: "c" }, { id: "home", name: "Home", active: true, campaignId: "c" }] }
    : url.endsWith("/combat-status") ? { combat } : { prompt: null });
});
afterEach(() => { vi.useRealTimers(); });

const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(50); });
/** What the sheet asks the server for again after a message; empty when it ignores the message. */
async function refreshedBy(type: string, payload: object = {}) {
  mocks.api.mockClear();
  await act(async () => mocks.listener.current({ type, payload }));
  await settle();
  return mocks.api.mock.calls.map(([url]) => String(url).split("/").at(-1)).sort();
}
async function setup() {
  const hook = await renderHook(() => useCharacterLiveUpdates("hero", onXp, onConcentration));
  await settle();
  return hook;
}

it("loads the active bastion and the fight the character is in", async () => {
  const hook = await setup();
  expect(hook.result.activeBastion).toEqual({ id: "home", name: "Home", campaignId: "c" });
  expect(hook.result.combatStatus).toEqual(combat);
  expect(hook.result.initiativePrompt).toBeNull();
});

it("refreshes exactly what each message is about", async () => {
  await setup();
  expect(await refreshedBy("ws:reconnected")).toEqual(["bastions", "combat-status", "initiative-prompt"]);
  expect(await refreshedBy("bastions:delta")).toEqual(["bastions"]);
  expect(await refreshedBy("players:delta")).toEqual(["bastions", "combat-status"]);
  for (const type of ["encounter:combatantsDelta", "encounters:delta", "encounter:combatStateChanged"]) {
    expect([type, await refreshedBy(type, { encounterId: "fight" })]).toEqual([type, ["combat-status"]]);
    expect([type, await refreshedBy(type, { encounterId: "another" })]).toEqual([type, []]);
  }
  expect(await refreshedBy("initiative:fulfilled", { characterId: "hero", combatantId: "me" })).toEqual(["combat-status", "initiative-prompt"]);
  expect(await refreshedBy("initiative:fulfilled", { characterId: "friend", combatantId: "them" })).toEqual([]);
});

it("shows prompts and alerts meant for this character only", async () => {
  const hook = await setup();
  await refreshedBy("initiative:prompt", { encounterId: "fight", prompts: [{ characterId: "friend", combatantId: "them" }] });
  expect(hook.result.initiativePrompt).toBeNull();
  await refreshedBy("initiative:prompt", { encounterId: "fight", prompts: [{ characterId: "friend", combatantId: "them" }, { characterId: "hero", combatantId: "me" }] });
  expect(hook.result.initiativePrompt).toEqual({ encounterId: "fight", combatantId: "me" });

  await refreshedBy("concentration:check", { characterId: "friend", dc: 12 });
  await refreshedBy("xp:awarded", { characterId: "friend" });
  expect([onConcentration, onXp].map((spy) => spy.mock.calls.length)).toEqual([0, 0]);
  await refreshedBy("concentration:check", { characterId: "hero", dc: 15 });
  await refreshedBy("xp:awarded", { characterId: "hero" });
  expect(onConcentration).toHaveBeenCalledExactlyOnceWith({ dc: 15 });
  expect(onXp).toHaveBeenCalledOnce();
});

it("flips the reaction at once, and back when the server refuses", async () => {
  const hook = await setup();
  await act(async () => { await hook.result.toggleReaction(); });
  expect(hook.result.combatStatus?.usedReaction).toBe(true);
  expect(JSON.parse(mocks.api.mock.calls.at(-1)![1].body)).toEqual({ usedReaction: true });
  mocks.api.mockRejectedValueOnce(new Error("offline"));
  await act(async () => { await hook.result.toggleReaction(); });
  expect(hook.result.combatStatus?.usedReaction).toBe(true);
});
