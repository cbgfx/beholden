import { describe, expect, it } from "vitest";
import { getSpellChoiceReplacements } from "./SpellChoiceReplacementUtils";
import type { LevelUpClassDetail } from "./LevelUpTypes";

describe("compendium spell-choice replacements", () => {
  const autolevels: LevelUpClassDetail["autolevels"] = [{
    level: 3, scoreImprovement: false, slots: null, counters: [],
    features: [{
      name: "Storm Lore", text: "", optional: false,
      choices: [{ kind: "spell", id: "fc_storm_spell", count: 1, mode: "known", lists: ["sl_storm"], level: 2 }],
    }],
  }];

  it("reuses the prior choice key for an authored replacement", () => {
    expect(getSpellChoiceReplacements({ replacementFeatures: [{ name: "Storm Versatility", replacesSpellChoices: ["fc_storm_spell"] }], autolevels, nextClassLevel: 4, subclass: "" }))
      .toMatchObject([{ key: "classfeature:fc_storm_spell", title: "Storm Lore (Storm Versatility)", note: "Optional: change this spell, or leave it as-is.", level: 2, listNames: ["sl_storm"] }]);
  });

  it("does not offer the same choice on the level it is first granted", () => {
    expect(getSpellChoiceReplacements({ replacementFeatures: [{ name: "Storm Versatility", replacesSpellChoices: ["fc_storm_spell"] }], autolevels, nextClassLevel: 3, subclass: "" })).toEqual([]);
  });
});
