// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("@beholden/shared/i18n", async (original) => ({ ...(await original<object>()), useUiTranslation: () => (text: string) => text }));
import { InventoryItemDrawer } from "./CharacterInventoryDrawer";

let host: HTMLDivElement;
let root: Root;
const onSave = vi.fn();
beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  onSave.mockReset().mockResolvedValue(undefined);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<InventoryItemDrawer
    item={{ id: "w", name: "Wand", quantity: 1, equipped: false, chargesMax: 7, charges: 6 }} containers={[]} detail={null} busy={false} accentColor="#fff"
    otherAttunedCount={0} editMode canDesignatePactWeapon={false} onStartEdit={() => {}} onCancelEdit={() => {}} onClose={() => {}}
    onSave={onSave} onMoveToContainer={async () => {}} onChargesChange={() => {}} />));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

const field = () => [...host.querySelectorAll("label, div")].reverse().find((entry) => entry.textContent?.startsWith("Max Charges"))!.parentElement!.querySelector<HTMLInputElement>('input[type="number"]')!;
const type = (value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field(), value);
  field().dispatchEvent(new Event("input", { bubbles: true }));
});

it("saves a new maximum with the item, once, and keeps the charges that are left", async () => {
  // Emptied to type another number: nothing is saved, and the field stays.
  await type("");
  await type("5");
  expect(onSave).not.toHaveBeenCalled();
  await act(async () => [...host.querySelectorAll("button")].find((entry) => entry.textContent === "Save")!.click());
  expect(onSave).toHaveBeenCalledOnce();
  expect(onSave.mock.calls[0]![0]).toMatchObject({ chargesMax: 5, charges: 5 });
});
