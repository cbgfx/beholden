// @vitest-environment jsdom
import { act } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { renderHook, deferred } from "@beholden/shared/tests/renderHook";
const h = vi.hoisted(() => ({ catalog: vi.fn() }));
vi.mock("@/services/api", () => ({ api: () => Promise.resolve([]) }));
vi.mock("@/services/compendiumApi", () => ({ fetchClassCatalog: h.catalog, fetchRaceCatalog: h.catalog, fetchBackgroundCatalog: h.catalog, fetchFeatCatalog: h.catalog }));
import { useCreatorCompendiumCatalogs } from "./useCreatorCompendiumCatalogs";
beforeEach(() => h.catalog.mockReset());
it("ignores all four old catalogs after switching rulesets", async () => {
  const old = deferred<unknown[]>();
  h.catalog.mockImplementation((ruleset: string) => ruleset === "5e" ? old.promise : Promise.resolve([{ id: "2024", name: "New rules" }]));
  const hook = await renderHook(useCreatorCompendiumCatalogs, "5e" as "5e" | "5.5e" | undefined);
  await hook.rerender("5.5e");
  await act(async () => old.resolve([{ id: "2014", name: "Old rules" }]));
  for (const rows of [hook.result.classes, hook.result.races, hook.result.bgs, hook.result.featSummaries]) expect(rows).toEqual([{ id: "2024", name: "New rules" }]);
});
it("clears old catalog choices when no ruleset is selected", async () => {
  h.catalog.mockResolvedValue([{ id: "old" }]);
  const hook = await renderHook(useCreatorCompendiumCatalogs, "5e" as "5e" | undefined);
  expect(hook.result.classes).toHaveLength(1);
  h.catalog.mockClear(); await hook.rerender(undefined);
  expect([hook.result.classes, hook.result.races, hook.result.bgs, hook.result.featSummaries]).toEqual([[], [], [], []]);
  expect(h.catalog).not.toHaveBeenCalled();
  expect(Object.values(hook.result.loadStates)).toEqual(Array(4).fill("not_applicable"));
});

it("does not claim catalogs are loading or issue requests before a ruleset is chosen", async () => {
  const hook = await renderHook(useCreatorCompendiumCatalogs, undefined);
  expect(h.catalog).not.toHaveBeenCalled();
  expect(Object.values(hook.result.loadStates)).toEqual(Array(4).fill("not_applicable"));
  h.catalog.mockResolvedValue([]);
  await hook.rerender("5.5e");
  expect(h.catalog).toHaveBeenCalledTimes(4);
  expect(Object.values(hook.result.loadStates)).toEqual(Array(4).fill("complete"));
});

it("retries a real catalog failure and exposes loading progress until the retry completes", async () => {
  h.catalog.mockRejectedValue(new Error("offline"));
  const hook = await renderHook(useCreatorCompendiumCatalogs, "5.5e");
  expect(Object.values(hook.result.loadStates)).toEqual(Array(4).fill("failed"));
  const pending = deferred<unknown[]>();
  h.catalog.mockReturnValue(pending.promise);
  await act(async () => hook.result.retryCatalogs());
  expect(h.catalog).toHaveBeenCalledTimes(8);
  expect(Object.values(hook.result.loadStates)).toEqual(Array(4).fill("loading"));
  await act(async () => pending.resolve([{ id: "recovered", name: "Recovered" }]));
  expect(Object.values(hook.result.loadStates)).toEqual(Array(4).fill("complete"));
  expect(hook.result.classes).toEqual([{ id: "recovered", name: "Recovered" }]);
});
