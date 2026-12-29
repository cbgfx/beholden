// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { InventoryPanel } from "./CharacterInventoryPanel";
import { PANEL_IDS } from "../layout/panelRegistry";

const translate = vi.hoisted(() => (key: string) => key);
vi.mock("@beholden/shared/i18n", async (original) => ({
  ...await original<typeof import("@beholden/shared/i18n")>(),
  useUiTranslation: () => translate,
}));
vi.mock("@beholden/shared/i18n/useUiTranslation", () => ({ useUiTranslation: () => translate }));
vi.mock("@/services/ws", () => ({ useWs: () => {} }));
vi.mock("./CharacterInventoryPickerModal", () => ({
  InventoryItemPickerModal: ({ isOpen }: { isOpen: boolean }) => isOpen ? <div role="dialog">Item picker</div> : null,
}));

it("opens the item picker from the header while the inventory is collapsed", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const storageKey = `panel:${PANEL_IDS.inventory}`;
  localStorage.setItem(storageKey, "0");

  try {
    await act(async () => root.render(
      <InventoryPanel
        char={{ strScore: 10, chaScore: 10 }}
        charData={null}
        accentColor="#ffbb44"
        onSave={async () => {}}
        onReload={async () => {}}
      />,
    ));
    expect(host.querySelector('button[aria-label="Add container"]')).not.toBeNull();
    expect(host.querySelector(".inventory-section")).toBeNull();
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Add item"]')!.click());
    expect(host.querySelector('[role="dialog"]')?.textContent).toBe("Item picker");
    expect(localStorage.getItem(storageKey)).toBe("0");
  } finally {
    await act(async () => root.unmount());
    localStorage.removeItem(storageKey);
  }
});
