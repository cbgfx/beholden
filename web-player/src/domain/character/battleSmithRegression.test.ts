import { beforeAll, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { initI18n } from "@beholden/shared/i18n/config";
import battleSmithClass from "./__fixtures__/battleSmith2024.json";
import { restoreBattleSmithFacts } from "../../../../server/src/services/compendium/classCompaction";
import { classGrandToPlayerView } from "@/services/compendiumApi";
import { buildCharacterViewDerivedState } from "@/views/character/CharacterViewDerivedState";
import type { CharacterViewDerivedStateArgs } from "@/views/character/CharacterViewDerivedTypes";
import type { ClassRestDetail } from "@/views/character/CharacterViewTypes";
import { hasWeaponProficiency, weaponAbilityMod } from "@/views/character/inventory/CharacterInventory";
import { CharacterCombatPanels } from "@/views/character/combat/CharacterCombatPanels";
import { deriveAttackAbilityOverrideFromEffects } from "./parseFeatureEffectsDerived";
import { shouldResetOnRest } from "@/views/character/CharacterViewResourceHelpers";
import { scaledCompanionStats, scaledCompanionStatblock } from "@/views/character/creatures/CharacterCreatureStats";

beforeAll(async () => {
  await initI18n({ defaultNS: "player", defaultLanguage: "en", supportedLngs: ["en"],
    defaultResources: { player: {}, playerUi: {}, shared: {} }, loadLanguage: async () => ({}),
  });
});

function sheet(level: number, intelligence = 18, subclass = "Battle Smith", ruleset: "5e" | "5.5e" = "5.5e") {
  const input = structuredClone(battleSmithClass);
  for (const row of input.levels) {
    for (const raw of row.features ?? []) {
      const feature: { name: string; companionScaling?: unknown; effects?: unknown; scalingRolls?: unknown } = raw;
      if (/Steel Defender/.test(feature.name)) delete feature.companionScaling;
      if (ruleset === "5e" && /Battle Ready|Arcane Jolt/.test(feature.name)) {
        delete feature.effects;
        delete feature.scalingRolls;
      }
    }
  }
  const detail = classGrandToPlayerView(restoreBattleSmithFacts({ ...input, ruleset })) as ClassRestDetail;
  const entry = { id: "artificer", classId: detail.id, className: detail.name, level, subclass };
  const args: CharacterViewDerivedStateArgs = {
    char: {
      id: "smith", ruleset, name: "Smith", playerName: "Player", className: "Artificer",
      species: "Human", level, hpMax: 10 + (level - 1) * 7, hpCurrent: 10 + (level - 1) * 7,
      ac: 10, speed: 30, strScore: 10, dexScore: 14, conScore: 14, intScore: intelligence,
      wisScore: 10, chaScore: 10, color: null, imageUrl: null, campaigns: [],
      characterData: {
        classes: [entry],
        inventory: [
          { id: "armor", name: "Half Plate", quantity: 1, equipped: true, type: "Medium Armor", ac: 15, equipState: "worn" },
          { id: "shield", name: "Shield +1", quantity: 1, equipped: true, type: "Shield", equipState: "offhand", magic: true, modifiers: [{ target: "ac", amount: 1 }] },
          { id: "weapon", name: "Renamed magic longsword", quantity: 1, equipped: true, type: "Martial Melee Weapon", proficiency: "martial, longsword", properties: ["M", "V"], dmg1: "1d8", magic: true, equipState: "mainhand-1h" },
        ],
      },
    },
    classDetail: detail, classSelections: [{ entry, detail }], subclass,
    raceDetail: null, backgroundDetail: null, bgOriginFeatDetail: null, raceFeatDetail: null,
    classFeatDetails: [], levelUpFeatDetails: [], invocationDetails: [], extraFeatDetails: [],
    polymorphCondition: null, polymorphMonsterState: { monster: null, busy: false, error: null },
  };
  return args;
}

describe("5.5e Battle Smith from imported class data to the sheet", () => {
  it("always prepares the subclass spells at Artificer levels, using Intelligence", () => {
    const spells = ["Heroism", "Shield", "Shining Smite", "Warding Bond", "Aura of Vitality", "Conjure Barrage", "Aura of Purity", "Fire Shield", "Banishing Smite", "Mass Cure Wounds"];
    for (const [level, count] of [[3, 2], [5, 4], [9, 6], [13, 8], [17, 10]]) {
      const args = sheet(level);
      args.char.level = 20;
      const grants = buildCharacterViewDerivedState(args).grantedSpellData.spells;
      const subclassGrants = grants.filter(spell => spell.sourceName === "Battle Smith Spells");
      expect(subclassGrants.map(spell => spell.spellName)).toEqual(spells.slice(0, count));
      expect(subclassGrants.every(spell => spell.mode === "always_prepared" && spell.ability === "int")).toBe(true);
    }
    const other = buildCharacterViewDerivedState(sheet(17, 18, "Alchemist"));
    expect(other.grantedSpellData.spells.some(spell => spell.sourceName === "Battle Smith Spells")).toBe(false);
  });
  it.each([3, 5, 9, 15, 20])("keeps the artificer's own HP, armor, shield and proficiencies correct at level %i", (level) => {
    const state = buildCharacterViewDerivedState(sheet(level));
    expect(state.effectiveHpMax).toBe(10 + (level - 1) * 7);
    expect(state.effectiveAc).toBe(20);
    expect(state.nonProficientArmorPenalty).toBe(false);
    expect(hasWeaponProficiency(state.inventory[2], state.prof ?? undefined)).toBe(true);
    expect(state.prof?.tools.map((tool) => tool.name)).toContain("Smith's Tools");
    expect(state.classFeaturesList.some((feature) => /Extra Attack/.test(feature.name))).toBe(level >= 5);
  });

  it("uses Intelligence for magic weapon attack AND damage in the rendered combat panel", () => {
    const state = buildCharacterViewDerivedState(sheet(9));
    const markup = renderToStaticMarkup(createElement(CharacterCombatPanels, {
      effectiveAc: state.effectiveAc, speed: 30, level: 9, initiativeBonus: 2,
      strScore: 10, dexScore: 14, intScore: 18, chaScore: 10, pb: state.pb,
      passivePerc: 10, accentColor: "#ffffff", inventory: state.inventory,
      prof: state.prof, parsedFeatureEffects: state.parsedFeatureEffects, nonProficientArmorPenalty: false,
      rageActive: true, rageDamageBonus: 2,
    }));
    expect(markup).toContain("1d8+4");
    expect(markup).toContain("+8");
    expect(weaponAbilityMod({ ...state.inventory[2], magic: false }, {
      strScore: 10, dexScore: 14, intScore: 18,
    }, state.parsedFeatureEffects)).toBe(0);
    expect(deriveAttackAbilityOverrideFromEffects(state.parsedFeatureEffects, { isUnarmed: true })).toBeNull();
    expect(weaponAbilityMod(state.inventory[2], {
      strScore: 20, dexScore: 14, intScore: 16,
    }, state.parsedFeatureEffects)).toBe(5);
  });

  it.each([8, 9, 15])("derives one Intelligence-based Arcane Jolt pool at level %i", (level) => {
    const args = sheet(level, 16);
    args.char.characterData!.resources = [{ key: "class:artificer:arcane-jolt", name: "Arcane Jolt", current: 2, max: 5, reset: "L" }];
    const state = buildCharacterViewDerivedState(args);
    const resources = state.classResourcesWithSpellCasts.filter((resource) => resource.name === "Arcane Jolt");
    if (level < 9) {
      expect(resources).toHaveLength(0);
      return;
    }
    expect(resources).toHaveLength(1);
    expect(resources[0]).toMatchObject({ current: 2, max: 3, reset: "L" });
    expect(shouldResetOnRest(resources[0].reset, "short")).toBe(false);
    expect(shouldResetOnRest(resources[0].reset, "long")).toBe(true);
    const jolt = state.classFeaturesList.find((feature) => /Arcane Jolt/.test(feature.name));
    expect(jolt?.scalingRolls?.find((roll) => roll.description === "Heal" && roll.formula === "4d6")?.level).toBe(15);
  });

  it("gives at least one Jolt use and does not give Battle Smith features to another subclass", () => {
    expect(buildCharacterViewDerivedState(sheet(9, 8)).classResourcesWithSpellCasts.find((r) => r.name === "Arcane Jolt")?.max).toBe(1);
    const other = buildCharacterViewDerivedState(sheet(9, 18, "Alchemist"));
    expect(other.classResourcesWithSpellCasts.some((r) => r.name === "Arcane Jolt")).toBe(false);
    expect(hasWeaponProficiency(other.inventory[2], other.prof ?? undefined)).toBe(false);
  });

  it("uses the equipped Intelligence score for Battle Ready and Jolt", () => {
    const args = sheet(9, 14);
    args.char.characterData!.inventory!.push({
      id: "headband", name: "Headband of Intellect", quantity: 1, equipped: true,
      equipState: "worn", attunement: true, attuned: true,
      effects: [{ type: "ability_score", mode: "set_minimum", ability: "int", choiceCount: 1, amount: 19 }],
    });
    const state = buildCharacterViewDerivedState(args);
    expect(state.scores.int).toBe(19);
    expect(state.classResourcesWithSpellCasts.find((r) => r.name === "Arcane Jolt")?.max).toBe(4);
    expect(weaponAbilityMod(state.inventory[2], { strScore: 10, dexScore: 14, intScore: state.scores.int }, state.parsedFeatureEffects)).toBe(4);
  });

  it.each([5, 9])("uses artificer level for defender HP and feature access, total level for PB (artificer %i/fighter 4)", (artificerLevel) => {
    const args = sheet(artificerLevel);
    const fighter = { id: "fighter", classId: "c_fighter", className: "Fighter", level: 4 };
    args.classSelections!.push({ entry: fighter, detail: { id: "c_fighter", name: "Fighter", hd: 10, autolevels: [] } });
    args.char.characterData!.classes!.push(fighter);
    args.char.level += 4;
    const state = buildCharacterViewDerivedState(args);
    const owner = {
      companions: state.appliedFeatures.flatMap((feature) => feature.companionScaling ? [{
        rules: feature.companionScaling, classLevel: feature.progressionLevel ?? 0, abilityModifier: 4,
      }] : []),
      proficiencyBonus: state.pb,
    };
    expect(scaledCompanionStats("m_steel_defender", owner)?.hpMax).toBe(5 + 5 * artificerLevel);
    const monster = scaledCompanionStatblock({ action: [{ id: "action_1", name: "Force-Empowered Rend" }] }, "m_steel_defender", owner);
    expect(monster.action[0].attack.toHit).toBe(state.pb + 4);
    expect(state.classResourcesWithSpellCasts.some((r) => r.name === "Arcane Jolt")).toBe(artificerLevel >= 9);
  });
});

it("repairs 2014 Battle Ready, Jolt and Steel Defender using the legacy formulas", () => {
  const state = buildCharacterViewDerivedState(sheet(15, 18, "Battle Smith", "5e"));
  expect(hasWeaponProficiency(state.inventory[2], state.prof ?? undefined)).toBe(true);
  expect(weaponAbilityMod(state.inventory[2], { strScore: 10, dexScore: 14, intScore: 18 }, state.parsedFeatureEffects)).toBe(4);
  expect(state.classResourcesWithSpellCasts.find(resource => resource.name === "Arcane Jolt")).toMatchObject({ max: 4, reset: "L" });
  const rules = state.appliedFeatures.find(feature => feature.companionScaling)?.companionScaling;
  expect(rules).toBeDefined();
  const owner = { companions: [{ rules: rules!, classLevel: 15, abilityModifier: 4 }], proficiencyBonus: 5 };
  expect(scaledCompanionStats("m_steel_defender", owner)).toEqual({ hpMax: 81, ac: 17 });
  const defender = scaledCompanionStatblock({
    str: 14, dex: 12, con: 14, wis: 10,
    action: [{ id: "action_1" }, { id: "action_2" }], reaction: [{ id: "action_1" }],
  }, "m_steel_defender", owner);
  expect(defender.action[0].attack).toMatchObject({ toHit: 9, damage: "1d8+5" });
  expect(defender.action[1].text).toContain("2d8+5");
  expect(defender.reaction[0].text).toContain("1d4+4");
  expect(defender.passivePerception).toBe(20);
  expect(defender.save).toBe("DEX +6, CON +7");
  expect(defender.skill).toBe("Athletics +7, Perception +10");
});
