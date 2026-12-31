import { describe, expect, it } from "vitest";
import { projectCharacterBuild } from "@beholden/shared/domain/characterBuild";
import { withCharacterBuild } from "@beholden/shared/domain/characterBuildView";
import { swapClassCantrip } from "./sheetSpellChanges";

const swap = { classEntryId: "wizard", from: "s_light", to: { id: "s_mending", name: "Mending" } };
const data = () => ({
  classes: [{ id: "wizard", classId: "c_wizard", className: "Wizard", level: 3 }],
  classSpellSelections: { wizard: { chosenCantrips: ["s_light", "s_fire_bolt"], chosenSpells: ["s_shield"] } },
  proficiencies: { spells: [
    { id: "s_light", name: "Light", source: "Wizard", classEntryId: "wizard" },
    { id: "s_fire_bolt", name: "Fire Bolt", source: "Wizard", classEntryId: "wizard" },
    { id: "s_shield", name: "Shield", source: "Wizard", classEntryId: "wizard", prepared: true },
  ] },
});
const names = (result: any) => result.proficiencies.spells.map((spell: any) => spell.name).sort();

describe("trading a cantrip after a Long Rest", () => {
  it("changes the class pick and its spell, and nothing else", () => {
    const saved = withCharacterBuild(data(), { classes: [{ owner: "wizard", level: 3, detail: { name: "Wizard" } }] } as any);
    const result = swapClassCantrip(saved, swap);
    const view = projectCharacterBuild({ characterBuild: result.characterBuild }) as any;
    for (const shown of [result, view]) {
      expect(shown.classSpellSelections.wizard.chosenCantrips.sort()).toEqual(["s_fire_bolt", "s_mending"]);
      expect(shown.classSpellSelections.wizard.chosenSpells).toEqual(["s_shield"]);
      expect(names(shown)).toEqual(["Fire Bolt", "Mending", "Shield"]);
    }
    expect(() => swapClassCantrip({ ...saved, ...result }, swap)).toThrow();
  });

  it("works for a character saved without a build", () => {
    const result = swapClassCantrip(data(), swap);
    expect(result.classSpellSelections.wizard.chosenCantrips).toEqual(["s_mending", "s_fire_bolt"]);
    expect(names(result)).toEqual(["Fire Bolt", "Mending", "Shield"]);
  });
});
