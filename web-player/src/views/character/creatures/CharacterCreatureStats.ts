import type { CharacterCreature } from "../CharacterSheetTypes";

export interface CreatureOwnerStats {
  ruleset: "5e" | "5.5e";
  artificerLevel: number;
  intelligenceModifier: number;
  proficiencyBonus?: number;
  spellAttackBonus?: number;
}

/** Eberron: Forge of the Artificer, Steel Defender (2024). */
export function steelDefenderStats(
  monsterId: string | undefined,
  owner: CreatureOwnerStats,
): { hpMax: number; ac: number } | null {
  if (monsterId !== "m_steel_defender" || owner.ruleset !== "5.5e" || owner.artificerLevel < 3) return null;
  return {
    hpMax: 5 + 5 * owner.artificerLevel,
    ac: Math.max(1, 12 + owner.intelligenceModifier),
  };
}

export function applyCreatureOwnerStats(creature: CharacterCreature, owner: CreatureOwnerStats): CharacterCreature {
  const stats = steelDefenderStats(creature.monsterId, owner);
  if (!stats || creature.statMode === "manual") return creature;
  const missingHp = Math.max(0, creature.hpMax - creature.hpCurrent);
  return {
    ...creature,
    ...stats,
    statMode: "owner",
    // Leveling does not revive a destroyed defender; retain damage on a living one.
    hpCurrent: creature.hpCurrent <= 0 ? 0 : Math.max(0, stats.hpMax - missingHp),
  };
}

function signed(value: number): string {
  return `${value >= 0 ? "+" : ""}${value}`;
}

/** Resolve the projected monster API shape without changing the shared catalog record. */
export function steelDefenderStatblock(monster: any, monsterId: string | undefined, owner: CreatureOwnerStats): any {
  const stats = steelDefenderStats(monsterId, owner);
  if (!monster || !stats) return monster;
  const pb = owner.proficiencyBonus ?? 2 + Math.floor((owner.artificerLevel - 1) / 4);
  const intelligence = owner.intelligenceModifier;
  const attackBonus = owner.spellAttackBonus ?? pb + intelligence;
  const damage = `1d8${signed(2 + intelligence)}`;
  const repair = `2d8${signed(intelligence)}`;
  const savingThrows = ["str", "dex", "con", "int", "wis", "cha"].map((name) => ({
    name, bonus: Math.floor((Number(monster[name] ?? 10) - 10) / 2) + pb,
  }));
  const traits = (monster.trait ?? []).map((trait: any) => {
    if (trait.name === "Armor Class") return { ...trait, text: `${stats.ac} (12 + your Intelligence modifier).` };
    if (trait.name === "Hit Points") return { ...trait, text: `${stats.hpMax} (5 + five times your Artificer level); ${owner.artificerLevel}d8 Hit Dice.` };
    if (trait.name === "Proficiency Bonus") return { ...trait, text: `PB ${signed(pb)} (your Proficiency Bonus).` };
    return trait;
  });
  return {
    ...monster,
    ac: stats.ac,
    hp: stats.hpMax,
    // Steel Bond adds the owner's PB to every check and save, including passive Perception.
    passivePerception: 10 + pb,
    save: savingThrows.map(({ name, bonus }) => `${name.toUpperCase()} ${signed(bonus)}`).join(", "),
    proficiencies: { ...monster.proficiencies, savingThrows },
    trait: traits,
    action: (monster.action ?? []).map((action: any) => {
      if (action.name === "Force-Empowered Rend") return {
        ...action,
        text: `Melee Attack Roll: ${signed(attackBonus)}, reach 5 ft. Hit: ${damage} Force damage.`,
        damage: { roll: damage, type: "force" },
        attacks: [`Force Damage||${damage}`],
        attack: { toHit: attackBonus, reach: "5 ft.", melee: true, ranged: false, damage, damageType: "force" },
      };
      if (/^Repair\b/.test(action.name ?? "")) return {
        ...action,
        text: `The defender, or one Construct or object it can see within 5 feet of it, regains ${repair} Hit Points.`,
      };
      return action;
    }),
    reaction: (monster.reaction ?? []).map((reaction: any) => {
      if (reaction.name !== "Deflect Attack" || owner.artificerLevel < 15) return reaction;
      return { ...reaction, text: `${reaction.text ?? ""} The attacker also takes 1d4${signed(intelligence)} Force damage (Improved Defender).` };
    }),
  };
}
