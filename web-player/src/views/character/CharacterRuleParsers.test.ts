import { describe, expect, it } from "vitest";
import { getClassLanguages } from "@/views/character/CharacterRuleParsers";

describe("getClassLanguages", () => {
  const classDetail = {
    name: "Rogue",
    autolevels: [
      {
        level: 9,
        features: [
          {
            name: "Master of Intrigue",
            subclass: "sc_rogue_mastermind",
            effects: [{ type: "proficiency_grant", category: "language", grants: ["Thieves' Cant"] }],
            // Chosen under the feature itself, so it must not be offered a second time here.
            choices: [{ kind: "proficiency", category: "language", count: 2 }],
          },
          {
            name: "Fancy Footwork",
            subclass: "sc_rogue_swashbuckler",
          },
        ],
      },
    ],
  };

  it("only offers a subclass's language grant when that subclass is actually selected", () => {
    const mastermind = getClassLanguages(classDetail, 9, "sc_rogue_mastermind");
    expect(mastermind).toEqual({ fixed: ["Thieves' Cant"], source: "Master of Intrigue" });
  });

  it("does not offer another subclass's language grant (e.g. Mastermind's while playing Swashbuckler)", () => {
    const swashbuckler = getClassLanguages(classDetail, 9, "sc_rogue_swashbuckler");
    expect(swashbuckler).toBeNull();
  });

  it("does not offer any subclass language grant before a subclass is chosen", () => {
    const none = getClassLanguages(classDetail, 9, null);
    expect(none).toBeNull();
  });
});
