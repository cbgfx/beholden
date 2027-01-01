import { describe, expect, it } from "vitest";
import { featCategoryMatches, featsForClass, selectableFeats, withoutTakenFeats } from "./featCatalog";

describe("featsForClass", () => {
  it("offers a Fighting Style of another class only to who already has it", () => {
    const feats = [{ id: "archery" }, { id: "blessed", requiredClass: "paladin" }, { id: "druidic", requiredClass: "ranger" }];
    const ids = (className: string, chosen: string[] = []) => featsForClass(feats, className, chosen).map((feat) => feat.id);
    expect(ids("Fighter")).toEqual(["archery"]);
    expect(ids("Paladin")).toEqual(["archery", "blessed"]);
    expect(ids("Ranger")).toEqual(["archery", "druidic"]);
    expect(ids("Fighter", ["blessed"])).toEqual(["archery", "blessed"]);
  });
});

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

it("leaves out a feat that can't be combined with one the character has, such as a second dragonmark", () => {
  const feats = [{ id: "storm", noneOfFeats: ["making"] }, { id: "making", noneOfFeats: ["storm"] }, { id: "lucky" }];
  const ids = (taken: string[], selectedHere: string[] = []) => withoutTakenFeats(feats, taken, selectedHere).map((feat) => feat.id);
  expect(ids([])).toEqual(["storm", "making", "lucky"]);
  expect(ids(["storm"])).toEqual(["lucky"]);
  // What this picker itself holds stays visible, so it can be switched off.
  expect(ids(["storm"], ["making"])).toEqual(["making", "lucky"]);
});
