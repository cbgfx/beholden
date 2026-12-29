// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { renderHook } from "@beholden/shared/tests/renderHook";
import type { CompanionScaling } from "@beholden/shared/domain/compendium/grandCompendiumSchemas";
import fixture from "@/domain/character/__fixtures__/battleSmith2024.json";
import type { Character } from "@/views/character/CharacterViewHelpers";
import type { CharacterCreature } from "@/views/character/CharacterSheetTypes";
import { useCreatureStatSync } from "./useCreatureStatSync";

const companionScaling = (fixture.levels.flatMap((row) => row.features ?? []) as Array<{ companionScaling?: CompanionScaling }>)
  .find((feature) => feature.companionScaling)!.companionScaling!;
const derived = { appliedFeatures: [{ companionScaling, progressionLevel: 8 }], scores: { str: 10, dex: 10, con: 10, int: 20, wis: 10, cha: 10 }, pb: 3 };
const bob: CharacterCreature = { id: "bob", monsterId: "m_steel_defender", name: "B.O.B", hpMax: 10, hpCurrent: 7, ac: 12 };
const spider: CharacterCreature = { id: "s", monsterId: "m_spider", name: "Spider", hpMax: 1, hpCurrent: 1, ac: 12 };
const sheet = (creatures: CharacterCreature[], updatedAt = 5) => ({ id: "char", updatedAt, characterData: { creatures } }) as unknown as Character;

it("saves a companion's worked-out numbers once, for the DM's encounters", async () => {
  const save = vi.fn().mockResolvedValue(null);
  const hook = await renderHook(useCreatureStatSync, { char: sheet([bob, spider]), derived: null as typeof derived | null, save });
  expect(save).not.toHaveBeenCalled(); // not before everything has loaded

  await hook.rerender({ char: sheet([bob, spider]), derived, save });
  const [data, options] = save.mock.calls[0]!;
  expect(data.creatures).toEqual([
    { ...bob, statMode: "owner", hpMax: 45, hpCurrent: 42, ac: 17, actsAfterOwner: true, attack: { actionId: "action_1", toHit: 8, damage: "1d8+7", damageType: "force" } },
    spider,
  ]);
  expect(options).toEqual({ expectedCharacterRevision: 5 });

  await hook.rerender({ char: sheet([bob, spider]), derived: { ...derived }, save });
  await hook.rerender({ char: sheet(data.creatures, 6), derived, save });
  expect(save).toHaveBeenCalledTimes(1);
});

it("leaves numbers the player typed in, and creatures without an owner's rule, alone", async () => {
  const save = vi.fn().mockResolvedValue(null);
  await renderHook(useCreatureStatSync, { char: sheet([spider]), derived, save });
  expect(save).not.toHaveBeenCalled();
  await renderHook(useCreatureStatSync, { char: sheet([{ ...bob, statMode: "manual", hpMax: 99, hpCurrent: 99 }]), derived, save });
  expect(save.mock.calls[0]![0].creatures[0]).toMatchObject({ hpMax: 99, hpCurrent: 99, ac: 12, actsAfterOwner: true });
});
