// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { deferred } from "@beholden/shared/tests/renderHook";

vi.mock("@beholden/shared/i18n/useUiTranslation", () => ({ useUiTranslation: () => (text: string) => text }));

import { AddBox } from "./AddBox";

let host: HTMLDivElement;
let root: Root;
const save = vi.fn();
const close = vi.fn();
const box = () => host.querySelector("input")!;
const names = () => save.mock.calls.map(([entries]) => entries.map((entry: { name: string }) => entry.name));
const button = (label: string) => [...host.querySelectorAll("button")].find((entry) => entry.textContent === label)!;
const type = (value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(box(), value);
  box().dispatchEvent(new Event("input", { bubbles: true }));
});
const press = (key: string) => act(async () => { box().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });
const paste = (text: string) => act(async () => {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.assign(event, { clipboardData: { getData: () => text } });
  box().dispatchEvent(event);
});

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  save.mockReset().mockResolvedValue(null);
  close.mockReset();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(<AddBox label="Card title" onSave={save} onClose={close} />));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

it("takes the next cards while the first is still being saved, and loses none", async () => {
  const slow = deferred<null>();
  save.mockReturnValueOnce(slow.promise);
  for (const name of ["One", "Two", "Three"]) { await type(name); await press("Enter"); expect(box().value).toBe(""); }
  expect(names()).toEqual([["One"]]);
  await type("Four");
  await act(async () => box().blur());
  expect(close).not.toHaveBeenCalled();
  await act(async () => slow.resolve(null));
  expect(names().flat()).toEqual(["One", "Two", "Three", "Four"]);
  expect(close).toHaveBeenCalledOnce();
});

it("adds every pasted line in order and leaves what was being typed", async () => {
  await type("Half a thou");
  await paste("First\r\n\r\n  Second \nThird");
  expect(names()).toEqual([["First", "Second", "Third"]]);
  expect(box().value).toBe("Half a thou");
});

it("refuses a pasted line that is too long before sending anything", async () => {
  await paste(`First\n${"x".repeat(201)}`);
  expect(save).not.toHaveBeenCalled();
  expect(host.querySelector("[role=alert]")?.textContent).toContain("Nothing was added");
});

it("keeps what could not be saved, and sends it again under the same ids", async () => {
  save.mockRejectedValueOnce(new Error("offline"));
  await type("One");
  await press("Enter");
  expect(host.querySelector("[role=alert]")?.textContent).toBe("offline");
  expect(host.textContent).toContain("One");
  await press("Escape");
  await act(async () => box().blur());
  expect(close).not.toHaveBeenCalled();

  await act(async () => button("Retry").click());
  expect(names()).toEqual([["One"], ["One"]]);
  expect(save.mock.calls[1]![0][0].id).toBe(save.mock.calls[0]![0][0].id);
  expect(host.querySelector("[role=alert]")).toBeNull();
  await press("Escape");
  expect(close).toHaveBeenCalledOnce();
});
