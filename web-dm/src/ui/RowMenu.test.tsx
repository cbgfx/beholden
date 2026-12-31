// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { RowMenu } from "./RowMenu";

it("keeps Binder reachable outside a clipped panel and flips back after scrolling", async () => {
  const panel = document.createElement("div");
  panel.style.overflow = "hidden";
  document.body.append(panel);
  const root = createRoot(panel);
  const binder = vi.fn();
  try {
    await act(async () => root.render(<RowMenu items={[
      { label: "Edit iNPC", onClick: vi.fn() },
      { label: "Binder", onClick: binder },
      { label: "Delete iNPC", onClick: vi.fn() },
    ]} />));
    const trigger = panel.querySelector("button")!;
    const rect = vi.spyOn(trigger.parentElement!, "getBoundingClientRect");
    rect.mockReturnValue(new DOMRect(300, window.innerHeight - 32, 32, 30));
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(120);
    await act(async () => trigger.click());
    const item = [...document.querySelectorAll("button")].find(button => button.textContent === "Binder")!;
    const menu = item.parentElement!;
    expect(menu.parentElement).toBe(document.body);
    expect(menu.style.top).toBe(`${window.innerHeight - 156}px`);
    rect.mockReturnValue(new DOMRect(300, 10, 32, 30));
    await act(async () => { panel.dispatchEvent(new Event("scroll")); });
    expect(menu.style.top).toBe("44px");
    await act(async () => item.click());
    expect(binder).toHaveBeenCalledOnce();
    expect(menu.isConnected).toBe(false);
  } finally {
    await act(async () => root.unmount());
    panel.remove();
    vi.restoreAllMocks();
  }
});
