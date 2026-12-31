import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { classGrandToPlayerView } from "@/services/compendiumApi";
import { deriveSpeedBonusFromEffects } from "@/domain/character/parseFeatureEffectsDerived";
import { deriveAttackDamageBonusFromEffects, deriveAttackDamageDiceOverrideFromEffects } from "@/domain/character/parseFeatureEffectsDerived.attacks";
import { getWeaponMasteryChoice } from "@/views/character-creator/utils/CharacterCreatorClassFeatureUtils";
import { getCantripCount, getClassFeatureTable, getPreparedSpellCount, getSpellSlotsAtLevel, tableValueAtLevel } from "@/views/character-creator/utils/CharacterCreatorSpellcastingUtils";
import { buildCharacterViewDerivedState } from "@/views/character/CharacterViewDerivedState";

vi.mock("@/services/api", () => ({ api: vi.fn(), jsonInit: vi.fn() }));

/*
 * The class tables of the 2024 Player's Handbook, copied from the book and not from the app's data.
 * Every row holds the values for levels 1 to 20. Spell slots are written as one digit per spell
 * level, so "432" is four 1st-, three 2nd- and two 3rd-level slots.
 */
const BOOK: Record<string, { features: Record<number, string> } & Record<string, string | Record<number, string>>> = {
  c_barbarian: {
    Rages: "2 2 3 3 3 4 4 4 4 4 4 5 5 5 5 5 6 6 6 6",
    "Rage Damage": "2 2 2 2 2 2 2 2 3 3 3 3 3 3 3 4 4 4 4 4",
    "Weapon Mastery": "2 2 2 3 3 3 3 3 3 4 4 4 4 4 4 4 4 4 4 4",
    features: { 1: "Rage, Unarmored Defense, Weapon Mastery", 2: "Danger Sense, Reckless Attack", 3: "Primal Knowledge", 5: "Extra Attack, Fast Movement", 7: "Feral Instinct, Instinctive Pounce", 9: "Brutal Strike", 11: "Relentless Rage", 13: "Improved Brutal Strike", 15: "Persistent Rage", 17: "Improved Brutal Strike", 18: "Indomitable Might", 20: "Primal Champion" },
  },
  c_bard: {
    "Bardic Die": "d6 d6 d6 d6 d8 d8 d8 d8 d8 d10 d10 d10 d10 d10 d12 d12 d12 d12 d12 d12",
    Cantrips: "2 2 2 3 3 3 3 3 3 4 4 4 4 4 4 4 4 4 4 4",
    "Prepared Spells": "4 5 6 7 9 10 11 12 14 15 16 16 17 17 18 18 19 20 21 22",
    "Spell Slots": "2 3 42 43 432 433 4331 4332 43331 43332 433321 433321 4333211 4333211 43332111 43332111 433321111 433331111 433332111 433332211",
    features: { 1: "Bardic Inspiration", 2: "Expertise, Jack of All Trades", 5: "Font of Inspiration", 7: "Countercharm", 9: "Expertise", 10: "Magical Secrets", 18: "Superior Inspiration", 20: "Words of Creation" },
  },
  c_cleric: {
    "Channel Divinity": "0 2 2 2 2 3 3 3 3 3 3 3 3 3 3 3 3 4 4 4",
    Cantrips: "3 3 3 4 4 4 4 4 4 5 5 5 5 5 5 5 5 5 5 5",
    "Prepared Spells": "4 5 6 7 9 10 11 12 14 15 16 16 17 17 18 18 19 20 21 22",
    "Spell Slots": "2 3 42 43 432 433 4331 4332 43331 43332 433321 433321 4333211 4333211 43332111 43332111 433321111 433331111 433332111 433332211",
    features: { 1: "Divine Order", 2: "Channel Divinity", 5: "Sear Undead", 7: "Blessed Strikes", 10: "Divine Intervention", 14: "Improved Blessed Strikes", 20: "Greater Divine Intervention" },
  },
  c_druid: {
    "Wild Shape": "0 2 2 2 2 3 3 3 3 3 3 3 3 3 3 3 4 4 4 4",
    Cantrips: "2 2 2 3 3 3 3 3 3 4 4 4 4 4 4 4 4 4 4 4",
    "Prepared Spells": "4 5 6 7 9 10 11 12 14 15 16 16 17 17 18 18 19 20 21 22",
    "Spell Slots": "2 3 42 43 432 433 4331 4332 43331 43332 433321 433321 4333211 4333211 43332111 43332111 433321111 433331111 433332111 433332211",
    features: { 1: "Druidic, Primal Order", 2: "Wild Shape, Wild Companion", 5: "Wild Resurgence", 7: "Elemental Fury", 15: "Improved Elemental Fury", 18: "Beast Spells", 20: "Archdruid" },
  },
  c_fighter: {
    "Second Wind": "2 2 2 3 3 3 3 3 3 4 4 4 4 4 4 4 4 4 4 4",
    "Weapon Mastery": "3 3 3 4 4 4 4 4 4 5 5 5 5 5 5 6 6 6 6 6",
    features: { 1: "Fighting Style, Second Wind, Weapon Mastery", 2: "Action Surge, Tactical Mind", 5: "Extra Attack, Tactical Shift", 9: "Indomitable, Tactical Master", 11: "Two Extra Attacks", 13: "Indomitable, Studied Attacks", 17: "Action Surge, Indomitable", 20: "Three Extra Attacks" },
  },
  c_monk: {
    "Martial Arts": "1d6 1d6 1d6 1d6 1d8 1d8 1d8 1d8 1d8 1d8 1d10 1d10 1d10 1d10 1d10 1d10 1d12 1d12 1d12 1d12",
    "Focus Points": "0 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20",
    "Unarmored Movement": "0 10 10 10 10 15 15 15 15 20 20 20 20 25 25 25 25 30 30 30",
    features: { 1: "Martial Arts, Unarmored Defense", 2: "Monk's Focus, Unarmored Movement, Uncanny Metabolism", 3: "Deflect Attacks", 4: "Slow Fall", 5: "Extra Attack, Stunning Strike", 6: "Empowered Strikes", 7: "Evasion", 9: "Acrobatic Movement", 10: "Heightened Focus, Self-Restoration", 13: "Deflect Energy", 14: "Disciplined Survivor", 15: "Perfect Focus", 18: "Superior Defense", 20: "Body and Mind" },
  },
  c_paladin: {
    "Channel Divinity": "0 0 2 2 2 2 2 2 2 2 3 3 3 3 3 3 3 3 3 3",
    "Prepared Spells": "2 3 4 5 6 6 7 7 9 9 10 10 11 11 12 12 14 14 15 15",
    "Spell Slots": "2 2 3 3 42 42 43 43 432 432 433 433 4331 4331 4332 4332 43331 43331 43332 43332",
    features: { 1: "Lay On Hands, Weapon Mastery", 2: "Fighting Style, Paladin's Smite", 3: "Channel Divinity", 5: "Extra Attack, Faithful Steed", 6: "Aura of Protection", 9: "Abjure Foes", 10: "Aura of Courage", 11: "Radiant Strikes", 14: "Restoring Touch", 18: "Aura Expansion" },
  },
  c_ranger: {
    "Favored Enemy": "2 2 2 2 3 3 3 3 4 4 4 4 5 5 5 5 6 6 6 6",
    "Prepared Spells": "2 3 4 5 6 6 7 7 9 9 10 10 11 11 12 12 14 14 15 15",
    "Spell Slots": "2 2 3 3 42 42 43 43 432 432 433 433 4331 4331 4332 4332 43331 43331 43332 43332",
    features: { 1: "Favored Enemy, Weapon Mastery", 2: "Deft Explorer, Fighting Style", 5: "Extra Attack", 6: "Roving", 9: "Expertise", 10: "Tireless", 13: "Relentless Hunter", 14: "Nature's Veil", 17: "Precise Hunter", 18: "Feral Senses", 20: "Foe Slayer" },
  },
  c_rogue: {
    "Sneak Attack": "1d6 1d6 2d6 2d6 3d6 3d6 4d6 4d6 5d6 5d6 6d6 6d6 7d6 7d6 8d6 8d6 9d6 9d6 10d6 10d6",
    features: { 1: "Expertise, Sneak Attack, Thieves' Cant, Weapon Mastery", 2: "Cunning Action", 3: "Steady Aim", 5: "Cunning Strike, Uncanny Dodge", 6: "Expertise", 7: "Evasion, Reliable Talent", 11: "Improved Cunning Strike", 14: "Devious Strikes", 15: "Slippery Mind", 18: "Elusive", 20: "Stroke of Luck" },
  },
  c_sorcerer: {
    "Sorcery Points": "0 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20",
    Cantrips: "4 4 4 5 5 5 5 5 5 6 6 6 6 6 6 6 6 6 6 6",
    "Prepared Spells": "2 4 6 7 9 10 11 12 14 15 16 16 17 17 18 18 19 20 21 22",
    "Spell Slots": "2 3 42 43 432 433 4331 4332 43331 43332 433321 433321 4333211 4333211 43332111 43332111 433321111 433331111 433332111 433332211",
    features: { 1: "Innate Sorcery", 2: "Font of Magic, Metamagic", 5: "Sorcerous Restoration", 7: "Sorcery Incarnate", 10: "Metamagic", 17: "Metamagic", 20: "Arcane Apotheosis" },
  },
  c_warlock: {
    "Eldritch Invocations": "1 3 3 3 5 5 6 6 7 7 7 8 8 8 9 9 9 10 10 10",
    Cantrips: "2 2 2 3 3 3 3 3 3 4 4 4 4 4 4 4 4 4 4 4",
    "Prepared Spells": "2 3 4 5 6 7 8 9 10 10 11 11 12 12 13 13 14 14 15 15",
    "Spell Slots": "1 2 02 02 002 002 0002 0002 00002 00002 00003 00003 00003 00003 00003 00003 00004 00004 00004 00004",
    features: { 1: "Eldritch Invocations, Pact Magic", 2: "Magical Cunning", 9: "Contact Patron", 11: "Mystic Arcanum", 13: "Mystic Arcanum", 15: "Mystic Arcanum", 17: "Mystic Arcanum", 20: "Eldritch Master" },
  },
  c_wizard: {
    Cantrips: "3 3 3 4 4 4 4 4 4 5 5 5 5 5 5 5 5 5 5 5",
    "Prepared Spells": "4 5 6 7 9 10 11 12 14 15 16 16 17 18 19 21 22 23 24 25",
    "Spell Slots": "2 3 42 43 432 433 4331 4332 43331 43332 433321 433321 4333211 4333211 43332111 43332111 433321111 433331111 433332111 433332211",
    features: { 1: "Ritual Adept, Arcane Recovery", 2: "Scholar", 5: "Memorize Spell", 18: "Spell Mastery", 20: "Signature Spells" },
  },
};

const file = path.resolve("../shared/src/srd/default_compendium_5.5e.json");
const srd = JSON.parse(fs.readFileSync(file, "utf8")) as { classes: Array<{ id: string }> };

function sheetAt(detail: any, level: number) {
  const entry = { id: "one", classId: detail.id, className: detail.name, level, subclass: "" };
  return buildCharacterViewDerivedState({
    char: { id: "x", name: "x", ruleset: "5.5e", level, className: detail.name, ac: 10, speed: 30, hpMax: 10, hpCurrent: 10,
      strScore: 10, dexScore: 14, conScore: 10, intScore: 16, wisScore: 16, chaScore: 16, characterData: { classes: [entry], inventory: [] } },
    classDetail: detail, classSelections: [{ entry, detail }], subclass: "", raceDetail: null, backgroundDetail: null,
    bgOriginFeatDetail: null, raceFeatDetail: null, classFeatDetails: [], levelUpFeatDetails: [], invocationDetails: [], extraFeatDetails: [],
    polymorphCondition: null, polymorphMonsterState: { monster: null, busy: false, error: null },
  } as unknown as Parameters<typeof buildCharacterViewDerivedState>[0]);
}
type Sheet = ReturnType<typeof sheetAt>;
const uses = (name: string) => (sheet: Sheet) => sheet.classResourcesWithSpellCasts.find((entry) => entry.name === name)?.max ?? 0;

/** How the app arrives at each column of the book's tables. */
const COLUMNS: Record<string, (sheet: Sheet, detail: any, level: number) => string | number> = {
  Rages: uses("Rage"),
  "Rage Damage": (sheet, _detail, level) => deriveAttackDamageBonusFromEffects(sheet.parsedFeatureEffects, { level, raging: true, attackAbility: "str", isWeapon: true }),
  "Weapon Mastery": (_sheet, detail, level) => getWeaponMasteryChoice(detail, level)?.count ?? 0,
  "Bardic Die": (sheet) => sheet.classResourcesWithSpellCasts.find((entry) => entry.name === "Bardic Inspiration")?.displayRoll ?? "",
  Cantrips: (_sheet, detail, level) => getCantripCount(detail, level),
  "Prepared Spells": (_sheet, detail, level) => getPreparedSpellCount(detail, level),
  "Spell Slots": (_sheet, detail, level) => (getSpellSlotsAtLevel(detail, level) ?? []).slice(1).join("").replace(/0+$/, ""),
  "Channel Divinity": uses("Channel Divinity"),
  "Wild Shape": uses("Wild Shape"),
  "Second Wind": uses("Second Wind"),
  "Martial Arts": (sheet, _detail, level) => deriveAttackDamageDiceOverrideFromEffects(sheet.parsedFeatureEffects, { level, isUnarmed: true }) ?? "",
  "Focus Points": uses("Focus Points"),
  "Unarmored Movement": (sheet, _detail, level) => deriveSpeedBonusFromEffects(sheet.parsedFeatureEffects, { armorState: "no_armor", level }),
  "Favored Enemy": uses("Favored Enemy"),
  "Sneak Attack": (sheet, _detail, level) => sheet.classFeaturesList.find((feature) => feature.bonusDamage)?.bonusDamage?.rolls.filter((row) => (row.level ?? 1) <= level).at(-1)?.formula ?? "",
  "Sorcery Points": uses("Sorcery Points"),
  "Eldritch Invocations": (_sheet, detail, level) => tableValueAtLevel(getClassFeatureTable(detail, "invocation", level), level),
};
const LEVELS = Array.from({ length: 20 }, (_, index) => index + 1);

describe.each(Object.entries(BOOK))("%s against the book", (id, { features, ...columns }) => {
  const detail = classGrandToPlayerView(structuredClone(srd.classes.find((entry) => entry.id === id)) as never) as any;
  const sheets = LEVELS.map((level) => sheetAt(detail, level));

  it.each(Object.entries(columns) as Array<[string, string]>)("has the right %s at every level", (column, row) => {
    expect(LEVELS.map((level) => String(COLUMNS[column]!(sheets[level - 1]!, detail, level))).join(" ")).toBe(row);
  });

  it("has the right Proficiency Bonus at every level", () => {
    expect(sheets.map((sheet) => sheet.pb)).toEqual([2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 6, 6, 6, 6]);
  });

  it("shows every class feature from the level that grants it, and not before", () => {
    // A later improvement of a feature (Indomitable, Expertise) can be part of the first card.
    const firstLevel = new Map<string, number>();
    for (const [level, names] of Object.entries(features)) for (const name of names.split(", ")) if (!firstLevel.has(name)) firstLevel.set(name, Number(level));
    const simple = (name: string) => name.replace(/^Level \d+: /, "").toLowerCase();
    const found = [...firstLevel].map(([name]) => {
      const rows = detail.autolevels.filter((row: any) => row.features.some((feature: any) => !feature.subclass && (simple(feature.name) === name.toLowerCase() || simple(feature.name).startsWith(`${name.toLowerCase()}: `))));
      return [name, rows[0]?.level];
    });
    expect(found).toEqual([...firstLevel]);
  });
});
