// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import type { Note } from "@/domain/types/domain";
import { CampaignNotesPanel, orderWithHidden } from "./CampaignNotesPanel";

it("groups notes by column, and leaves out those done or in a hidden one", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const note = (title: string, over: Partial<Note> = {}) => ({
    id: title, title, scope: "campaign", scopeId: "c1", titleIsDerived: false, text: "", order: 0, done: false, boardColumnId: null, ...over,
  }) as Note;
  const host = document.createElement("div");
  const root = createRoot(host);
  const columns = [{ id: "one", name: "Chapter 1", hidden: false }, { id: "two", name: "Chapter 2", hidden: true }, { id: "three", name: "Empty", hidden: false }];
  const nothing = () => {};
  const show = (notes: Note[]) => act(async () => root.render(
    <MemoryRouter>
      <CampaignNotesPanel campaignId="c1" notes={notes} columns={columns} expandedNoteIds={[]} onToggle={nothing} onAdd={nothing} onEdit={nothing}
        onDelete={nothing} onReorder={nothing} onToggleChecklistItem={async () => {}} />
    </MemoryRouter>,
  ));
  await show([note("Open"), note("Finished", { done: true }), note("Tucked away", { boardColumnId: "two" }), note("Wanted signs", { boardColumnId: "one" })]);
  expect(host.textContent).toContain("(2)");
  expect(host.textContent).toContain("Open");
  expect(host.textContent).not.toMatch(/Finished|Tucked away|Chapter 2|Empty/);
  expect(host.querySelector("[role=checkbox]")).toBeNull();
  expect(host.textContent!.indexOf("Open")).toBeLessThan(host.textContent!.indexOf("Chapter 1"));
  const heading = [...host.querySelectorAll("button")].find((button) => button.textContent!.includes("Chapter 1"))!;
  expect(host.textContent).toContain("Wanted signs");
  await act(async () => heading.click());
  expect(host.textContent).not.toContain("Wanted signs");
  await show([note("Finished", { done: true })]);
  expect(host.textContent).toContain("All notes are done or hidden on the board.");
  await act(async () => root.unmount());
});

it("keeps notes that are off the page in place when the others are reordered", () => {
  expect(orderWithHidden(["a", "x", "b", "c", "y"], ["c", "a", "b"])).toEqual(["c", "x", "a", "b", "y"]);
});
