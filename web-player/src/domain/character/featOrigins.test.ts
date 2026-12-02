import { expect, it } from "vitest";
import { addSheetFeat, canRemoveSheetFeat, featOrigins, normalizeExtraFeatOrigins, removeSheetFeat } from "@beholden/shared/domain/featOrigins";
import { reconcileProgressionOccurrences } from "@beholden/shared/domain/progressionOwnership";
import { buildClassLevelReduction } from "@beholden/shared/domain/progressionReduction";

it("records an explicit sheet source and acquisition level and preserves it through JSON transfer", () => {
  const data = addSheetFeat({ classes: [{ id: "fighter", level: 5 }] }, "alert", ["str"], 5);
  const restored = normalizeExtraFeatOrigins(JSON.parse(JSON.stringify(data)));
  expect(featOrigins(restored, "alert")).toEqual([expect.objectContaining({ source: "sheet", classEntryId: null, characterLevel: 5 })]);
  expect(restored.extraFeatAbilityChoices.alert).toEqual(["str"]);
  expect(addSheetFeat(restored, "alert", [], 5)).toBe(restored);
  expect(canRemoveSheetFeat(restored, "alert")).toBe(true);
  const removed = removeSheetFeat(restored, "alert");
  expect(removed.extraFeatIds).toEqual([]); expect(removed.progressionSelectionOccurrences).toEqual([]);
  expect(removed.extraFeatAbilityChoices).toEqual({});
});

it("distinguishes every build source and refuses to remove class or invocation grants as sheet feats", () => {
  const classGrants = reconcileProgressionOccurrences({ existing: [], kind: "extra-feat", values: ["defense"], sourceKey: "class:fighter:class-feature-feats", classEntryId: "fighter", classLevel: 1, characterLevel: 6 });
  const records = reconcileProgressionOccurrences({ existing: classGrants, kind: "extra-feat", values: ["skilled"], sourceKey: "class:warlock:invocation-feats", classEntryId: "warlock", classLevel: 2, characterLevel: 7 });
  const data = { chosenRaceFeatId: "lucky", chosenBgOriginFeatId: "magic", chosenClassFeatIds: { style: "archery" }, chosenClassFeatSources: { style: { classEntryId: "fighter", classLevel: 1 } },
    chosenLevelUpFeats: [{ featId: "tough", classEntryId: "fighter", classLevel: 4, characterLevel: 4 }], extraFeatIds: ["defense", "skilled"], progressionSelectionOccurrences: records };
  for (const [id, source] of [["lucky", "species"], ["magic", "background"], ["archery", "class-feature"], ["tough", "level-up"], ["defense", "class-feature"], ["skilled", "invocation"]]) {
    expect(featOrigins(data, id!)[0]?.source).toBe(source);
    expect(canRemoveSheetFeat(data, id!)).toBe(false);
    expect(removeSheetFeat(data, id!)).toBe(data);
  }
  const normalized = normalizeExtraFeatOrigins(data);
  expect(normalized.progressionSelectionOccurrences.map((entry) => entry.featSource)).toEqual(["class-feature", "invocation"]);
});

it("marks missing historical provenance as unknown without claiming it was added on the sheet", () => {
  const data = normalizeExtraFeatOrigins({ extraFeatIds: ["old-style"] });
  expect(featOrigins(data, "old-style")[0]).toMatchObject({ source: "legacy", classEntryId: null, characterLevel: null });
  expect(normalizeExtraFeatOrigins(data)).toBe(data);
});

it("removes only the sheet addition when the same feat also has a separate build source", () => {
  const data = addSheetFeat({ chosenRaceFeatId: "alert" }, "alert", [], 1);
  expect(featOrigins(data, "alert").map((origin) => origin.source)).toEqual(["species", "sheet"]);
  const removed = removeSheetFeat(data, "alert");
  expect(removed.chosenRaceFeatId).toBe("alert");
  expect(removed.extraFeatIds).toEqual([]);
  expect(featOrigins(removed, "alert").map((origin) => origin.source)).toEqual(["species"]);
});

it("removes a creator class feat with its owning class, while retaining explicit sheet additions", () => {
  const classes = [{ id: "barbarian", level: 1 }, { id: "fighter", level: 1 }];
  const data = addSheetFeat({ classes, chosenClassFeatIds: { style: "defense" }, chosenClassFeatSources: { style: { classEntryId: "fighter", classLevel: 1 } },
    chosenFeatOptions: { "classfeat:style:choice": ["x"] }, hpProgressionHistory: [
      { characterLevelBefore: 0, characterLevelAfter: 1, classEntryId: "barbarian", classLevelAfter: 1, baseHpMaxBefore: 0, baseHpMaxAfter: 12, levelHpGain: 12, hpMethod: "average", hitDieResult: null, constitutionBefore: 10, constitutionAfter: 10, constitutionHpAdjustment: 0 },
      { characterLevelBefore: 1, characterLevelAfter: 2, classEntryId: "fighter", classLevelAfter: 1, baseHpMaxBefore: 12, baseHpMaxAfter: 18, levelHpGain: 6, hpMethod: "average", hitDieResult: null, constitutionBefore: 10, constitutionAfter: 10, constitutionHpAdjustment: 0 },
    ] }, "alert", [], 2);
  const reduced = buildClassLevelReduction({ classes, characterData: data, classEntryId: "fighter", level: 2, hpMax: 18, hpCurrent: 13 });
  if ("error" in reduced) throw Error(reduced.error);
  expect(reduced.characterData.chosenClassFeatIds).toEqual({});
  expect(reduced.characterData.chosenClassFeatSources).toEqual({});
  expect(reduced.characterData.chosenFeatOptions).toEqual({});
  expect(reduced.characterData.extraFeatIds).toEqual(["alert"]);
  expect(featOrigins(reduced.characterData, "alert")[0]?.source).toBe("sheet");
});
