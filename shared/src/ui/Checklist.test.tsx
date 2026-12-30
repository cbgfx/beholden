// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { NoteContent, NoteRow } from "./NoteRow";

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const text = "Intro\n- [x] Done\n- [ ]\n:::toggle More\n- [ ] Nested\n:::";
const boxes = () => Array.from(host.querySelectorAll<HTMLButtonElement>('[role="checkbox"]'));
const render = (onToggle?: (line: number, checked: boolean) => Promise<void>) =>
  act(async () => root.render(
    <NoteRow title="Smear Campaign" text={text} expanded accentColor="#fff" textColor="#fff" mutedColor="#aaa" deleteColor="#f00" onToggle={() => {}} onToggleChecklistItem={onToggle} />,
  ));

it("reports the item's line in the whole note, wherever it was written", async () => {
  const onToggle = vi.fn().mockResolvedValue(undefined);
  await render(onToggle);
  expect(boxes()).toHaveLength(2); // the blank item is left out
  await act(async () => boxes()[1]!.click());
  expect(onToggle).toHaveBeenCalledWith(4, true);
  // The whole row works too, and a click on the mark counts once.
  await act(async () => boxes()[0]!.parentElement!.click());
  expect(onToggle).toHaveBeenLastCalledWith(1, false);
  expect(onToggle).toHaveBeenCalledTimes(2);
});

it("hides checked items", async () => {
  await render();
  const button = Array.from(host.querySelectorAll("button")).find((entry) => /hideChecked|Hide checked/.test(entry.textContent ?? ""))!;
  await act(async () => button.click());
  expect(host.textContent).not.toContain("Done");
});

it("is read-only without a handler and says when a tick was not saved", async () => {
  await render();
  expect(boxes().every((box) => box.disabled)).toBe(true);
  await render(() => Promise.reject(new Error("offline")));
  await act(async () => boxes()[0]!.click());
  expect(host.querySelector('[role="alert"]')).not.toBeNull();
});

it("follows a mention without changing the item", async () => {
  const onToggle = vi.fn().mockResolvedValue(undefined);
  await act(async () => root.render(<MemoryRouter><NoteContent text="- [ ] Meet [Rylian](/binder/b/mortals/r)" errorColor="#f00" onToggleChecklistItem={onToggle} /></MemoryRouter>));
  await act(async () => host.querySelector("a")!.click());
  expect(onToggle).not.toHaveBeenCalled();
});
