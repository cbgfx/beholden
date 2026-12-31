// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { ProficiencyMap } from "./CharacterSheetTypes";
import { CharacterProficienciesPanel } from "./CharacterProficienciesPanel";

vi.mock("@beholden/shared/i18n", () => ({ useUiTranslation: () => (text: string) => text }));
vi.mock("@/views/character/CharacterViewParts", () => ({
  CollapsiblePanel: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Tooltip: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

it("lists every mastered weapon apart from the weapon proficiencies", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div"), root = createRoot(host);
  // "Club" was also saved as a proficiency, as characters made before this fix have it.
  const prof = {
    skills: [], expertise: [], saves: [], armor: [], tools: [], languages: [], spells: [], invocations: [], maneuvers: [], metamagic: [], infusions: [], plans: [],
    weapons: [{ name: "Martial Weapons", source: "Barbarian" }, { name: "Club", source: "Level 1: Weapon Mastery" }],
    weaponMasteries: ["Club", "Flail"],
  } as unknown as ProficiencyMap;
  try {
    await act(async () => root.render(<CharacterProficienciesPanel prof={prof} accentColor="#fff" customTools={[]} customLanguages={[]}
      onCustomToolsChange={() => {}} onCustomLanguagesChange={() => {}} />));
    expect(host.textContent).toContain("WeaponsMartial Weapons" + "Weapon MasteryClubFlail");
  } finally { await act(async () => root.unmount()); vi.unstubAllGlobals(); }
});
