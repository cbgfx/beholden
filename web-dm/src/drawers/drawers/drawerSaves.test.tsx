// @vitest-environment jsdom
//
// Drawers that save: once per press, never against what the DM typed in the meantime, and a retry
// after half a save finishes the first one instead of making a second.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { deferred } from "@beholden/shared/tests/renderHook";
import type { DrawerContent } from "@/drawers/types";

const mocks = vi.hoisted(() => ({ api: vi.fn(), put: vi.fn(), state: {} as Record<string, unknown> }));
vi.mock("@/services/api", () => ({ api: mocks.api, resolveAssetUrl: (url: string) => url, jsonInit: (method: string, body: unknown) => ({ method, body }) }));
vi.mock("@/services/encounterApi", () => ({ putEncounterCombatant: mocks.put, putEncounter: vi.fn() }));
vi.mock("@/services/binderApi", () => ({ fetchBinders: async () => [], createBinder: vi.fn() }));
vi.mock("@/store", () => ({ useStore: () => ({ state: mocks.state, dispatch: () => {} }) }));
vi.mock("@/confirm/ConfirmContext", () => ({ useConfirm: () => async () => true }));
vi.mock("@beholden/shared/domain/compendium/useSpellConditions", () => ({ useSpellConditions: () => [] }));
vi.mock("@beholden/shared/i18n/useUiTranslation", () => ({ useUiTranslation: () => (text: string) => text, useUiMessages: () => (text: string) => text }));

import { CampaignNameDrawer } from "./CampaignNameDrawer";
import { CombatantConditionsDrawer } from "./CombatantConditionsDrawer";
import { CombatantDrawer } from "./CombatantDrawer";
import { INpcDrawer } from "./INpcDrawer";

let host: HTMLDivElement;
let root: Root;
const close = vi.fn();
const refreshAll = async () => {};
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  close.mockReset();
  mocks.api.mockReset().mockResolvedValue({});
  mocks.put.mockReset().mockResolvedValue({});
  mocks.state = { selectedCampaignId: "c", campaigns: [], combatants: [], inpcs: [], players: [] };
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const render = (useDrawer: (props: any) => DrawerContent, props: object) => {
  const Harness = () => { const content = useDrawer({ close, refreshAll, ...props }); return <>{content.body}{content.footer}</>; };
  // The same component each time, so a second call is a new render and not a new drawer.
  return async () => act(async () => root.render(<Harness />));
};
const button = (label: string) => [...host.querySelectorAll("button")].find((entry) => entry.textContent === label)!;
const click = (label: string) => act(async () => button(label).click());
const type = (input: HTMLInputElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
});

it("creates one campaign when Save is pressed twice", async () => {
  const request = deferred<{ id: string }>();
  mocks.api.mockReturnValue(request.promise);
  await render(CampaignNameDrawer, { drawer: { type: "createCampaign" } })();
  await act(async () => { button("Save").click(); button("Save").click(); });
  expect(mocks.api).toHaveBeenCalledTimes(1);
  expect(button("Save").disabled).toBe(true);
  await act(async () => { request.resolve({ id: "new" }); });
  expect(close).toHaveBeenCalledOnce();
});

it("keeps what was typed in a campaign's name when the campaigns are read again", async () => {
  const campaign = { id: "c", name: "Old", isActive: true };
  mocks.state.campaigns = [campaign];
  const show = render(CampaignNameDrawer, { drawer: { type: "editCampaign", campaignId: "c" } });
  await show();
  const input = host.querySelector("input")!;
  expect(input.value).toBe("Old");
  await type(input, "New");
  mocks.state.campaigns = [{ ...campaign }];
  await show();
  expect(host.querySelector("input")!.value).toBe("New");
});

it("keeps a condition clicked while the one before it is being saved", async () => {
  vi.useFakeTimers();
  const target = { id: "t", label: "Ogre", conditions: [] as Array<{ key: string }> };
  mocks.state.combatants = [target];
  const saved = deferred<unknown>();
  mocks.put.mockReturnValueOnce(saved.promise);
  const props: Record<string, unknown> = { drawer: { type: "combatantConditions", encounterId: "e", combatantId: "t", role: "target", currentRound: 1 } };
  const show = render(CombatantConditionsDrawer, { ...props, refreshEncounter: async () => {} });
  await show();
  await click("Blinded");
  await act(async () => { await vi.advanceTimersByTimeAsync(300); });
  await click("Prone");
  await act(async () => { await vi.advanceTimersByTimeAsync(300); });
  // One save at a time: the second waits for the first.
  expect(mocks.put).toHaveBeenCalledTimes(1);
  mocks.state.combatants = [{ ...target, conditions: [{ key: "blinded" }] }];
  await act(async () => { saved.resolve({ live: { conditions: [{ key: "blinded" }] } }); });
  await show();
  await act(async () => { await vi.advanceTimersByTimeAsync(300); });
  expect(mocks.put).toHaveBeenCalledTimes(2);
  const [, , body] = mocks.put.mock.calls[1]!;
  expect(body.conditions.map((condition: { key: string }) => condition.key)).toEqual(["blinded", "prone"]);
  expect(body.previousConditions).toEqual([{ key: "blinded" }]);
});

it("asks for a combatant's monster in the campaign's edition when it has none of its own", async () => {
  mocks.state.campaigns = [{ id: "c", ruleset: "5e" }];
  mocks.state.combatants = [{ id: "m", baseType: "monster", baseId: "m_wolf", label: "Wolf", hpMax: 11, hpCurrent: 11, ac: 13 }];
  await render(CombatantDrawer, { drawer: { type: "editCombatant", encounterId: "e", combatantId: "m" } })();
  expect(mocks.api).toHaveBeenCalledWith("/api/compendium/monsters/m_wolf?preferRuleset=5e");
});

it("saves an Armor Class of 0 as 0", async () => {
  mocks.state.inpcs = [{ id: "n", name: "Slime", friendly: false, hpMax: 9, hpCurrent: 9, ac: 13, updatedAt: 1 }];
  await render(INpcDrawer, { drawer: { type: "editINpc", inpcId: "n" } })();
  await type([...host.querySelectorAll("input")].find((input) => input.value === "13")!, "0");
  await click("Save");
  expect(mocks.api).toHaveBeenCalledWith("/api/inpcs/n", { method: "PUT", body: { expectedUpdatedAt: 1, ac: 0 } });
});
