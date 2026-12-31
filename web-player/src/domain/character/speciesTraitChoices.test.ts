import { describe, expect, it } from "vitest";
import {
  collectSpeciesTraitChoiceBundles,
  resolveSpeciesTraitEffects,
  speciesTraitDisplayName,
  speciesTraitChoiceKey,
} from "./speciesTraitChoices";

const ancestry = {
  id: "r_dragonborn",
  traits: [{
    name: "Draconic Ancestry",
    effects: [{
      type: "choice_bundle",
      options: [
        { optionId: "black", label: "Black", effects: [{ type: "defense", mode: "damage_resistance", targets: ["Acid"] }] },
        { optionId: "red", label: "Red", effects: [{ type: "defense", mode: "damage_resistance", targets: ["Fire"] }] },
      ],
    }],
  }],
};

describe("species trait choice bundles", () => {
  it("names the chosen option on the card, and only a real one", () => {
    const key = speciesTraitChoiceKey("r_dragonborn", "Draconic Ancestry"), [trait] = ancestry.traits;
    expect(speciesTraitDisplayName("r_dragonborn", trait, { [key]: ["red"] })).toBe("Draconic Ancestry: Red");
    expect(speciesTraitDisplayName("r_dragonborn", trait, {})).toBe("Draconic Ancestry");
    expect(speciesTraitDisplayName("r_dragonborn", trait, { [key]: ["gone"] })).toBe("Draconic Ancestry");
    expect(speciesTraitDisplayName("r_dragonborn", { name: "Breath Weapon" }, { [key]: ["red"] })).toBe("Breath Weapon");
  });

  it("exposes a stable creator choice and only activates the selected option", () => {
    const key = speciesTraitChoiceKey("r_dragonborn", "Draconic Ancestry");
    expect(collectSpeciesTraitChoiceBundles(ancestry)).toEqual([{
      key,
      traitName: "Draconic Ancestry",
      options: [{ id: "black", label: "Black" }, { id: "red", label: "Red" }],
    }]);

    expect(resolveSpeciesTraitEffects("r_dragonborn", "Draconic Ancestry", ancestry.traits[0].effects, {})).toEqual([]);
    expect(resolveSpeciesTraitEffects(
      "r_dragonborn",
      "Draconic Ancestry",
      ancestry.traits[0].effects,
      { [key]: ["red"] },
    )).toEqual([{ type: "defense", mode: "damage_resistance", targets: ["Fire"] }]);
  });
});

describe("species traits gained at a later level", () => {
  it("passes the trait's required level on to the chosen option", () => {
    const key = speciesTraitChoiceKey("r_goliath", "Giant Ancestry");
    const bundle = [{ type: "choice_bundle", requiredLevel: 5, options: [
      { optionId: "cloud", label: "Cloud", effects: [{ type: "senses", mode: "grant", requiredLevel: 1 }] },
    ] }];
    expect(resolveSpeciesTraitEffects("r_goliath", "Giant Ancestry", bundle, { [key]: ["cloud"] }))
      .toEqual([{ type: "senses", mode: "grant", requiredLevel: 5 }]);
  });
});
