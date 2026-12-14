import { describe, expect, it } from "vitest";
import { buildAppliedCharacterFeatures, buildDisplayPlayerFeatures } from "./characterFeatures";

describe("class-aware feature progression", () => {
  it("uses class level for class features while retaining total character level separately", () => {
    const features = buildAppliedCharacterFeatures({
      charData: {
        classes: [
          { id: "class_fighter", classId: "c_fighter", className: "Fighter", level: 2 },
          { id: "class_wizard", classId: "c_wizard", className: "Wizard", level: 3 },
        ],
      },
      characterLevel: 5,
      classLevel: 2,
      classDetail: {
        id: "c_fighter",
        autolevels: [
          { level: 2, features: [{ name: "Action Surge", text: "Take one additional action." }] },
          { level: 3, features: [{ name: "Subclass Feature", text: "A third-level class feature." }] },
          { level: 5, features: [{ name: "Extra Attack", stacking: { group: "extra-attack", rank: 1 }, text: "Attack twice." }] },
        ],
      },
      raceDetail: null,
      backgroundDetail: null,
      bgOriginFeatDetail: null,
      raceFeatDetail: null,
      levelUpFeatDetails: [],
      invocationDetails: [],
    });

    expect(features.map((feature) => feature.name)).toEqual(["Action Surge"]);
  });

  it("derives features from every class with class-scoped identities", () => {
    const features = buildAppliedCharacterFeatures({
      charData: { classes: [] },
      characterLevel: 5,
      classDetail: null,
      classSelections: [
        {
          entry: { id: "fighter-entry", level: 2, subclass: null },
          detail: { id: "c_fighter", autolevels: [{ level: 2, features: [{ name: "Shared Name", text: "Fighter version." }] }] },
        },
        {
          entry: { id: "wizard-entry", level: 3, subclass: null },
          detail: { id: "c_wizard", autolevels: [
            { level: 2, features: [{ name: "Shared Name", text: "Wizard version." }] },
            { level: 4, features: [{ name: "Too High", text: "Not yet." }] },
          ] },
        },
      ],
      raceDetail: null,
      backgroundDetail: null,
      bgOriginFeatDetail: null,
      raceFeatDetail: null,
      levelUpFeatDetails: [],
      invocationDetails: [],
    });

    expect(features.map((feature) => feature.name)).toEqual(["Shared Name", "Shared Name"]);
    expect(features.map((feature) => feature.id)).toEqual([
      "class:fighter-entry:c_fighter:Shared Name",
      "class:wizard-entry:c_wizard:Shared Name",
    ]);
  });

  it("keeps only the first Unarmored Defense acquired across classes", () => {
    const features = buildAppliedCharacterFeatures({
      charData: { classes: [] }, characterLevel: 2, classDetail: null,
      classSelections: [
        { entry: { id: "barbarian", level: 1 }, detail: { id: "c_barbarian", autolevels: [{ level: 1, features: [{ name: "Unarmored Defense", stacking: { group: "unarmored-defense" }, text: "Dexterity and Constitution.", effects: [{ type: "armor_class", abilities: ["dex", "con"] }] }] }] } },
        { entry: { id: "monk", level: 1 }, detail: { id: "c_monk", autolevels: [{ level: 1, features: [{ name: "Unarmored Defense", stacking: { group: "unarmored-defense" }, text: "Dexterity and Wisdom.", effects: [{ type: "armor_class", abilities: ["dex", "wis"] }] }] }] } },
      ],
      raceDetail: null, backgroundDetail: null, bgOriginFeatDetail: null, raceFeatDetail: null, levelUpFeatDetails: [], invocationDetails: [],
    });

    const unarmored = features.filter((feature) => feature.name === "Unarmored Defense");
    expect(unarmored).toHaveLength(1);
    expect(unarmored[0]?.id).toContain("class:barbarian:");
  });

  it("uses the strongest Extra Attack progression without stacking classes", () => {
    const features = buildAppliedCharacterFeatures({
      charData: { classes: [] }, characterLevel: 16, classDetail: null,
      classSelections: [
        { entry: { id: "paladin", level: 5 }, detail: { id: "c_paladin", autolevels: [{ level: 5, features: [{ name: "Extra Attack", stacking: { group: "extra-attack", rank: 1 }, text: "Attack twice." }] }] } },
        { entry: { id: "fighter", level: 11 }, detail: { id: "c_fighter", autolevels: [
          { level: 5, features: [{ name: "Extra Attack", stacking: { group: "extra-attack", rank: 1 }, text: "Attack twice." }] },
          { level: 11, features: [{ name: "Extra Attack (2)", stacking: { group: "extra-attack", rank: 2 }, text: "Attack three times." }] },
        ] } },
      ],
      raceDetail: null, backgroundDetail: null, bgOriginFeatDetail: null, raceFeatDetail: null, levelUpFeatDetails: [], invocationDetails: [],
    });

    expect(features.filter((feature) => /^Extra Attack/.test(feature.name)).map((feature) => feature.name)).toEqual(["Extra Attack (2)"]);
  });

  it("keeps hidden reference-card features out of the player-facing display list but leaves them applied", () => {
    const args = {
      charData: { classes: [] },
      characterLevel: 1,
      classDetail: null,
      classSelections: [
        {
          entry: { id: "rogue-entry", level: 1, subclass: null },
          detail: {
            id: "c_rogue",
            autolevels: [{
              level: 1,
              features: [
                { name: "Starting Rogue", text: "Reference card.", resolution: "manual" as const, hidden: true },
                { name: "Expertise", text: "Choose two skills.", resolution: "automatic" as const, hidden: true },
                { name: "Sneak Attack", text: "Extra damage on hit." },
              ],
            }],
          },
        },
      ],
      raceDetail: null, backgroundDetail: null, bgOriginFeatDetail: null, raceFeatDetail: null, levelUpFeatDetails: [], invocationDetails: [],
    };

    const applied = buildAppliedCharacterFeatures(args);
    expect(applied.map((feature) => feature.name)).toEqual(["Starting Rogue", "Expertise", "Sneak Attack"]);

    const displayed = buildDisplayPlayerFeatures(args);
    expect(displayed.map((feature) => feature.name)).toEqual(["Sneak Attack"]);
  });

  it("resolves a class-level exclusive-choice group (e.g. Cleric's Blessed Strikes) from chosenFeatureChoices, not chosenOptionals", () => {
    // Reproduces a real bug: features gated by a class's `choices` array (selection stored in
    // chosenFeatureChoices, keyed "classchoice:<classId>:<choiceId>") are marked `optional` the
    // same way chosenOptionals-gated features are, but isOptionalFeatureChosen only ever checked
    // chosenOptionals -- so neither option in the group ever made it into the applied list,
    // regardless of which one the player picked.
    const classDetail = {
      id: "c_cleric",
      choices: [{
        id: "cc_blessed_strikes",
        options: [
          { id: "cco_divine_strike", features: ["level_7_feature_2"] },
          { id: "cco_potent_spellcasting", features: ["level_7_feature_3"] },
        ],
      }],
      autolevels: [{
        level: 7,
        features: [
          { id: "level_7_feature_1", name: "Blessed Strikes", text: "Choose one of the following options.", optional: false },
          { id: "level_7_feature_2", name: "Blessed Strikes: Divine Strike", text: "Extra necrotic or radiant damage.", optional: true },
          { id: "level_7_feature_3", name: "Blessed Strikes: Potent Spellcasting", text: "Add your Wisdom modifier to cantrip damage.", optional: true },
        ],
      }],
    };
    const args = {
      charData: {
        classes: [],
        chosenFeatureChoices: { "classchoice:c_cleric:cc_blessed_strikes": ["cco_potent_spellcasting"] },
      },
      characterLevel: 7,
      classDetail,
      raceDetail: null, backgroundDetail: null, bgOriginFeatDetail: null, raceFeatDetail: null, levelUpFeatDetails: [], invocationDetails: [],
    };

    const applied = buildAppliedCharacterFeatures(args);
    expect(applied.map((feature) => feature.name)).toEqual(["Blessed Strikes", "Blessed Strikes: Potent Spellcasting"]);
  });
});

describe("features tied to a choice", () => {
  const animal = (name: string, option: string, level: number) => ({
    name, text: `${option} at level ${level}.`, requiresSelection: { choiceId: `fc_totem_${level}`, option },
    effects: [{ type: "speed", mode: "bonus", amount: level }],
  });
  const totemWarrior = (chosenFeatureChoices: Record<string, string[]>) => buildAppliedCharacterFeatures({
    charData: { classes: [{ id: "entry", classId: "c_barbarian", className: "Barbarian", level: 14 }], chosenFeatureChoices },
    characterLevel: 14,
    classDetail: { id: "c_barbarian", autolevels: [
      { level: 3, features: [animal("Bear", "Bear", 3), animal("Wolf", "Wolf", 3)] },
      { level: 14, features: [animal("Bear", "Bear", 14), animal("Wolf", "Wolf", 14)] },
    ] },
    raceDetail: null, backgroundDetail: null, bgOriginFeatDetail: null, raceFeatDetail: null,
    levelUpFeatDetails: [], invocationDetails: [],
  });

  it("keeps only the chosen option, and keeps a later feature that reuses the same name", () => {
    const features = totemWarrior({ "classfeature:fc_totem_3": ["Bear"], "classfeature:fc_totem_14": ["Bear"] });
    expect(features.map((feature) => feature.text)).toEqual(["Bear at level 3.", "Bear at level 14."]);
    // The first keeps its old id so saved references still work; the later one gets its own.
    expect(features.map((feature) => feature.id)).toEqual(["class:entry:c_barbarian:Bear", "class:entry:c_barbarian:Bear:14"]);
    expect(features.every((feature) => feature.classEffects?.length === 1)).toBe(true);
  });

  it("lists every option without effects until one is picked", () => {
    const features = totemWarrior({});
    expect(features).toHaveLength(4);
    expect(features.every((feature) => feature.classEffects === undefined)).toBe(true);
  });
});
