import { expect, it } from "vitest";
import { multiclassSkillOptions } from "./multiclassEligibility";

const all = ["Arcana", "Perception", "Stealth"];

it("lets a class without a skill list, such as the Bard, choose any skill", () => {
  expect(multiclassSkillOptions(undefined, all, [])).toEqual(all);
});

it("leaves out skills the character already has", () => {
  expect(multiclassSkillOptions(["Perception", "Stealth"], all, ["perception"])).toEqual(["Stealth"]);
  expect(multiclassSkillOptions(undefined, all, ["Arcana"])).toEqual(["Perception", "Stealth"]);
});
