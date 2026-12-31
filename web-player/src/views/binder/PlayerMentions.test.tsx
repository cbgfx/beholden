// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NoteRow } from "@beholden/shared/ui";
import type { Mortal, PlayerBinder } from "./playerBinderTypes";
import { PlayerMentions } from "./PlayerMentions";

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

const mortal = (id: string, name: string, description: string) => ({ id, name, description, mortalType: "npc" }) as Mortal;
const binder = {
  binder: { id: "b", name: "World", color: "#fff", currentDateSort: null }, linkedMortalId: "hero",
  mortals: [mortal("diego", "Diego", "Serves [the Chapel](/binder/b/locations/chapel).")],
  campaigns: [], deities: [],
  places: [{ id: "chapel", type: "location", name: "Chapel", description: "A quiet place." }],
} as unknown as PlayerBinder;

function Where() { return <output>{useLocation().pathname}</output>; }
async function show(data: PlayerBinder | null, text: string) {
  await act(async () => root.render(<MemoryRouter initialEntries={["/characters/hero"]}><Where />
    <PlayerMentions binder={data}><NoteRow title="Note" text={text} expanded onToggle={() => {}} accentColor="#fff" textColor="#fff" mutedColor="#aaa" deleteColor="#f00" /></PlayerMentions>
  </MemoryRouter>));
}
const mention = (name: string) => [...host.querySelectorAll<HTMLButtonElement>("button[data-binder-record-id]")].filter((button) => button.textContent === name);
const click = (button: HTMLElement) => act(async () => button.click());

it("opens a mentioned record over the page, and the next one from there", async () => {
  await show(binder, "Met [Diego](/binder/copied-from/mortals/diego) today.");
  await click(mention("Diego")[0]!);
  expect(host.querySelector("h2")?.textContent).toBe("Diego");
  await click(mention("the Chapel")[0]!);
  expect(host.querySelector("h2")?.textContent).toBe("Chapel");
  expect(host.textContent).toContain("A quiet place.");
  await click([...host.querySelectorAll("button")].find((button) => button.textContent?.startsWith("←"))!);
  expect(host.querySelector("h2")?.textContent).toBe("Diego");
  // The sheet underneath never moved.
  expect(host.querySelector("output")?.textContent).toBe("/characters/hero");
});

it("shows a mention the player may not open as plain text, without a hint that it exists", async () => {
  await show(binder, "Beware [The Traitor](/binder/b/mortals/secret).");
  expect(host.textContent).toContain("Beware The Traitor.");
  expect(host.querySelector("[data-binder-record-id], a, [title='Deleted record']")).toBeNull();
  await show(null, "Met [Diego](/binder/b/mortals/diego).");
  expect(host.querySelector("[data-binder-record-id], a")).toBeNull();
});
