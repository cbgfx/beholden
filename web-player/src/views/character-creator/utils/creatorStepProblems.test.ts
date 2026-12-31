import { describe, expect, it } from "vitest";
import type { BgDetail, RaceDetail } from "./CharacterCreatorTypes";
import { initForm } from "./CharacterCreatorFormUtils";
import { abilityScoreProblems, backgroundProblems, creatorStepProblems, incompleteSteps, speciesProblems } from "./creatorStepProblems";
import { findSkillOverlaps, type SkillPick } from "./skillOverlaps";

const human = {
  id: "human", name: "Human", size: null, speed: 30, traits: [],
  parsedChoices: { hasChosenSize: true, hasFeatChoice: true, skillChoice: { count: 1, from: null } },
} as unknown as RaceDetail;
const none = { fixed: [], choose: 0, from: null };
const soldier = {
  id: "soldier", name: "Soldier", proficiency: "", traits: [],
  proficiencies: { skills: none, tools: none, languages: none, feats: [], featChoice: 0, abilityScores: ["Strength", "Dexterity", "Constitution"], abilityScoreChoose: 0 },
} as BgDetail;
const blank = () => ({ ...initForm(null, new URLSearchParams()), ruleset: "5.5e" as const, raceId: "human", bgId: "soldier" });
const assigned = { str: 0, dex: 1, con: 2, int: 3, wis: 4, cha: 5 };
const ids = (problems: Array<{ id: string }>) => problems.map((problem) => problem.id);

describe("required choices that step buttons could skip", () => {
  it("asks for another species feat when the background gives the same one", () => {
    const problems = (raceFeat: string | null, repeatable = false) => ids(creatorStepProblems({
      form: { ...blank(), chosenRaceFeatId: raceFeat, chosenBgOriginFeatId: "f_alert" }, raceDetail: null, bgDetail: null,
      skillOverlaps: [], original: { raceId: "human", bgId: "soldier" }, featSummaries: [{ id: "f_alert", repeatable }],
    }));
    expect(problems("f_alert")).toEqual(["same-origin-feat"]);
    expect(problems("f_alert", true)).toEqual([]);
    expect(problems("f_lucky")).toEqual([]);
    expect(problems(null)).toEqual([]);
  });

  it("lists every missing species, background and ability score choice", () => {
    const problems = creatorStepProblems({ form: blank(), raceDetail: human, bgDetail: soldier, skillOverlaps: [], original: null });
    expect(problems.map(({ id, step }) => [id, step])).toEqual([
      ["species-size", 3], ["species-skills", 3], ["species-feat", 3], ["background-abilities", 4], ["ability-scores", 5],
    ]);
  });

  it("is satisfied once they are made", () => {
    const form = {
      ...blank(), chosenRaceSize: "Small", chosenRaceSkills: ["Stealth"], chosenRaceFeatId: "alert",
      bgAbilityBonuses: { str: 2, con: 1 }, standardAssign: assigned,
    };
    expect(creatorStepProblems({ form, raceDetail: human, bgDetail: soldier, skillOverlaps: [], original: null })).toEqual([]);
    expect(ids(backgroundProblems({ ...form, bgAbilityMode: "even" }, soldier))).toEqual(["background-abilities"]);
  });

  it("asks for an open pick in the class equipment, but only while creating", () => {
    const classDetail = { equipmentOptions: [{ id: "A", entries: [{ kind: "itemChoice" as const, choiceKey: "class.equipment.A.0", itemIds: ["i_amulet", "i_emblem"], quantity: 1, sourceLabel: "Holy Symbol" }] }] };
    const check = (chosen: Record<string, string[]>, original: { raceId: string; bgId: string } | null = null) =>
      ids(creatorStepProblems({ form: { ...blank(), chosenClassEquipmentOption: "A", chosenFeatureChoices: chosen }, raceDetail: null, bgDetail: null, classDetail, skillOverlaps: [], original }));
    expect(check({})).toContain("class-equipment");
    expect(check({ "class.equipment.A.0": ["i_emblem"] })).not.toContain("class-equipment");
    expect(check({}, { raceId: "human", bgId: "soldier" })).not.toContain("class-equipment");
  });

  it("only requires a full assignment for the standard array", () => {
    expect(abilityScoreProblems({ ...blank(), abilityMethod: "pointbuy" })).toEqual([]);
    expect(abilityScoreProblems({ ...blank(), abilityMethod: "rolled" })).toEqual([]);
    expect(ids(abilityScoreProblems({ ...blank(), standardAssign: { ...assigned, cha: -1 } }))).toEqual(["ability-scores"]);
  });

  it("waits for details to load instead of guessing", () => {
    expect(speciesProblems(blank(), null)).toEqual([]);
    expect(backgroundProblems(blank(), null)).toEqual([]);
  });
});

describe("editing an existing character", () => {
  const check = (original: { raceId: string; bgId: string }) =>
    ids(creatorStepProblems({ form: blank(), raceDetail: human, bgDetail: soldier, skillOverlaps: [], original }));

  it("doesn't ask for unrecorded choices again, which would add ability increases twice", () => {
    expect(check({ raceId: "human", bgId: "soldier" })).toEqual([]);
  });

  it("requires them for a species or background the player changes", () => {
    expect(check({ raceId: "orc", bgId: "soldier" })).toEqual(["species-size", "species-skills", "species-feat"]);
    expect(check({ raceId: "human", bgId: "sage" })).toEqual(["background-abilities"]);
  });
});

describe("overlapping skills", () => {
  const pick = (id: string, selected: string[], options: string[], step = 7): SkillPick => ({ id, source: id, step, selected, options });

  it("asks for a replacement whichever was chosen first", () => {
    const overlaps = findSkillOverlaps([{ name: "Stealth", source: "Criminal" }], [pick("Rogue", ["Stealth", "Insight"], ["Stealth", "Insight", "Deception"])]);
    expect(overlaps).toEqual([{ pickId: "Rogue", skill: "Stealth", grantedBy: "Criminal", step: 7 }]);
    const problems = creatorStepProblems({ form: { ...blank(), standardAssign: assigned }, raceDetail: null, bgDetail: null, skillOverlaps: overlaps, original: null });
    expect(problems).toEqual([expect.objectContaining({ message: "Stealth is already granted by Criminal. Choose a replacement.", step: 7 })]);
  });

  it("asks the later pick to change when both were chosen", () => {
    const overlaps = findSkillOverlaps([], [pick("Human", ["Stealth"], ["Stealth", "Arcana"], 3), pick("Rogue", ["Stealth"], ["Stealth", "Insight"])]);
    expect(overlaps).toEqual([{ pickId: "Rogue", skill: "Stealth", grantedBy: "Human", step: 7 }]);
  });

  it("never asks for a replacement that doesn't exist", () => {
    const granted = [{ name: "Stealth", source: "Criminal" }, { name: "Insight", source: "Criminal" }];
    expect(findSkillOverlaps(granted, [pick("Rogue", ["Stealth"], ["Stealth", "Insight"])])).toEqual([]);
    // Two overlaps but one spare option: only one can be replaced.
    expect(findSkillOverlaps(granted, [pick("Rogue", ["Stealth", "Insight"], ["Stealth", "Insight", "Arcana"])])).toHaveLength(1);
  });

  it("ignores two granted copies, which the player didn't choose", () => {
    expect(findSkillOverlaps([{ name: "Stealth", source: "Criminal" }, { name: "stealth", source: "Elf" }], [])).toEqual([]);
  });
});

describe("step ticks", () => {
  const todo = (step: number) => ({ id: String(step), state: "incomplete" as const, message: "", step });

  it("leaves unfinished steps unticked, including those that depend on an unfinished one", () => {
    expect([...incompleteSteps([todo(3), { ...todo(4), state: "complete" }])]).toEqual([3]);
    expect([...incompleteSteps([todo(2)])].sort((a, b) => a - b)).toEqual([2, 6, 7, 8, 9]);
    expect(incompleteSteps([todo(1)]).size).toBe(12);
  });
});

it("asks for background abilities in either way of spreading them, and only when the background gives any", () => {
  const check = (mode: "split" | "even", bonuses: Record<string, number>, background = soldier) =>
    ids(backgroundProblems({ ...blank(), bgAbilityMode: mode, bgAbilityBonuses: bonuses }, background));
  expect(check("split", { str: 2, con: 1 })).toEqual([]);
  expect(check("split", { str: 1, dex: 1, con: 1 })).toEqual(["background-abilities"]);
  expect(check("even", { str: 1, dex: 1, con: 1 })).toEqual([]);
  // A 5e background has no ability increases at all.
  expect(check("split", {}, { ...soldier, proficiencies: { ...soldier.proficiencies!, abilityScores: [] } })).toEqual([]);
});
