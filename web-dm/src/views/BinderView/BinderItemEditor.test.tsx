// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ItemEditor } from "./BinderLoreWorkspace";
import type { BinderItem } from "@/services/binderLoreApi";

const mocks = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn(), api: vi.fn() }));
vi.mock("@beholden/shared/i18n/useUiTranslation", () => ({ useUiTranslation: () => (text: string) => text, useUiMessages: () => (text: string) => text }));
vi.mock("@/services/api", () => ({ api: mocks.api }));
vi.mock("@/services/binderLoreApi", async (original) => ({ ...await original<typeof import("@/services/binderLoreApi")>(), createBinderItem: mocks.create, updateBinderItem: mocks.update }));
vi.mock("@beholden/shared/ui", async (original) => ({ ...await original<typeof import("@beholden/shared/ui")>(), WysiwygNoteEditor: ({ value, onChange }: { value: string; onChange: (value: string) => void }) => <textarea value={value} onChange={(e) => onChange(e.target.value)} /> }));
vi.mock("@/components/SearchableSelect", () => ({ SearchableSelect: ({ value, onChange, options, onQueryChange }: { value: string; onChange: (value: string) => void; options: Array<{ id: string; name: string }>; onQueryChange?: (query: string) => void }) => <>{onQueryChange ? <input aria-label="Search compendium" onChange={(event) => onQueryChange(event.target.value)} /> : null}<select value={value} onChange={(e) => onChange(e.target.value)}><option value="" />{options.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}</select></> }));

let host: HTMLDivElement; let root: Root;
const item: BinderItem = { id: "binder-item", binder_id: "binder", name: "Voss's Blade", description: "A blade with a history.", dm_notes: "Secret curse", compendium_item_id: null, compendium_item_ruleset: null, compendium_item_name: null, holder_mortal_id: null, holder_name: null, location_record_id: null, location_name: null };
beforeEach(() => {
  Object.values(mocks).forEach((mock) => mock.mockReset());
  mocks.api.mockResolvedValue([]);
  mocks.create.mockResolvedValue({ ...item, compendium_item_id: "homebrew", compendium_item_ruleset: "5.5e", compendium_item_name: item.name });
  mocks.update.mockResolvedValue(item);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
async function render(existing?: BinderItem) {
  const onSaved = vi.fn().mockResolvedValue(undefined); const onClose = vi.fn();
  await act(async () => root.render(<ItemEditor binderId="binder" item={existing} records={[]} compendium={[]} onSaved={onSaved} onClose={onClose} />));
  return { onSaved, onClose };
}
async function click(text: string) {
  const button = [...host.querySelectorAll("button")].find((entry) => entry.textContent === text)!;
  expect(button, text).toBeTruthy(); await act(async () => button.click());
}
async function change(element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value")!.set!.call(element, value);
    element.dispatchEvent(new Event(element.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  });
}
async function stage() {
  await click("Add to compendium");
  expect(host.querySelector<HTMLInputElement>("form input")!.value).toBe(item.name);
  expect(host.querySelector<HTMLTextAreaElement>("form textarea")!.value).toBe(item.description);
  await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
}

it("prefills the real item editor and stages creation without writing until Save Item", async () => {
  await render();
  await change(host.querySelector("input")!, item.name);
  await change(host.querySelectorAll("textarea")[0]!, item.description!);
  await change(host.querySelectorAll("textarea")[1]!, item.dm_notes!);
  await stage();
  expect(mocks.create).not.toHaveBeenCalled();
  await click("Save Item");
  expect(mocks.create).toHaveBeenCalledWith("binder", expect.objectContaining({ dmNotes: item.dm_notes, compendiumDraft: { mode: "create", entry: expect.objectContaining({ name: item.name, description: [item.description], source: "Homebrew", type: "Wondrous Item", ruleset: "5.5e" }) } }));
  const entry = mocks.create.mock.calls[0][1].compendiumDraft.entry;
  expect(JSON.stringify(entry)).not.toContain("Secret curse");
  expect(mocks.api.mock.calls.some(([path]) => path === "/api/compendium/items")).toBe(false);
});

it("cancelling staged creation writes neither record", async () => {
  await render(item); await stage(); await click("Cancel");
  expect(mocks.create).not.toHaveBeenCalled(); expect(mocks.update).not.toHaveBeenCalled();
});

it("reopening staged details preserves mechanic edits", async () => {
  await render(item); await click("Add to compendium");
  const source = host.querySelector<HTMLInputElement>('input[placeholder="Book and page, or Homebrew"]')!;
  await change(source, "My campaign");
  await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  await click("Edit compendium details");
  expect(host.querySelector<HTMLInputElement>('input[placeholder="Book and page, or Homebrew"]')!.value).toBe("My campaign");
});

it("changing the link discards a staged compendium write", async () => {
  await render(item); await stage();
  await change(host.querySelector("select")!, "");
  await click("Save Item");
  expect(mocks.update.mock.calls[0][2]).not.toHaveProperty("compendiumDraft");
  expect(mocks.update.mock.calls[0][2].compendiumItemId).toBeNull();
});

it("normal Binder saves leave the compendium untouched and preserve links outside the loaded picker page", async () => {
  await render({ ...item, compendium_item_id: "old", compendium_item_ruleset: "5e" });
  await click("Save Item");
  expect(mocks.update).toHaveBeenCalledWith("binder", item.id, expect.objectContaining({ compendiumItemId: "old", compendiumItemRuleset: "5e" }));
  expect(mocks.update.mock.calls[0][2]).not.toHaveProperty("compendiumDraft");
});

it("explicit updates load the exact edition and preserve existing mechanics", async () => {
  mocks.api.mockResolvedValue({ id: "old", name: "Longsword", ruleset: "5e", type: "Melee Weapon", rarity: "rare", weapon: { damage: "1d8", damageType: "slashing" }, description: "Old description" });
  await render({ ...item, compendium_item_id: "old", compendium_item_ruleset: "5e" });
  await click("Update compendium entry");
  expect(mocks.api).toHaveBeenCalledWith("/api/compendium/items/old?view=grand&ruleset=5e");
  await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  await click("Save Item");
  expect(mocks.update.mock.calls[0][2].compendiumDraft).toEqual({ mode: "update", entry: expect.objectContaining({ ruleset: "5e", description: [item.description], weapon: { damage: "1d8", damageType: "slashing" } }) });
});

it("duplicates the selected item into a create form with its basics and mechanics", async () => {
  mocks.api.mockResolvedValue({ id: "old", name: "Longsword", ruleset: "5e", type: "Melee Weapon", rarity: "rare", source: "Source book", value: 100, weapon: { damage: "1d8", damageType: "slashing" }, description: "Source description", effects: [{ type: "test-effect" }] });
  await render({ ...item, description: "", compendium_item_id: "old", compendium_item_ruleset: "5e" });
  await click("Duplicate Item");
  expect(mocks.api).toHaveBeenCalledWith("/api/compendium/items/old?view=grand&ruleset=5e");
  expect(host.querySelector<HTMLInputElement>("form input")!.value).toBe(item.name);
  expect(host.querySelector<HTMLTextAreaElement>("form textarea")!.value).toBe("Source description");
  await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  await click("Save Item");
  expect(mocks.update.mock.calls[0][2].compendiumDraft).toEqual({ mode: "create", entry: expect.objectContaining({ name: item.name, ruleset: "5e", source: "Source book", rarity: "rare", value: 100, weapon: { damage: "1d8", damageType: "slashing" }, effects: [{ type: "test-effect" }] }) });
});

it.each(["Duplicate Item", "Update compendium entry"])("%s preserves a shield's proficiency", async (action) => {
  mocks.api.mockResolvedValue({ id: "shield", name: "Shield of the Cavalier", ruleset: "5.5e", type: "Shield", rarity: "rare", proficiency: "shield", armor: { ac: 2 }, description: "A shield" });
  await render({ ...item, compendium_item_id: "shield", compendium_item_ruleset: "5.5e" });
  await click(action);
  await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  await click("Save Item");
  expect(mocks.update.mock.calls[0][2].compendiumDraft.entry).toMatchObject({ proficiency: "shield", armor: { ac: 2 } });
});

it("changing item type clears an unrelated copied proficiency", async () => {
  mocks.api.mockResolvedValue({ id: "sword", name: "Sword", ruleset: "5.5e", type: "Melee Weapon", rarity: "rare", proficiency: "martial, longsword", weapon: { damage: "1d8" }, description: "Sword" });
  await render({ ...item, compendium_item_id: "sword", compendium_item_ruleset: "5.5e" }); await click("Duplicate Item");
  await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Item type"]')!.click());
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>('[role="option"]')].find((option) => option.textContent === "Light Armor")!.click());
  await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  await click("Save Item");
  expect(mocks.update.mock.calls[0][2].compendiumDraft.entry).toMatchObject({ type: "Light Armor" });
  expect(mocks.update.mock.calls[0][2].compendiumDraft.entry.proficiency).toBeUndefined();
});

it("shows canonical names for a copied item's spell references without changing the stored keys", async () => {
  mocks.api.mockImplementation(async (path: string) => {
    if (path.includes("/api/compendium/items/staff")) return { id: "staff", name: "Staff", ruleset: "5e", type: "Staff", rarity: "rare", description: "Staff", spells: { s_blight: 4 } };
    if (path === "/api/spells/lookup") return { rows: [{ query: "s_blight", match: { id: "s_blight", name: "Blight" } }] };
    return [];
  });
  await render({ ...item, compendium_item_id: "staff", compendium_item_ruleset: "5e" }); await click("Duplicate Item");
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>("nav button")].find((button) => button.textContent?.startsWith("Spells"))!.click());
  expect(host.textContent).toContain("Blight");
  expect(mocks.api).toHaveBeenCalledWith("/api/spells/lookup", expect.objectContaining({ body: JSON.stringify({ ids: ["s_blight"], ruleset: "5e" }) }));
  await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  await click("Save Item");
  expect(mocks.update.mock.calls[0][2].compendiumDraft.entry.spells).toEqual({ s_blight: 4 });
});

it("searches the server and selects an item outside the initial 250", async () => {
  vi.useFakeTimers();
  try {
    mocks.api.mockImplementation(async (path: string) => path.includes("q=Wand%20of%20Orc") ? [{ id: "orcus", name: "Wand of Orcus", ruleset: "5.5e" }] : []);
    await render(item);
    await change(host.querySelector<HTMLInputElement>('input[aria-label="Search compendium"]')!, "Wand of Orc");
    await act(async () => vi.advanceTimersByTimeAsync(220));
    expect(mocks.api).toHaveBeenCalledWith("/api/compendium/items?compact=true&limit=250&q=Wand%20of%20Orc", expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(host.querySelector('option[value="5.5e:orcus"]')!.textContent).toContain("Wand of Orcus");
    await change(host.querySelector("select")!, "5.5e:orcus"); await click("Save Item");
    expect(mocks.update.mock.calls[0][2]).toMatchObject({ compendiumItemId: "orcus", compendiumItemRuleset: "5.5e" });
  } finally { vi.useRealTimers(); }
});

it("focuses the save error so an off-screen failure is brought to the player's attention", async () => {
  mocks.update.mockRejectedValueOnce(new Error("Save blocked"));
  await render(item); await click("Save Item");
  const alert = host.querySelector('[role="alert"]')!;
  expect(alert.textContent).toContain("Save blocked");
  expect(document.activeElement).toBe(alert);
});

it("retries a failed list refresh without creating another Binder or compendium item", async () => {
  const callbacks = await render();
  callbacks.onSaved.mockRejectedValueOnce(new Error("Refresh failed"));
  await change(host.querySelector("input")!, item.name);
  await change(host.querySelectorAll("textarea")[0]!, item.description!);
  await stage(); await click("Save Item");
  expect(host.querySelector('[role="alert"]')!.textContent).toContain("Refresh failed");
  await click("Save Item");
  expect(mocks.create).toHaveBeenCalledOnce();
  expect(mocks.update).toHaveBeenCalledWith("binder", item.id, expect.objectContaining({ compendiumItemId: "homebrew", compendiumItemRuleset: "5.5e" }));
  expect(mocks.update.mock.calls[0][2]).not.toHaveProperty("compendiumDraft");
});
