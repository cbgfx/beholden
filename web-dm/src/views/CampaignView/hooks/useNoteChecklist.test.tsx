// @vitest-environment jsdom
import { expect, it, vi, beforeEach } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { deferred } from "@beholden/shared/tests/renderHook";

const mocks = vi.hoisted(() => ({ api: vi.fn(), fetchNoteById: vi.fn() }));
vi.mock("@/services/api", () => ({ api: mocks.api, jsonInit: (method: string, body: unknown) => ({ method, body }) }));
vi.mock("@/services/collectionApi", () => ({ fetchNoteById: mocks.fetchNoteById }));

import type { Note } from "@/domain/types/domain";
import { useNoteChecklist } from "./useNoteChecklist";

const note = { id: "n1", scope: "adventure", scopeId: "a1", title: "Smear Campaign", titleIsDerived: false, done: false, boardColumnId: null, text: "- [ ] A\n- [ ] B", order: 0 } as Note;
const dispatch = vi.fn();
let tick: ReturnType<typeof useNoteChecklist>;
function Harness() { tick = useNoteChecklist([note], dispatch); return null; }

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.api.mockReset();
  mocks.fetchNoteById.mockReset();
  dispatch.mockReset();
  await act(async () => createRoot(document.createElement("div")).render(<Harness />));
});

it("builds quick ticks on each other and saves them in order", async () => {
  const first = deferred<null>();
  mocks.api.mockReturnValueOnce(first.promise).mockResolvedValue(null);
  const a = tick("n1", 0, true);
  const b = tick("n1", 1, true); // the store still holds the old text here
  expect(mocks.api).toHaveBeenCalledTimes(1);
  expect(dispatch).toHaveBeenLastCalledWith({ type: "upsertAdventureNote", note: { ...note, text: "- [x] A\n- [x] B" } });
  first.resolve(null);
  await Promise.all([a, b]);
  expect(mocks.api.mock.calls.map(([, init]) => init.body.text)).toEqual(["- [x] A\n- [ ] B", "- [x] A\n- [x] B"]);
  // Each says what it was made to, which for the second is what the first one saved.
  expect(mocks.api.mock.calls.map(([, init]) => init.body.previousText)).toEqual(["- [ ] A\n- [ ] B", "- [x] A\n- [ ] B"]);
});

it("puts back what the server has when the save fails", async () => {
  mocks.api.mockRejectedValue(new Error("offline"));
  mocks.fetchNoteById.mockResolvedValue(note);
  await expect(tick("n1", 0, true)).rejects.toThrow("offline");
  expect(dispatch).toHaveBeenLastCalledWith({ type: "upsertAdventureNote", note });
});
