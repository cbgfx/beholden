import { describe, expect, it } from "vitest";
import { featCategoryMatches, selectableFeats } from "./featCatalog";

describe("featCategoryMatches", () => {
  it("accepts both the label the catalog API serves and the compendium's own code", () => {
    expect(featCategoryMatches("Origin", "origin")).toBe(true);
    expect(featCategoryMatches("O", "origin")).toBe(true);
    expect(featCategoryMatches("General", "origin")).toBe(false);
    expect(featCategoryMatches(null, "origin")).toBe(false);
  });
});

describe("selectableFeats", () => {
  const feats = [{ id: "f_alert" }, { id: "f_origin_alert", aliasOf: "f_alert" }];

  it("hides a duplicate record", () => {
    expect(selectableFeats(feats)).toEqual([{ id: "f_alert" }]);
  });

  it("keeps a duplicate an existing character already chose", () => {
    expect(selectableFeats(feats, [null, "f_origin_alert"])).toEqual(feats);
  });
});
