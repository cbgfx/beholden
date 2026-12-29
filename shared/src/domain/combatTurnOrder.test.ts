import { expect, it } from "vitest";
import { ensureActiveId, nextTurn, orderByInitiative, prevTurn, type TurnableCombatant } from "./combatTurnOrder";

const combatant = (id: string, initiative: number | null, more: Partial<TurnableCombatant> = {}): TurnableCombatant =>
  ({ id, initiative, label: id, name: id, baseType: "monster", hpCurrent: 5, ...more });

it("orders by initiative, ties by name, with anyone still to roll at the top", () => {
  const rows = [combatant("low", 3), combatant("b", 12), combatant("unrolled", null), combatant("a", 12)];
  expect(orderByInitiative(rows).map((row) => row.id)).toEqual(["unrolled", "a", "b", "low"]);
});

it("skips dead monsters but not players making death saves, and counts rounds both ways", () => {
  const order = [combatant("a", 20), combatant("dead", 15, { hpCurrent: 0 }), combatant("hero", 10, { baseType: "player", hpCurrent: 0 })];
  expect(nextTurn(order, { round: 1, activeId: "a" })).toEqual({ round: 1, activeId: "hero" });
  expect(nextTurn(order, { round: 1, activeId: "hero" })).toEqual({ round: 2, activeId: "a" });
  expect(prevTurn(order, { round: 2, activeId: "a" })).toEqual({ round: 1, activeId: "hero" });
  expect(prevTurn(order, { round: 1, activeId: "a" }).round).toBe(1);
});

it("does not advance until everyone has initiative, and picks someone when the active one is gone", () => {
  const order = [combatant("a", null), combatant("b", 5)];
  expect(nextTurn(order, { round: 1, activeId: "a" })).toEqual({ round: 1, activeId: "a" });
  expect(ensureActiveId([combatant("dead", 9, { hpCurrent: 0 }), combatant("b", 5)], "removed")).toBe("b");
});

it("puts a player's creature right behind its owner when they share an initiative", () => {
  const zed = combatant("zed", 15, { baseType: "player", baseId: "p-zed" });
  const bob = combatant("bob", 15, { companion: { playerId: "p-zed" } });
  const ann = combatant("ann", 15, { baseType: "player", baseId: "p-ann" });
  const order = (rows: TurnableCombatant[]) => orderByInitiative(rows).map((row) => row.id);
  expect(order([bob, zed, ann])).toEqual(["ann", "zed", "bob"]);
  expect(order([{ ...bob, initiative: 20 }, zed, ann])).toEqual(["bob", "ann", "zed"]);
  expect(order([bob, ann])).toEqual(["ann", "bob"]);
});
