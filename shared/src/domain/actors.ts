export type SharedAbilityKey = "str" | "dex" | "con" | "int" | "wis" | "cha";

export type SharedConditionInstance = {
  key: string;
  casterId?: string | null;
  /** Ability the caster picked when applying the condition (Hex). Set only when its spell asks for one. */
  hexAbility?: SharedAbilityKey;
  /** Identifies a specific concentration session — lets a dependent condition (e.g. Hexed, Marked)
   * be tied to the exact casting it came from, not just its caster. */
  concentrationId?: string | null;
  [k: string]: unknown;
};

export interface SharedPolymorphCondition extends SharedConditionInstance {
  key: "polymorphed";
  polymorphName?: string;
  polymorphMonsterId?: string | null;
  /** Edition the form was picked from. Absent on forms saved before it was recorded. */
  polymorphMonsterRuleset?: "5e" | "5.5e" | null;
  originalAcBonus?: number;
  originalHpMaxBonus?: number;
  originalHpCurrent?: number | null;
}

export interface SharedDeathSaves {
  success: number;
  fail: number;
}

interface SharedAbilityScoreOverrides {
  str?: number | undefined;
  dex?: number | undefined;
  con?: number | undefined;
  int?: number | undefined;
  wis?: number | undefined;
  cha?: number | undefined;
}

export interface SharedCombatOverrides {
  tempHp: number;
  acBonus: number;
  hpMaxBonus: number;
  inspiration?: boolean;
  abilityScores?: SharedAbilityScoreOverrides | undefined;
  /** Manual sheet bonuses selected to survive a long rest. */
  permanent?: {
    acBonus?: boolean | undefined;
    hpMaxBonus?: boolean | undefined;
    abilityScores?: boolean | undefined;
  } | undefined;
}

function isPolymorphCondition(condition: SharedConditionInstance | null | undefined): condition is SharedPolymorphCondition {
  return condition?.key === "polymorphed";
}

export function getPolymorphCondition(
  conditions: readonly SharedConditionInstance[] | null | undefined
): SharedPolymorphCondition | null {
  const condition = (conditions ?? []).find(isPolymorphCondition);
  return condition ?? null;
}

/** Keep the original body when replacing an active form. */
export function polymorphOriginalStats(
  active: SharedPolymorphCondition | null | undefined,
  hpCurrent: number | null,
  overrides: { acBonus?: number; hpMaxBonus?: number },
) {
  return {
    originalAcBonus: active?.originalAcBonus ?? Math.trunc(overrides.acBonus ?? 0),
    originalHpMaxBonus: active?.originalHpMaxBonus ?? Math.trunc(overrides.hpMaxBonus ?? 0),
    originalHpCurrent: active?.originalHpCurrent === undefined ? hpCurrent : active.originalHpCurrent,
  };
}

export type SharedPolymorphRevert = {
  /** Overrides with the form's AC and HP-maximum bonuses replaced by the ones it covered up. */
  overrides: SharedCombatOverrides;
  /** The remaining conditions, with "polymorphed" removed. */
  conditions: SharedConditionInstance[];
  /** Hit points the actor had when it assumed the form. */
  originalHpCurrent: number;
};

/**
 * Undo a polymorph.
 *
 * The condition carries the AC bonus, HP maximum bonus and hit points the form replaced, so ending
 * it means putting those back and only then dropping the condition. Filtering the condition out on
 * its own -- the tempting one-liner -- leaves the actor permanently wearing the form's numbers.
 *
 * Returns null when the actor isn't polymorphed.
 */
export function resolvePolymorphRevert(actor: {
  overrides?: SharedCombatOverrides | null;
  conditions?: readonly SharedConditionInstance[] | null;
}): SharedPolymorphRevert | null {
  const polymorph = getPolymorphCondition(actor.conditions);
  if (!polymorph) return null;
  const overrides = actor.overrides ?? { tempHp: 0, acBonus: 0, hpMaxBonus: 0 };
  return {
    overrides: {
      ...overrides,
      acBonus: Math.floor(Number(polymorph.originalAcBonus ?? 0) || 0),
      hpMaxBonus: Math.floor(Number(polymorph.originalHpMaxBonus ?? 0) || 0),
    },
    conditions: (actor.conditions ?? []).filter((condition) => !isPolymorphCondition(condition)),
    originalHpCurrent: Math.max(0, Number(polymorph.originalHpCurrent ?? 0) || 0),
  };
}

/**
 * Overrides after a Long Rest: temporary HP is gone, and a manual sheet bonus survives only when it
 * was marked permanent. Shared so the player's own rest and the DM's party-wide one agree on which
 * bonuses a night's sleep is allowed to erase.
 */
export function overridesAfterLongRest(
  current: SharedCombatOverrides | null | undefined,
): SharedCombatOverrides {
  const overrides = current ?? { tempHp: 0, acBonus: 0, hpMaxBonus: 0 };
  const permanent = overrides.permanent ?? {};
  return {
    tempHp: 0,
    acBonus: permanent.acBonus ? overrides.acBonus : 0,
    hpMaxBonus: permanent.hpMaxBonus ? overrides.hpMaxBonus : 0,
    // Spread rather than assigned: under exactOptionalPropertyTypes an absent flag and one set to
    // undefined are different things, and writing the key unconditionally would be the latter.
    ...(overrides.inspiration === undefined ? {} : { inspiration: overrides.inspiration }),
    abilityScores: permanent.abilityScores ? { ...(overrides.abilityScores ?? {}) } : {},
    ...(Object.values(permanent).some(Boolean) ? { permanent } : {}),
  };
}

export interface SharedDamageableActor {
  hpCurrent: number | null | undefined;
  overrides: SharedCombatOverrides | null | undefined;
  conditions?: readonly SharedConditionInstance[] | null;
}

export interface SharedHealableActor {
  hpCurrent: number | null | undefined;
  hpMax: number | null | undefined;
  overrides: SharedCombatOverrides | null | undefined;
}

export interface ResolvedHpChange {
  hpCurrent: number;
  overrides: SharedCombatOverrides;
  conditions?: SharedConditionInstance[];
}

/**
 * Authoritative damage resolution: temp HP absorbs damage before real HP does, and a
 * polymorphed creature reverts (rather than dying) once damage exceeds its temporary form's HP.
 * Callers on both server and client should resolve damage through this single implementation —
 * computing it independently client-side and persisting the result invites a race where a
 * concurrent temp-HP change (e.g. a player granting themselves temp HP) isn't reflected in the
 * numbers actually saved.
 */
export function resolveActorDamage(actor: SharedDamageableActor, amount: number): ResolvedHpChange | null {
  if (actor.hpCurrent == null || amount <= 0) return null;

  const overrides = actor.overrides ?? { tempHp: 0, acBonus: 0, hpMaxBonus: 0 };
  const tempHp = Math.max(0, Number(overrides.tempHp ?? 0) || 0);
  const fromTemp = Math.min(tempHp, Math.max(0, amount));
  const nextTemp = tempHp - fromTemp;
  const remaining = Math.max(0, amount - fromTemp);
  const currentHp = Math.max(0, Number(actor.hpCurrent ?? 0) || 0);
  const polymorph = getPolymorphCondition(actor.conditions);

  if (!polymorph) {
    return {
      hpCurrent: Math.max(0, currentHp - remaining),
      overrides: { ...overrides, tempHp: nextTemp },
    };
  }

  if (remaining < currentHp) {
    return {
      hpCurrent: currentHp - remaining,
      overrides: { ...overrides, tempHp: nextTemp },
    };
  }

  const overflow = remaining - currentHp;
  const restoredHp = typeof polymorph.originalHpCurrent === "number" ? polymorph.originalHpCurrent : 0;
  const nextConditions = (actor.conditions ?? []).filter((condition) => condition.key !== "polymorphed");
  return {
    hpCurrent: Math.max(0, restoredHp - overflow),
    overrides: {
      ...overrides,
      tempHp: nextTemp,
      acBonus: Number(polymorph.originalAcBonus ?? 0),
      hpMaxBonus: Number(polymorph.originalHpMaxBonus ?? 0),
    },
    conditions: nextConditions,
  };
}

/**
 * The most hit points an actor can have right now: its maximum with the hit point bonus on top. The
 * bonus may be negative (a life drain); the maximum never drops below one. Every write of current
 * hit points stops here, so a bonus that ends cannot leave someone above their maximum.
 */
export function effectiveMaxHp(hpMax: number, overrides?: { hpMaxBonus?: number | undefined } | null): number {
  const bonus = Number(overrides?.hpMaxBonus ?? 0);
  return Math.max(1, Number(hpMax) + (Number.isFinite(bonus) ? bonus : 0));
}

/** Authoritative healing resolution: clamps to (base max + any hpMaxBonus override). */
export function resolveActorHealing(actor: SharedHealableActor, amount: number): ResolvedHpChange | null {
  if (actor.hpCurrent == null || amount <= 0) return null;

  const overrides = actor.overrides ?? { tempHp: 0, acBonus: 0, hpMaxBonus: 0 };
  const max = actor.hpMax == null ? null : effectiveMaxHp(actor.hpMax, overrides);
  const hpCurrent = max == null
    ? actor.hpCurrent + amount
    : Math.min(max, actor.hpCurrent + amount);

  return {
    hpCurrent,
    overrides: { ...overrides, tempHp: Math.max(0, Number(overrides.tempHp ?? 0) || 0) },
  };
}
