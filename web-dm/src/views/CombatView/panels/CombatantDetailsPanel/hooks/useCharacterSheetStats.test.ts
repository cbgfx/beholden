// @vitest-environment jsdom
import { expect, it } from "vitest";
import { renderHook } from "@beholden/shared/tests/renderHook";
import { useCharacterSheetStats } from "./useCharacterSheetStats";
import type { CampaignCharacter, EncounterActor } from "@/domain/types/domain";

it("adds the character's save proficiency to DM combat saves", async () => {
  const combatant = { baseType: "player", hpCurrent: 30, hpMax: 50, overrides: {} } as EncounterActor;
  const player = { level: 8, dex: 14, cha: 20, int: 18, savingThrowProficiencies: ["Dexterity", "Charisma"] } as CampaignCharacter;
  const hook = await renderHook(useCharacterSheetStats, { combatant, player, selectedMonster: null });
  expect(hook.result?.saves).toMatchObject({ dex: 5, cha: 8, int: 4 });
  await hook.rerender({ combatant, player: { ...player, savingThrowProficiencies: ["int"] }, selectedMonster: null });
  expect(hook.result?.saves?.int).toBe(7);
});
