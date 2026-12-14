import type { AbilKey } from "@/views/character/CharacterSheetTypes";
import type {
  ModifierEffect,
  ParsedFeatureEffects,
  ScalingValue,
  SensesEffect,
} from "@/domain/character/featureEffects";
import {
  type ScalingDice,
  type WeaponLike,
  isEffectActive,
  resolveScalingDiceInContext,
  resolveScalingValueInContext,
  weaponMatchesFilters,
} from "./parseFeatureEffectsDerivedHelpers";

export function deriveAttackRollBonusFromEffects(
  parsed: ParsedFeatureEffects[],
  opts?: {
    appliesTo?: string;
    level?: number | null;
    scores?: Partial<Record<AbilKey, number | null>>;
    raging?: boolean;
    item?: WeaponLike | null;
  }
): number {
  let total = 0;
  for (const parsedFeature of parsed) {
    for (const effect of parsedFeature.effects) {
      if (effect.type !== "modifier" || effect.target !== "attack_roll" || effect.mode !== "bonus") continue;
      if (!isEffectActive(effect, { raging: opts?.raging })) continue;
      if (effect.appliesTo?.length && opts?.appliesTo && !effect.appliesTo.some((value) => value.toLowerCase() === opts.appliesTo?.toLowerCase())) continue;
      if (effect.appliesTo?.length && !opts?.appliesTo) continue;
      if (effect.gate?.weaponFilters?.length && !weaponMatchesFilters(opts?.item, effect.gate.weaponFilters)) continue;
      const resolved = resolveScalingValueInContext(effect.amount, { level: opts?.level, classLevel: effect.source.progressionLevel, scores: opts?.scores });
      if (resolved != null) total += resolved;
    }
  }
  return total;
}

export function deriveModifierStateFromEffects(
  parsed: ParsedFeatureEffects[],
  target: ModifierEffect["target"],
  opts?: {
    appliesTo?: string;
    raging?: boolean;
  }
): { advantage: boolean; disadvantage: boolean } {
  let advantage = false;
  let disadvantage = false;

  for (const parsedFeature of parsed) {
    for (const effect of parsedFeature.effects) {
      if (effect.type !== "modifier" || effect.target !== target) continue;
      if (effect.mode !== "advantage" && effect.mode !== "disadvantage") continue;
      if (!isEffectActive(effect, { raging: opts?.raging })) continue;
      if (effect.appliesTo?.length && opts?.appliesTo && !effect.appliesTo.some((value) => value.toLowerCase() === opts.appliesTo?.toLowerCase())) continue;
      if (effect.appliesTo?.length && !opts?.appliesTo) continue;
      if (effect.mode === "advantage") advantage = true;
      if (effect.mode === "disadvantage") disadvantage = true;
    }
  }

  return { advantage, disadvantage };
}

export function collectSensesFromEffects(parsed: ParsedFeatureEffects[]): Array<{ kind: SensesEffect["senses"][number]["kind"]; range: number }> {
  const bestByKind = new Map<SensesEffect["senses"][number]["kind"], number>();
  const bonuses: Array<{ kind: SensesEffect["senses"][number]["kind"]; range: number; feature: number }> = [];
  // Which feature granted each sense: -1 once a feature without its own bonus grants it.
  const grantedBy = new Map<SensesEffect["senses"][number]["kind"], number>();

  parsed.forEach((parsedFeature, feature) => {
    const senses = parsedFeature.effects.filter((effect): effect is SensesEffect => effect.type === "senses");
    const ownBonuses = new Set(senses.filter((effect) => effect.mode === "bonus").flatMap((effect) => effect.senses.map((sense) => sense.kind)));
    for (const effect of senses) {
      for (const sense of effect.senses) {
        if (effect.mode === "bonus") {
          bonuses.push({ ...sense, feature });
          continue;
        }
        if (effect.mode !== "grant") continue;
        const current = bestByKind.get(sense.kind) ?? 0;
        if (sense.range > current) bestByKind.set(sense.kind, sense.range);
        if (!ownBonuses.has(sense.kind)) grantedBy.set(sense.kind, -1);
        else if (!grantedBy.has(sense.kind)) grantedBy.set(sense.kind, feature);
      }
    }
  });

  // "You gain Darkvision 60 ft.; if you already have it, +60 ft." is one feature with a grant and a
  // bonus. It never stacks with itself: the feature that first supplied the sense adds no bonus.
  for (const { kind, range, feature } of bonuses) {
    if (!bestByKind.has(kind) || grantedBy.get(kind) === feature) continue;
    bestByKind.set(kind, bestByKind.get(kind)! + range);
  }

  return Array.from(bestByKind.entries()).map(([kind, range]) => ({ kind, range }));
}

export function deriveAttackDamageBonusFromEffects(
  parsed: ParsedFeatureEffects[],
  opts?: {
    level?: number | null;
    scores?: Partial<Record<AbilKey, number | null>>;
    raging?: boolean;
    attackAbility?: AbilKey;
    isWeapon?: boolean;
    isUnarmed?: boolean;
    item?: WeaponLike | null;
    hasOtherWeapon?: boolean;
  }
): number {
  let total = 0;
  for (const parsedFeature of parsed) {
    for (const effect of parsedFeature.effects) {
      if (
        effect.type === "modifier"
        && effect.target === "damage_roll"
        && effect.mode === "bonus"
      ) {
        if (!isEffectActive(effect, { raging: opts?.raging })) continue;
        if (
          effect.gate?.weaponFilters?.length
          && !weaponMatchesFilters(opts?.item, effect.gate.weaponFilters, {
            hasOtherWeapon: opts?.hasOtherWeapon,
          })
        ) continue;
        const amount = resolveScalingValueInContext(effect.amount, {
          level: opts?.level, classLevel: effect.source.progressionLevel,
          scores: opts?.scores,
        });
        if (amount != null) total += amount;
        continue;
      }
      if (effect.type !== "attack" || effect.mode !== "bonus_damage") continue;
      if (!isEffectActive(effect, { raging: opts?.raging })) continue;
      if (effect.gate?.attackAbility && effect.gate.attackAbility !== opts?.attackAbility) continue;
      if (effect.gate?.notes === "weapon_or_unarmed" && !opts?.isWeapon && !opts?.isUnarmed) continue;
      if (
        effect.gate?.weaponFilters?.length
        && !weaponMatchesFilters(opts?.item, effect.gate.weaponFilters, {
          hasOtherWeapon: opts?.hasOtherWeapon,
        })
      ) continue;
      const amount = "kind" in (effect.amount ?? {}) ? resolveScalingValueInContext(effect.amount as ScalingValue, {
        level: opts?.level, classLevel: effect.source.progressionLevel,
        scores: opts?.scores,
      }) : null;
      if (amount != null) total += amount;
    }
  }
  return total;
}

export function deriveAttackAbilityOverrideFromEffects(
  parsed: ParsedFeatureEffects[],
  opts?: {
    raging?: boolean;
    isWeapon?: boolean;
    isUnarmed?: boolean;
    isMonkWeapon?: boolean;
    item?: WeaponLike | null;
  }
): AbilKey | null {
  for (const parsedFeature of parsed) {
    for (const effect of parsedFeature.effects) {
      if (effect.type !== "attack" || effect.mode !== "weapon_ability_override") continue;
      if (!isEffectActive(effect, { raging: opts?.raging })) continue;
      if (effect.gate?.notes === "weapon_or_unarmed" && !opts?.isWeapon && !opts?.isUnarmed) continue;
      if (effect.gate?.notes === "unarmed_only" && !opts?.isUnarmed) continue;
      if (effect.gate?.notes === "unarmed_or_monk_weapon" && !opts?.isUnarmed && !opts?.isMonkWeapon) continue;
      if (effect.gate?.weaponFilters?.length && !weaponMatchesFilters(opts?.item, effect.gate.weaponFilters)) continue;
      if (effect.ability) return effect.ability;
    }
  }
  return null;
}

/** Average result of plain dice such as "1d8", to compare two options. */
export function averageDice(dice: string): number {
  const [, count, sides] = /^(\d+)d(\d+)/i.exec(dice.trim()) ?? [];
  return count && sides ? (Number(count) * (Number(sides) + 1)) / 2 : 0;
}

/** The best damage dice any feature offers in place of the normal ones (Martial Arts, Unarmed Fighting). */
export function deriveAttackDamageDiceOverrideFromEffects(
  parsed: ParsedFeatureEffects[],
  opts?: {
    level?: number | null;
    scores?: Partial<Record<AbilKey, number | null>>;
    raging?: boolean;
    isWeapon?: boolean;
    isUnarmed?: boolean;
    isMonkWeapon?: boolean;
    noWeaponOrShield?: boolean;
  }
): string | null {
  let best: string | null = null;
  for (const parsedFeature of parsed) {
    for (const effect of parsedFeature.effects) {
      if (effect.type !== "attack" || effect.mode !== "damage_die_override") continue;
      if (!isEffectActive(effect, { raging: opts?.raging })) continue;
      if (effect.gate?.notes === "unarmed_only" && !opts?.isUnarmed) continue;
      if (effect.gate?.notes === "unarmed_or_monk_weapon" && !opts?.isUnarmed && !opts?.isMonkWeapon) continue;
      if (effect.alternateWhen === "no_weapon_or_shield" && opts?.noWeaponOrShield) {
        const alternateDice = resolveScalingDiceInContext(effect.alternateAmount, {
          level: opts?.level, classLevel: effect.source.progressionLevel,
          scores: opts?.scores,
        });
        if (alternateDice) {
          if (best == null || averageDice(alternateDice) > averageDice(best)) best = alternateDice;
          continue;
        }
      }
      const dice = resolveScalingDiceInContext(effect.amount as ScalingDice | undefined, {
        level: opts?.level, classLevel: effect.source.progressionLevel,
        scores: opts?.scores,
      });
      if (dice && (best == null || averageDice(dice) > averageDice(best))) best = dice;
    }
  }
  return best;
}

export function deriveUnarmoredDefenseFromEffects(
  parsed: ParsedFeatureEffects[],
  scores: Record<AbilKey, number | null>,
  opts: { armorEquipped: boolean; shieldEquipped: boolean }
): number | null {
  if (opts.armorEquipped) return null;
  let best: number | null = null;

  for (const parsedFeature of parsed) {
    for (const effect of parsedFeature.effects) {
      if (effect.type !== "armor_class" || effect.mode !== "base_formula" || effect.base == null || !effect.abilities?.length) continue;
      if (effect.gate?.duration === "while_unarmored" && opts.armorEquipped) continue;
      if (opts.shieldEquipped && effect.gate?.shieldAllowed === false) continue;
      const total = effect.base + effect.abilities.reduce((sum, ability) => {
        const score = scores[ability] ?? 10;
        return sum + Math.floor((score - 10) / 2);
      }, 0);
      best = best == null ? total : Math.max(best, total);
    }
  }

  return best;
}

export function canAddAbilityModifierToExtraAttackDamageFromEffects(
  parsed: ParsedFeatureEffects[],
  item: WeaponLike | null | undefined
): boolean {
  for (const parsedFeature of parsed) {
    for (const effect of parsedFeature.effects) {
      if (effect.type !== "attack" || effect.mode !== "add_ability_to_damage") continue;
      if (weaponMatchesFilters(item, effect.gate?.weaponFilters)) return true;
    }
  }
  return false;
}

export function canUseWeaponForBonusAttackFromEffects(
  parsed: ParsedFeatureEffects[],
  item: WeaponLike | null | undefined
): boolean {
  for (const parsedFeature of parsed) {
    for (const effect of parsedFeature.effects) {
      if (effect.type !== "attack" || effect.mode !== "triggered_attack") continue;
      if (weaponMatchesFilters(item, effect.gate?.weaponFilters)) return true;
    }
  }
  return false;
}
