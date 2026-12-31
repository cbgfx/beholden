// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ReferenceRecordModal } from "./ReferenceRecordModal";

const mocks = vi.hoisted(() => ({
  create: vi.fn(), update: vi.fn(), image: vi.fn(), map: vi.fn(), addDomain: vi.fn(),
  removeDomain: vi.fn(), leader: vi.fn(), sync: vi.fn(), records: vi.fn(), characters: vi.fn(),
}));
vi.mock("@/services/binderReferenceApi", async (original) => ({
  ...await original<typeof import("@/services/binderReferenceApi")>(),
  createBinderReference: mocks.create, updateBinderReference: mocks.update,
  uploadBinderReferenceImage: mocks.image, uploadLocationMap: mocks.map,
  addDeityDomain: mocks.addDomain, removeDeityDomain: mocks.removeDomain,
  setBinderOrganizationLeaderCharacter: mocks.leader, fetchBinderLeaderCharacterOptions: mocks.characters,
}));
vi.mock("@/services/binderLoreApi", () => ({ syncBinderMentions: mocks.sync, fetchBinderRecordOptions: mocks.records }));
vi.mock("@beholden/shared/i18n/useUiTranslation", () => ({ useUiTranslation: () => (s: string) => s }));
vi.mock("@/components/overlay/Modal", () => ({ Modal: ({ isOpen, children }: React.PropsWithChildren<{ isOpen: boolean }>) => isOpen ? <div>{children}</div> : null }));
vi.mock("@/components/overlay/Drawer", () => ({ Drawer: ({ isOpen, children }: React.PropsWithChildren<{ isOpen: boolean }>) => isOpen ? <div>{children}</div> : null }));
vi.mock("@/components/iconPicker", () => ({ IconPicker: () => null }));
vi.mock("@/components/SearchableSelect", () => ({ SearchableSelect: ({ id, value, onChange, options }: { id: string; value: string; onChange: (value: string) => void; options: Array<{ id: string; name: string }> }) => <select id={id} value={value} onChange={(e) => onChange(e.target.value)}><option value="" />{options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select> }));

let host: HTMLDivElement; let root: Root;
const savedDomains = new Set<string>();
beforeEach(() => {
  Object.values(mocks).forEach((mock) => mock.mockReset());
  // Like the server: creating again with the same token returns the same record, and replies list
  // the domains that are really saved, including any whose own reply was lost.
  savedDomains.clear();
  const record = async () => ({ id: "entry", domains: [...savedDomains].map((id) => ({ id, name: id })) });
  mocks.create.mockImplementation(record);
  mocks.update.mockImplementation(record);
  mocks.addDomain.mockImplementation(async (_binder, _deity, id) => { savedDomains.add(id); });
  mocks.removeDomain.mockImplementation(async (_binder, _deity, id) => { savedDomains.delete(id); });
  mocks.records.mockImplementation(async (_binder, _query, types) => types.includes("domain")
    ? [{ id: "domain", name: "Knowledge" }] : [{ id: "mortal", name: "Leader" }]);
  mocks.characters.mockResolvedValue([{ id: "hero", name: "Hero" }]);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
async function change(selector: string, value: string) {
  const element = host.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(selector)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value")!.set!.call(element, value);
    element.dispatchEvent(new Event(element.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  });
}
async function file(image: File) {
  const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
  await act(async () => { Object.defineProperty(input, "files", { configurable: true, value: [image] }); input.dispatchEvent(new Event("change", { bubbles: true })); });
}
/** However often the form was submitted, every attempt was for the same record. */
function expectOneRecord() { expect(new Set(mocks.create.mock.calls.map((call) => call[3])).size).toBe(1); }
async function submit() { await act(async () => { host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); }); }
async function render(type: "deities" | "locations" | "organizations" | "continents" | "countries" | "races" | "positions" | "domains") {
  const onCreated = vi.fn().mockResolvedValue(undefined); const onClose = vi.fn();
  await act(async () => root.render(<ReferenceRecordModal isOpen binderId="binder" type={type} singularLabel="Entry" accent="#aabbcc" showDescription showRank={type === "deities"} showDmNotes={type === "deities"} parentLabel={type === "locations" ? "Country" : undefined} parentOptions={[{ id: "country", name: "Country", type: "country" }]} onCreated={onCreated} onClose={onClose} />));
  await change("#binder-reference-name", "Full entry");
  await change("#binder-reference-description", "A complete description");
  return { onCreated, onClose };
}

it("creates a complete deity in one form, including notes, visibility, domains and portrait", async () => {
  const callbacks = await render("deities");
  await change("#binder-reference-rank", "Greater God");
  await change("#binder-reference-dm-notes", "Secret notes");
  await act(async () => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
  const visibility = [...host.querySelectorAll("select")].find((select) => select.querySelector('option[value="public"]'))!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(visibility, "public"); visibility.dispatchEvent(new Event("change", { bubbles: true })); });
  const portrait = new File(["image"], "portrait.png", { type: "image/png" }); await file(portrait);
  await submit();
  expect(mocks.create).toHaveBeenCalledWith("binder", "deities", expect.objectContaining({ name: "Full entry", description: "A complete description", dmNotes: "Secret notes", visibility: "public", rank: "Greater God" }), expect.any(String));
  expect(mocks.addDomain).toHaveBeenCalledWith("binder", "entry", "domain");
  expect(mocks.image).toHaveBeenCalledWith("binder", "deities", "entry", portrait);
  expect(mocks.sync).toHaveBeenCalledWith("binder", "entry", "dm_notes", "Secret notes");
  expect(callbacks.onCreated).toHaveBeenCalledOnce(); expect(callbacks.onClose).toHaveBeenCalledOnce();
});

it("retries a failed upload on the same entry without losing the draft or adding domains twice", async () => {
  const callbacks = await render("deities");
  await act(async () => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
  await file(new File(["image"], "portrait.png", { type: "image/png" }));
  mocks.image.mockRejectedValueOnce(new Error("Upload failed")).mockResolvedValueOnce({});
  await submit();
  expect(host.querySelector('[role="alert"]')!.textContent).toContain("Upload failed");
  expect(callbacks.onClose).not.toHaveBeenCalled();
  expect(host.querySelector<HTMLInputElement>("#binder-reference-name")!.value).toBe("Full entry");
  await submit();
  expectOneRecord(); expect(mocks.addDomain).toHaveBeenCalledOnce();
  expect(mocks.update).toHaveBeenCalledWith("binder", "deities", "entry", expect.objectContaining({ name: "Full entry" }));
  expect(callbacks.onClose).toHaveBeenCalledOnce();
});

it("creates a location with its parent and map in the same submission", async () => {
  await render("locations"); await change("#binder-reference-parent", "country");
  const map = new File(["map"], "map.png", { type: "image/png" }); await file(map); await submit();
  expect(mocks.create).toHaveBeenCalledWith("binder", "locations", expect.objectContaining({ parentId: "country" }), expect.any(String));
  expect(mocks.map).toHaveBeenCalledWith("binder", "entry", map);
});

it("assigns a character as organization leader without requiring an edit after creation", async () => {
  await render("organizations"); await change("#binder-reference-leader", "character:hero"); await submit();
  expect(mocks.leader).toHaveBeenCalledWith("binder", "entry", "hero");
});

it("still allows minimal creation without an image, map, leader or domains", async () => {
  const callbacks = await render("organizations");
  await change("#binder-reference-description", "");
  await submit();
  expect(mocks.create).toHaveBeenCalledWith("binder", "organizations", expect.objectContaining({ name: "Full entry", description: null, visibility: "dm", leaderId: null }), expect.any(String));
  expect(mocks.image).not.toHaveBeenCalled(); expect(mocks.map).not.toHaveBeenCalled();
  expect(mocks.addDomain).not.toHaveBeenCalled(); expect(mocks.leader).not.toHaveBeenCalled();
  expect(callbacks.onClose).toHaveBeenCalledOnce();
});

it("rejects an oversized map before creating any entry", async () => {
  const callbacks = await render("locations");
  const map = new File(["map"], "large.png", { type: "image/png" });
  Object.defineProperty(map, "size", { value: 13 * 1024 * 1024 });
  await file(map); await submit();
  expect(mocks.create).not.toHaveBeenCalled();
  expect(callbacks.onClose).not.toHaveBeenCalled();
  expect(host.querySelector('[role="alert"]')!.textContent).toContain("12 MB");
});


it.each(["continents", "countries", "locations"] as const)("defaults new %s to public", async (type) => {
  await render(type); await submit();
  expect(mocks.create).toHaveBeenCalledWith("binder", type, expect.objectContaining({ visibility: "public" }), expect.any(String));
});

it.each(["races", "positions", "domains"] as const)("asks for no visibility on new %s", async (type) => {
  await render(type);
  expect(host.querySelector('option[value="public"]')).toBeNull();
  await submit();
  expect(mocks.create).toHaveBeenCalledWith("binder", type, expect.objectContaining({ name: "Full entry", visibility: undefined }), expect.any(String));
});

it("removes a domain deselected after a partial save", async () => {
  await render("deities");
  await act(async () => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
  mocks.sync.mockRejectedValueOnce(new Error("Try again"));
  await submit();
  await act(async () => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
  await submit();
  expect(mocks.removeDomain).toHaveBeenCalledWith("binder", "entry", "domain");
  expectOneRecord();
});

it.each(["", "mortal"])("reassigns a character after switching leader to '%s' during retries", async (leader) => {
  await render("organizations");
  mocks.sync.mockRejectedValueOnce(new Error("Try again")).mockRejectedValueOnce(new Error("Try again"));
  await change("#binder-reference-leader", "character:hero"); await submit();
  await change("#binder-reference-leader", leader); await submit();
  expect(mocks.update).toHaveBeenLastCalledWith("binder", "organizations", "entry", expect.objectContaining({ leaderId: leader || null }));
  await change("#binder-reference-leader", "character:hero"); await submit();
  expect(mocks.leader).toHaveBeenCalledTimes(2);
  expectOneRecord();
});

it("refreshes the list when cancelling a record whose upload failed", async () => {
  const callbacks = await render("deities");
  await file(new File(["image"], "portrait.png", { type: "image/png" }));
  mocks.image.mockRejectedValueOnce(new Error("Upload failed")); await submit();
  await act(async () => [...host.querySelectorAll("button")].find((button) => button.textContent?.includes("Cancel"))!.click());
  expect(callbacks.onCreated).toHaveBeenCalledOnce();
  expect(callbacks.onClose).toHaveBeenCalledOnce();
});

it("creates one record when the reply to the first save is lost, and saves later edits to it", async () => {
  await render("deities");
  mocks.create.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  await submit();
  await change("#binder-reference-name", "Renamed");
  await submit();
  expect(mocks.create).toHaveBeenCalledTimes(2);
  expectOneRecord();
  expect(mocks.create.mock.calls[0]![3].length).toBeGreaterThanOrEqual(16);
  expect(mocks.update).toHaveBeenLastCalledWith("binder", "deities", "entry", expect.objectContaining({ name: "Renamed" }));
});

it("removes a domain that was saved although its reply was lost", async () => {
  const callbacks = await render("deities");
  const domain = host.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
  await act(async () => domain.click());
  mocks.addDomain.mockImplementationOnce(async (_binder, _deity, id) => { savedDomains.add(id); throw new TypeError("Failed to fetch"); });
  await submit();
  await act(async () => domain.click());
  await submit();
  expect(mocks.removeDomain).toHaveBeenCalledWith("binder", "entry", "domain");
  expect([...savedDomains]).toEqual([]);
  expect(callbacks.onClose).toHaveBeenCalledOnce();
});

it("refreshes the list on Cancel even when no reply ever arrived", async () => {
  const callbacks = await render("deities");
  mocks.create.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  await submit();
  await act(async () => [...host.querySelectorAll("button")].find((button) => button.textContent?.includes("Cancel"))!.click());
  expect(callbacks.onCreated).toHaveBeenCalledOnce();
  expect(callbacks.onClose).toHaveBeenCalledOnce();
});

it("uses a new token each time the form is opened", async () => {
  await render("organizations"); await submit();
  await act(async () => root.render(null));
  await render("organizations"); await submit();
  const [first, second] = mocks.create.mock.calls.map((call) => call[3]);
  expect(first).not.toBe(second);
});

it("retries a leader whose save succeeded but whose reply was lost", async () => {
  const callbacks = await render("organizations");
  let linked = false;
  mocks.leader.mockImplementationOnce(async () => { linked = true; throw new TypeError("Failed to fetch"); });
  await change("#binder-reference-leader", "character:hero"); await submit();
  expect(linked).toBe(true);
  expect(callbacks.onClose).not.toHaveBeenCalled();
  await submit();
  expect(mocks.leader).toHaveBeenCalledTimes(2);
  expectOneRecord();
  expect(callbacks.onClose).toHaveBeenCalledOnce();
});

it("retries a map whose save succeeded but whose reply was lost", async () => {
  const callbacks = await render("locations");
  const map = new File(["map"], "map.png", { type: "image/png" });
  await file(map);
  let saved: File | null = null;
  mocks.map.mockImplementationOnce(async (_binder, _id, upload) => { saved = upload; throw new TypeError("Failed to fetch"); });
  await submit();
  expect(saved).toBe(map);
  expect(callbacks.onClose).not.toHaveBeenCalled();
  await submit();
  expect(mocks.map).toHaveBeenCalledTimes(2);
  expectOneRecord();
  expect(callbacks.onClose).toHaveBeenCalledOnce();
});

it('B8: focuses the visible location save error, including on a repeated failure', async()=>{
  await render('locations');mocks.create.mockRejectedValue(new Error('Location save refused'));
  await submit();expect(document.activeElement).toBe(host.querySelector('[role="alert"]'));
  await submit();expect(document.activeElement?.textContent).toContain('Location save refused');
});
