// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MortalWorkspace } from "./MortalWorkspace";
const h = vi.hoisted(() => ({ api: vi.fn(), translate: (s: string) => s }));
vi.mock("@/services/api", () => ({ api: h.api, resolveAssetUrl: (s: string) => s, jsonInit: (method: string, body: unknown) => ({ method, body }) }));
vi.mock("@/services/ws", () => ({ useWs: () => {} }));
vi.mock("@/confirm/ConfirmContext", () => ({ useConfirm: () => vi.fn() }));
vi.mock("@beholden/shared/i18n/useUiTranslation", () => ({ useUiTranslation: () => h.translate, useUiMessages: () => h.translate }));
let root: Root, host: HTMLDivElement;
beforeEach(() => {
  vi.useFakeTimers(); localStorage.clear();
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  h.api.mockReset().mockImplementation(async (url: string) => {
    if (url === "/api/binders/binder/mortals/pc") return {
      id: "pc", binderId: "binder", name: "Aria", mortalType: "player_character", organizations: [], notes: null, dmNotes: null,
      birthDate: null, deathDate: null, player: null, race: null, gender: null, imageUrl: null, personal: null,
    };
    if (url.endsWith("/mortal-options")) return { records: [], players: [], monsters: [] };
    return [];
  });
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });
it("opens a PC detail directly even when the saved Mortal search excludes it", async () => {
  localStorage.setItem("binder:binder:mortals-filters", JSON.stringify({ query: "not Aria" }));
  await act(async () => root.render(<MemoryRouter><MortalWorkspace binderId="binder" binderCurrentDate={null} recordId="pc" accent="#fff" canEdit={false} onRecordsChanged={async () => {}} /></MemoryRouter>));
  await act(async () => vi.advanceTimersByTimeAsync(250));
  expect(h.api).toHaveBeenCalledWith("/api/binders/binder/mortals/pc");
  expect(h.api.mock.calls.some(([url]) => /^\/api\/binders\/binder\/mortals(?:\?|$)/.test(url))).toBe(false);
  expect(host.textContent).toContain("Aria");
  expect(host.textContent).not.toContain("Mortal not found.");
});
