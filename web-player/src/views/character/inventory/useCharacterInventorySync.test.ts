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

it("keeps same-ID items from different rulesets separate through lookup, enrichment and detail caches", async () => {
  h.api.mockImplementation((url: string, init?: RequestInit) => {
    if (!url.includes("lookup")) {
      const ruleset = new URL(url, "http://local").searchParams.get("ruleset");
      return Promise.resolve({ id: "shared", ruleset, name: `${ruleset} relic`, properties: [] });
    }
    const body = JSON.parse(String(init?.body));
    return Promise.resolve({ rows: [{ id: "shared", ruleset: body.ruleset, name: `${body.ruleset} relic`, weight: body.ruleset === "5e" ? 1 : 2, text: [`${body.ruleset} description`] }] });
  });
  const inventory = [
    { id: "old", itemId: "shared", itemRuleset: "5e", name: "Relic", quantity: 1, equipped: false },
    { id: "new", itemId: "shared", itemRuleset: "5.5e", name: "Relic", quantity: 1, equipped: false },
  ] as InventoryItem[];
  const hook = await renderHook(useCharacterInventorySync, { inventory, inventoryContainers: [], ruleset: "5.5e" });
  expect(hook.result.items.map(item => [item.name, item.weight, item.description])).toEqual([
    ["5e relic", 1, "5e description"], ["5.5e relic", 2, "5.5e description"],
  ]);
  await act(async () => hook.result.setExpandedItemId("old"));
  expect(hook.result.expandedDetail?.ruleset).toBe("5e");
  await act(async () => hook.result.setExpandedItemId("new"));
  expect(hook.result.expandedDetail?.ruleset).toBe("5.5e");
  await act(async () => hook.result.setExpandedItemId("old"));
  expect(hook.result.expandedDetail?.ruleset).toBe("5e");
  expect(h.api.mock.calls.filter(([url]) => !url.includes("lookup")).map(([url]) => url)).toEqual([
    "/api/compendium/items/shared?ruleset=5e", "/api/compendium/items/shared?ruleset=5.5e",
  ]);
});

it("uses the character ruleset for legacy items without a saved catalog edition", async () => {
  const hook = await renderHook(useCharacterInventorySync, { inventory: [{ id: "one", itemId: "catalog", name: "Rope", quantity: 1, equipped: false }] as InventoryItem[], inventoryContainers: [], ruleset: "5e" });
  expect(h.api.mock.calls.length).toBeGreaterThan(0);
  expect(h.api.mock.calls.every(([, init]) => JSON.parse(String(init.body)).ruleset === "5e")).toBe(true);
  expect(hook.result.items[0].name).toBe("Rope");
});

it("does not refetch the catalog for a quantity-only inventory edit", async () => {
  h.api.mockResolvedValue({ rows: [{ id: "catalog", name: "Rope", text: ["Description"] }] });
  const { hook } = await setup();
  const before = h.api.mock.calls.length;
  await act(async () => hook.result.setItems(current => current.map(item => ({ ...item, quantity: 2 }))));
  expect(h.api).toHaveBeenCalledTimes(before);
  expect(hook.result.items[0].quantity).toBe(2);
});

it("batches large valid inventories within the catalog API's 250-item limit", async () => {
  const inventory = Array.from({ length: 501 }, (_, index) => ({ id: `held-${index}`, itemId: `catalog-${index}`, name: `Item ${index}`, description: "Stored description", quantity: 1, equipped: false })) as InventoryItem[];
  await renderHook(useCharacterInventorySync, { inventory, inventoryContainers: [], ruleset: "5e" });
  const bodies = h.api.mock.calls.map(([, init]) => JSON.parse(String(init.body)));
  expect(bodies).toHaveLength(3);
  expect(bodies.every(body => body.ids.length <= 250 && body.names.length <= 250)).toBe(true);
  expect(new Set(bodies.flatMap(body => body.ids)).size).toBe(501);
});

it("keeps a rolled charge maximum across loads, while a fixed one follows the catalog", async () => {
  h.api.mockResolvedValue({ rows: [
    { id: "wand", name: "Wand", uses: { max: "1d8+1", recover: false } },
    { id: "staff", name: "Staff", uses: { max: 10 } },
  ] });
  const inventory = [
    // More than 1d8+1 can roll, so any new roll at all would change it.
    { id: "w", itemId: "wand", source: "compendium", name: "Wand", quantity: 1, equipped: false, charges: 12, chargesMax: 12 },
    { id: "s", itemId: "staff", source: "compendium", name: "Staff", quantity: 1, equipped: false, charges: 4, chargesMax: 7 },
  ] as InventoryItem[];
  const hook = await renderHook(useCharacterInventorySync, { inventory, inventoryContainers: [] });
  expect(hook.result.items.map((item) => [item.charges, item.chargesMax])).toEqual([[12, 12], [4, 10]]);
});

it("asks for a very large inventory in groups of 250 without missing or repeating an item", async () => {
  const inventory = Array.from({ length: 620 }, (_, index) => ({ id: `row${index}`, itemId: `i_${index}`, name: `Item ${index}`, source: "compendium", quantity: 1, equipped: false })) as InventoryItem[];
  await renderHook(useCharacterInventorySync, { inventory, inventoryContainers: [] });
  // Descriptions are read separately, with includeText.
  const groups = h.api.mock.calls.map(([, init]) => JSON.parse(init.body)).filter((body) => !body.includeText).map((body) => body.ids as string[]);
  expect(groups.map((ids) => ids.length)).toEqual([250, 250, 120]);
  expect(new Set(groups.flat()).size).toBe(620);
});
