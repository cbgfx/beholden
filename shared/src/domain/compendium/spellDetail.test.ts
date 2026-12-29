import { expect, it } from "vitest";
import { compactSpellComponents } from "./spellDetail";

it.each([
  [null, false, ""],
  ["V, S", false, "V, S"],
  ["V, S, M (an eye of newt)", false, "V, S, M"],
  ["M (a tiny mirror worth 50 gp)", false, "M"],
  ["M (a tiny mirror worth 50 gp)", true, "M (a tiny mirror worth 50 gp)"],
  ["V, M (an agate (consumed))", true, "V, M (an agate (consumed))"],
])("formats sheet components for %s with costly material %s", (input, costly, expected) => {
  expect(compactSpellComponents(input, costly)).toBe(expected);
});
