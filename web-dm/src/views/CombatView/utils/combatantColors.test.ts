import { expect, it } from "vitest";
import type { EncounterActor } from "@/domain/types/domain";
import { theme } from "@/theme/theme";
import { combatantIconColor } from "./combatantColors";

it.each(["#94a3b8", "#cccccc", "grey", "", "lightgreen"])("uses red for a hostile portrait with legacy color %s", (color) => {
  const hostile = { baseType: "monster", friendly: false, color } as EncounterActor;
  expect(combatantIconColor(hostile, false)).toBe(theme.colors.red);
});

it.each(["#c77dff", "#ffffff"])("uses the selected label %s for a hostile portrait", (color) => {
  const hostile = { baseType: "monster", friendly: false, color } as EncounterActor;
  expect(combatantIconColor(hostile, false)).toBe(color);
});
