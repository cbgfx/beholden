// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { HomeView } from "../HomeView";

const mocks = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/services/api", () => ({ api: mocks.api, jsonInit: vi.fn(), apiBlob: vi.fn() }));
vi.mock("@/components/overlay/Modal", () => ({
  Modal: ({ children }: { children: React.ReactNode }) => <div role="dialog">{children}</div>,
}));

const preview = { name: "Tarentha", recordCount: 2, counts: [], associations: {}, warnings: [] };
let host: HTMLDivElement;
let root: Root;

const click = (label: string) => act(async () => {
  const button = [...host.querySelectorAll("button")].find((node) => node.textContent === label && !node.disabled);
  expect(button, label).toBeDefined();
  button!.click();
});
const dialog = () => host.querySelector('[role="dialog"]');
const sentMode = () => (mocks.api.mock.calls.at(-1)![1].body as FormData).get("notesMode");

async function chooseFile(existing: unknown) {
  mocks.api.mockResolvedValueOnce({ ...preview, existing });
  const input = host.querySelectorAll<HTMLInputElement>('input[type="file"]')[1]!;
  Object.defineProperty(input, "files", { configurable: true, value: [new File(["{}"], "tarentha.binder.zip")] });
  await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
}

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.api.mockReset().mockResolvedValue({ name: "Tarentha", updated: 1, kept: 1, recordCount: 2 });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  const none = vi.fn();
  await act(async () => root.render(<HomeView campaigns={[]} binders={[]} onCreateCampaign={none} onOpenCampaign={none}
    onEditCampaign={none} onDeleteCampaign={none} onRefresh={none} onCreateBinder={none} onOpenBinder={none}
    onEditBinder={none} onDeleteBinder={none} />));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it.each([["Update Notes", "update"], ["Replace Notes", "replace"], ["Import as a new Binder", null]])(
  "asks before touching a Binder that is already here: %s", async (label, mode) => {
    await chooseFile({ binderId: "b", name: "Tarentha", changed: 2, editedSince: ["Billy Irondeer"] });
    await click("Import");
    expect(mocks.api).toHaveBeenCalledTimes(1);
    expect(dialog()?.textContent).toContain("Billy Irondeer");
    await click(label);
    expect(mocks.api.mock.calls.at(-1)![0]).toBe("/api/binders/import");
    expect(sentMode()).toBe(mode);
    expect(dialog()).toBeNull();
  });

it("imports a Binder that is not here without asking", async () => {
  await chooseFile(null);
  await click("Import");
  expect(dialog()).toBeNull();
  expect(sentMode()).toBeNull();
  expect(mocks.api).toHaveBeenCalledTimes(2);
});
