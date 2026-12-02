// @vitest-environment jsdom
import { act } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { renderHook, deferred } from "@beholden/shared/tests/renderHook";
import type { InventoryItem } from "./CharacterInventory";
const h = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/services/api", () => ({ api: h.api }));
vi.mock("./usePartyInventorySync", () => ({ usePartyInventorySync: () => ({}) }));
import { useCharacterInventorySync } from "./useCharacterInventorySync";
beforeEach(() => { h.api.mockReset().mockResolvedValue({ rows: [] }); });
async function setup() {
  const props = { inventory: [{ id: "one", itemId: "catalog", name: "Rope", source: "compendium", quantity: 1, equipped: false }] as InventoryItem[], inventoryContainers: [] };
  const hook = await renderHook(useCharacterInventorySync, props);
  return { hook, props };
}
function expectReadOnlyRequests() {
  expect(h.api.mock.calls.every(([url]) => url === "/api/compendium/items/lookup")).toBe(true);
}
it("B6: opening Gear normalizes containers locally without an automatic write", async () => {
  const { hook } = await setup();
  expect(hook.result.containers.length).toBeGreaterThan(0);
  expectReadOnlyRequests();
});
it("B6: description enrichment stays local without racing normalization", async () => {
  h.api.mockImplementation((_url: string, init: RequestInit) => Promise.resolve({ rows: JSON.parse(String(init.body)).includeText ? [{ id: "catalog", name: "Rope", text: ["A length of rope."] }] : [] }));
  const { hook } = await setup();
  expect(hook.result.items[0].description).toBe("A length of rope.");
  expectReadOnlyRequests();
});
it("local display enrichment works without an inventory write revision", async () => {
  h.api.mockResolvedValue({ rows: [{ id: "catalog", name: "Rope", text: ["A length of rope."] }] });
  const { hook } = await setup();
  expect(hook.result.items[0].description).toBe("A length of rope.");
  expectReadOnlyRequests();
});
it("a stale lookup cannot enrich the next inventory", async () => {
  const lookup = deferred<unknown>(); h.api.mockReturnValue(lookup.promise);
  const { hook, props } = await setup();
  await hook.rerender({ ...props, inventory: [{ id: "two", name: "New item", source: "custom", quantity: 1, equipped: false }] });
  await act(async () => lookup.resolve({ rows: [{ id: "catalog", name: "Rope", text: ["Stale description"] }] }));
  expect(hook.result.items.map(item => item.id)).toEqual(["two"]);
  expect(hook.result.items[0].description).toBeUndefined();
  expectReadOnlyRequests();
});
