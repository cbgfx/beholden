// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { CharacterFeatPickerModal } from "./CharacterFeatPickerModal";
vi.mock("@/services/api", () => ({ api: async (path: string) => path.includes("lookup") ? { rows: [{ id: "alert", feat: { id: "alert", name: "Alert", text: "Alert rules" } }] } : [{ id: "alert", name: "Alert" }] }));
vi.mock("@beholden/shared/i18n", () => ({ useUiTranslation: () => (text: string, args?: Record<string, string>) => text.replace("{{name}}", args?.name ?? "") }));
it("keeps the selection and dialog open and shows a refused save, then permits retry", async () => {
  const host = document.createElement("div"), root = createRoot(host), close = vi.fn(), add = vi.fn().mockRejectedValueOnce(new Error("Reload this character before saving.")).mockResolvedValue(undefined);
  const button = (label: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find((entry) => entry.textContent === label)!;
  try {
    await act(async () => root.render(<CharacterFeatPickerModal isOpen ruleset="5.5e" accentColor="#fff" currentFeatIds={[]} existingFeatureNames={[]} onClose={close} onAdd={add} />));
    await act(async () => button("Alert").click());
    await act(async () => button("Add Alert").click());
    expect(close).not.toHaveBeenCalled(); expect(host.querySelector('[role="alert"]')?.textContent).toContain("Reload this character");
    expect(add).toHaveBeenLastCalledWith({ id: "alert", name: "Alert" }, []);
    await act(async () => button("Add Alert").click()); expect(close).toHaveBeenCalledOnce();
  } finally { await act(async () => root.unmount()); }
});
