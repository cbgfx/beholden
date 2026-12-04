// @vitest-environment jsdom
import { act } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { renderHook, deferred } from "@beholden/shared/tests/renderHook";
const h = vi.hoisted(() => ({ api: vi.fn(), search: vi.fn() }));
vi.mock("@/services/api", () => ({ api: h.api }));
vi.mock("@/views/CompendiumView/hooks/useItemSearch", () => ({ useItemSearch: h.search }));
import { useItemPicker } from "./useItemPicker";

beforeEach(() => {
  h.api.mockReset();
  const noop = () => {};
  h.search.mockReset().mockReturnValue({
    q: "", setQ: noop, rarityFilter: "all", setRarityFilter: noop, rarityOptions: [],
    typeFilter: "all", setTypeFilter: noop, typeOptions: [], setFilterMagic: noop, setFilterNonMagic: noop,
    rows: [{ id: "first", ruleset: "5e" }, { id: "second", ruleset: "5e" }],
    busy: false, loadingMore: false, hasMore: false, loadMore: noop, totalCount: 2, refresh: noop,
  });
});

it("uses the campaign edition for search and details, and retires the prior detail during loading", async () => {
  const pending = deferred<unknown>();
  h.api.mockResolvedValueOnce({ id: "first", ruleset: "5e", name: "First" }).mockReturnValueOnce(pending.promise);
  const hook = await renderHook(() => useItemPicker(true, "5e"));
  expect(h.search).toHaveBeenCalledWith(expect.objectContaining({ ruleset: "5e" }));
  await act(async () => hook.result.setSelectedId("first"));
  expect(hook.result.detail?.id).toBe("first");
  await act(async () => hook.result.setSelectedId("second"));
  expect(hook.result.detail).toBeNull();
  await act(async () => pending.resolve({ id: "second", ruleset: "5e", name: "Second" }));
  expect(hook.result.detail?.id).toBe("second");
  expect(h.api.mock.calls.map(([url]) => url)).toEqual(["/api/compendium/items/first?ruleset=5e", "/api/compendium/items/second?ruleset=5e"]);
});
