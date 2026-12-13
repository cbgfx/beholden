import type { CompanionScaling } from "@beholden/shared/domain/compendium/grandCompendiumSchemas";
import type { CharacterCreature } from "../CharacterSheetTypes";

export interface CreatureOwnerStats {
  companions: Array<{ rules: CompanionScaling; classLevel: number; abilityModifier: number }>;
  proficiencyBonus: number;
  spellAttackBonus?: number;
}

function getCompanion(monsterId: string | undefined, owner: CreatureOwnerStats) {
  return owner.companions.find(({ rules }) => rules.monsterId === monsterId);
}

export function scaledCompanionStats(monsterId: string | undefined, owner: CreatureOwnerStats): { hpMax: number; ac: number } | null {
  const companion = getCompanion(monsterId, owner);
  if (!companion) return null;
  return {
    hpMax: Math.max(1, companion.rules.hpBase + companion.rules.hpPerClassLevel * companion.classLevel),
    ac: Math.max(1, companion.rules.acBase + companion.abilityModifier),
  };
}

export function applyCreatureOwnerStats(creature: CharacterCreature, owner: CreatureOwnerStats): CharacterCreature {
  const stats = scaledCompanionStats(creature.monsterId, owner);
  if (!stats || creature.statMode === "manual") return creature;
  const missingHp = Math.max(0, creature.hpMax - creature.hpCurrent);
  return {
    ...creature,
    ...stats,
    statMode: "owner",
    hpCurrent: creature.hpCurrent <= 0 ? 0 : Math.max(0, stats.hpMax - missingHp),
  };
}

function signed(value: number): string {
  return `${value >= 0 ? "+" : ""}${value}`;
}

function fillTemplate(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (token, key: string) => String(values[key] ?? token));
}

export function scaledCompanionStatblock(monster: any, monsterId: string | undefined, owner: CreatureOwnerStats): any {
  const companion = getCompanion(monsterId, owner);
  const stats = scaledCompanionStats(monsterId, owner);
  if (!monster || !companion || !stats) return monster;

  const { rules, abilityModifier, classLevel } = companion;
  const pb = owner.proficiencyBonus;
  const savingThrows = rules.savesUseOwnerProficiency ? ["str", "dex", "con", "int", "wis", "cha"].map((name) => ({
    name, bonus: Math.floor((Number(monster[name] ?? 10) - 10) / 2) + pb,
  })) : null;
  return {
    ...monster,
    ac: stats.ac,
    hp: stats.hpMax,
    ...(rules.passivePerceptionBase != null ? { passivePerception: rules.passivePerceptionBase + pb } : {}),
    ...(savingThrows ? {
      save: savingThrows.map(({ name, bonus }) => `${name.toUpperCase()} ${signed(bonus)}`).join(", "),
      proficiencies: { ...monster.proficiencies, savingThrows },
    } : {}),
    trait: (monster.trait ?? []).map((trait: any) => {
      const template = rules.traits?.[trait.id];
      return template ? { ...trait, text: fillTemplate(template, { ac: stats.ac, hp: stats.hpMax, classLevel, proficiency: signed(pb) }) } : trait;
    }),
    action: (monster.action ?? []).map((action: any) => {
      const attack = rules.attack;
      if (attack && action.id === attack.id) {
        const toHit = owner.spellAttackBonus ?? pb + abilityModifier;
        const damage = `${attack.dice}${signed(attack.flatBonus + abilityModifier)}`;
        return {
          ...action,
          text: `Melee Attack Roll: ${signed(toHit)}, reach ${attack.reach} Hit: ${damage} ${attack.damageType} damage.`,
          damage: { roll: damage, type: attack.damageType },
          attacks: [`${attack.label}||${damage}`],
          attack: { toHit, reach: attack.reach, melee: true, ranged: false, damage, damageType: attack.damageType },
        };
      }
      const healing = rules.healing;
      if (healing && action.id === healing.id) {
        return { ...action, text: fillTemplate(healing.text, { roll: `${healing.dice}${signed(abilityModifier)}` }) };
      }
      return action;
    }),
    reaction: (monster.reaction ?? []).map((reaction: any) => {
      const upgrade = rules.reaction;
      if (!upgrade || reaction.id !== upgrade.id || classLevel < upgrade.fromLevel) return reaction;
      return { ...reaction, text: `${reaction.text ?? ""} ${fillTemplate(upgrade.text, { roll: `${upgrade.dice}${signed(abilityModifier)}` })}` };
    }),
  };
}
