// @vitest-environment jsdom
//
// These drawers are filled from lists that are refetched whenever anything changes in the campaign
// or fight. Each used to refill itself every time, wiping what the DM was typing - and then saved
// every box, putting back HP that had changed while the drawer was open.
import { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { DrawerContent } from "@/drawers/types";

const mocks = vi.hoisted(() => ({ api: vi.fn(), put: vi.fn(), state: {} as Record<string, unknown[]> }));
vi.mock("@/services/api", () => ({ api: mocks.api, resolveAssetUrl: (url: string) => url, jsonInit: (method: string, body: unknown) => ({ method, body }) }));
vi.mock("@/services/encounterApi", () => ({ putEncounterCombatant: mocks.put }));
vi.mock("@/store", () => ({ useStore: () => ({ state: mocks.state }) }));
vi.mock("@/confirm/ConfirmContext", () => ({ useConfirm: () => async () => true }));
vi.mock("@beholden/shared/i18n/useUiTranslation", () => ({
  useUiTranslation: () => (text: string) => text,
  useUiMessages: () => (text: string) => text,
}));

import { CombatantDrawer } from "./CombatantDrawer";
import { CombatantOverridesDrawer } from "./CombatantOverridesDrawer";
import { INpcDrawer } from "./INpcDrawer";
import { PlayerDrawer } from "./PlayerDrawer";

let host: HTMLDivElement;
let root: Root;
const close = vi.fn();

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  close.mockReset();
  mocks.put.mockReset().mockResolvedValue({});
  mocks.api.mockReset().mockResolvedValue({});
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

const box = (value: string) => [...host.querySelectorAll("input")].find((input) => input.value === value) as HTMLInputElement;
async function type(from: string, to: string) {
  await act(async () => {
    const input = box(from);
    expect(input, `Expected an input prefilled with "${from}"`).toBeDefined();
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!.call(input, to);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const save = () => act(async () => { [...host.querySelectorAll("button")].find((button) => button.textContent === "Save")!.click(); });

/** Opens a drawer, types, lets a refreshed list arrive, saves. */
async function editDuringRefresh(useDrawer: (props: any) => DrawerContent, drawer: object, list: string, entry: Record<string, unknown>, change: Record<string, unknown>, typed: [string, string]) {
  const Harness = () => { const content = useDrawer({ drawer, close }); return <div>{content.body}{content.footer}</div>; };
  mocks.state = { combatants: [], players: [], inpcs: [], [list]: [entry] };
  await act(async () => { root.render(<StrictMode><Harness /></StrictMode>); });
  await type(...typed);
  mocks.state = { ...mocks.state, [list]: [{ ...entry, ...change }] };
  await act(async () => { root.render(<StrictMode><Harness /></StrictMode>); });
  expect(box(typed[1])).toBeTruthy();
  await save();
  expect(close).toHaveBeenCalled();
}

const combatant = { id: "c", baseType: "monster", baseId: "", label: "Goblin", friendly: false, ac: 13, hpMax: 70, hpCurrent: 61, color: "red", initiative: 17, overrides: { acBonus: 0, tempHp: 8, hpMaxBonus: 0 } };

it("combatant: keeps the new label and does not put the old HP back", async () => {
  await editDuringRefresh(CombatantDrawer, { type: "editCombatant", encounterId: "e", combatantId: "c" }, "combatants", combatant, { hpCurrent: 20 }, ["Goblin", "Boss"]);
  expect(mocks.put).toHaveBeenCalledWith("e", "c", { label: "Boss" });
});

it("bonuses: keeps the typed value and the temporary HP as it is now", async () => {
  await editDuringRefresh(CombatantOverridesDrawer, { type: "combatantOverrides", encounterId: "e", combatantId: "c" }, "combatants", combatant,
    { overrides: { acBonus: 2, tempHp: 1, hpMaxBonus: 0 } }, ["17", "21"]);
  expect(mocks.put).toHaveBeenCalledWith("e", "c", { initiative: 21 });
});

it("important NPC: keeps the new name and saves it against the latest version", async () => {
  await editDuringRefresh(INpcDrawer, { type: "editINpc", inpcId: "n" }, "inpcs",
    { id: "n", name: "Strahd", friendly: false, hpMax: 144, hpCurrent: 144, ac: 16, updatedAt: 1 }, { hpCurrent: 90, updatedAt: 2 }, ["Strahd", "Vasili"]);
  expect(mocks.api).toHaveBeenCalledWith("/api/inpcs/n", { method: "PUT", body: { expectedUpdatedAt: 2, name: "Vasili" } });
});

it("player: keeps the new name and does not put the old HP back", async () => {
  await editDuringRefresh(PlayerDrawer, { type: "editPlayer", playerId: "p" }, "players",
    { id: "p", playerName: "Rin", characterName: "Ash", class: "Bard", species: "Elf", level: 3, hpMax: 24, hpCurrent: 23, ac: 14 }, { hpCurrent: 5 }, ["Ash", "Ember"]);
  expect(mocks.api).toHaveBeenCalledWith("/api/players/p", { method: "PUT", body: { characterName: "Ember" } });
});

it("linked player: shows sheet fields as text and edits current HP", async () => {
  const drawer = { type: "editPlayer", playerId: "p" } as const;
  function Harness() {
    const content = PlayerDrawer({ drawer, close, refreshCampaign: async () => {} });
    return <div>{content.body}{content.footer}</div>;
  }
  mocks.state = { players: [
    { id: "p", campaignId: "campaign", characterId: "sheet", playerName: "Rin", characterName: "Ash", class: "Bard", species: "Elf", level: 3, hpMax: 24, hpCurrent: 23, ac: 14 },
  ] };
  await act(async () => root.render(<StrictMode><Harness /></StrictMode>));
  expect(host.textContent).toContain("Ash");
  expect(host.textContent).toContain("Bard");
  expect(host.textContent).toContain("Armor Class");
  expect(host.textContent).toContain("23 / 24");
  expect([...host.querySelectorAll("input:not([type=file])")].map(input => (input as HTMLInputElement).value)).toEqual(["23"]);
  const background = host.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')!;
  expect(background.textContent).toBe("Background");
  expect(mocks.api).not.toHaveBeenCalled();
  mocks.api.mockResolvedValue({ text: "Raised in **Dalamere**." });
  await act(async () => background.click());
  expect(mocks.api).toHaveBeenCalledWith("/api/campaigns/campaign/players/p/background", expect.objectContaining({ signal: expect.any(AbortSignal) }));
  expect(host.querySelector("strong")?.textContent).toBe("Ash");
  expect(host.textContent).toContain("Raised in Dalamere.");
  await act(async () => background.click());
  expect(host.textContent).not.toContain("Raised in");
  await type("23", "17");
  await save();
  expect(mocks.api).toHaveBeenCalledWith("/api/players/p", { method: "PUT", body: { hpCurrent: 17 } });
});
