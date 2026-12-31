import { expect, it } from "vitest";
import type { BinderRecordOption } from "@/services/binderLoreApi";
import { binderMentionOptions } from "./binderMentionOptions";

const record = (type: string): BinderRecordOption =>
  ({ id: type, binderId: "b", type, name: `A ${type}`, route: `/binder/b/${type}/${type}`, icon: null });

it("never offers races, positions or domains, nor the record itself", () => {
  const records = ["mortal", "race", "position", "domain", "deity", "organization", "location"].map(record);
  expect(binderMentionOptions(records, "deity").map((option) => option.id)).toEqual(["mortal", "organization", "location"]);
  expect(binderMentionOptions([record("mortal")])).toEqual([
    { id: "mortal", label: "A mortal", href: "/binder/b/mortal/mortal", type: "mortal" },
  ]);
});
