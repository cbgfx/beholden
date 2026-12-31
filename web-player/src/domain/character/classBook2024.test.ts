import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { classGrandToPlayerView } from "@/services/compendiumApi";
import { getLeveledSpellAccess, getLevelUpCantripReplacements, getSlotLevelTriggeredSpellChoices } from "@/views/character-creator/utils/CharacterCreatorUtils";
import { buildCharacterViewDerivedState } from "@/views/character/CharacterViewDerivedState";
import { creatureOwnerStats, scaledCompanionStatblock } from "@/views/character/creatures/CharacterCreatureStats";

vi.mock("@/services/api", () => ({ api: vi.fn(), jsonInit: vi.fn() }));

const srd = JSON.parse(fs.readFileSync(path.resolve("../shared/src/srd/default_compendium_5.5e.json"), "utf8"));

const detailOf = (id: string, change?: (cls: any) => void) => {
  const cls = structuredClone(srd.classes.find((entry: any) => entry.id === id));
  change?.(cls);
  return classGrandToPlayerView(cls) as any;
};
const sheet = (detail: any, level: number, subclass: string, choices: Record<string, string[]> = {}) => {
  const entry = { id: "one", classId: detail.id, className: detail.name, level, subclass };
  return buildCharacterViewDerivedState({
    char: { id: "x", name: "x", ruleset: "5.5e", level, className: detail.name, ac: 10, speed: 30, hpMax: 10, hpCurrent: 10,
      strScore: 10, dexScore: 14, conScore: 10, intScore: 10, wisScore: 16, chaScore: 16,
      characterData: { classes: [entry], chosenFeatureChoices: choices, inventory: [] } },
    classDetail: detail, classSelections: [{ entry, detail }], subclass, raceDetail: null, backgroundDetail: null,
    bgOriginFeatDetail: null, raceFeatDetail: null, classFeatDetails: [], levelUpFeatDetails: [], invocationDetails: [], extraFeatDetails: [],
    polymorphCondition: null, polymorphMonsterState: { monster: null, busy: false, error: null },
  } as any);
};
const counters = (state: ReturnType<typeof sheet>) => state.classResourcesWithSpellCasts.map((entry) => `${entry.name} ${entry.max}${entry.reset}`);

describe("2024 classes follow the book", () => {
  it("has starting equipment for every class", () => {
    for (const cls of srd.classes) expect(cls.equipment?.options.length, cls.id).toBeGreaterThan(1);
  });

  it("tracks the limited uses of high-level features", () => {
    expect(counters(sheet(detailOf("c_paladin"), 20, "Oath of Devotion"))).toContain("Holy Nimbus 1L");
    expect(counters(sheet(detailOf("c_wizard"), 20, "Evoker"))).toContain("Signature Spells 2S");
    expect(counters(sheet(detailOf("c_druid"), 20, "Circle of the Land"))).toEqual(expect.arrayContaining(["Nature Magician 1L", "Natural Recovery (Circle Spell) 1L", "Natural Recovery (Spell Slots) 1L"]));
    expect(counters(sheet(detailOf("c_ranger"), 10, "Hunter"))).toContain("Tireless 3L");
  });

  it("gives Advantage on Initiative from Feral Instinct and Remarkable Athlete", () => {
    expect(sheet(detailOf("c_barbarian"), 6, "Path of the Berserker").initiativeAdvantage).toBe(false);
    expect(sheet(detailOf("c_barbarian"), 7, "Path of the Berserker").initiativeAdvantage).toBe(true);
    expect(sheet(detailOf("c_fighter"), 3, "Champion").initiativeAdvantage).toBe(true);
  });

  it("resists only the chosen Elemental Affinity type", () => {
    const state = sheet(detailOf("c_sorcerer"), 6, "Draconic Sorcery", { fc_sorcerer_elemental_affinity: ["Fire"], "classfeature:fc_sorcerer_elemental_affinity": ["Fire"] });
    expect(JSON.stringify(state.parsedDefenses.resistances)).toContain("Fire");
    expect(JSON.stringify(state.parsedDefenses.resistances)).not.toContain("Cold");
  });

  it("adds six spells to a new spellbook, two per level and one Savant spell per new slot level", () => {
    const wizard = detailOf("c_wizard");
    const picks = wizard.autolevels.flatMap((row: any) => row.features.flatMap((feature: any) => (feature.choices ?? [])
      .filter((choice: any) => /^fc_wizard_spellbook/.test(choice.id)).map((choice: any) => [row.level, choice.count, choice.maxLevel])));
    expect(picks).toHaveLength(20);
    expect(picks.slice(0, 5)).toEqual([[1, 6, 1], [2, 2, 1], [3, 2, 2], [4, 2, 2], [5, 2, 3]]);
    expect(picks.at(-1)).toEqual([20, 2, 9]);
    const savant = (from: number, to: number) => getSlotLevelTriggeredSpellChoices(wizard, from, to, "Evoker").map(({ count, maxLevel }) => [count, maxLevel]);
    expect(savant(2, 3)).toEqual([]);
    expect(savant(3, 4)).toEqual([]);
    expect(savant(4, 5)).toEqual([[1, 3]]);
    expect(savant(6, 7)).toEqual([[1, 4]]);
  });

  it("swaps cantrips per level, and the Wizard's on a rest instead", () => {
    for (const id of ["c_bard", "c_cleric", "c_druid", "c_sorcerer", "c_warlock"]) expect(getLevelUpCantripReplacements(detailOf(id), 2), id).toBe(1);
    expect(getLevelUpCantripReplacements(detailOf("c_wizard"), 5)).toBe(0);
    expect(detailOf("c_wizard").cantripReplacement.on).toBe("long_rest");
  });

  it("opens the other spell lists to a Bard with Magical Secrets", () => {
    expect(getLeveledSpellAccess(detailOf("c_bard"), 9)).toBe("sl_bard");
    expect(getLeveledSpellAccess(detailOf("c_bard"), 10)).toBe("sl_bard,sl_cleric,sl_druid,sl_wizard");
  });
});

describe("feature vocabulary the classes rely on", () => {
  it("pays a granted spell from one of the class's own counters", () => {
    const monk = detailOf("c_monk", (cls) => cls.levels.find((row: any) => row.level === 3).features.push({
      id: "shadow", name: "Shadow Arts", description: "Rules text.", resolution: "mixed",
      effects: [{ type: "spell_grant", spellName: "Darkness", mode: "free_cast", castsWithoutSlot: true, resourceKey: "focus_points", riderSummary: "Costs 1 Focus Point." }] }));
    const state = sheet(monk, 3, "Warrior of the Open Hand");
    const darkness = state.grantedSpellData.spells.find((spell) => spell.spellName === "Darkness");
    expect(darkness).toMatchObject({ mode: "limited", note: "Costs 1 Focus Point. No spell slot required." });
    // It points at the real Focus Points counter, and adds none of its own.
    expect(state.classResourcesWithSpellCasts.filter((entry) => entry.key === darkness!.resourceKey)).toHaveLength(1);
    expect(counters(state).filter((entry) => entry.startsWith("Focus Points"))).toEqual(["Focus Points 3S"]);
  });

  it("scales each companion of a feature that offers several", () => {
    const beast = (monsterId: string, hp: number) => ({ monsterId, ability: "wis", hpBase: hp, hpPerClassLevel: hp, acBase: 13, savesUseOwnerProficiency: true,
      attack: { id: "action_1", dice: "1d8", flatBonus: 2, damageType: "bludgeoning", label: "Bludgeoning Damage", reach: "5 ft.", extraText: "The target is Prone." } });
    const ranger = detailOf("c_ranger", (cls) => cls.levels.find((row: any) => row.level === 3).features.push({ id: "beasts", name: "Primal Companion", description: "Rules text.", resolution: "manual", companionScaling: [beast("m_land", 5), beast("m_sky", 4)] }));
    const owner = creatureOwnerStats(sheet(ranger, 5, "Hunter"));
    const block = { str: 14, action: [{ id: "action_1", name: "Beast's Strike" }] };
    expect(scaledCompanionStatblock(block, "m_land", owner)).toMatchObject({ ac: 16, hp: 30 });
    expect(scaledCompanionStatblock(block, "m_sky", owner)).toMatchObject({ ac: 16, hp: 24 });
    expect(scaledCompanionStatblock(block, "m_sky", owner).action[0].text).toBe("Melee Attack Roll: +6, reach 5 ft. Hit: 1d8+5 bludgeoning damage. The target is Prone.");
  });
});
