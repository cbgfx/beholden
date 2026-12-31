// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ClassFeaturesPanel } from "./CharacterClassFeaturesPanel";
import { addSheetFeat } from "@beholden/shared/domain/featOrigins";
import { buildDisplayPlayerFeatures } from "@/domain/character/characterFeatures";
vi.mock("@beholden/shared/i18n", () => ({ useUiTranslation: () => (text: string) => text }));
vi.mock("./CharacterViewParts", () => ({ CollapsiblePanel: ({ children }: { children: React.ReactNode }) => <div>{children}</div>, ClassFeatureItem: ({ feature }: { feature: { name: string } }) => <div>{feature.name}</div>, PanelHeaderAddButton: () => null }));

it("shows feat origins and only offers manual removal for sheet-added or unknown legacy feats", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div"); const root = createRoot(host); const remove = vi.fn().mockResolvedValue(undefined);
  const data = addSheetFeat({ extraFeatIds: ["defense", "old"], progressionSelectionOccurrences: [{ occurrenceId: "defense", kind: "extra-feat", valueId: "defense", sourceKey: "class:fighter:class-feature-feats", featSource: "class-feature", classEntryId: "fighter", classLevel: 1 }] }, "alert", [], 5);
  try {
    await act(async () => root.render(<ClassFeaturesPanel accentColor="#fff" characterData={data}
      classFeaturesList={["defense", "old", "alert"].map((id) => ({ id: `extra-feat:${id}`, name: id, text: "text" }))}
      classPresentation={[{ classEntryId: "fighter", className: "Fighter", classLevel: 1, subclassName: null, hitDieSize: 10 }]}
      expandedClassFeatureIds={[]} onToggleClassFeatureExpanded={() => {}} onRemoveExtraFeat={remove} />));
    expect(host.textContent).toContain("Class feature · Fighter · Level 1");
    expect(host.textContent).toContain("Added on sheet"); expect(host.textContent).toContain("Legacy — source unknown");
    const buttons = host.querySelectorAll<HTMLButtonElement>('button[title="Remove feat"]');
    expect(buttons.length).toBe(2);
    const sheetRemove = [...buttons].find((button) => button.parentElement?.textContent?.includes("alert"));
    expect(sheetRemove).toBeTruthy();
    await act(async () => sheetRemove!.click()); expect(remove).toHaveBeenCalledWith("alert");
  } finally { await act(async () => root.unmount()); vi.unstubAllGlobals(); }
});

it("shows a refused removal instead of leaving an unhandled rejection", async () => {
  const host = document.createElement("div"), root = createRoot(host);
  const data = addSheetFeat({}, "alert", [], 1);
  try {
    await act(async () => root.render(<ClassFeaturesPanel accentColor="#fff" characterData={data} classFeaturesList={[{ id: "extra-feat:alert", name: "Alert", text: "Rules" }]} expandedClassFeatureIds={[]} onToggleClassFeatureExpanded={() => {}} onRemoveExtraFeat={async () => { throw new Error("Reload before removing this feat."); }} />));
    await act(async () => host.querySelector<HTMLButtonElement>('button[title="Remove feat"]')!.click());
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Reload before removing");
  } finally { await act(async () => root.unmount()); }
});

it("shows a Ranger's saved enemy and terrain when their real feature entries are expanded", async () => {
  const classDetail = { id: "ranger", autolevels: [{ level: 1, features: [
    { id: "enemy", name: "Favored Enemy", text: "Enemy rules.", choices: [{ id: "enemy-choice", kind: "selection" as const, label: "Favored Enemy", count: 1, options: ["Fey"] }] },
    { id: "terrain", name: "Natural Explorer", text: "Terrain rules.", choices: [{ id: "terrain-choice", kind: "selection" as const, label: "Favored Terrain", count: 1, options: ["Coast"] }] },
  ] }] };
  const features = buildDisplayPlayerFeatures({ charData: { chosenFeatureChoices: { "classfeature:enemy-choice": ["Fey"], "classfeature:terrain-choice": ["Coast"] } } as never, characterLevel: 1, classLevel: 1, classDetail,
    raceDetail: null, backgroundDetail: null, bgOriginFeatDetail: null, raceFeatDetail: null, levelUpFeatDetails: [], invocationDetails: [] });
  const host = document.createElement("div"), root = createRoot(host);
  try {
    await act(async () => root.render(<ClassFeaturesPanel accentColor="#fff" classFeaturesList={features} expandedClassFeatureIds={features.map((entry) => entry.id)} onToggleClassFeatureExpanded={() => {}} />));
    expect(host.textContent).toContain("Favored Enemy: Fey"); expect(host.textContent).toContain("Favored Terrain: Coast");
  } finally { await act(async () => root.unmount()); }
});

it("orders class features by level, with level 10 after level 2", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div"), root = createRoot(host);
  const names = ["Level 10: Retaliation", "Level 2: Reckless Attack", "Level 1: Rage"];
  try {
    await act(async () => root.render(<ClassFeaturesPanel accentColor="#fff" characterData={{}}
      classFeaturesList={names.map((name, index) => ({ id: `class:barbarian:${index}`, name, text: "text" }))}
      expandedClassFeatureIds={[]} onToggleClassFeatureExpanded={() => {}} onRemoveExtraFeat={async () => {}} />));
    const positions = ["Level 1:", "Level 2:", "Level 10:"].map((level) => host.textContent!.indexOf(level));
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(positions).not.toContain(-1);
  } finally { await act(async () => root.unmount()); vi.unstubAllGlobals(); }
});
