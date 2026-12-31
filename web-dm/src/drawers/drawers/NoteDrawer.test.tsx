// @vitest-environment jsdom
//
// The note editor is filled from the campaign's note list, and that list is refetched whenever
// anything in the campaign changes - including another DM saving a different note. The editor used
// to refill itself every time the list arrived, so whoever was typing lost what they had written.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  api: vi.fn(),
  fetchNoteById: vi.fn(),
  fetchRecords: vi.fn(),
  moveNote: vi.fn(),
  confirm: vi.fn(),
  state: { campaignNotes: [] as unknown[], boardColumns: [] as unknown[], adventureNotes: [] as unknown[], campaigns: [] as unknown[], selectedCampaignId: "camp-1" },
}));

vi.mock("@/services/api", () => ({ api: mocks.api, jsonInit: (method: string, body: unknown) => ({ method, body }) }));
vi.mock("@/services/collectionApi", () => ({
  fetchNoteById: mocks.fetchNoteById,
  createCampaignNote: vi.fn(),
  createAdventureNote: vi.fn(),
  moveNote: mocks.moveNote,
}));
vi.mock("@/services/binderLoreApi", () => ({ fetchBinderRecordOptions: mocks.fetchRecords }));
vi.mock("@/confirm/ConfirmContext", () => ({ useConfirm: () => mocks.confirm }));
vi.mock("@/store", () => ({ useStore: () => ({ state: mocks.state }) }));
vi.mock("@beholden/shared/i18n/useUiTranslation", () => ({
  useUiTranslation: () => (text: string) => text,
}));

import { NoteDrawer } from "./NoteDrawer";

let host: HTMLDivElement;
let root: Root;

const note = (over: Partial<{ id: string; title: string; titleIsDerived: boolean; text: string }> = {}) => ({
  id: "note-1",
  scope: "campaign" as const,
  scopeId: "camp-1",
  title: "The cult",
  titleIsDerived: false, done: false, boardColumnId: null,
  text: "They meet at midnight.",
  order: 1,
  ...over,
});

/** The drawer is a hook returning a body and a footer, so a tiny host component renders it. */
function Harness(props: { onClose?: () => void } = {}) {
  const drawer = NoteDrawer({
    drawer: { type: "editNote", noteId: "note-1" } as never,
    close: props.onClose ?? (() => {}),
    refreshCampaign: async () => {},
    refreshAdventure: async () => {},
  });
  return <div>{drawer.body}{drawer.footer}</div>;
}

const saveButton = () =>
  [...host.querySelectorAll("button")].find((b) => b.textContent === "Save") as HTMLButtonElement;

async function typeTitle(value: string) {
  await act(async () => {
    const input = titleInput();
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const titleInput = () => host.querySelector("input") as HTMLInputElement;
const textBox = () => host.querySelector("[contenteditable], textarea") as HTMLElement | null;

beforeEach(() => {
  sessionStorage.clear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  mocks.api.mockReset().mockResolvedValue(null);
  mocks.fetchNoteById.mockReset().mockResolvedValue(note());
  mocks.state = { campaignNotes: [note()], boardColumns: [], adventureNotes: [], campaigns: [], selectedCampaignId: "camp-1" };
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it("keeps what the DM has typed when the note list is refreshed underneath them", async () => {
  await act(async () => { root.render(<Harness />); });
  expect(titleInput().value).toBe("The cult");

  // The DM renames the note but has not saved yet.
  await typeTitle("The cult of the drowned god");
  expect(titleInput().value).toBe("The cult of the drowned god");

  // Something else in the campaign changes: a new list arrives, same note, old title.
  await act(async () => {
    mocks.state = { campaignNotes: [note(), note({ id: "note-2", title: "Somebody else's note" })], boardColumns: [], adventureNotes: [], campaigns: [], selectedCampaignId: "camp-1" };
    root.render(<Harness />);
  });

  expect(titleInput().value).toBe("The cult of the drowned god");
});

it("fills the boxes once the note list arrives, rather than showing an empty editor", async () => {
  mocks.state = { campaignNotes: [], boardColumns: [], adventureNotes: [], campaigns: [], selectedCampaignId: "camp-1" };
  await act(async () => { root.render(<Harness />); });
  expect(titleInput().value).toBe("");

  await act(async () => {
    mocks.state = { campaignNotes: [note()], boardColumns: [], adventureNotes: [], campaigns: [], selectedCampaignId: "camp-1" };
    root.render(<Harness />);
  });
  expect(titleInput().value).toBe("The cult");
});

it("leaves the title box empty for a note that has none of its own", async () => {
  mocks.state = { campaignNotes: [note({ title: "Ambush at the ford", titleIsDerived: true })], boardColumns: [], adventureNotes: [], campaigns: [], selectedCampaignId: "camp-1" };
  await act(async () => { root.render(<Harness />); });

  // The first line of the text is what the list shows, so it belongs in the placeholder: typing
  // nothing and saving must not turn it into a title the note then keeps for good.
  expect(titleInput().value).toBe("");
  expect(titleInput().placeholder).toBe("Ambush at the ford");
  expect(textBox()?.textContent ?? "").toContain("They meet at midnight.");
});


it("sends only the field that changed, so a save cannot undo somebody else's edit", async () => {
  await act(async () => { root.render(<Harness />); });
  await typeTitle("The cult of the drowned god");
  await act(async () => { saveButton().click(); });

  expect(mocks.api).toHaveBeenCalledTimes(1);
  const [url, init] = mocks.api.mock.calls[0]!;
  expect(url).toBe("/api/notes/note-1");
  expect(init.body).toEqual({ title: "The cult of the drowned god" });
  expect(init.body).not.toHaveProperty("text");
});

it("keeps the drawer open with the text intact when the save is refused", async () => {
  const close = vi.fn();
  mocks.api.mockRejectedValue(new Error("Network request failed"));

  await act(async () => { root.render(<Harness onClose={close} />); });
  await typeTitle("The cult of the drowned god");
  await act(async () => { saveButton().click(); });

  expect(close).not.toHaveBeenCalled();
  expect(titleInput().value).toBe("The cult of the drowned god");
  expect(host.querySelector("[role=alert]")?.textContent).toContain("Network request failed");
});

it("says nothing to the server when nothing was changed", async () => {
  const close = vi.fn();
  await act(async () => { root.render(<Harness onClose={close} />); });
  await act(async () => { saveButton().click(); });

  expect(mocks.api).not.toHaveBeenCalled();
  expect(close).toHaveBeenCalled();
});

it("offers the campaign Binder's records as mentions", async () => {
  mocks.state.campaigns = [{ id: "camp-1", binderId: "b1" }];
  mocks.fetchRecords.mockResolvedValue([{ id: "m1", binderId: "b1", type: "mortal", name: "Rylian Veilborne", route: "/binder/b1/mortals/m1", icon: null }]);
  await act(async () => { root.render(<Harness />); });

  expect(mocks.fetchRecords).toHaveBeenCalledWith("b1");
  expect(host.querySelector('[role="combobox"]')).not.toBeNull();
});

it("keeps notes editable without mentions when the Binder cannot be read", async () => {
  mocks.state.campaigns = [{ id: "camp-1", binderId: "b1" }];
  mocks.fetchRecords.mockRejectedValue(new Error("Forbidden"));
  await act(async () => { root.render(<Harness />); });

  expect(host.querySelector('[role="combobox"]')).toBeNull();
  expect(textBox()?.textContent).toContain("They meet at midnight.");
});

it("moves the note to another column, but only when one was picked", async () => {
  mocks.api.mockResolvedValue({});
  mocks.moveNote.mockResolvedValue({});
  mocks.state = { ...mocks.state, campaignNotes: [note()], boardColumns: [{ id: "col-1", name: "Chapter 1", hidden: false }], adventureNotes: []} as never;
  await act(async () => root.render(<Harness />));
  await act(async () => saveButton().click());
  expect(mocks.moveNote).not.toHaveBeenCalled();
  const select = host.querySelector("select")!;
  await act(async () => {
    select.value = "col-1";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await act(async () => saveButton().click());
  expect(mocks.moveNote).toHaveBeenCalledWith("note-1", "col-1");
});

it("deletes the note only after a yes", async () => {
  mocks.api.mockReset().mockResolvedValue({});
  mocks.state = { ...mocks.state, campaignNotes: [note()], adventureNotes: [] } as never;
  const onClose = vi.fn();
  await act(async () => root.render(<Harness onClose={onClose} />));
  const click = () => act(async () => [...host.querySelectorAll("button")].find((b) => b.textContent === "Delete")!.click());
  mocks.confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  await click();
  expect(mocks.api).not.toHaveBeenCalled();
  await click();
  expect(mocks.api).toHaveBeenCalledWith("/api/notes/note-1", { method: "DELETE" });
  expect(onClose).toHaveBeenCalled();
});

it("shows the other version when somebody changed the text meanwhile, and replaces it only on the next save", async () => {
  // A draft from before a reload, made to the text the note had then.
  sessionStorage.setItem("campaign-note-draft:note-1", JSON.stringify({ title: "The cult", text: "My version", base: "They meet at midnight." }));
  mocks.state = { ...mocks.state, campaignNotes: [note({ text: "Their version" })] };
  mocks.fetchNoteById.mockResolvedValue(note({ text: "Their version" }));
  mocks.api.mockRejectedValueOnce(Object.assign(new Error("Changed on another device"), { code: "note-conflict" }));
  const close = vi.fn();
  await act(async () => root.render(<Harness onClose={close} />));
  await act(async () => saveButton().click());
  expect(mocks.api.mock.calls[0]![1].body).toEqual({ text: "My version", previousText: "They meet at midnight." });
  expect(close).not.toHaveBeenCalled();
  expect(host.querySelector("details")?.textContent).toContain("Their version");
  expect(textBox()?.textContent).toContain("My version");

  await act(async () => [...host.querySelectorAll("button")].find((b) => b.textContent === "Retry save")!.click());
  expect(mocks.api.mock.calls[1]![1].body).toEqual({ text: "My version", previousText: "Their version" });
  expect(close).toHaveBeenCalled();
});
