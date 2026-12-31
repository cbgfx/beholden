import type { AbilKey } from "@/views/character/CharacterSheetTypes";
import { proficiencyBonus } from "@/views/character/CharacterSheetUtils";
import type { AttackEffect, FeatureEffect, ParsedFeatureEffects, ScalingValue, WeaponFilter } from "@/domain/character/featureEffects";

export interface ScalingResolutionContext {
  scores?: Partial<Record<AbilKey, number | null>>;
  level?: number | null;
  classLevel?: number | null;
}

export interface EffectStateContext {
  raging?: boolean;
  armorState?: "any" | "no_armor" | "not_heavy";
}

export interface WeaponLike {
  name?: string | null;
  type?: string | null;
  properties?: string[] | null;
  proficiency?: string | null;
  dmg1?: string | null;
  dmg2?: string | null;
  magic?: boolean | null;
  pactWeapon?: boolean | null;
}

export type ScalingDice = Extract<AttackEffect["amount"], { kind: "fixed" | "per_scalar" | "dice_level_table" }>;

export function isEffectActive(effect: FeatureEffect, opts?: EffectStateContext): boolean {
  const duration = effect.gate?.duration;
  if (duration === "while_raging" && !opts?.raging) return false;
  // Callers that don't pass an armor state work on effects already filtered by keepApplicableEffects.
  if (opts?.armorState && !armorGateMet(effect, opts.armorState)) return false;
  return true;
}

function armorGateMet(effect: FeatureEffect, armorState: NonNullable<EffectStateContext["armorState"]>): boolean {
  const required = effect.gate?.armorState ?? "any";
  if (required === "no_armor") return armorState === "no_armor";
  if (required === "not_heavy") return armorState !== "any";
  return true;
}

/**
 * Drops the effects that do not apply to the character as it stands right now, so nothing
 * downstream has to repeat these checks:
 * - not gained yet: `requiredLevel` is a class level for class features, a character level otherwise;
 * - worn armor or a held shield switches it off;
 * - it only works in Wild Shape;
 * - "special": the player has to activate it and the sheet has no state for that, so its text stays
 *   on the sheet but its numbers are never counted as always on;
 * - it only helps Concentration saves, which the sheet does not show separately.
 * Rage is left to isEffectActive, because the sheet shows raging and normal numbers side by side.
 */
export function keepApplicableEffects(
  parsed: ParsedFeatureEffects[],
  state: {
    level: number;
    armorState: NonNullable<EffectStateContext["armorState"]>;
    shieldEquipped?: boolean;
    wildShaped?: boolean;
  },
): ParsedFeatureEffects[] {
  return parsed.map((feature) => ({
    ...feature,
    effects: feature.effects.filter((effect) => {
      if (effect.requiredLevel != null && (effect.source.progressionLevel ?? state.level) < effect.requiredLevel) return false;
      if (!armorGateMet(effect, state.armorState)) return false;
      if (effect.gate?.shieldAllowed === false && state.shieldEquipped) return false;
      if (effect.gate?.duration === "while_wild_shaped" && !state.wildShaped) return false;
      if (effect.gate?.duration === "special") return false;
      return effect.gate?.notes !== "concentration_only";
    }),
  }));
}

function hasWeaponProperty(item: WeaponLike | null | undefined, code: string): boolean {
  return (item?.properties ?? []).some((property) => String(property ?? "").trim().toUpperCase() === code.toUpperCase());
}

function isWeaponLike(item: WeaponLike | null | undefined): boolean {
  return Boolean(item?.dmg1 || item?.dmg2);
}

function isMeleeWeaponLike(item: WeaponLike | null | undefined): boolean {
  if (!isWeaponLike(item)) return false;
  return !/ranged/i.test(String(item?.type ?? ""));
}

function isRangedWeaponLike(item: WeaponLike | null | undefined): boolean {
  return /ranged/i.test(String(item?.type ?? ""));
}

function isCrossbowWeaponLike(item: WeaponLike | null | undefined): boolean {
  const base = String(item?.proficiency ?? "").split(",").at(-1)?.trim() ?? "";
  return /crossbow/i.test(base);
}

function isLongbowOrShortbowLike(item: WeaponLike | null | undefined): boolean {
  const base = String(item?.proficiency ?? "").split(",").at(-1)?.trim() ?? "";
  return /^(?:longbow|shortbow)$/i.test(base);
}

export function weaponMatchesFilters(
  item: WeaponLike | null | undefined,
  filters: WeaponFilter[] | undefined,
  context?: { hasOtherWeapon?: boolean },
): boolean {
  if (!filters?.length) return false;
  return filters.every((filter) => {
    switch (filter) {
      case "simple_weapon":
        return isWeaponLike(item) && !hasWeaponProperty(item, "M");
      case "martial_weapon":
        return hasWeaponProperty(item, "M");
      case "melee_weapon":
        return isMeleeWeaponLike(item);
      case "ranged_weapon":
        return isRangedWeaponLike(item);
      case "finesse_weapon":
        return hasWeaponProperty(item, "F");
      case "light_weapon":
        return hasWeaponProperty(item, "L");
      case "heavy_weapon":
        return hasWeaponProperty(item, "H");
      case "crossbow_weapon":
        return isCrossbowWeaponLike(item);
      case "longbow_or_shortbow":
        return isLongbowOrShortbowLike(item);
      case "light_crossbow":
        return hasWeaponProperty(item, "L") && isCrossbowWeaponLike(item);
      case "no_two_handed":
        return !hasWeaponProperty(item, "2H");
      case "thrown_weapon":
        return hasWeaponProperty(item, "T");
      case "magic_weapon":
        return isWeaponLike(item) && item?.magic === true;
      case "pact_weapon":
        return isWeaponLike(item) && item?.pactWeapon === true;
      case "no_offhand":
        return context?.hasOtherWeapon === false;
      default:
        return false;
    }
  });
}

function clampScalingValue(value: number, scaling: Extract<ScalingValue, { min?: number; max?: number }>): number {
  const withMin = scaling.min != null ? Math.max(scaling.min, value) : value;
  return scaling.max != null ? Math.min(scaling.max, withMin) : withMin;
}

function levelTableRow<T extends { level: number }>(rows: T[], context: ScalingResolutionContext): T | undefined {
  const level = context.classLevel ?? context.level;
  if (level == null || !Array.isArray(rows)) return undefined;
  return rows.reduce<T | undefined>((best, row) =>
    row.level <= level && (!best || row.level > best.level) ? row : best, undefined);
}

export function resolveScalingValueInContext(value: ScalingValue | undefined, context: ScalingResolutionContext): number | null {
  if (!value) return null;
  if (value.kind === "fixed") return value.value;
  if (value.kind === "ability_mod") {
    const score = context.scores?.[value.ability] ?? 10;
    const mod = Math.floor((score - 10) / 2);
    return clampScalingValue(mod * (value.multiplier ?? 1) + (value.add ?? 0), value);
  }
  if (value.kind === "proficiency_bonus") {
    if (context.level == null) return null;
    const total = proficiencyBonus(context.level) * (value.multiplier ?? 1);
    return clampScalingValue(total, value);
  }
  if (value.kind === "character_level") {
    if (context.level == null) return null;
    const total = context.level * (value.multiplier ?? 1);
    return clampScalingValue(total, value);
  }
  // Class levels never fall back to the character level: for a multiclass character that would
  // silently over-count. An effect with no owning class resolves to nothing instead.
  if (value.kind === "class_level") {
    if (context.classLevel == null) return null;
    const total = context.classLevel * (value.multiplier ?? 1);
    return clampScalingValue(total, value);
  }
  if (value.kind === "half_character_level" || value.kind === "half_class_level") {
    const level = value.kind === "half_class_level" ? context.classLevel : context.level;
    if (level == null) return null;
    const raw = level / 2;
    const total = value.round === "up" ? Math.ceil(raw) : Math.floor(raw);
    return clampScalingValue(total, value);
  }
  if (value.kind === "level_table") return levelTableRow(value.rows, context)?.value ?? null;
  return null;
}

export function resolveScalingDiceInContext(
  value: ScalingDice | undefined,
  context: ScalingResolutionContext
): string | null {
  if (!value) return null;
  if (value.kind === "fixed") return "dice" in value ? value.dice : null;
  if (value.kind === "per_scalar") {
    const scalar = resolveScalingValueInContext(value.scalar, context);
    return scalar != null && scalar > 0 ? `${scalar}${value.die}` : null;
  }
  if (value.kind === "dice_level_table") return levelTableRow(value.rows, context)?.dice ?? null;
  return null;
}
