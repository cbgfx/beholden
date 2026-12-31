import { expect, it } from "vitest";
import type { Note } from "@/domain/types/domain";
import { CAMPAIGN_COLUMN, cardSummary, matchesSearch, moveCard, moveId, groupByColumn } from "./boardModel";

const note = (id: string, boardColumnId: string | null, over: Partial<Note> = {}): Note => ({
  id, scope: "campaign", scopeId: "c1", boardColumnId, title: id, titleIsDerived: false, done: false, text: "", order: 0, ...over,
});
const ids = (notes: Note[]) => notes.map((entry) => `${entry.boardColumnId ?? "-"}:${entry.id}`).join(" ");

it("moves cards within and between columns, and leaves the list alone when nothing changes", () => {
  const notes = [note("a", "x"), note("b", "x"), note("c", null), note("d", "y")];
  expect(ids(moveCard(notes, "b", "x", "a"))).toBe("x:b x:a -:c y:d");
  expect(ids(moveCard(notes, "a", "y", "d"))).toBe("x:b -:c y:a y:d");
  expect(ids(moveCard(notes, "a", CAMPAIGN_COLUMN, null))).toBe("x:b -:c y:d -:a");
  expect(moveCard(notes, "a", "x", "b")).toBe(notes);
  expect(moveCard(notes, "b", "x", null)).toBe(notes);
  expect(moveCard(notes, "a", "x", "a")).toBe(notes);
});

it("reorders columns", () => {
  const order = ["1", "2", "3"];
  expect(moveId(order, "3", "1")).toEqual(["3", "1", "2"]);
  expect(moveId(order, "1", null)).toEqual(["2", "3", "1"]);
  expect(moveId(order, "1", "2")).toBe(order);
});

it("shows plain text and mentions, without the checklist or a repeated title", () => {
  const text = "## The Wanted Signs\nMeet [Darion](/binder/b/npcs/1), **soon**\n- [ ] Ask [Darion](/binder/b/npcs/1)";
  expect(cardSummary(note("n", "x", { title: "The Wanted Signs", titleIsDerived: true, text }))).toEqual({
    items: [{ checked: false, line: 2, text: "Ask [Darion](/binder/b/npcs/1)" }],
    preview: "Meet Darion, soon",
    mentions: [{ label: "Darion", href: "/binder/b/npcs/1" }],
  });
});

it("searches titles and text", () => {
  const card = note("n", "x", { title: "Wanted", text: "The Guild" });
  expect([" guild", "WANT", "", "dragon"].map((search) => matchesSearch(card, search))).toEqual([true, true, true, false]);
});

it("puts every note under its column in order, and one whose column is gone under the campaign", () => {
  const notes = [["a", "x"], ["b", "gone"], ["c", null], ["d", "x"]].map(([id, boardColumnId]) => ({ id, boardColumnId }) as never);
  const groups = groupByColumn(notes, [{ id: "x", name: "X", hidden: false }, { id: "y", name: "Y", hidden: false }]);
  expect([...groups].map(([id, own]) => [id, own.map((note) => note.id).join("")])).toEqual([["campaign", "bc"], ["x", "ad"], ["y", ""]]);
});
