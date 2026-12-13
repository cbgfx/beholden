import type { AbilKey } from "@/views/character/CharacterSheetTypes";
import { proficiencyBonus } from "@/views/character/CharacterSheetUtils";
import type { AttackEffect, FeatureEffect, ScalingValue, WeaponFilter } from "@/domain/character/featureEffects";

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
  const armorState = effect.gate?.armorState ?? "any";
  if (armorState === "no_armor" && opts?.armorState !== "no_armor") return false;
  if (armorState === "not_heavy" && opts?.armorState !== "not_heavy" && opts?.armorState !== "no_armor") return false;
  return true;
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
    return clampScalingValue(mod, value);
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
