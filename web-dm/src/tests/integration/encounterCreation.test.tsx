// @vitest-environment jsdom
import { act, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { StoreProvider, useStore } from "@/store";
import { RenameDrawer } from "@/drawers/drawers/RenameDrawer";
import { EncountersPanel } from "@/views/CampaignView/panels/EncountersPanel";
import { deferred } from "@beholden/shared/tests/renderHook";
const h = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/services/api", () => ({ api: h.api, jsonInit: (method: string, body: unknown) => ({ method, body }) }));
vi.mock("@beholden/shared/i18n/useUiTranslation", () => ({ useUiTranslation: () => (s: string) => s }));
const noop = () => {};
const drawer = { type: "createEncounter", adventureId: "adventure" } as const;
function Creation({ close }: { close: () => void }) {
  const content = RenameDrawer({ drawer, close });
  return <>{content.body}{content.footer}</>;
}
function Campaign() {
  const { state, dispatch } = useStore();
  const [open, setOpen] = useState(true);
  useEffect(() => {
    dispatch({ type: "selectCampaign", campaignId: "campaign" });
    dispatch({ type: "selectAdventure", adventureId: "adventure" });
  }, [dispatch]);
  return <>
    {open && <Creation close={() => setOpen(false)} />}
    <EncountersPanel encounters={state.encounters} selectedAdventureId={state.selectedAdventureId} selectedEncounterId={state.selectedEncounterId}
      selectedEncounterCounts={null} onSelectEncounter={noop} onPlay={noop} onBuild={noop} onCreate={noop} onEdit={noop} onDuplicate={noop} onDelete={noop} onReorder={noop} />
    <button onClick={() => dispatch({ type: "upsertEncounter", encounter: state.encounters[0]! })}>Replay server update</button>
  </>;
}
let root: Root, host: HTMLDivElement;
beforeEach(() => { host = document.createElement("div"); document.body.append(host); root = createRoot(host); h.api.mockReset(); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
it("typing and saving a new encounter makes it visible in the real campaign panel without a WebSocket or reload", async () => {
  const response = deferred<unknown>(); h.api.mockReturnValue(response.promise);
  await act(async () => root.render(<StoreProvider><Campaign /></StoreProvider>));
  const input = host.querySelector("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Bridge ambush");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const save = [...host.querySelectorAll("button")].find((button) => button.textContent === "Save")!;
  await act(async () => save.click());
  expect(h.api).toHaveBeenCalledWith("/api/adventures/adventure/encounters", { method: "POST", body: { name: "Bridge ambush" } });
  const encounter = { id: "encounter", name: "Bridge ambush", campaignId: "campaign", adventureId: "adventure", status: "Open", sort: 0 };
  await act(async () => response.resolve(encounter));
  expect(host.querySelector("input")).toBeNull();
  expect(host.textContent).toContain("Bridge ambush");
  await act(async () => [...host.querySelectorAll("button")].find((button) => button.textContent === "Replay server update")!.click());
  expect(host.textContent?.match(/Bridge ambush/g)).toHaveLength(1);
});
