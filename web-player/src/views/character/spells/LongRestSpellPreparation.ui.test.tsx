// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { LongRestSpellPreparation } from "./LongRestSpellPreparation";
import type { CharacterClassDetailSelection } from "../CharacterViewTypes";
vi.mock("@/views/level-up/fetchLevelUpSpellOptions", () => ({ fetchLevelUpSpellOptions: async () => [
  { id: "a", name: "Alpha", level: 1 }, { id: "b", name: "Beta", level: 1 },
  { id: "c", name: "Gamma", level: 1, text: "Detect nearby poison.", range: "30 ft." }, { id: "d", name: "Delta", level: 1 },
  { id: "oath", name: "Oath", level: 1 },
] }));
vi.mock("@beholden/shared/ui/ModalFrame", () => ({ ModalFrame: ({ children }: { children: React.ReactNode }) => <div role="dialog">{children}</div> }));
const host = document.createElement("div");
document.body.append(host);
const root = createRoot(host);
afterEach(async () => { await act(async () => root.render(null)); vi.unstubAllGlobals(); });
it.each([false, true])("previews and saves one replacement while preserving other spells (narrow=%s)", async narrow => {
  vi.stubGlobal("matchMedia", () => ({ matches: narrow, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const save = vi.fn(async (_spells: unknown[]) => {});
  const close = vi.fn();
  const selection = { entry: { id: "paladin", level: 2 }, detail: { name: "Paladin", preparedSpellChanges: "long_rest", preparedSpellChangeLimit: 1, autolevels: [{ level: 2, slots: [0, 2] }] } } as CharacterClassDetailSelection;
  const spells = [
    { name: "Alpha", source: "Paladin", prepared: true },
    { name: "Beta", source: "Paladin", prepared: true },
    { name: "Oath", source: "Paladin", prepared: true },
    { name: "Light", source: "Paladin", classEntryId: "paladin" },
    { name: "Shield", source: "Wizard", classEntryId: "wizard", prepared: true },
  ];
  await act(async () => root.render(<LongRestSpellPreparation selections={[selection]} classStates={[
    { classEntryId: "paladin", preparedLimit: 2, preparedSpells: ["alpha", "beta", "oath"] },
    { classEntryId: "wizard", preparedLimit: 1, preparedSpells: ["shield"] },
  ]} spells={spells} forcedKeys={new Set(["oath"])} ruleset="5.5e" onSave={save} onClose={close} />));
  const choice = (name: string) => [...host.querySelectorAll<HTMLButtonElement>("button[aria-pressed]")].find(button => button.textContent?.includes(name))!;
  expect(choice("Alpha").getAttribute("aria-pressed")).toBe("true");
  expect(choice("Gamma").getAttribute("aria-pressed")).toBe("false");
  const saveButton = () => [...host.querySelectorAll("button")].find((button) => button.textContent === "Save prepared spells")!;
  expect(host.textContent).not.toContain("Oath");
  await act(async () => choice("Gamma").click());
  expect(saveButton().disabled).toBe(true);
  expect(host.querySelector("aside")?.textContent).toContain("Detect nearby poison.");
  await act(async () => choice("Alpha").click());
  expect(Boolean(host.querySelector("fieldset aside"))).toBe(narrow);
  expect(choice("Gamma").textContent).toContain("New");
  expect(choice("Beta").textContent).not.toContain("New");
  expect(host.querySelector("aside")?.textContent).toContain("Detect nearby poison.");
  expect(host.querySelector("aside")?.textContent).toContain("30 ft.");
  expect(saveButton().disabled).toBe(false);
  await act(async () => { choice("Beta").click(); choice("Delta").click(); });
  expect(saveButton().disabled).toBe(true);
  await act(async () => { choice("Delta").click(); choice("Beta").click(); });
  await act(async () => saveButton().click());
  const result = save.mock.calls[0]![0] as typeof spells;
  expect(result.find((spell) => spell.name === "Alpha")?.prepared).toBe(false);
  expect(result.find((spell) => spell.name === "Gamma")).toMatchObject({ classEntryId: "paladin", prepared: true });
  for (const name of ["Oath", "Light", "Shield"]) expect(result.find((spell) => spell.name === name)).toEqual(spells.find((spell) => spell.name === name));
  expect(close).toHaveBeenCalledOnce();
});
