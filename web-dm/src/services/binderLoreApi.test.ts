import { expect, it } from "vitest";
import { extractMentionIds } from "./binderLoreApi";

it("skips malformed pasted mentions while preserving valid and deduplicated references", () => {
  expect(extractMentionIds(
    "[Bad](/binder/b/mortals/%broken) [Good](/binder/b/mortals/valid%20id)",
    null,
    "[Bad UTF8](/binder/b/places/%FF) [Again](/binder/b/mortals/valid%20id) [Other](/binder/b/places/other)",
  )).toEqual(["valid id", "other"]);
  expect(extractMentionIds("[Other](/binder/b/places/other)")).toEqual(["other"]);
});
