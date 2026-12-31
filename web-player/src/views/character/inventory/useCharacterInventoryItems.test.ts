import { describe, expect, it, vi } from "vitest";
import { useCharacterInventoryItems } from "./useCharacterInventoryItems";
import type { InventoryItem } from "./CharacterInventory";

// It holds no React state, so the tests can call it as an ordinary function, outside a component.
const inventoryActions = useCharacterInventoryItems;

function setup() {
  const items = ["a", "other", "b"].map((id) => ({ id, name: id, quantity: 1, equipped: false }));
  const persist = vi.fn().mockResolvedValue(undefined);
  const actions = inventoryActions({ sync: { items }, containers: { persist } } as unknown as Parameters<typeof useCharacterInventoryItems>[0]);
  return { actions, persist, items };
}
const inContainer = (item: InventoryItem) => item.id !== "other";

it("rejects duplicate IDs that would duplicate one item and erase another", async () => {
  const { actions, persist } = setup();
  await actions.reorderItemsByIds(["a", "a"], inContainer);
  expect(persist).not.toHaveBeenCalled();
});

it("reorders only the selected subset and preserves other inventory slots", async () => {
  const { actions, persist, items } = setup();
  await actions.reorderItemsByIds(["b", "a"], inContainer);
  expect(persist).toHaveBeenCalledExactlyOnceWith([items[2], items[1], items[0]]);
});

it("does not save unchanged, incomplete or foreign-ID orders", async () => {
  const { actions, persist } = setup();
  for (const ids of [["a", "b"], ["a"], ["a", "missing"]]) {
    await actions.reorderItemsByIds(ids, inContainer);
  }
  expect(persist).not.toHaveBeenCalled();
});

// Coins are ordinary inventory items named after the currency code, and the currency bar shows the
// total of every matching stack.
function coinSetup(items: Array<Partial<InventoryItem> & { id: string }>) {
  const persist = vi.fn().mockResolvedValue(undefined);
  const actions = inventoryActions({ sync: { items }, containers: { persist } } as unknown as Parameters<typeof useCharacterInventoryItems>[0]);
  return { actions, persist, saved: () => persist.mock.calls[0]?.[0] as InventoryItem[] };
}

it("replaces every stack of a coin, not just the first", async () => {
  // A class and a background can each grant GP, leaving two stacks that the bar adds up to 58.
  const { actions, persist, saved } = coinSetup([
    { id: "class-gp", name: "GP", currencyCode: "GP", quantity: 50 },
    { id: "rope", name: "Rope", quantity: 1 },
    { id: "bg-gp", name: "GP", currencyCode: "GP", quantity: 8 },
  ]);
  await actions.saveCurrencyAmount("GP", 100);
  expect(persist).toHaveBeenCalledOnce();
  expect(saved().filter((item) => item.name === "GP").map((item) => item.quantity)).toEqual([100]);
  expect(saved().map((item) => item.id)).toEqual(["class-gp", "rope"]);
});

it("removes every stack of a coin when it is set to zero", async () => {
  const { actions, saved } = coinSetup([
    { id: "class-gp", name: "GP", currencyCode: "GP", quantity: 50 },
    { id: "bg-gp", name: "GP", currencyCode: "GP", quantity: 8 },
    { id: "rope", name: "Rope", quantity: 1 },
  ]);
  await actions.saveCurrencyAmount("GP", 0);
  expect(saved().map((item) => item.id)).toEqual(["rope"]);
});

it("starts a stack when the character has none of that coin", async () => {
  const { actions, saved } = coinSetup([{ id: "rope", name: "Rope", quantity: 1 }]);
  await actions.saveCurrencyAmount("SP", 12);
  expect(saved()).toContainEqual(expect.objectContaining({ name: "SP", currencyCode: "SP", quantity: 12 }));
});

// Equipping something has to put away whatever was in that hand, and nothing else.
describe("equipping", () => {
  const weapon = (id: string, more: Partial<InventoryItem> = {}) => ({ id, name: id, quantity: 1, type: "Melee Weapon", dmg1: "1d6", properties: ["L"], ...more });
  const held = (id: string, equipState: InventoryItem["equipState"], more: Partial<InventoryItem> = {}) => weapon(id, { equipped: equipState !== "backpack", equipState, ...more });
  async function after(items: Array<Partial<InventoryItem> & { id: string }>, action: (actions: ReturnType<typeof coinSetup>["actions"]) => Promise<void>) {
    const { actions, saved } = coinSetup(items);
    await action(actions);
    return Object.fromEntries(saved().map((item) => [item.id, item.equipState]));
  }
  const versatile = { properties: ["V"], dmg2: "1d8" }, twoHanded = { properties: ["2H"] };

  it("swaps the offhand item and leaves the main hand alone", async () => {
    expect(await after([held("sword", "mainhand-1h"), held("dagger", "offhand"), held("axe", "backpack")], (a) => a.toggleOffhand("axe")))
      .toEqual({ sword: "mainhand-1h", dagger: "backpack", axe: "offhand" });
    expect(await after([held("sword", "mainhand-1h"), held("dagger", "offhand")], (a) => a.toggleOffhand("dagger")))
      .toEqual({ sword: "mainhand-1h", dagger: "backpack" });
  });

  it("moves a versatile weapon to one hand for an offhand item, but puts a two-handed one away", async () => {
    expect(await after([held("staff", "mainhand-2h", versatile), held("dagger", "backpack")], (a) => a.toggleOffhand("dagger")))
      .toEqual({ staff: "mainhand-1h", dagger: "offhand" });
    expect(await after([held("maul", "mainhand-2h", twoHanded), held("dagger", "backpack")], (a) => a.toggleOffhand("dagger")))
      .toEqual({ maul: "backpack", dagger: "offhand" });
  });

  it("cycles a versatile weapon from the pack to one hand, two hands and back", async () => {
    const cycle = (state: InventoryItem["equipState"]) => after([held("staff", state, versatile), held("dagger", "offhand")], (a) => a.cycleMainHand("staff"));
    expect(await cycle("backpack")).toEqual({ staff: "mainhand-1h", dagger: "offhand" });
    expect(await cycle("mainhand-1h")).toEqual({ staff: "mainhand-2h", dagger: "backpack" });
    expect(await cycle("mainhand-2h")).toEqual({ staff: "backpack", dagger: "offhand" });
  });

  it("wears one suit of armor at a time without taking off other worn items", async () => {
    const worn = (id: string, type: string, equipState: InventoryItem["equipState"]) => ({ id, name: id, quantity: 1, type, equipState, equipped: equipState !== "backpack" });
    expect(await after([worn("chain", "Heavy Armor", "worn"), worn("ring", "Ring", "worn"), worn("leather", "Light Armor", "backpack")], (a) => a.toggleWorn("leather")))
      .toEqual({ chain: "backpack", ring: "worn", leather: "worn" });
  });
});
