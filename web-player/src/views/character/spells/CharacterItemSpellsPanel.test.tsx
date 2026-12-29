// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ItemSpellsPanel } from "./CharacterItemSpellsPanel";

vi.mock("@beholden/shared/i18n/useUiTranslation", () => ({ useUiTranslation: () => (key: string) => key }));

it("tracks 50 charges with two controls and respects the charge limits", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const saveCharges = vi.fn();
  const render = (charges: number, chargesMax = 50) => act(async () => root.render(
    <ItemSpellsPanel
      items={[{ id: "staff", name: "Staff of the Magi", equipped: true, equipState: "mainhand-1h", quantity: 1, chargesMax, charges }]}
      pb={2}
      intScore={10}
      wisScore={10}
      chaScore={10}
      accentColor="#5ecb6b"
      onChargeChange={saveCharges}
    />,
  ));
  const spend = () => host.querySelector<HTMLButtonElement>('button[aria-label="Use charge"]')!;
  const recover = () => host.querySelector<HTMLButtonElement>('button[aria-label="Recover charge"]')!;

  try {
    await render(50);
    expect(host.textContent).toContain("charges 50/50");
    expect(host.querySelectorAll(".character-panel__actions button")).toHaveLength(2);
    expect(recover().disabled).toBe(true);
    await act(async () => spend().click());
    expect(saveCharges).toHaveBeenLastCalledWith("staff", 49);

    await render(0);
    expect(spend().disabled).toBe(true);
    await act(async () => recover().click());
    expect(saveCharges).toHaveBeenLastCalledWith("staff", 1);

    await render(9, 9);
    expect(host.querySelectorAll(".character-panel__actions button")).toHaveLength(2);
    await render(8, 8);
    expect(host.querySelectorAll(".character-panel__actions button")).toHaveLength(8);
  } finally {
    await act(async () => root.unmount());
  }
});
