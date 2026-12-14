// server/src/lib/schemas.ts
// Shared Zod schemas reused across multiple route files.
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";

/** Required, normalized display name used by Binder and other named entities. */
export const EntityNameSchema = z.string().trim().min(1).max(160);

/** A condition applied to a combatant or player. */
export const ConditionInstanceSchema = z.object({
  key: z.string().trim().min(1).max(64).regex(/^[a-z0-9_ -]+$/i).transform((value) => {
    const key = value.toLowerCase().replace(/[ -]+/g, "_");
    if (key === "hex") return "hexed";
    if (key === "concentrating") return "concentration";
    return key;
  }),
  casterId: z.string().trim().min(1).max(160).nullable().optional(),
  hexAbility: z.enum(["str", "dex", "con", "int", "wis", "cha"]).optional(),
  /** Identifies a specific concentration session, so a dependent condition (e.g. Hexed, Marked)
   * can be tied to the exact casting it came from rather than just its caster — see
   * combatTransitions.ts's ensureConcentrationId/detectEndedConcentration/removeConditionsOwnedBy. */
  concentrationId: z.string().trim().min(1).max(160).nullable().optional(),
  expiresAtRound: z.number().int().min(1).max(100_000).nullable().optional(),
}).passthrough().transform(({ casterName: _casterName, sourceName: _sourceName, ...condition }) => condition);

export function sameConditions(left: readonly object[], right: readonly object[]): boolean {
  const withoutDisplayNames = (conditions: readonly object[]) => conditions.map((condition) => {
    const { casterName: _casterName, sourceName: _sourceName, ...stored } = condition as Record<string, unknown>;
    return stored;
  });
  return isDeepStrictEqual(withoutDisplayNames(left), withoutDisplayNames(right));
}

/** Per-attack stat overrides keyed by attack name. */
export const AttackOverrideSchema = z.record(
  z.string(),
  z.object({
    toHit: z.number().optional(),
    damage: z.string().optional(),
    damageType: z.string().optional(),
  }).passthrough()
).nullable();

/** Temporary HP / AC bonus / HP max bonus for a combatant or player. */
const AbilityScoreOverridesSchema = z.object({
  str: z.number().int().min(-30).max(30).optional(),
  dex: z.number().int().min(-30).max(30).optional(),
  con: z.number().int().min(-30).max(30).optional(),
  int: z.number().int().min(-30).max(30).optional(),
  wis: z.number().int().min(-30).max(30).optional(),
  cha: z.number().int().min(-30).max(30).optional(),
});

export const OverridesSchema = z.object({
  tempHp: z.number().default(0),
  acBonus: z.number().default(0),
  hpMaxBonus: z.number().default(0),
  inspiration: z.boolean().default(false),
  abilityScores: AbilityScoreOverridesSchema.optional(),
  permanent: z.object({
    acBonus: z.boolean().optional(),
    hpMaxBonus: z.boolean().optional(),
    abilityScores: z.boolean().optional(),
  }).optional(),
});
