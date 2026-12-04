// @vitest-environment jsdom
import { act, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CharacterFeatPickerModal } from "./CharacterFeatPickerModal";
import { InventoryItemPickerModal } from "./inventory/CharacterInventoryPickerModal";
const mocks = vi.hoisted(() => ({ itemRows: [{ id: "relic", name: "Relic", rarity: "common", type: "Gear" }] as Array<{ id: string; name: string; rarity: string; type: string; ruleset?: "5e" | "5.5e" }>, api: vi.fn(), refresh: vi.fn(), translate: (source: string, values?: Record<string, unknown>) => source.replace(/\{\{(\w+)\}\}/g, (_, key: string) => String(values?.[key] ?? "")) }));
vi.mock("@/services/api", () => ({ api: mocks.api }));
vi.mock("@beholden/shared/i18n/useUiTranslation", () => ({ useUiTranslation: () => mocks.translate, useUiMessages: () => mocks.translate }));
vi.mock("@/views/CompendiumView/hooks/useItemSearch", () => ({ useItemSearch: useSearchStub }));
vi.mock("@beholden/shared/domain/compendium/monsterPicker", () => ({ useVirtualList: () => ({ scrollRef: useRef(null), onScroll: () => {}, getRange: (length: number) => ({ start: 0, end: length, padTop: 0, padBottom: 0 }) }) }));
function useSearchStub() {
  const [q, setQ] = useState("");
  return { q, setQ, rarityFilter: "all", setRarityFilter: () => {}, rarityOptions: ["all"], typeFilter: "all", setTypeFilter: () => {}, typeOptions: ["all"], filterAttunement: false, setFilterAttunement: () => {}, filterMagic: false, setFilterMagic: () => {}, hasActiveFilters: false, clearFilters: () => {}, rows: mocks.itemRows, busy: false, error: null, totalCount: 1, loadingMore: false, hasMore: false, loadMore: () => {}, refresh: mocks.refresh };
}
let root: Root; let host: HTMLDivElement;
let media: { matches: boolean; addEventListener: ReturnType<typeof vi.fn>; removeEventListener: ReturnType<typeof vi.fn> };
beforeEach(() => {
  localStorage.clear(); mocks.api.mockReset();
  mocks.itemRows = [{ id: "relic", name: "Relic", rarity: "common", type: "Gear" }];
  media = { matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }; vi.stubGlobal("matchMedia", () => media);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
async function click(text: string) { await act(async () => { [...host.querySelectorAll("button")].find((b) => b.textContent === text)!.click(); }); }
async function enter(input: HTMLInputElement, value: string) { await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); }); }
async function resize(matches: boolean) { media.matches = matches; await act(async () => { media.addEventListener.mock.calls.forEach(([, fn]) => fn()); }); }

it("keeps the feat list/search/scroll while previewing, and validates ability choices before adding", async () => {
  mocks.api.mockImplementation(async (path: string) => path.includes("lookup") ? { rows: [{ feat: { id: "boon", name: "Physical Boon", text: "A boon.", parsed: { choices: [{ type: "ability_score", count: 1, options: ["Strength", "Dexterity"], amount: 1 }] } } }] } : [{ id: "boon", name: "Physical Boon" }]);
  const add = vi.fn(); const close = vi.fn();
  await act(async () => root.render(<CharacterFeatPickerModal isOpen ruleset="5.5e" accentColor="#fff" currentFeatIds={[]} existingFeatureNames={[]} onAdd={add} onClose={close} />));
  const input = host.querySelector<HTMLInputElement>('input[placeholder="Search feats..."]')!;
  await enter(input, "Physical");
  const row = [...host.querySelectorAll("button")].find((b) => b.textContent === "Physical Boon")!;
  const list = row.parentElement!; list.scrollTop = 90;
  await click("Physical Boon");
  expect(list.style.display).toBe("none");
  expect([...host.querySelectorAll("button")].find((b) => b.textContent === "Choose ability increase")!.disabled).toBe(true);
  await click("Back to list"); expect(input.value).toBe("Physical"); expect(list.scrollTop).toBe(90);
  await click("Physical Boon"); await click("Strength");
  await resize(false); expect(list.style.display).toBe("flex");
  await resize(true);
  await click("Add Physical Boon");
  expect(add).toHaveBeenCalledWith({ id: "boon", name: "Physical Boon" }, ["str"]); expect(close).toHaveBeenCalledOnce();
});

it("preserves inventory search/list state on Back and passes quantity and description when adding", async () => {
  mocks.api.mockResolvedValue({ id: "relic", name: "Relic", text: ["Description"], properties: [], type: "Gear", rarity: "common" });
  const add = vi.fn(); const close = vi.fn();
  await act(async () => root.render(<InventoryItemPickerModal isOpen accentColor="#fff" onClose={close} onAdd={add} />));
  const search = host.querySelector<HTMLInputElement>('input[placeholder="Search items..."]')!;
  await enter(search, "Relic");
  const row = [...host.querySelectorAll("button")].find((b) => b.textContent!.startsWith("Relic"))!;
  const list = row.closest<HTMLElement>('[style*="overflow-y"]') ?? row.parentElement!;
  list.scrollTop = 120;
  await act(async () => row.click());
  await click("Back to list"); expect(search.value).toBe("Relic"); expect(list.scrollTop).toBe(120);
  expect(host.contains(row)).toBe(true);
  await act(async () => row.click());
  await enter(host.querySelector<HTMLInputElement>('input[type="number"]')!, "3");
  await resize(false); await resize(true);
  await click("Add");
  expect(add).toHaveBeenCalledWith(expect.objectContaining({ name: "Relic", quantity: 3, description: "Description", source: "compendium" }));
  await click("Back to list"); await click("Close"); expect(close).toHaveBeenCalledOnce();
});

it("selects, caches and adds both editions of the same catalog item independently", async () => {
  mocks.itemRows = [
    { id: "relic", ruleset: "5e", name: "Old Relic", rarity: "common", type: "Gear" },
    { id: "relic", ruleset: "5.5e", name: "New Relic", rarity: "common", type: "Gear" },
  ];
  mocks.api.mockImplementation(async (path: string) => ({ id: "relic", ruleset: path.includes("5.5e") ? "5.5e" : "5e", name: path.includes("5.5e") ? "New Relic" : "Old Relic", text: ["Description"], properties: [], type: "Gear", rarity: "common" }));
  const add = vi.fn();
  await act(async () => root.render(<InventoryItemPickerModal isOpen accentColor="#fff" onClose={() => {}} onAdd={add} />));
  const choose = async (name: string) => {
    const row = [...host.querySelectorAll("button")].find(b => b.textContent!.startsWith(name))!;
    await act(async () => row.click());
    await click("Add");
    await click("Back to list");
  };
  await choose("Old Relic");
  await choose("New Relic");
  await choose("Old Relic");
  expect(mocks.api.mock.calls.map(([path]) => path)).toEqual(["/api/compendium/items/relic?ruleset=5e", "/api/compendium/items/relic?ruleset=5.5e"]);
  expect(add.mock.calls.map(([payload]) => payload.itemRuleset)).toEqual(["5e", "5.5e", "5e"]);
});

it("disables Add while a newly selected item's details are still loading", async () => {
  mocks.itemRows = [
    { id: "first", name: "First", rarity: "common", type: "Gear" },
    { id: "second", name: "Second", rarity: "common", type: "Gear" },
  ];
  let finish!: (value: unknown) => void;
  mocks.api.mockResolvedValueOnce({ id: "first", name: "First", text: [], properties: [] })
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await act(async () => root.render(<InventoryItemPickerModal isOpen accentColor="#fff" onClose={() => {}} onAdd={() => {}} />));
  await act(async () => [...host.querySelectorAll("button")].find(b => b.textContent!.startsWith("First"))!.click());
  await click("Back to list");
  await act(async () => [...host.querySelectorAll("button")].find(b => b.textContent!.startsWith("Second"))!.click());
  expect([...host.querySelectorAll("button")].find(b => b.textContent === "Add")!.disabled).toBe(true);
  await act(async () => finish({ id: "second", name: "Second", text: [], properties: [] }));
  expect([...host.querySelectorAll("button")].find(b => b.textContent === "Add")!.disabled).toBe(false);
});
