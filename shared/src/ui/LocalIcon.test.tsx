// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { Icon } from "./LocalIcon";
import paths from "./gameIconPaths";

it("loads the picker catalog, SVGs and fallback without an external API", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    expect(Object.keys(paths)).toHaveLength(100);
    for (const name of ["castle", "rank-3", "village", "unknown"]) {
      await act(async () => root.render(<Icon icon={"game-icons:" + name} width={24} />));
      const expected = (paths[name] ?? paths.targeted).match(/ d="([^"]+)"/)?.[1];
      expect(expected).toBeTruthy();
      await vi.waitFor(() => expect(host.querySelector("svg path")?.getAttribute("d")).toBe(expected));
    }
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
