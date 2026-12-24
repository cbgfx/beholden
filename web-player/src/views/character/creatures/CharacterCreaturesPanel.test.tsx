// @vitest-environment jsdom
import fixture from "@/domain/character/__fixtures__/battleSmith2024.json";
import type { CompanionScaling } from "@beholden/shared/domain/compendium/grandCompendiumSchemas";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nProvider as I18nextProvider } from "@beholden/shared/i18n";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { i18n } from "@/i18n";
import { CharacterCreaturesPanel } from "./CharacterCreaturesPanel";
import type { CharacterData } from "../CharacterSheetTypes";

vi.mock("./CharacterCompendiumMonsterHooks", () => ({ useCompendiumMonster: () => ({
  monster: {
    id: "m_steel_defender", name: "Steel Defender", ac: 12, hp: 10,
    str: 14, dex: 12, con: 14, int: 4, wis: 10, cha: 6,
    action: [{ id: "action_1", name: "Force-Empowered Rend", text: "" }],
  }, busy: false, error: null,
}) }));

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it("updates an existing defender when its owner levels, saves damage, and renders scaled combat stats", async () => {
  let data: CharacterData = { creatures: [{
    id: "bolt", monsterId: "m_steel_defender", name: "Bolt", hpMax: 20, hpCurrent: 13, ac: 12,
  }] };
  const saved = vi.fn(async (next: CharacterData) => { data = next; });
  function render(level: number, intelligence = 4) {
    act(() => root.render(createElement(I18nextProvider, { i18n }, createElement(CharacterCreaturesPanel, {
      charData: data, accentColor: "#ffffff", onSave: saved,
      ownerStats: {
        companions: [{
          rules: (fixture.levels.flatMap((row) => row.features ?? []) as Array<{ companionScaling?: CompanionScaling }>).find((feature) => feature.companionScaling)!.companionScaling!,
          classLevel: level, abilityModifier: intelligence,
        }],
        proficiencyBonus: 4,
      },
    }))));
  }
  render(9);
  expect(host.textContent).toContain("43/50");
  expect(host.textContent).toContain("AC 16");
  render(10, 5);
  expect(host.textContent).toContain("48/55");
  expect(host.textContent).toContain("AC 17");
  const damage = host.querySelector<HTMLButtonElement>('button[title="Take 1 damage"]')!;
  await act(async () => damage.click());
  expect(saved.mock.lastCall?.[0].creatures?.[0]).toMatchObject({ hpCurrent: 47, hpMax: 55, ac: 17, statMode: "owner" });
  render(10, 5);
  expect(host.textContent).toContain("47/55");
  await act(async () => host.querySelector<HTMLElement>('[role="button"]')!.click());
  expect(host.textContent).toContain("1d8+7");
  expect(host.textContent).toContain("+9");
  const auto = [...host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].find((input) => input.parentElement?.textContent?.includes("Use owner stats"))!;
  expect(auto.checked).toBe(true);
  act(() => auto.click());
  render(10, 5);
  expect(auto.checked).toBe(false);
  const save = [...host.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "Save")!;
  await act(async () => save.click());
  expect(saved.mock.lastCall?.[0].creatures?.[0].statMode).toBe("manual");
});
