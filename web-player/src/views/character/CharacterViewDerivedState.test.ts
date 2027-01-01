import { describe, expect, it } from "vitest";
import { buildCharacterViewDerivedState, buildHitDicePools, mergeAllClassProficiencies, mergeFixedClassProficiencies } from "@/views/character/CharacterViewDerivedState";
import type { CharacterViewDerivedStateArgs } from "@/views/character/CharacterViewDerivedTypes";

function buildArgs(): CharacterViewDerivedStateArgs {
  return {
    char: {
      id: "character",
      ruleset: "5.5e",
      name: "Calculation Test",
      playerName: "Player",
      className: "Fighter",
      species: "Human",
      level: 5,
      hpMax: 40,
      hpCurrent: 40,
      ac: 10,
      speed: 30,
      strScore: 12,
      dexScore: 14,
      conScore: 15,
      intScore: 10,
      wisScore: 12,
      chaScore: 8,
      color: null,
      imageUrl: null,
      campaigns: [],
      overrides: { tempHp: 4, acBonus: 1, hpMaxBonus: 3 },
      characterData: {
        extraFeatAbilityChoices: {},
        inventory: [
          {
            id: "gauntlets",
            name: "Gauntlets of Ogre Power",
            quantity: 1,
            equipped: true,
            equipState: "worn",
            attunement: true,
            attuned: true,
            description: "Your Strength score is 19 while you wear these gauntlets.",
            effects: [{ type: "ability_score", mode: "set_minimum", ability: "str", choiceCount: 1, amount: 19 }],
          },
          {
            id: "armor",
            name: "Studded Leather",
            quantity: 1,
            equipped: true,
            equipState: "worn",
            type: "Light Armor",
            ac: 12,
          },
          {
            id: "shield",
            name: "Shield",
            quantity: 1,
            equipped: true,
            equipState: "offhand",
            type: "Shield",
          },
        ],
      },
    },
    classDetail: null,
    raceDetail: null,
    backgroundDetail: null,
    bgOriginFeatDetail: null,
    raceFeatDetail: null,
    classFeatDetails: [],
    levelUpFeatDetails: [],
    invocationDetails: [],
    extraFeatDetails: [
      {
        id: "durable",
        name: "Durable",
        text: "Display-only prose claims Strength increases by 10.",
        parsed: { grants: { abilityIncreases: { constitution: 1 } } },
      },
      {
        id: "tough",
        name: "Tough",
        text: "Display-only prose claims 1 extra Hit Point.",
        parsed: { grants: { effects: [{ type: "hit_points", mode: "max_bonus", amount: { kind: "character_level", multiplier: 2 } }] } },
      },
    ],
    subclass: null,
    polymorphCondition: null,
    polymorphMonsterState: { monster: null, busy: false, error: null },
  };
}

describe("buildCharacterViewDerivedState", () => {
  it("reads half proficiency on untrained checks from the feature effect", () => {
    const args = buildArgs();
    const feature = { name: "Broad Education", text: "Add half proficiency to untrained checks.", optional: false, effects: [
      { type: "modifier", target: "ability_check", mode: "bonus", amount: { kind: "proficiency_bonus", multiplier: 0.5 } },
    ] };
    args.classDetail = {
      id: "c_scholar", name: "Scholar", hd: 8,
      autolevels: [{ level: 1, slots: null, counters: [], features: [feature] }],
    };
    expect(buildCharacterViewDerivedState(args).hasJackOfAllTrades).toBe(true);
    feature.effects = [];
    feature.name = "Jack of All Trades";
    expect(buildCharacterViewDerivedState(args).hasJackOfAllTrades).toBe(false);
  });

  it("adds an item's flat bonuses to saves, checks, proficiency, initiative and spell attacks", () => {
    const before = buildCharacterViewDerivedState(buildArgs());
    const args = buildArgs();
    const ring = {
      id: "ring", name: "Ring", quantity: 1, equipped: true, equipState: "worn" as const, attunement: true, attuned: true,
      modifiers: [
        { target: "saving_throws", amount: 1 }, { target: "ability_checks", amount: 2 }, { target: "proficiency_bonus", amount: 1 },
        { target: "initiative", amount: 3 }, { target: "spell_attack", amount: 1 },
      ],
    };
    args.char.characterData!.inventory!.push(ring as never);
    const worn = buildCharacterViewDerivedState(args);
    expect(worn.pb).toBe(before.pb + 1);
    expect(worn.saveBonuses.wis).toBe((before.saveBonuses.wis ?? 0) + 1);
    expect(worn.skillBonuses.Stealth).toBe((before.skillBonuses.Stealth ?? 0) + 2);
    expect(worn.passivePerc).toBeGreaterThanOrEqual(before.passivePerc + 2);
    expect(worn.initiativeBonus).toBe(before.initiativeBonus + 5);
    expect(worn.spellAttackBonus).toBe(before.spellAttackBonus + 1);
    ring.attuned = false;
    const unattuned = buildCharacterViewDerivedState(args);
    expect([unattuned.pb, unattuned.spellAttackBonus, unattuned.initiativeBonus]).toEqual([before.pb, before.spellAttackBonus, before.initiativeBonus]);
  });

  it("uses full proficiencies for the first class and reduced grants for later classes", () => {
    const proficiencies = mergeAllClassProficiencies(undefined, [
      {
        entry: { id: "fighter-entry", classId: "c_fighter", className: "Fighter", level: 2 },
        detail: { id: "c_fighter", name: "Fighter", hd: 10, proficiencies: { savingThrows: ["str", "con"], armor: ["All Armor"], weapons: ["Martial Weapons"] }, autolevels: [] },
      },
      {
        entry: { id: "wizard-entry", classId: "c_wizard", className: "Wizard", level: 3 },
        detail: { id: "c_wizard", name: "Wizard", hd: 6, proficiencies: { savingThrows: ["int", "wis"] }, multiclass: { weapons: ["Daggers"], tools: { fixed: ["Herbalism Kit"] } }, autolevels: [] },
      },
    ]);

    expect(proficiencies?.saves.map((entry) => entry.name)).toEqual(["str", "con"]);
    expect(proficiencies?.weapons.map((entry) => entry.name)).toEqual(["Martial Weapons", "Daggers"]);
    expect(proficiencies?.tools.map((entry) => entry.name)).toEqual(["Herbalism Kit"]);
  });

  it("groups multiclass hit dice by die size", () => {
    expect(buildHitDicePools([
      { entry: { id: "fighter", classId: "fighter", level: 3 }, detail: { id: "fighter", name: "Fighter", hd: 10, autolevels: [] } },
      { entry: { id: "wizard", classId: "wizard", level: 2 }, detail: { id: "wizard", name: "Wizard", hd: 6, autolevels: [] } },
      { entry: { id: "warlock", classId: "warlock", level: 1 }, detail: { id: "warlock", name: "Warlock", hd: 8, autolevels: [] } },
    ])).toEqual([
      { dieSize: 10, max: 3, current: 3 },
      { dieSize: 6, max: 2, current: 2 },
      { dieSize: 8, max: 1, current: 1 },
    ]);
  });

  it("restores persisted multiclass hit-die pools without merging their die sizes", () => {
    expect(buildHitDicePools([
      { entry: { id: "fighter", classId: "fighter", level: 3 }, detail: { id: "fighter", name: "Fighter", hd: 10, autolevels: [] } },
      { entry: { id: "wizard", classId: "wizard", level: 2 }, detail: { id: "wizard", name: "Wizard", hd: 6, autolevels: [] } },
    // Stored as spent: one d10 and one d6 used.
    ], { "10": 1, "6": 1 })).toEqual([
      { dieSize: 10, max: 3, current: 2 },
      { dieSize: 6, max: 2, current: 1 },
    ]);
  });

  it("reconciles fixed class armor proficiencies missing from a legacy character", () => {
    const proficiencies = mergeFixedClassProficiencies(undefined, {
      id: "c_barbarian",
      name: "Barbarian",
      hd: 12,
      proficiencies: {
        savingThrows: ["str", "con"],
        armor: ["Light Armor", "Medium Armor", "Shields"],
        weapons: ["Simple Weapons", "Martial Weapons"],
      },
      autolevels: [],
    });

    expect(proficiencies?.armor.map((entry) => entry.name)).toEqual(["Light Armor", "Medium Armor", "Shields"]);
    expect(proficiencies?.weapons.map((entry) => entry.name)).toEqual(["Simple Weapons", "Martial Weapons"]);
    expect(proficiencies?.saves.map((entry) => entry.name)).toEqual(["str", "con"]);
  });

  it("does not penalize a Barbarian wearing medium armor when stored proficiencies are missing", () => {
    const args = buildArgs();
    args.char.characterData!.inventory = [{
      id: "half-plate",
      name: "Adamantine Half Plate Armor",
      quantity: 1,
      equipped: true,
      equipState: "worn",
      type: "Medium Armor",
      ac: 15,
    }];
    args.classDetail = {
      id: "c_barbarian",
      name: "Barbarian",
      hd: 12,
      proficiencies: {
        savingThrows: ["str", "con"],
        armor: ["Light Armor", "Medium Armor", "Shields"],
        weapons: ["Simple Weapons", "Martial Weapons"],
      },
      autolevels: [],
    };

    const state = buildCharacterViewDerivedState(args);
    expect(state.nonProficientArmorPenalty).toBe(false);
    expect(state.prof?.armor.map((entry) => entry.name)).toContain("Medium Armor");
  });

  it("takes a spell's unarmored AC from the compendium, and only while unarmored", () => {
    const spellConditions = [{
      key: "mage_armor", name: "Mage Armor", needsCaster: false, repeatablePerCaster: false, selectAbility: false,
      unarmoredAc: { base: 15, ability: "dex" as const },
    }];
    const unarmored = buildArgs();
    unarmored.char.characterData!.inventory = [];
    const before = buildCharacterViewDerivedState({ ...unarmored, spellConditions }).effectiveAc;
    unarmored.char.conditions = [{ key: "mage_armor" }];
    // 15 replaces the natural base of 10; Dexterity counts toward both.
    expect(buildCharacterViewDerivedState({ ...unarmored, spellConditions }).effectiveAc).toBe(before + 5);
    // The app knows no numbers of its own: without the compendium's entry nothing is added.
    expect(buildCharacterViewDerivedState(unarmored).effectiveAc).toBe(before);

    const armored = buildArgs();
    const armoredAc = buildCharacterViewDerivedState(armored).effectiveAc;
    armored.char.conditions = [{ key: "mage_armor" }];
    const high = [{ ...spellConditions[0]!, unarmoredAc: { base: 30, ability: "dex" as const } }];
    expect(buildCharacterViewDerivedState({ ...armored, spellConditions: high }).effectiveAc).toBe(armoredAc);
  });

  it("combines feats, equipped items, armor, shield, and manual overrides", () => {
    const state = buildCharacterViewDerivedState(buildArgs());

    expect(state.scores.str).toBe(19);
    expect(state.scores.con).toBe(16);
    expect(state.effectiveHpMax).toBe(58);
    expect(state.effectiveAc).toBe(17);
    expect(state.tempHp).toBe(4);
  });

  it("halves the natural hit point maximum under 2014 exhaustion tier 4+, without also halving the manual override bonus", () => {
    const baseline = buildArgs();
    const baselineState = buildCharacterViewDerivedState(baseline);
    const overrideBonus = baseline.char.overrides!.hpMaxBonus ?? 0;
    const naturalMax = baselineState.effectiveHpMax - overrideBonus;

    const exhausted = buildArgs();
    exhausted.char.ruleset = "5e";
    exhausted.char.characterData!.exhaustion = 4;
    const exhaustedState = buildCharacterViewDerivedState(exhausted);

    expect(exhaustedState.effectiveHpMax).toBe(Math.floor(naturalMax * 0.5) + overrideBonus);
  });

  it("does not halve hit point maximum under 2024 exhaustion at any tier", () => {
    const baseline = buildArgs();
    const baselineState = buildCharacterViewDerivedState(baseline);

    const exhausted = buildArgs();
    exhausted.char.characterData!.exhaustion = 6;
    const exhaustedState = buildCharacterViewDerivedState(exhausted);

    expect(exhaustedState.effectiveHpMax).toBe(baselineState.effectiveHpMax);
  });

  it("does not apply an unattuned item's ability override", () => {
    const args = buildArgs();
    const gauntlets = args.char.characterData?.inventory?.[0];
    if (gauntlets) gauntlets.attuned = false;

    expect(buildCharacterViewDerivedState(args).scores.str).toBe(12);
  });

  it("does not infer item mechanics from prose when canonical effects are absent", () => {
    const args = buildArgs();
    const gauntlets = args.char.characterData?.inventory?.[0];
    if (gauntlets) delete gauntlets.effects;

    expect(buildCharacterViewDerivedState(args).scores.str).toBe(12);
  });

  it("applies Permanent Buffs ability score overrides as a bonus stacked on top of feats and items, not a replacement", () => {
    const args = buildArgs();
    // Without the buff: str 19 (gauntlets), con 16 (15 base + Durable's +1).
    if (args.char.overrides) args.char.overrides.abilityScores = { str: 1, con: 2 };

    const state = buildCharacterViewDerivedState(args);
    expect(state.scores.str).toBe(20);
    expect(state.scores.con).toBe(18);
    expect(state.effectiveHpMax).toBe(63);
  });

  it("clamps a Permanent Buffs ability score bonus to the 1-30 range", () => {
    const args = buildArgs();
    if (args.char.overrides) args.char.overrides.abilityScores = { str: 100 };

    const state = buildCharacterViewDerivedState(args);
    expect(state.scores.str).toBe(30);
  });

  it("adds a magic shield's and magic armor's enchantment bonus from compendium modifiers, not a flat guess", () => {
    const args = buildArgs();
    const inventory = args.char.characterData!.inventory!;
    const armor = inventory.find((i) => i.id === "armor")!;
    armor.modifiers = [{ target: "ac", amount: 1 }];
    const shield = inventory.find((i) => i.id === "shield")!;
    shield.modifiers = [{ target: "ac", amount: 1 }];

    const state = buildCharacterViewDerivedState(args);
    // Baseline (no modifiers) is 17 — see the test above. Armor +1 and Shield +1 each add another
    // point of AC on top of that.
    expect(state.effectiveAc).toBe(19);
  });

  it("adds an attuned held item's typed AC bonus, including Staff of Defense", () => {
    const args = buildArgs();
    args.char.characterData!.inventory!.push({
      id: "i_staff_of_defense",
      name: "Staff of Defense",
      quantity: 1,
      equipped: true,
      equipState: "mainhand-1h",
      attunement: true,
      attuned: true,
      modifiers: [{ target: "ac", amount: 1 }],
    });

    expect(buildCharacterViewDerivedState(args).effectiveAc).toBe(18);
  });

  it("does not add an unattuned held item's typed AC bonus", () => {
    const args = buildArgs();
    args.char.characterData!.inventory!.push({
      id: "i_staff_of_defense",
      name: "Staff of Defense",
      quantity: 1,
      equipped: true,
      equipState: "mainhand-1h",
      attunement: true,
      attuned: false,
      modifiers: [{ target: "ac", amount: 1 }],
    });

    expect(buildCharacterViewDerivedState(args).effectiveAc).toBe(17);
  });

  it("honors generic no-armor and no-shield requirements on item modifiers", () => {
    const equipped = buildArgs();
    const baselineEquipped = buildCharacterViewDerivedState(equipped).effectiveAc;
    equipped.char.characterData!.inventory!.push({
      id: "bracers",
      name: "Any Conditional Defense Item",
      quantity: 1,
      equipped: true,
      equipState: "worn",
      modifiers: [{ target: "ac", amount: 2, requiresNoArmor: true, requiresNoShield: true }],
    });
    expect(buildCharacterViewDerivedState(equipped).effectiveAc).toBe(baselineEquipped);

    const unarmored = buildArgs();
    unarmored.char.characterData!.inventory = [];
    const baselineUnarmored = buildCharacterViewDerivedState(unarmored).effectiveAc;
    unarmored.char.characterData!.inventory!.push({
      id: "conditional-defense",
      name: "Any Conditional Defense Item",
      quantity: 1,
      equipped: true,
      equipState: "worn",
      modifiers: [{ target: "ac", amount: 2, requiresNoArmor: true, requiresNoShield: true }],
    });
    expect(buildCharacterViewDerivedState(unarmored).effectiveAc).toBe(baselineUnarmored + 2);
  });

  it("adds an attuned held item's typed spell save DC bonus, e.g. Reveler's Concertina", () => {
    const args = buildArgs();
    args.char.characterData!.inventory!.push({
      id: "i_revelers_concertina",
      name: "Reveler's Concertina",
      quantity: 1,
      equipped: true,
      equipState: "mainhand-1h",
      attunement: true,
      attuned: true,
      modifiers: [{ target: "spell_save_dc", amount: 2 }],
    });

    expect(buildCharacterViewDerivedState(args).spellSaveDcBonus).toBe(2);
  });

  it("does not add an unattuned held item's typed spell save DC bonus", () => {
    const args = buildArgs();
    args.char.characterData!.inventory!.push({
      id: "i_revelers_concertina",
      name: "Reveler's Concertina",
      quantity: 1,
      equipped: true,
      equipState: "mainhand-1h",
      attunement: true,
      attuned: false,
      modifiers: [{ target: "spell_save_dc", amount: 2 }],
    });

    expect(buildCharacterViewDerivedState(args).spellSaveDcBonus).toBe(0);
  });

  it("links Magic Initiate's chosen level 1 spell to its 1/1 free cast", () => {
    const args = buildArgs();
    args.char.characterData!.proficiencies = {
      skills: [], expertise: [], saves: [], armor: [], weapons: [], weaponMasteries: [], tools: [], languages: [],
      spells: [{ id: "s_shield", name: "Shield", source: "Origin: Magic Initiate" }],
      invocations: [], maneuvers: [], metamagic: [], infusions: [], plans: [],
    };
    args.char.characterData!.chosenFeatOptions = {
      "bg:Origin: Magic Initiate:spell_from_same_list_3": ["s_shield"],
    };
    args.bgOriginFeatDetail = {
      id: "f_origin_magic_initiate",
      name: "Origin: Magic Initiate",
      text: "Choose a level 1 spell and cast it once without a spell slot.",
      parsed: {
        uses: [{ count: 1, note: "can cast it once without a spell slot", grantsChoiceId: "spell_from_same_list_3" }],
      },
    };

    const state = buildCharacterViewDerivedState(args);
    expect(state.grantedSpellData.spells).toContainEqual(expect.objectContaining({
      spellId: "s_shield",
      spellName: "Shield",
      sourceName: "Origin: Magic Initiate",
      mode: "limited",
      resourceKey: expect.stringContaining(":use:1"),
    }));
    expect(state.grantedSpellData.resources).toContainEqual(expect.objectContaining({
      name: "Origin: Magic Initiate",
      current: 1,
      max: 1,
    }));
    expect(state.spellLinkedResourceKeys).toContain(state.grantedSpellData.spells[0]?.resourceKey);
  });

  describe("feats whose spells are always prepared", () => {
    const magicInitiate = (list: string) => ({ id: `f_magic_initiate_${list.toLowerCase()}`, name: `Magic Initiate (${list})`, text: "Feat text.",
      parsed: { spellsAlwaysPrepared: true,
        choices: [{ id: "cantrips", type: "spell", count: 2, level: 0 }, { id: "level_1", type: "spell", count: 1, level: 1 }],
        uses: [{ count: 1, note: "free cast", grantsChoiceId: "level_1" }] } });
    const withSpells = (options: Record<string, string[]>) => {
      const args = buildArgs();
      args.char.characterData!.proficiencies = { skills: [], expertise: [], saves: [], armor: [], weapons: [], weaponMasteries: [], tools: [], languages: [],
        spells: [["s_bless", "Bless"], ["s_alarm", "Alarm"], ["s_light", "Light"], ["s_shield", "Shield"]].map(([id, name]) => ({ id, name, source: "test" })),
        invocations: [], maneuvers: [], metamagic: [], infusions: [], plans: [] };
      args.char.characterData!.chosenFeatOptions = options;
      return args;
    };
    const names = (args: ReturnType<typeof buildArgs>, mode: string) => buildCharacterViewDerivedState(args).grantedSpellData.spells
      .filter((spell) => spell.mode === mode).map((spell) => `${spell.sourceName}: ${spell.spellName}`);

    it("prepares the chosen level 1 spell, not the cantrips or spells from elsewhere", () => {
      const args = withSpells({ "bg:Magic Initiate (Wizard):level_1": ["s_alarm"], "bg:Magic Initiate (Wizard):cantrips": ["s_light"] });
      args.bgOriginFeatDetail = magicInitiate("Wizard") as never;
      expect(names(args, "always_prepared")).toEqual(["Magic Initiate (Wizard): Alarm"]);
    });

    it("keeps two Magic Initiates apart", () => {
      const args = withSpells({ "bg:Magic Initiate (Wizard):level_1": ["s_alarm"], "extra:f_magic_initiate_cleric:level_1": ["s_bless"] });
      args.bgOriginFeatDetail = magicInitiate("Wizard") as never;
      args.extraFeatDetails = [magicInitiate("Cleric")] as never;
      const expected = ["Magic Initiate (Wizard): Alarm", "Magic Initiate (Cleric): Bless"];
      expect(names(args, "always_prepared")).toEqual(expected);
      expect(names(args, "limited")).toEqual(expected);
    });

    it("prepares fixed spells too, and leaves feats without the flag alone", () => {
      const args = withSpells({});
      const parsed = { grants: { spells: ["Misty Step"] }, uses: [{ count: 1, note: "free cast", grantsSpell: "Magic Weapon" }] };
      args.bgOriginFeatDetail = { id: "f_a", name: "Flagged", text: "Text.", parsed: { ...parsed, spellsAlwaysPrepared: true } } as never;
      args.extraFeatDetails = [{ id: "f_b", name: "Plain", text: "Text.", parsed }] as never;
      expect(names(args, "always_prepared")).toEqual(["Flagged: Misty Step", "Flagged: Magic Weapon"]);
    });
  });

  describe("a dragonmark", () => {
    const mark = (name: string) => ({ id: `f_${name.toLowerCase().replace(/ /g, "_")}`, name, text: "Feat text.", parsed: {
      spellcastingAbilityFromChoiceId: "spellcasting_ability",
      choices: [{ id: "spellcasting_ability", type: "spellcasting_ability", count: 1, options: ["Intelligence", "Wisdom", "Charisma"] }],
      grants: { cantrips: ["Thunderclap"], effects: [
        { type: "spell_grant", spellName: "Gust of Wind", mode: "always_prepared", requiredLevel: 3 },
        { type: "resource_grant", resourceKey: "mark_level_3", label: "Mark", max: { kind: "fixed", value: 1 }, reset: "long_rest", restoreAmount: "all", requiredLevel: 3 },
        { type: "spell_grant", spellName: "Gust of Wind", mode: "free_cast", castsWithoutSlot: true, resourceKey: "mark_level_3", requiredLevel: 3 },
        { type: "spell_grant", spellName: "Fog Cloud", mode: "expanded_list" },
      ] } } });
    const spells = (level: number, options: Record<string, string[]>) => {
      const args = buildArgs();
      args.char.level = level;
      args.char.characterData!.chosenFeatOptions = options;
      args.bgOriginFeatDetail = mark("Mark of Storm") as never;
      return buildCharacterViewDerivedState(args).grantedSpellData.spells.map((spell) => [spell.spellName, spell.mode, spell.ability ?? null]);
    };

    it("casts its spells with the chosen ability, and gives the later one from level 3", () => {
      const options = { "bg:Mark of Storm:spellcasting_ability": ["Wisdom"] };
      // Fog Cloud only joins the class's spell list, so it is never given for free.
      expect(spells(2, options)).toEqual([["Thunderclap", "known", "wis"]]);
      expect(spells(3, options)).toEqual([["Thunderclap", "known", "wis"], ["Gust of Wind", "always_prepared", "wis"], ["Gust of Wind", "limited", "wis"]]);
    });

    it("does not take the ability picked for another feat", () => {
      expect(spells(1, { "bg:Magic Initiate (Cleric):spellcasting_ability": ["Wisdom"] })).toEqual([["Thunderclap", "known", null]]);
    });
  });

  it("marks unresolved choice-based free casts as spell-linked instead of generic Resources", () => {
    const args = buildArgs();
    args.levelUpFeatDetails = [{
      level: 4,
      featId: "f_fey_touched_intelligence",
      feat: {
        id: "f_fey_touched_intelligence",
        name: "Fey-Touched (Intelligence)",
        text: "Choose a spell and cast each spell once without a slot.",
        parsed: {
          grants: { spells: ["Misty Step"] },
          uses: [
            { count: 1, note: "Misty Step", grantsSpell: "Misty Step" },
            { count: 1, note: "chosen spell", grantsChoiceId: "spell_school_1" },
          ],
        },
      },
    }];

    const state = buildCharacterViewDerivedState(args);
    expect(state.spellLinkedResourceKeys.size).toBe(2);
    expect(state.classResourcesWithSpellCasts.filter((resource) => state.spellLinkedResourceKeys.has(resource.key))).toHaveLength(2);
  });

  it("derives Barbarian's Unarmored Defense from its canonical effect, never its prose", () => {
    // The real compendium text for Barbarian's Level 1 Unarmored Defense feature, verbatim.
    // Proves the generic armor-class text parser (parseArmorClassEffects) already produces the
    // correct base_formula effect — including which two abilities to use and that a shield doesn't
    // disable it — so a hardcoded `/barbarian/i.test(className)` fallback elsewhere is redundant.
    const args = buildArgs();
    args.char.className = "Barbarian";
    args.char.characterData!.inventory = []; // no armor, no shield
    args.classDetail = {
      id: "c_barbarian",
      name: "Barbarian",
      hd: 12,
      autolevels: [
        {
          level: 1,
          slots: null,
          counters: [],
          features: [
            {
              id: "cf_barbarian_unarmored_defense",
              name: "Level 1: Unarmored Defense",
              optional: false,
              text: "Display text that deliberately contains no mechanical formula.",
              effects: [{
                type: "armor_class",
                mode: "base_formula",
                base: 10,
                abilities: ["dex", "con"],
                gate: { armorState: "no_armor", shieldAllowed: true },
              }],
            },
          ],
        },
      ],
    };

    const state = buildCharacterViewDerivedState(args);
    // dexScore 14 (+2) + conScore 15+1 from the fixture's "Durable" feat (+3) + base 10
    // + overrides.acBonus 1 = 16.
    expect(state.effectiveAc).toBe(16);
  });

  it("derives a species-granted swim speed from a trait's structured effects, never from its prose", () => {
    // the sole source of truth, so a trait's own description text is display-only and is never
    // parsed to recover mechanics, even when it reads as an unambiguous rule.
    const args = buildArgs();
    args.raceDetail = {
      id: "r_test_amphibious",
      name: "Test Amphibious Species",
      speed: 30,
      traits: [
        {
          name: "Innate Swimmer",
          text: "You have a Swim Speed of 30 feet.",
          effects: [{ type: "speed", mode: "grant_mode", movementMode: "swim", amount: { kind: "fixed", value: 30 } }],
        },
      ],
    };

    const state = buildCharacterViewDerivedState(args);
    expect(state.movementModes).toContainEqual({ mode: "swim", speed: 30 });
  });

  it("does NOT infer a species movement mode from trait prose when effects is absent — silence, not a guess", () => {
    const args = buildArgs();
    args.raceDetail = {
      id: "r_test_amphibious_unmigrated",
      name: "Test Unmigrated Species",
      speed: 30,
      traits: [
        // Identical prose to the trait above, but with no structured effects — a homebrew or
        // not-yet-migrated species trait. Must NOT produce a swim speed: the app no longer parses
        // species trait prose for mechanics at all, so this correctly resolves to nothing rather
        // than silently guessing from text that happens to look parseable.
        { name: "Innate Swimmer", text: "You have a Swim Speed of 30 feet." },
      ],
    };

    const state = buildCharacterViewDerivedState(args);
    expect(state.movementModes).not.toContainEqual({ mode: "swim", speed: 30 });
  });

  it("derives a species trait's AC bonus and damage resistance from the trait's own structured effects field, not prose parsing", () => {
    // The trait's `text` is deliberately blank/non-matching prose, so this can only pass if the
    // +1 AC and Poison resistance come from `effects` — the compendium's typed facts — and not
    // from any regex reading the description. Mirrors real Warforged data (Integrated Protection,
    // Constructed Resilience) once those traits carry real structured effects.
    const args = buildArgs();
    args.char.characterData!.inventory = [];
    args.raceDetail = {
      id: "r_test_construct",
      name: "Test Construct Species",
      speed: 30,
      traits: [
        {
          name: "Integrated Protection",
          text: "See the species entry for full details.",
          effects: [{ type: "armor_class", mode: "bonus", bonus: { kind: "fixed", value: 1 } }],
        },
        {
          name: "Constructed Resilience",
          text: "See the species entry for full details.",
          effects: [{ type: "defense", mode: "damage_resistance", targets: ["Poison"] }],
        },
      ],
    };

    const state = buildCharacterViewDerivedState(args);
    // Base 10 + Dex mod 2 + the fixture's overrides.acBonus 1 = 13, +1 from the structured
    // Integrated Protection effect = 14.
    expect(state.effectiveAc).toBe(14);
  });
});

describe("numbers read straight from the rules", () => {
  it("knows the experience needed for every level", () => {
    const book = [0, 0, 300, 900, 2_700, 6_500, 14_000, 23_000, 34_000, 48_000, 64_000, 85_000, 100_000, 120_000, 140_000, 165_000, 195_000, 225_000, 265_000, 305_000, 355_000];
    for (let level = 1; level <= 20; level += 1) {
      const args = buildArgs();
      args.char.level = level;
      const sheet = buildCharacterViewDerivedState(args);
      expect([level, sheet.xpLevelStart, sheet.xpNeeded]).toEqual([level, book[level], book[level + 1] ?? 0]);
    }
  });

  it("works out each spellcasting class's save DC and attack bonus from its own ability", () => {
    const args = buildArgs();
    args.char.level = 9;
    args.char.intScore = 18;
    args.char.wisScore = 13;
    const detail = (id: string, name: string, spellAbility: string) => ({ id, name, hd: 8, spellAbility, slotsReset: "L", autolevels: [], preparation: "prepared" });
    args.classSelections = [
      { entry: { id: "w", classId: "c_wizard", className: "Wizard", level: 5, subclass: null }, detail: detail("c_wizard", "Wizard", "int") },
      { entry: { id: "d", classId: "c_druid", className: "Druid", level: 4, subclass: null }, detail: detail("c_druid", "Druid", "wis") },
    ] as unknown as CharacterViewDerivedStateArgs["classSelections"];
    // Level 9: proficiency +4. Intelligence 18 is +4 and Wisdom 13 is +1.
    expect(buildCharacterViewDerivedState(args).classSpellcastingStates.map((state) => [state.className, state.saveDc, state.attackBonus]))
      .toEqual([["Wizard", 16, 8], ["Druid", 13, 5]]);
  });

  it("limits what Dexterity adds to medium armor, and gives heavy armor none", () => {
    const wearing = (type: string, dex: number) => {
      const args = buildArgs();
      args.char.dexScore = dex;
      args.char.overrides = { tempHp: 0, acBonus: 0, hpMaxBonus: 0 };
      args.char.characterData!.inventory = [{ id: "armor", name: "Armor", quantity: 1, equipped: true, equipState: "worn", type, ac: 14 }] as never;
      return buildCharacterViewDerivedState(args).effectiveAc;
    };
    expect([wearing("Light Armor", 18), wearing("Medium Armor", 18), wearing("Heavy Armor", 18)]).toEqual([18, 16, 14]);
    expect([wearing("Light Armor", 12), wearing("Medium Armor", 12), wearing("Heavy Armor", 12)]).toEqual([15, 15, 14]);
  });
});
