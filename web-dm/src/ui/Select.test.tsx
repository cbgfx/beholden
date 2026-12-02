// @vitest-environment jsdom
/** The app's dropdown replaces native ones, so it has to keep what those do for free. */
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Drawer } from "@/components/overlay/Drawer";
import { Select } from "./Select";

vi.mock("@beholden/shared/i18n/useUiTranslation", () => ({ useUiTranslation: () => (text: string) => text }));

let host: HTMLDivElement;
let root: Root;
const onChange = vi.fn();
const onClose = vi.fn();

function Harness() {
  const [value, setValue] = useState("a");
  return <Drawer title="Draft" isOpen onClose={onClose}>
    <label htmlFor="pick">Pick</label>
    <Select id="pick" value={value} onChange={(event) => { onChange(event.target.value); setValue(event.target.value); }}>
      <option value="a">Alpha</option>
      <option value="b" disabled>Beta</option>
      <option value="c">Gamma</option>
    </Select>
  </Drawer>;
}

beforeEach(async () => {
  onChange.mockReset(); onClose.mockReset();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(<Harness />));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); });

const trigger = () => host.querySelector<HTMLButtonElement>('[role="combobox"]')!;
const menu = () => document.querySelector<HTMLElement>('[role="listbox"]');
const highlighted = () => document.getElementById(trigger().getAttribute("aria-activedescendant")!)?.textContent;
async function press(key: string) {
  await act(async () => { trigger().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });
}

it("Escape closes the menu first and the drawer only on the next press", async () => {
  await act(async () => trigger().click());
  expect(menu()).not.toBeNull();
  await press("Escape");
  expect(menu()).toBeNull();
  expect(onClose).not.toHaveBeenCalled();
  await press("Escape");
  expect(onClose).toHaveBeenCalledOnce();
});

it("can be opened and changed with the keyboard, skipping disabled options", async () => {
  await press("ArrowDown");
  expect(highlighted()).toBe("Alpha");
  await press("ArrowDown");
  expect(highlighted()).toBe("Gamma");
  expect(onChange).not.toHaveBeenCalled();
  await press("Enter");
  expect(onChange).toHaveBeenCalledExactlyOnceWith("c");
  expect(menu()).toBeNull();
  expect(trigger().textContent).toContain("Gamma");
});

it("does not report a change when the current option is picked again", async () => {
  await act(async () => trigger().click());
  await act(async () => menu()!.querySelector<HTMLButtonElement>('[role="option"]')!.click());
  expect(menu()).toBeNull();
  expect(onChange).not.toHaveBeenCalled();
});

it("is a single tab stop, and its label focuses the visible control", async () => {
  const hidden = host.querySelector<HTMLSelectElement>("#pick")!;
  expect(hidden.tabIndex).toBe(-1);
  await act(async () => hidden.focus());
  expect(document.activeElement).toBe(trigger());
});

it("keeps a self-focusing, close-on-blur picker open until focus really leaves it", async () => {
  function Picker() {
    const [adding, setAdding] = useState(true);
    return adding ? <Select autoFocus defaultValue="" onBlur={() => setAdding(false)} onChange={(event) => onChange(event.target.value)}>
      <option value="" disabled>Choose</option>
      <option value="x">Fire</option>
    </Select> : <p>closed</p>;
  }
  await act(async () => root.render(<Picker />));
  expect(document.activeElement).toBe(trigger());
  await act(async () => trigger().click());
  const option = [...menu()!.querySelectorAll<HTMLButtonElement>('[role="option"]')].at(-1)!;
  const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
  await act(async () => { option.dispatchEvent(down); });
  expect(down.defaultPrevented).toBe(true);
  await act(async () => option.click());
  expect(onChange).toHaveBeenCalledExactlyOnceWith("x");
  await act(async () => trigger().blur());
  expect(host.textContent).toBe("closed");
});

it("opens upward only when the list doesn't fit below", async () => {
  vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(118);
  const place = (top: number) => vi.spyOn(trigger().parentElement!, "getBoundingClientRect")
    .mockReturnValue({ top, bottom: top + 30, left: 10, width: 200 } as DOMRect);
  place(100);
  await act(async () => trigger().click());
  expect(menu()!.style.top).toBe("136px");
  await act(async () => trigger().click());
  place(window.innerHeight - 40);
  await act(async () => trigger().click());
  // Control's top, minus the 6px gap, minus the 120px menu.
  expect(menu()!.style.top).toBe(`${window.innerHeight - 40 - 6 - 120}px`);
});
