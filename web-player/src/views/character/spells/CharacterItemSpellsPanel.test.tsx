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

const lookup = vi.hoisted(() => vi.fn());
vi.mock("@/services/api", () => ({ api: lookup }));

it("retries failed lookups and renders the item level, save and missing spell state", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  lookup.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ rows: [
    { query: "missing", match: null },
    { query: "fire", match: { id: "fire", name: "Fireball", level: 3, check: "dex", rolls: [
      { level: 3, formula: "8d6", effect: "fire" }, { level: 7, formula: "12d6", effect: "fire" },
    ] } },
  ] });
  try {
    await act(async () => root.render(<ItemSpellsPanel
      items={[{ id: "staff", name: "Staff", equipped: true, equipState: "mainhand-1h", quantity: 1,
        spells: { fire: { level: 7, cost: 7 }, missing: 1 } }]}
      pb={2} intScore={10} wisScore={10} chaScore={10} accentColor="#5ecb6b" onChargeChange={vi.fn()} />));
    await act(async () => [...host.querySelectorAll("button")].find(b => b.textContent === "Retry")!.click());
    expect(host.textContent).toContain("12d6");
    expect(host.textContent).toContain("DEX");
    expect(host.textContent).toContain("Unknown level");
    expect(host.textContent).not.toContain("Loading...");
  } finally {
    await act(async () => root.unmount());
  }
});

it("works out an item's save DC from the best mental score, unless the item has its own", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  lookup.mockReset().mockResolvedValue({ rows: [{ query: "fire", match: { id: "fire", name: "Fireball", level: 3, check: "dex" } }] });
  const render = (spellcasting?: { dc: number }) => act(async () => root.render(<ItemSpellsPanel
    items={[{ id: "staff", name: "Staff", equipped: true, equipState: "mainhand-1h", quantity: 1, spells: { fire: 1 }, ...(spellcasting ? { spellcasting } : {}) } as never]}
    pb={3} intScore={12} wisScore={18} chaScore={8} spellSaveDcBonus={1} accentColor="#5ecb6b" onChargeChange={vi.fn()} />));
  try {
    await render();
    expect(host.textContent).toContain("DEX16"); // 8 + 3 proficiency + 4 Wisdom + 1 bonus
    await render({ dc: 19 });
    expect(host.textContent).toContain("DEX19");
  } finally {
    await act(async () => root.unmount());
  }
});
