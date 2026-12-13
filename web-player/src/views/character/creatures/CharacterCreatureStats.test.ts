import { describe, expect, it } from "vitest";
import { applyCreatureOwnerStats, scaledCompanionStats, scaledCompanionStatblock } from "./CharacterCreatureStats";
import type { CharacterCreature } from "../CharacterSheetTypes";

import fixture from "@/domain/character/__fixtures__/battleSmith2024.json";
import type { CompanionScaling } from "@beholden/shared/domain/compendium/grandCompendiumSchemas";

const rules = (fixture.levels.flatMap((row) => row.features ?? []) as Array<{ companionScaling?: CompanionScaling }>).find((feature) => feature.companionScaling)!.companionScaling!;
const makeOwner = (classLevel: number, abilityModifier = 4) => ({
  companions: [{ rules, classLevel, abilityModifier }],
  proficiencyBonus: 4,
});
const owner = makeOwner(9);
const defender: CharacterCreature = { id: "defender", monsterId: "m_steel_defender", name: "Bolt", hpMax: 20, hpCurrent: 13, ac: 12 };

describe("Steel Defender owner statistics", () => {
  it("uses the class level and ability modifier attached to the companion rule", () => {
    expect(scaledCompanionStats("m_steel_defender", makeOwner(3))).toEqual({ hpMax: 20, ac: 16 });
    expect(scaledCompanionStats("m_steel_defender", makeOwner(15, 5))).toEqual({ hpMax: 80, ac: 17 });
  });
  it("leaves creatures without an applicable companion rule alone", () => {
    expect(scaledCompanionStats("m_wolf", owner)).toBeNull();
    expect(scaledCompanionStats("m_steel_defender", { ...owner, companions: [] })).toBeNull();
  });

  it("repairs legacy defenders, retains damage across levels and survives saving/reloading", () => {
    const current = applyCreatureOwnerStats(defender, owner);
    expect(current).toMatchObject({ hpMax: 50, hpCurrent: 43, ac: 16, statMode: "owner" });
    expect(applyCreatureOwnerStats(JSON.parse(JSON.stringify(current)), owner)).toEqual(current);
    expect(applyCreatureOwnerStats(current, makeOwner(10, 5)))
      .toMatchObject({ hpMax: 55, hpCurrent: 48, ac: 17 });
    expect(applyCreatureOwnerStats({ ...defender, hpCurrent: 0 }, owner).hpCurrent).toBe(0);
    expect(applyCreatureOwnerStats({ ...defender, statMode: "manual" }, owner)).toEqual({ ...defender, statMode: "manual" });
    expect(applyCreatureOwnerStats({ ...defender, monsterId: "m_wolf" }, owner)).toEqual({ ...defender, monsterId: "m_wolf" });
  });

  it("resolves Rend, Repair, Steel Bond and level 15 deflection without mutating the catalog", () => {
    const catalog = {
      id: "m_steel_defender", name: "Steel Defender", ac: 12, hp: 10,
      str: 14, dex: 12, con: 14, int: 4, wis: 10, cha: 6,
      trait: [{ id: "action_1", name: "Proficiency Bonus", text: "PB equals your Proficiency Bonus" }],
      action: [
        { id: "action_1", name: "Force-Empowered Rend", text: "", damage: { roll: "1d8+5", type: "force" } },
        { id: "action_2", name: "Repair (3/Day)", text: "", recharge: { uses: 3, period: "day" } },
      ],
      reaction: [{ id: "action_1", name: "Deflect Attack", text: "Impose Disadvantage." }],
    };
    const resolved = scaledCompanionStatblock(catalog, catalog.id, owner);
    expect(resolved).toMatchObject({ ac: 16, hp: 50, passivePerception: 14 });
    expect(resolved.save).toBe("STR +6, DEX +5, CON +6, INT +1, WIS +4, CHA +2");
    expect(resolved.action[0].attack).toMatchObject({ toHit: 8, damage: "1d8+6" });
    expect(resolved.action[0].attacks).toEqual(["Force Damage||1d8+6"]);
    expect(resolved.action[1].text).toContain("2d8+4");
    expect(resolved.action[1].recharge).toEqual({ uses: 3, period: "day" });
    expect(resolved.reaction[0].text).not.toContain("Improved Defender");
    expect(scaledCompanionStatblock(catalog, catalog.id, makeOwner(15)).reaction[0].text).toContain("1d4+4");
    expect(scaledCompanionStatblock(catalog, catalog.id, { ...owner, spellAttackBonus: 10 }).action[0].attack.toHit).toBe(10);
    expect(catalog.action[0].damage?.roll).toBe("1d8+5");
    expect(catalog.ac).toBe(12);
  });
});
