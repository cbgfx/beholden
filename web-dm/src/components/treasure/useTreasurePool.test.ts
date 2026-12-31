// @vitest-environment jsdom
import { act } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { renderHook, deferred } from "@beholden/shared/tests/renderHook";
const h = vi.hoisted(() => ({ campaign: vi.fn(), adventure: vi.fn(), encounter: vi.fn(), api: vi.fn(), dispatch: vi.fn(), campaignId: "a", listen: null as null | ((message: unknown) => void) }));
vi.mock("@/store", () => ({ useStore: () => ({ state: { selectedCampaignId: h.campaignId, campaignTreasure: [], adventureTreasure: [], encounterTreasure: [] }, dispatch: h.dispatch }) }));
vi.mock("@/services/api", () => ({ api: h.api, jsonInit: (method: string, body: unknown) => ({ method, body }) }));
vi.mock("@/services/collectionApi", () => ({ fetchCampaignTreasureList: h.campaign, fetchAdventureTreasureList: h.adventure, fetchEncounterTreasureList: h.encounter }));
vi.mock("@/services/ws", () => ({ useWs: (listen: (message: unknown) => void) => { h.listen = listen; } }));
import { useTreasurePool, type TreasureScope } from "./useTreasurePool";
import type { TreasureEntry } from "@/domain/types/domain";
beforeEach(() => {
  h.campaignId = "a"; h.dispatch.mockReset();
  for (const read of [h.campaign, h.adventure, h.encounter]) read.mockReset().mockResolvedValue([]);
  h.api.mockReset().mockResolvedValue({});
});
const entry = { id: "coin", scope: "campaign", scopeId: "a", name: "Coins", qty: 10, order: 0 } as TreasureEntry;

it("retires late reads and retained callbacks when navigating away and back to the same campaign", async () => {
  const first = deferred<unknown>(); h.campaign.mockReturnValueOnce(first.promise);
  const hook = await renderHook(useTreasurePool, { level: "campaign" } as TreasureScope);
  const oldRefresh = hook.result.refreshTreasure;
  h.campaignId = "b"; await hook.rerender({ level: "campaign" });
  h.campaignId = "a"; await hook.rerender({ level: "campaign" });
  h.dispatch.mockClear(); const reads = h.campaign.mock.calls.length;
  await act(async () => { first.resolve([entry]); await oldRefresh(); });
  expect(h.dispatch).not.toHaveBeenCalled();
  expect(h.campaign).toHaveBeenCalledTimes(reads);
});

it("does not let a slower refresh overwrite a newer refresh", async () => {
  const first = deferred<unknown>(); h.encounter.mockReturnValueOnce(first.promise);
  const hook = await renderHook(useTreasurePool, { level: "encounter", encounterId: "fight" } as TreasureScope);
  h.encounter.mockResolvedValueOnce([{ ...entry, id: "new" }]);
  await act(async () => hook.result.refreshTreasure());
  await act(async () => first.resolve([{ ...entry, id: "old" }]));
  expect(h.dispatch.mock.calls).toEqual([[{ type: "setEncounterTreasure", treasure: [{ ...entry, id: "new" }] }]]);
});

it("shows read failures and retries without publishing a partially loaded adventure pool", async () => {
  h.campaign.mockResolvedValue([entry]); h.adventure.mockRejectedValueOnce(new Error("Offline"));
  const hook = await renderHook(useTreasurePool, { level: "adventure", adventureId: "adventure" } as TreasureScope);
  expect(hook.result.error).toBe("Offline");
  expect(h.dispatch).not.toHaveBeenCalled();
  await act(async () => hook.result.refreshTreasure());
  expect(hook.result.error).toBeNull();
  expect(h.dispatch).toHaveBeenCalledTimes(2);
});

it("catches refused mutations and distinguishes a saved change from a failed refresh", async () => {
  const hook = await renderHook(useTreasurePool, { level: "campaign" } as TreasureScope);
  h.api.mockRejectedValueOnce(new Error("Save refused"));
  await act(async () => hook.result.updateQty("coin", 2));
  expect(hook.result.error).toBe("Save refused");
  h.campaign.mockRejectedValueOnce(new Error("Offline"));
  await act(async () => hook.result.remove("coin"));
  expect(hook.result.error).toContain("Change saved");
});

it("sends only one award when clicked twice before React commits the busy state", async () => {
  const pending = deferred<unknown>(); h.api.mockReturnValue(pending.promise);
  const hook = await renderHook(useTreasurePool, { level: "campaign" } as TreasureScope);
  await act(async () => hook.result.setAwardTreasure(entry));
  let award!: Promise<void>;
  await act(async () => { award = hook.result.award("player", 1); void hook.result.award("player", 1); });
  expect(h.api).toHaveBeenCalledTimes(1);
  await act(async () => { pending.resolve({}); await award; });
  expect(hook.result.awardTreasure).toBeNull();
  expect(hook.result.awardBusy).toBe(false);
});

it("reads the treasure again after the connection was lost", async () => {
  await renderHook(useTreasurePool, { level: "campaign" } as TreasureScope);
  expect(h.campaign).toHaveBeenCalledTimes(1);
  await act(async () => h.listen!({ type: "ws:reconnected" }));
  expect(h.campaign).toHaveBeenCalledTimes(2);
});
