import { expect, it } from "vitest";
import { getFeatListedSpellNames, withFeatListedSpells } from "./useFeatListedSpells";

it("lists only the spells a feat adds to class lists, each once", () => {
  const feat = (effects: unknown[]) => ({ parsed: { grants: { effects } } });
  const listed = (spellName: string) => ({ type: "spell_grant", spellName, mode: "expanded_list" });
  expect(getFeatListedSpellNames([
    feat([{ type: "spell_grant", spellName: "Gust of Wind", mode: "always_prepared" }, listed("Fog Cloud"), listed("Shatter")]),
    feat([listed("Shatter")]),
    { parsed: { grants: {} } }, { parsed: null }, null,
  ])).toEqual(["Fog Cloud", "Shatter"]);
});

it("offers those spells where a class feature picks from the class's own list", () => {
  const spell = (id: string, level: number, school = "Evocation") => ({ id, name: id, level, school, classes: null, text: null });
  const choice = (key: string, extra = {}) => ({ key, level: null, maxLevel: 2, listNames: ["sl_wizard"], ...extra });
  const choices = [choice("classfeature:book"), choice("classfeature:savant", { schools: ["Abjuration"] }),
    choice("classfeature:other", { listNames: ["sl_cleric"] }), choice("bg:Magic Initiate (Wizard):spell")];
  const options = Object.fromEntries(choices.map(({ key }) => [key, [spell("Shield", 1)]]));
  const ids = (loaded: boolean) => Object.fromEntries(Object.entries(withFeatListedSpells(options, choices, { loaded,
    classDetail: { name: "Wizard", spellLists: { sl_wizard: "Wizard" } },
    listedSpells: [spell("Healing Word", 1), spell("Aid", 2, "Abjuration"), spell("Mass Healing Word", 3)] }))
    .map(([key, spells]) => [key, spells.map(({ id }) => id)]));
  const untouched = { "classfeature:other": ["Shield"], "bg:Magic Initiate (Wizard):spell": ["Shield"] };
  expect(ids(true)).toEqual({ "classfeature:book": ["Aid", "Healing Word", "Shield"], "classfeature:savant": ["Aid", "Shield"], ...untouched });
  // Not loaded yet: no options, so a saved Healing Word is not thrown out.
  expect(ids(false)).toEqual(untouched);
});
