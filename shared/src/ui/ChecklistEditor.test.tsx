// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { joinNoteChecklist, parseChecklistLine, setChecklistLineChecked, splitNoteChecklist } from "./checklistMarkdown";
import { NoteEditorFields } from "./NoteEditorFields";

let host: HTMLDivElement;
let root: Root;
let saved = "";
function Note({ initial }: { initial: string }) {
  const [text, setText] = useState(initial);
  saved = text;
  return <NoteEditorFields title="" text={text} onTitleChange={() => {}} onTextChange={setText} labelColor="#aaa" textColor="#fff" borderColor="#333" inputBg="#111"
    mentions={[{ id: "r", label: "Rylian", href: "/binder/b/mortals/r" }]} />;
}
const open = (initial: string) => act(async () => root.render(<Note initial={initial} />));
const boxes = () => Array.from(host.querySelectorAll<HTMLElement>('[contenteditable="true"]'));
const addBox = () => boxes().at(-1)!;
const button = (name: string) => Array.from(host.querySelectorAll("button")).filter((entry) => entry.title.includes(name) || entry.textContent!.includes(name));

async function type(box: HTMLElement, html: string) {
  await act(async () => {
    box.focus();
    box.innerHTML = html;
    const range = document.createRange();
    range.selectNodeContents(box);
    range.collapse(false);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    box.dispatchEvent(new InputEvent("input", { bubbles: true }));
  });
}
const key = (box: HTMLElement, name: string) =>
  act(async () => { box.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true })); });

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

it("splits a note and joins it again, leaving notes without a checklist untouched", () => {
  const note = "Intro\n\n- [ ] A\n- [x] B";
  const { body, items } = splitNoteChecklist(note);
  expect(body).toBe("Intro");
  expect(items.map((item) => item.line)).toEqual([2, 3]);
  expect(joinNoteChecklist(body, items)).toBe(note);
  expect(splitNoteChecklist("Text\n- bullet\n\n").body).toBe("Text\n- bullet\n\n");
  expect(parseChecklistLine("- [x](https://example.com)")).toBeNull();
  expect(setChecklistLineChecked("- [ ] a [ ] b\r\nmore", 0, true)).toBe("- [x] a [ ] b\r\nmore");
  expect(setChecklistLineChecked("moved\n- [ ] a", 0, true)).toBe("moved\n- [ ] a");
});

it("keeps the checklist out of the text box and adds items with Enter", async () => {
  await open("Intro\n- [x] Old");
  expect(boxes()[0]!.textContent).toBe("Intro");
  await type(addBox(), "First");
  await key(addBox(), "Enter");
  expect(document.activeElement).toBe(addBox());
  expect(addBox().textContent).toBe("");
  expect(addBox().parentElement!.textContent).toMatch(/Add an item|checklist.addPlaceholder/);
  await type(addBox(), "Second");
  await key(addBox(), "Enter");
  expect(saved).toBe("Intro\n\n- [x] Old\n- [ ] First\n- [ ] Second");
});

it("keeps a typed item when the DM goes straight to Save, and adds it only once", async () => {
  await open("");
  await type(addBox(), "Not added yet");
  await act(async () => addBox().blur());
  expect(saved).toBe("- [ ] Not added yet");
});

it("does not multiply a checklist line typed into the text box", async () => {
  await open("- [ ] Real item");
  await type(boxes()[0]!, "<p>- [ ] typed</p>");
  await type(boxes()[0]!, "<p>- [ ] typed more</p>");
  expect(saved).toBe("- typed more\n\n- [ ] Real item");
});

it("mentions a record in an item, using Enter for the suggestion before the item", async () => {
  await open("");
  await type(addBox(), "Meet @Ry");
  await key(addBox(), "Enter");
  expect(saved).toBe("");
  await key(addBox(), "Enter");
  expect(saved).toBe("- [ ] Meet [Rylian](/binder/b/mortals/r)");
  expect(host.querySelector("section [role=checkbox] + span span")!.textContent).toBe("Rylian");
});

it("rewords, removes and deletes items, and Escape cancels a rewording", async () => {
  await open("- [ ] One\n- [x] Two\n- [ ] Three");
  const editFirst = () => act(async () => button("Edit item").concat(button("checklist.editItem"))[0]!.click());
  await editFirst();
  await type(boxes()[1]!, "Changed");
  await key(boxes()[1]!, "Escape");
  expect(saved).toContain("One");
  await editFirst();
  await type(boxes()[1]!, "Uno");
  await key(boxes()[1]!, "Enter");
  expect(saved).toBe("- [ ] Uno\n- [x] Two\n- [ ] Three");
  await act(async () => (host.querySelectorAll('section [role="checkbox"]')[0] as HTMLElement).click());
  await act(async () => button("Remove item").concat(button("checklist.removeItem"))[2]!.click());
  expect(saved).toBe("- [x] Uno\n- [x] Two");
  await act(async () => button("Delete checklist").concat(button("checklist.deleteAll"))[0]!.click());
  expect(saved).toBe("");
});

it("makes one item per pasted line, ticks included", async () => {
  await open("");
  const paste = new Event("paste", { bubbles: true, cancelable: true });
  Object.assign(paste, { clipboardData: { getData: () => "Wanted signs\r\n- [x] Murdered spies\r\n• Anger\r\n" } });
  await act(async () => { addBox().focus(); addBox().dispatchEvent(paste); });
  expect(saved).toBe("- [ ] Wanted signs\n- [x] Murdered spies\n- [ ] Anger");
});

const itemButtons = (kind: "edit" | "remove") => button(`${kind === "edit" ? "Edit" : "Remove"} item`).concat(button(`checklist.${kind}Item`));

it("removes only the emptied item when its own trash button is clicked", async () => {
  await open("- [ ] A\n- [ ] B\n- [ ] C");
  await act(async () => itemButtons("edit")[0]!.click());
  await type(boxes().find((box) => box.textContent === "A")!, "");
  const trash = itemButtons("remove")[0]!;
  // A real click: the press first takes the focus out of the box, unless the button prevents that.
  await act(async () => {
    const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    trash.dispatchEvent(press);
    if (!press.defaultPrevented) (document.activeElement as HTMLElement).blur();
  });
  await act(async () => { if (trash.isConnected) trash.click(); });
  expect(saved).toBe("- [ ] B\n- [ ] C");
});

it("keeps every other row in place when an emptied item goes away", async () => {
  await open("- [ ] A\n- [ ] B\n- [ ] C");
  await act(async () => itemButtons("edit")[0]!.click());
  await type(boxes().find((box) => box.textContent === "A")!, "");
  // Two edit buttons are left while A is open: those of B and C.
  const editC = itemButtons("edit")[1]!;
  await act(async () => { (document.activeElement as HTMLElement).blur(); });
  await act(async () => editC.click());
  expect(boxes().some((box) => box.textContent === "C")).toBe(true);
});
