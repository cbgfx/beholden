import { expect, it } from "vitest";
import type { EncounterActor } from "@/domain/types/domain";
import { mapCombatantsToVM } from "./utils";

it("lists a player's creature under that player, and on its own when they are not in the encounter", () => {
  const actor = (id: string, more: Partial<EncounterActor>) => ({ id, label: id, baseType: "monster", baseId: id, ...more }) as EncounterActor;
  const bob = actor("bob", { companion: { playerId: "p1", creatureId: "c1" } });
  const goblin = actor("goblin", {});
  const hero = actor("hero", { baseType: "player", baseId: "p1" });
  const shown = (rows: EncounterActor[]) => mapCombatantsToVM(rows).map((row) => `${row.isChild ? "- " : ""}${row.id}`);
  expect(shown([bob, goblin, hero])).toEqual(["goblin", "hero", "- bob"]);
  expect(shown([bob, goblin])).toEqual(["bob", "goblin"]);
});
