import type { CompanionScaling } from "@beholden/shared/domain/compendium/grandCompendiumSchemas";
import type { CharacterCreature } from "../CharacterSheetTypes";
import { abilityMod } from "@/views/character/CharacterSheetUtils";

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
  const { rules, classLevel, abilityModifier } = companion;
  return {
    hpMax: Math.max(1, rules.hpBase + rules.hpPerClassLevel * classLevel + (rules.hpUsesAbility ? abilityModifier : 0)),
    ac: Math.max(1, rules.acBase + (rules.acUsesAbility === false ? 0 : abilityModifier)
      + (rules.acUpgrade && classLevel >= rules.acUpgrade.fromLevel ? rules.acUpgrade.bonus : 0)),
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

/** The attack an owner's numbers decide for their companion, or null when it has none. */
function companionAttack({ rules, abilityModifier }: CreatureOwnerStats["companions"][number], owner: CreatureOwnerStats) {
  const attack = rules.attack;
  if (!attack) return null;
  const pb = owner.proficiencyBonus;
  return {
    actionId: attack.id,
    toHit: owner.spellAttackBonus ?? pb + abilityModifier,
    damage: `${attack.dice}${signed(attack.flatBonus + (attack.usesProficiency ? pb : abilityModifier))}`,
    damageType: attack.damageType,
  };
}

/** What a creature's owner gives it, from the finished numbers on the sheet. */
export function creatureOwnerStats(derived: {
  appliedFeatures: Array<{ companionScaling?: CompanionScaling | CompanionScaling[] | undefined; progressionLevel?: number | undefined }>;
  scores: Record<CompanionScaling["ability"], number | null>;
  pb: number;
}): CreatureOwnerStats {
  return {
    companions: derived.appliedFeatures.flatMap((feature) => [feature.companionScaling ?? []].flat().map((rules) => ({
      rules,
      classLevel: feature.progressionLevel ?? 0,
      abilityModifier: abilityMod(derived.scores[rules.ability]),
    }))),
    proficiencyBonus: derived.pb,
  };
}

/**
 * A creature as it is saved for the DM's encounters: its own numbers, and for a companion the attack
 * and place in the turn order that come from its owner.
 */
export function creatureForCombat(creature: CharacterCreature, owner: CreatureOwnerStats): CharacterCreature {
  const companion = getCompanion(creature.monsterId, owner);
  if (!companion) return creature;
  const attack = companionAttack(companion, owner);
  return { ...applyCreatureOwnerStats(creature, owner), actsAfterOwner: true, ...(attack ? { attack } : {}) };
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
  const saveAbilities = rules.savesUseOwnerProficiency ? ["str", "dex", "con", "int", "wis", "cha"] : rules.proficientSaves;
  const savingThrows = saveAbilities?.map((name) => ({
    name, bonus: Math.floor((Number(monster[name] ?? 10) - 10) / 2) + pb,
  }));
  const skills = rules.skills?.map(({ name, ability, proficiencyMultiplier }) => ({
    name, bonus: Math.floor((Number(monster[ability] ?? 10) - 10) / 2) + proficiencyMultiplier * pb,
  }));
  const skillText = skills?.map(({ name, bonus }) => `${name[0]?.toUpperCase()}${name.slice(1)} ${signed(bonus)}`).join(", ");
  return {
    ...monster,
    ac: stats.ac,
    hp: stats.hpMax,
    ...(rules.passivePerceptionBase != null ? { passivePerception: rules.passivePerceptionBase + (skills?.find(skill => skill.name === "perception")?.bonus ?? pb) } : {}),
    ...(savingThrows ? {
      save: savingThrows.map(({ name, bonus }) => `${name.toUpperCase()} ${signed(bonus)}`).join(", "),
    } : {}),
    ...(skills ? { skill: skillText } : {}),
    ...(savingThrows || skills ? { proficiencies: { ...monster.proficiencies, ...(savingThrows && { savingThrows }), ...(skills && { skills }) } } : {}),
    trait: (monster.trait ?? []).map((trait: any) => {
      const template = rules.traits?.[trait.id];
      return template ? { ...trait, text: fillTemplate(template, { ac: stats.ac, hp: stats.hpMax, classLevel, proficiency: signed(pb) }) } : trait;
    }),
    action: (monster.action ?? []).map((action: any) => {
      const attack = rules.attack;
      if (attack && action.id === attack.id) {
        const { toHit, damage } = companionAttack(companion, owner)!;
        return {
          ...action,
          text: `Melee Attack Roll: ${signed(toHit)}, reach ${attack.reach} Hit: ${damage} ${attack.damageType} damage.${attack.extraText ? ` ${attack.extraText}` : ""}`,
          damage: { roll: damage, type: attack.damageType },
          attacks: [`${attack.label}||${damage}`],
          attack: { toHit, reach: attack.reach, melee: true, ranged: false, damage, damageType: attack.damageType },
        };
      }
      const healing = rules.healing;
      if (healing && action.id === healing.id) {
        return { ...action, text: fillTemplate(healing.text, { roll: `${healing.dice}${signed(healing.usesProficiency ? pb : abilityModifier)}` }) };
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
