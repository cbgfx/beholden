// @vitest-environment jsdom
//
// The drawer holds no list of spell conditions: what it offers, and which of them need a caster or
// an ability, comes from the compendium. These use an invented condition so a hardcoded key can't pass.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  api: vi.fn(),
  put: vi.fn(),
  state: {
    selectedCampaignId: "camp-1",
    campaigns: [{ id: "camp-1", ruleset: "5e" }],
    combatants: [] as Array<{ id: string; label: string; conditions: Array<Record<string, unknown>> }>,
  },
}));
vi.mock("@/services/api", () => ({ api: mocks.api }));
vi.mock("@/services/encounterApi", () => ({ putEncounterCombatant: mocks.put }));
vi.mock("@/store", () => ({ useStore: () => ({ state: mocks.state }) }));
vi.mock("@beholden/shared/i18n/useUiTranslation", () => ({ useUiTranslation: () => (text: string) => text }));

import { CombatantConditionsDrawer } from "./CombatantConditionsDrawer";

let host: HTMLDivElement;
let root: Root;
const refresh = async () => {};
const close = () => {};
const drawer = { type: "combatantConditions" as const, encounterId: "enc-1", combatantId: "target", role: "target" as const, activeIdForCaster: "caster", currentRound: 1 };

function Host() {
  return <>{CombatantConditionsDrawer({ drawer: drawer as never, close, refreshEncounter: refresh }).body}</>;
}
const button = (label: string) => [...host.querySelectorAll("button")].find((entry) => entry.textContent === label);

beforeEach(async () => {
  vi.useFakeTimers();
  mocks.state.combatants = [
    { id: "target", label: "Ogre", conditions: [] },
    { id: "caster", label: "Morrigan", conditions: [] },
  ];
  mocks.api.mockResolvedValue([
    { key: "doomed", name: "Doomed", needsCaster: true, repeatablePerCaster: true, selectAbility: true, unarmoredAc: null },
    { key: "warded", name: "Warded", needsCaster: false, repeatablePerCaster: false, selectAbility: false, unarmoredAc: null },
  ]);
  mocks.put.mockReset().mockResolvedValue({ live: { conditions: [{ key: "concentration", concentrationId: "session-1" }] } });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => { root.render(<Host />); });
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
});

it("offers the compendium's spell conditions for the campaign's ruleset", () => {
  expect(mocks.api).toHaveBeenCalledWith("/api/compendium/spell-conditions?ruleset=5e");
  expect(button("Doomed")).toBeTruthy();
  expect(button("Warded")).toBeTruthy();
  expect(button("Hexed")).toBeUndefined();
});

it("applies a caster condition once per caster, asks for its ability, and starts the caster's Concentration", async () => {
  await act(async () => button("Doomed")!.click());
  await act(async () => button("Doomed")!.click());
  expect(host.querySelectorAll('select[aria-label="Doomed source"]')).toHaveLength(2);
  expect(host.querySelectorAll('select[aria-label="Affected ability"]')).toHaveLength(2);

  await act(async () => { await vi.advanceTimersByTimeAsync(300); });
  expect(mocks.put).toHaveBeenNthCalledWith(1, "enc-1", "caster", { conditions: [{ key: "concentration" }] });
  expect(mocks.put.mock.calls[1]![2].conditions).toMatchObject([
    { key: "doomed", casterId: "caster", concentrationId: "session-1" },
    { key: "doomed", casterId: "caster", concentrationId: "session-1" },
  ]);
});

it("toggles a condition that needs no caster without asking for one", async () => {
  await act(async () => button("Warded")!.click());
  expect(host.querySelector("select")).toBeNull();
  await act(async () => { await vi.advanceTimersByTimeAsync(300); });
  expect(mocks.put).toHaveBeenCalledTimes(1);
});
