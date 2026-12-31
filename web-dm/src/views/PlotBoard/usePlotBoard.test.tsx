// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { deferred } from "@beholden/shared/tests/renderHook";

const mocks = vi.hoisted(() => ({ api: vi.fn(), fetchBoard: vi.fn(), moveNote: vi.fn(), listen: null as null | ((message: unknown) => void) }));
vi.mock("@/services/api", () => ({ api: mocks.api, jsonInit: (method: string, body: unknown) => ({ method, body }) }));
vi.mock("@/services/collectionApi", () => ({ createCampaignNote: vi.fn(), fetchPlotBoard: mocks.fetchBoard, moveNote: mocks.moveNote, fetchNoteById: vi.fn() }));
vi.mock("@/services/ws", () => ({ useWs: (listen: (message: unknown) => void) => { mocks.listen = listen; } }));

import type { Note } from "@/domain/types/domain";
import { usePlotBoard } from "./usePlotBoard";

const card = (id: string, boardColumnId: string, done = false) =>
  ({ id, scope: "campaign", scopeId: "c1", boardColumnId, title: id, titleIsDerived: false, done, text: "", order: 0 }) as Note;
let board: ReturnType<typeof usePlotBoard>;
let root: Root;
function Harness() { board = usePlotBoard("c1"); return null; }
const settle = (ms = 200) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const shown = () => board.board?.notes.map((note) => `${note.boardColumnId}:${note.id}${note.done ? "*" : ""}`).join(" ");

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  for (const mock of [mocks.api, mocks.fetchBoard, mocks.moveNote]) mock.mockReset().mockResolvedValue(null);
  mocks.fetchBoard.mockResolvedValue({ notes: [card("a", "x"), card("b", "y")], columns: [{ id: "x", name: "X", hidden: false }, { id: "y", name: "Y", hidden: false }] });
  root = createRoot(document.createElement("div"));
  await act(async () => root.render(<Harness />));
  await settle();
});
afterEach(async () => { await act(async () => root.unmount()); vi.useRealTimers(); });

it("moves a card at once and does not reread the board until the move is saved", async () => {
  const saved = deferred<null>();
  mocks.moveNote.mockReturnValue(saved.promise);
  await act(async () => board.move("a", "y", "b"));
  expect(shown()).toBe("y:a y:b");
  expect(mocks.moveNote).toHaveBeenCalledWith("a", "y", "b");

  mocks.listen!({ type: "notes:delta", payload: { campaignId: "c1" } });
  await settle();
  expect(mocks.fetchBoard).toHaveBeenCalledTimes(1);
  saved.resolve(null);
  await settle();
  expect(mocks.fetchBoard).toHaveBeenCalledTimes(2);
});

it("ignores a slow refresh after a newer one has finished", async () => {
  const stale = deferred<unknown>();
  mocks.fetchBoard.mockReturnValueOnce(stale.promise);
  mocks.listen!({ type: "ws:reconnected" });
  await settle();
  mocks.listen!({ type: "ws:reconnected" });
  await settle();
  await act(async () => stale.resolve({ notes: [], columns: [] }));
  expect(shown()).toBe("x:a y:b");
});

it("throws away a reread that began before a change", async () => {
  const stale = deferred<unknown>();
  mocks.fetchBoard.mockReturnValueOnce(stale.promise);
  mocks.listen!({ type: "notes:delta", payload: { campaignId: "c1" } });
  await settle();
  mocks.fetchBoard.mockResolvedValue({ notes: [card("a", "x", true), card("b", "y")], columns: [{ id: "x", name: "X", hidden: false }, { id: "y", name: "Y", hidden: false }] });
  await act(async () => board.setDone("a", true));
  await act(async () => stale.resolve({ notes: [card("a", "x"), card("b", "y")], columns: [{ id: "x", name: "X", hidden: false }, { id: "y", name: "Y", hidden: false }] }));
  expect(shown()).toBe("x:a* y:b");
  await settle();
  expect(shown()).toBe("x:a* y:b");
});

it("says so and puts the card back when a save fails", async () => {
  mocks.moveNote.mockRejectedValue(new Error("offline"));
  await act(async () => board.move("a", "y", null));
  await settle();
  expect(board.error).toBe("offline");
  expect(shown()).toBe("x:a y:b");
});

it("ignores news from other campaigns", async () => {
  mocks.listen!({ type: "notes:delta", payload: { campaignId: "c2" } });
  await settle();
  expect(mocks.fetchBoard).toHaveBeenCalledTimes(1);
});

it("reorders columns at once and saves the whole order", async () => {
  await act(async () => board.moveColumn("y", "x"));
  expect(board.board?.columns.map((column) => column.id)).toEqual(["y", "x"]);
  expect(mocks.api).toHaveBeenCalledWith("/api/campaigns/c1/board/columns/reorder", { method: "POST", body: { ids: ["y", "x"] } });
});

it("adds pasted cards in one request, and keeps quiet at the top when that fails", async () => {
  const entries = [{ id: "one", name: "First" }, { id: "two", name: "Second" }];
  await act(async () => { await board.addCards("x", entries); });
  expect(mocks.api).toHaveBeenLastCalledWith("/api/campaigns/c1/board/cards", { method: "POST", body: { columnId: "x", entries } });
  await act(async () => { await board.addCards("campaign", entries); });
  expect(mocks.api).toHaveBeenLastCalledWith("/api/campaigns/c1/board/cards", { method: "POST", body: { columnId: null, entries } });
  mocks.api.mockRejectedValue(new Error("offline"));
  await act(async () => { await expect(board.addColumns(entries)).rejects.toThrow("offline"); });
  expect(board.error).toBeNull();
});

it("hides and shows a column, and a slow rename does not undo that", async () => {
  const renamed = deferred<null>();
  mocks.api.mockReturnValueOnce(renamed.promise);
  let rename!: Promise<void>;
  await act(async () => { rename = board.renameColumn("x", "Prologue"); });
  await act(async () => board.setColumnHidden("x", true));
  expect(mocks.api).toHaveBeenLastCalledWith("/api/campaigns/c1/board/columns/x", { method: "PUT", body: { hidden: true } });
  await act(async () => { renamed.resolve(null); await rename; });
  expect(board.board?.columns[0]).toEqual({ id: "x", name: "Prologue", hidden: true });
  await act(async () => board.setColumnHidden("x", false));
  expect(mocks.api).toHaveBeenLastCalledWith("/api/campaigns/c1/board/columns/x", { method: "PUT", body: { hidden: false } });
});
