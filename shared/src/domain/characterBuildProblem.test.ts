import { expect, it } from "vitest";
import { characterBuildProblem } from "./characterBuild";

type Data = Record<string, any>;
const classSource = { kind: "class", ownerId: "one", classLevel: 3 };
const build = (changes: Data = {}): Data => ({ version: 1, classes: [{ id: "one", level: 5 }, { id: "two", level: 2 }], records: [], hpHistory: [], changes: [], ...changes });
const record = (changes: Data = {}): Data => ({ id: "r", kind: "spell", source: classSource, value: "s_light", ...changes });
const change = (changes: Data = {}): Data => ({ id: "c", classEntryId: "one", classLevel: 5, before: [record()], afterIds: ["r"], ...changes });

it("accepts a sound build, up to the limits of its classes", () => {
  expect(characterBuildProblem(build())).toBeNull();
  expect(characterBuildProblem(build({ classes: [{ id: "one", level: 19 }, { id: "two", level: 1 }] }))).toBeNull();
  expect(characterBuildProblem(build({
    records: [record({ source: { ...classSource, classLevel: 5 }, acquiredAt: { classLevel: 5, characterLevel: 7 } }), record({ id: "pick", kind: "selection", value: ["a"], slot: { field: "chosenFeatureChoices", key: "k" } })],
    changes: [change(), change({ id: "d", classEntryId: "two", classLevel: 1, before: [] })],
  }))).toBeNull();
});

// Each case differs from a sound build in one place only, so it can fail for just that reason.
it.each<[string, Data, RegExp]>([
  ["another version", build({ version: 0 }), /rebuilt in the current/],
  ["records that are not a list", build({ records: {} }), /Invalid character build document/],
  ["a class twice", build({ classes: [{ id: "one", level: 1 }, { id: "one", level: 1 }] }), /duplicate build class/],
  ["a class of level 0", build({ classes: [{ id: "one", level: 0 }] }), /duplicate build class/],
  ["a class above 20", build({ classes: [{ id: "one", level: 21 }] }), /duplicate build class/],
  ["more than 20 levels together", build({ classes: [{ id: "one", level: 19 }, { id: "two", level: 2 }] }), /cannot exceed 20/],
  ["the same record twice", build({ records: [record(), record()] }), /duplicate build record/],
  ["an unknown kind of record", build({ records: [record({ kind: "wish" })] }), /duplicate build record/],
  ["a class spell without a class", build({ records: [record({ source: { kind: "species", ownerId: "s" } })] }), /learned class power/],
  ["a pick above the class's level", build({ records: [record({ source: { ...classSource, classLevel: 6 } })] }), /invalid class or granting level/],
  ["a pick of a class the character lacks", build({ records: [record({ source: { ...classSource, ownerId: "three" } })] }), /invalid class or granting level/],
  ["a pick learned before it was available", build({ records: [record({ acquiredAt: { classLevel: 2, characterLevel: 2 } })] }), /acquisition history/],
  ["a pick learned at a lower character than class level", build({ records: [record({ acquiredAt: { classLevel: 4, characterLevel: 3 } })] }), /acquisition history/],
  ["a selection without a place", build({ records: [record({ kind: "selection", value: ["a"] })] }), /Invalid build selection/],
  ["an unknown place", build({ records: [record({ kind: "selection", value: ["a"], slot: { field: "nonsense" } })] }), /Invalid build choice slot/],
  ["a place with a numeric key", build({ records: [record({ kind: "selection", value: ["a"], slot: { field: "chosenFeatureChoices", key: 4 } })] }), /Invalid build choice slot/],
  ["one place filled twice", build({ records: ["a", "b"].map((id) => record({ id, kind: "selection", value: [id], slot: { field: "chosenFeatureChoices", key: "k" } })) }), /supplied more than once/],
  ["a replacement at level 0", build({ changes: [change({ classLevel: 0 })] }), /replacement history/],
  ["a replacement at half a level", build({ changes: [change({ classLevel: 2.5 })] }), /replacement history/],
  ["a replacement above the class's level", build({ changes: [change({ classLevel: 6 })] }), /replacement history/],
  ["a replacement of an unknown class", build({ changes: [change({ classEntryId: "three" })] }), /replacement history/],
  ["a replacement of a damaged record", build({ changes: [change({ before: [record({ value: "" })] })] }), /replacement history/],
])("refuses %s", (_label, value, problem) => {
  expect(characterBuildProblem(value)).toMatch(problem);
});
