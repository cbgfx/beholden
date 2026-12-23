import { beforeEach, expect, it, vi } from "vitest";
import type { Character } from "../CharacterViewHelpers";

const h = vi.hoisted(() => ({ put: vi.fn(), patch: vi.fn(), api: vi.fn() }));
vi.mock("@/views/character/state/characterApi", () => ({ putMyCharacter: h.put, patchMyCharacter: h.patch }));
vi.mock("@/services/api", () => ({ api: h.api, jsonInit: vi.fn() }));
import { buildCharacterRuntimeActions } from "./CharacterViewCombatActions";

beforeEach(() => { h.put.mockReset().mockResolvedValue({}); h.patch.mockReset(); h.api.mockReset(); });

const build = (over: Record<string, unknown>) => buildCharacterRuntimeActions({
  setChar: vi.fn(), fetchChar: vi.fn(), setPolymorphApplyingId: vi.fn(), setPolymorphDrawerOpen: vi.fn(),
  currentCharacterData: {}, classResourcesWithSpellCasts: [], polymorphCondition: null, spellStateRev: "s1", ...over,
} as unknown as Parameters<typeof buildCharacterRuntimeActions>[0]);

it("a short rest is one write: resources, pact slots and ended conditions together", async () => {
  const conditions = [{ key: "concentration" }];
  await build({
    char: { id: "hero", conditions } as unknown as Character,
    classDetail: { slotsReset: "S" },
    classResourcesWithSpellCasts: [{ key: "ki", name: "Focus", current: 0, max: 5, reset: "S" }],
    currentCharacterData: { usedSpellSlots: { "1": 2 } },
  }).handleShortRest();
  expect(h.patch).not.toHaveBeenCalled();
  expect(h.put).toHaveBeenCalledTimes(1);
  expect(h.put.mock.calls[0]![1]).toMatchObject({
    characterData: { resources: [{ key: "ki", current: 5 }] },
    expectedSpellStateRev: "s1",
    liveState: { conditions: [], previousConditions: conditions },
  });
});

it("a form's bonuses are measured from the worked-out AC and HP maximum, not the base ones", async () => {
  h.api.mockResolvedValue({ ac: "11", hp: "34" });
  await build({
    // Base 50 HP and AC 10; feats and items make it 70 and 18, and a +2 / +5 bonus is active.
    char: { id: "hero", ac: 10, hpMax: 50, hpCurrent: 60, conditions: [] } as unknown as Character,
    effectiveAc: 20, effectiveHpMax: 75, overrides: { tempHp: 0, acBonus: 2, hpMaxBonus: 5 },
  }).applyPolymorphSelf({ id: "bear", name: "Brown Bear" } as never);
  const sent = h.put.mock.calls[0]![1] as { hpCurrent: number; liveState: { overrides: { acBonus: number; hpMaxBonus: number }; conditions: unknown[] } };
  expect(sent.hpCurrent).toBe(34);
  expect(70 + sent.liveState.overrides.hpMaxBonus).toBe(34);
  expect(18 + sent.liveState.overrides.acBonus).toBe(11);
  expect(sent.liveState.conditions).toMatchObject([{ key: "polymorphed", originalHpCurrent: 60, originalAcBonus: 2, originalHpMaxBonus: 5 }]);
});
