// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import { buildCharacterHpActions } from "./CharacterViewHpActions";
import type { Character } from "../CharacterViewHelpers";

const h = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/services/api", () => ({ api: h.api, jsonInit: (method: string, body: unknown) => ({ method, body }) }));
beforeEach(() => { h.api.mockReset(); });

const reply = (over: Record<string, unknown> = {}) => ({
  hpCurrent: 4, overrides: { tempHp: 0, acBonus: 0, hpMaxBonus: 0 }, conditions: [], deathSaves: { success: 0, fail: 0 },
  concentrationSpell: null, updatedAt: 9, spellStateRev: "s2", concentrationDc: null, ...over,
});

function setup(hpAmount: string, start: Record<string, unknown>) {
  let character = { id: "hero", conditions: [], deathSaves: { success: 0, fail: 0 }, ...start } as unknown as Character;
  let alert: { dc: number } | null = null;
  const noop = () => {};
  const actions = buildCharacterHpActions({
    char: character, setChar: (update) => { character = typeof update === "function" ? update(character)! : update!; },
    hpAmount, setHpAmount: noop, setLastRoll: noop, flashRef: { current: null }, hpInputRef: { current: null },
    setHpError: noop, setHpSaving: noop,
    setConcentrationAlert: (update) => { alert = typeof update === "function" ? update(alert) : update; },
  });
  return { actions, character: () => character, alert: () => alert };
}

it("healing shows the HP and cleared death saves the server settled on", async () => {
  h.api.mockResolvedValue(reply());
  const view = setup("4", { hpCurrent: 0, deathSaves: { success: 2, fail: 1 } });
  await view.actions.applyHp("heal");
  expect(view.character().hpCurrent).toBe(4);
  expect(view.character().deathSaves).toEqual({ success: 0, fail: 0 });
});

it("sends the change rather than a total, once, even with temporary HP", async () => {
  h.api.mockResolvedValue(reply({ hpCurrent: 9, concentrationDc: 12 }));
  const view = setup("25", { hpCurrent: 20, overrides: { tempHp: 5, acBonus: 0, hpMaxBonus: 0 } });
  await view.actions.applyHp("damage");
  expect(h.api.mock.calls).toEqual([["/api/me/characters/hero/hp", { method: "PATCH", body: { kind: "damage", amount: 25 } }]]);
  expect(view.character().overrides?.tempHp).toBe(0);
  expect(view.alert()).toEqual({ dc: 12 });
});
