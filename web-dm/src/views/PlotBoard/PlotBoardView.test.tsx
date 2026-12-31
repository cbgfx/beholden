// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ confirm: vi.fn(), board: {} as Record<string, unknown> }));
vi.mock("@beholden/shared/i18n/useUiTranslation", () => ({ useUiTranslation: () => (text: string, values?: Record<string, unknown>) => text.replace(/{{(\w+)}}/g, (_all, key: string) => String(values?.[key])) }));
vi.mock("@/confirm/ConfirmContext", () => ({ useConfirm: () => mocks.confirm }));
vi.mock("@/store", () => ({ useStore: () => ({ state: { selectedCampaignId: "c1", campaigns: [], drawer: null }, dispatch: vi.fn() }) }));
vi.mock("./usePlotBoard", () => ({ usePlotBoard: () => mocks.board }));

import { PlotBoardView } from "./PlotBoardView";

const card = (id: string, boardColumnId: string | null, done = false) => ({ id, scope: "campaign", scopeId: "c1", boardColumnId, title: id, titleIsDerived: false, done, text: "", order: 0 });
let host: HTMLDivElement;
let root: Root;
const button = (find: (entry: HTMLButtonElement) => boolean) => [...document.querySelectorAll("button")].find(find)!;

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  mocks.confirm.mockReset();
  mocks.board = {
    board: { columns: [{ id: "x", name: "Chapter 1", hidden: false }], notes: [card("Open card", "x"), card("Done card", "x", true), card("General card", null)] },
    error: null, deleteColumn: vi.fn(),
  };
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(<MemoryRouter initialEntries={["/campaign/c1/board"]}><Routes><Route path="/campaign/:campaignId/board" element={<PlotBoardView />} /></Routes></MemoryRouter>));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

it("deletes a column and its notes only after a yes", async () => {
  const remove = () => act(async () => button((entry) => entry.title === "Delete Chapter 1").click());
  mocks.confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  await remove();
  expect(mocks.confirm.mock.calls[0]![0].message).toContain("every note in it (2)");
  expect(mocks.board.deleteColumn).not.toHaveBeenCalled();
  await remove();
  expect(mocks.board.deleteColumn).toHaveBeenCalledWith("x");
});

it("takes finished cards off the board with Hide done, and remembers that", async () => {
  expect(document.body.textContent).toContain("Done card");
  await act(async () => button((entry) => entry.textContent === "Hide done").click());
  expect(document.body.textContent).not.toContain("Done card");
  expect(document.body.textContent).toContain("Open card");
  expect(document.body.textContent).toContain("1 hidden");
  expect(JSON.parse(localStorage.getItem("beholden:plot-board:c1")!).hideDone).toBe(true);
});
