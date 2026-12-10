// @vitest-environment jsdom
import { act } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { renderHook } from "@beholden/shared/tests/renderHook";
import { useCombatHpActions } from "./useCombatHpActions";
import type { EncounterActor } from "@/domain/types/domain";
const h = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("@/services/actorApi", () => ({ fetchEncounterActor: h.fetch }));
beforeEach(() => h.fetch.mockReset());
const actor = { id: "caster", label: "Mage", name: "Mage", baseType: "monster", hpCurrent: 30, hpMax: 30,
  overrides: { tempHp: 0, hpMaxBonus: 0 }, conditions: [{ key: "concentration", concentrationId: "spell-one" }] } as EncounterActor;
it("keeps concentration after a pass and fails the original caster even after selecting another target", async () => {
  const update = vi.fn(async () => {});
  const inputs = { encounterId: "enc", delta: "6", setDelta: vi.fn(), target: actor, updateCombatant: update };
  const hook = await renderHook(useCombatHpActions, inputs);
  await act(async () => hook.result.applyHpDelta("damage"));
  expect(hook.result.concentrationAlert?.dc).toBe(10);
  await act(async () => hook.result.resolveConcentration(true));
  expect(update).toHaveBeenCalledTimes(1);
  await act(async () => hook.result.applyHpDelta("damage"));
  await hook.rerender({ ...inputs, target: { ...actor, id: "other" } });
  h.fetch.mockResolvedValue(actor);
  await act(async () => hook.result.resolveConcentration(false));
  expect(h.fetch).toHaveBeenCalledWith("enc", "caster");
  expect(update).toHaveBeenLastCalledWith("caster", { conditions: [], previousConditions: actor.conditions });
  expect(hook.result.concentrationAlert).toBeNull();
});
it("does not end a newer concentration session and keeps failed checks available for retry", async () => {
  const update = vi.fn(async () => {});
  const hook = await renderHook(useCombatHpActions, { encounterId: "enc", delta: "8", setDelta: vi.fn(), target: actor, updateCombatant: update });
  await act(async () => hook.result.applyHpDelta("damage"));
  h.fetch.mockResolvedValue({ ...actor, conditions: [{ key: "concentration", concentrationId: "new-spell" }] });
  await act(async () => hook.result.resolveConcentration(false));
  expect(update).toHaveBeenCalledTimes(1);
  expect(hook.result.concentrationError).toContain("new spell");
  expect(hook.result.concentrationAlert?.id).toBe("caster");
});
