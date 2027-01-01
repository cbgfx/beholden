import type { AbilKey, GrantedSpellCast, ResourceCounter, TaggedItem } from "@/views/character/CharacterSheetTypes";
import type {
  ModifierEffect,
  ParsedFeatureEffects,
  ProficiencyGrantEffect,
  ScalingValue,
  SpellChoiceEffect,
  SpeedEffect,
} from "@/domain/character/featureEffects";
import {
  type EffectStateContext,
  isEffectActive,
  resolveScalingValueInContext,
} from "./parseFeatureEffectsDerivedHelpers";

export { keepApplicableEffects } from "./parseFeatureEffectsDerivedHelpers";
export {
  averageDice,
  canAddAbilityModifierToExtraAttackDamageFromEffects,
  canUseWeaponForBonusAttackFromEffects,
  collectSensesFromEffects,
  deriveAttackAbilityOverrideFromEffects,
  deriveAttackDamageBonusFromEffects,
  deriveAttackDamageDiceOverrideFromEffects,
  deriveAttackRollBonusFromEffects,
  deriveModifierStateFromEffects,
  deriveUnarmoredDefenseFromEffects,
} from "./parseFeatureEffectsDerived.attacks";

export function buildGrantedSpellDataFromEffects(
  parsed: ParsedFeatureEffects[],
  scores: Record<AbilKey, number | null>,
  level?: number | null,
  /** The class's own counters (Focus Points). A spell can be paid from one of those too. */
  classResources: ResourceCounter[] = [],
): { spells: GrantedSpellCast[]; resources: ResourceCounter[] } {
  const spells: GrantedSpellCast[] = [];

  const resolveScalingValue = (value: ScalingValue | undefined, classLevel?: number | null): number | null =>
    resolveScalingValueInContext(value, { scores, level, classLevel });

  const resourceByKey = new Map<string, ResourceCounter>();

  for (const parsedFeature of parsed) {
    for (const effect of parsedFeature.effects) {
      if (effect.type === "resource_grant") {
        const max = resolveScalingValue(effect.max, effect.source.progressionLevel);
        if (max == null) continue;
        const reset =
          effect.reset === "short_rest" ? "S"
          : effect.reset === "long_rest" ? "L"
          : effect.reset === "short_or_long_rest" ? "SL"
          : "L";
        const progressionLevel = effect.source.progressionLevel ?? level ?? 0;
        const displayRoll = effect.displayRolls
          ?.filter((roll) => roll.level <= progressionLevel)
          .sort((a, b) => b.level - a.level)[0]?.formula;
        resourceByKey.set(effect.resourceKey, {
          displayRoll: displayRoll ?? resourceByKey.get(effect.resourceKey)?.displayRoll,
          key: effect.resourceKey,
          name: effect.label,
          current: max,
          max,
          reset,
          restoreAmount:
            effect.restoreAmount === "all" || effect.restoreAmount === "one"
              ? effect.restoreAmount
              : undefined,
          actionType: effect.actionType,
        });
      }
    }
  }

  for (const parsedFeature of parsed) {
    for (const effect of parsedFeature.effects) {
      if (effect.type !== "spell_grant") continue;
      if (effect.requiredLevel != null && level != null && level < effect.requiredLevel) continue;
      if (effect.mode === "free_cast" && effect.resourceKey) {
        const granted = resourceByKey.get(effect.resourceKey);
        const wanted = effect.resourceKey.replace(/_/g, "-");
        const resource = granted ?? classResources.find((entry) => entry.key.split(":").pop() === wanted);
        if (!resource) continue;
        spells.push({
          key: `granted-spell:${resource.key}`,
          spellName: effect.spellName,
          spellId: effect.spellId,
          ability: effect.ability,
          sourceName: effect.source.name,
          mode: "limited",
          note: !granted && effect.riderSummary ? `${effect.riderSummary} No spell slot required.` : `Free cast ${resource.max} time${resource.max === 1 ? "" : "s"} per ${resource.reset === "S" ? "Short Rest" : resource.reset === "SL" ? "Short or Long Rest" : "Long Rest"}. No spell slot required.`,
          resourceKey: resource.key,
          reset: resource.reset,
        });
        continue;
      }

      if (effect.mode === "at_will") {
        spells.push({
          key: effect.id,
          spellName: effect.spellName,
          spellId: effect.spellId,
          ability: effect.ability,
          sourceName: effect.source.name,
          mode: "at_will",
          note: effect.riderSummary ?? "",
        });
        continue;
      }

      if (effect.mode === "known") {
        const isCantrip = /\bcantrip\b/i.test(effect.summary ?? "") || effect.requiredLevel === 0;
        spells.push({
          key: effect.id,
          spellName: effect.spellName,
          spellId: effect.spellId,
          ability: effect.ability,
          sourceName: effect.source.name,
          mode: "known",
          note: effect.riderSummary
            ? `${isCantrip ? "Known cantrip." : "Known spell."} ${effect.riderSummary}`
            : (isCantrip ? "Known cantrip." : "Known spell."),
        });
        continue;
      }

      if (effect.mode === "always_prepared") {
        spells.push({
          key: effect.id,
          spellName: effect.spellName,
          spellId: effect.spellId,
          ability: effect.ability,
          sourceName: effect.source.name,
          mode: "always_prepared",
          note: effect.riderSummary ? `Always prepared. ${effect.riderSummary}` : "Always prepared.",
        });
        continue;
      }

      // "expanded_list" spells (e.g. a Warlock patron's Expanded Spell List) aren't a free grant --
      // they widen the pool of spells a player can pick from when learning/preparing spells
      // normally, so they're surfaced through the actual spell-choice picker (see
      // getExpandedSpellListNames) rather than listed here as something already possessed.
    }
  }

  return { spells, resources: Array.from(resourceByKey.values()) };
}

export function collectTaggedGrantsFromEffects(parsed: ParsedFeatureEffects[]): {
  armor: TaggedItem[];
  weapons: TaggedItem[];
  tools: TaggedItem[];
  skills: TaggedItem[];
  expertise: TaggedItem[];
  saves: TaggedItem[];
  languages: TaggedItem[];
} {
  const result = {
    armor: [] as TaggedItem[],
    weapons: [] as TaggedItem[],
    tools: [] as TaggedItem[],
    skills: [] as TaggedItem[],
    expertise: [] as TaggedItem[],
    saves: [] as TaggedItem[],
    languages: [] as TaggedItem[],
  };

  for (const parsedFeature of parsed) {
    for (const effect of parsedFeature.effects) {
      if (effect.type === "proficiency_grant" && effect.grants?.length) {
        const target =
          effect.expertise ? result.expertise
          : effect.category === "armor" ? result.armor
          : effect.category === "weapon" ? result.weapons
          : effect.category === "tool" ? result.tools
          : effect.category === "skill" ? result.skills
          : effect.category === "saving_throw" ? result.saves
          : effect.category === "language" ? result.languages
          : null;
        if (!target) continue;
        for (const name of effect.grants) target.push({ name, source: effect.source.name, weaponFilter: effect.weaponFilter,
          ...(effect.source.rawFeatureId ? { featureId: effect.source.rawFeatureId, sourceKey: `classfeature:${effect.source.rawFeatureId}` } : {}) });
      }
      if (effect.type === "weapon_mastery" && effect.grants?.length) {
        for (const name of effect.grants) result.weapons.push({ name, source: effect.source.name,
          ...(effect.source.rawFeatureId ? { featureId: effect.source.rawFeatureId, sourceKey: `classfeature:${effect.source.rawFeatureId}` } : {}) });
      }
    }
  }

  return result;
}

export function collectSpellChoicesFromEffects(parsed: ParsedFeatureEffects[]): SpellChoiceEffect[] {
  const result: SpellChoiceEffect[] = [];
  for (const parsedFeature of parsed) {
    for (const effect of parsedFeature.effects) {
      if (effect.type === "spell_choice") result.push(effect);
    }
  }
  return result;
}

export function collectProficiencyChoiceEffectsFromEffects(parsed: ParsedFeatureEffects[]): ProficiencyGrantEffect[] {
  const result: ProficiencyGrantEffect[] = [];
  for (const parsedFeature of parsed) {
    for (const effect of parsedFeature.effects) {
      if (effect.type !== "proficiency_grant" || !effect.choice || effect.choice.count.kind !== "fixed") continue;
      result.push(effect);
    }
  }
  return result;
}

/** Whether a choice that needs a proficiency first ("if you already have it, choose another") applies. */
export function isProficiencyChoiceOffered(choice: ProficiencyGrantEffect, owned: Iterable<string>): boolean {
  const needed = choice.choice?.ifProficient?.trim().toLowerCase();
  if (!needed) return true;
  for (const name of owned) if (name.trim().toLowerCase() === needed) return true;
  return false;
}

/**
 * "One *other* type of tool": leaves out what the same features grant anyway, so the replacement for
 * Calligrapher's Supplies can't be spent on the Cartographer's Tools that come with it.
 */
export function withoutGrantedOptions(choice: ProficiencyGrantEffect, parsed: ParsedFeatureEffects[]): ProficiencyGrantEffect {
  if (!choice.choice?.ifProficient || !choice.choice.options) return choice;
  const granted = new Set(collectTaggedGrantsFromEffects(parsed).tools.map((tool) => tool.name.toLowerCase()));
  return { ...choice, choice: { ...choice.choice, options: choice.choice.options.filter((option) => !granted.has(option.toLowerCase())) } };
}

/** Anyone can attune to three magic items; some class features raise that. */
export const ATTUNEMENT_LIMIT = 3;

export function deriveAttunementLimitFromEffects(parsed: ParsedFeatureEffects[]): number {
  let limit = ATTUNEMENT_LIMIT;
  for (const effect of parsed.flatMap((feature) => feature.effects)) {
    if (effect.type !== "modifier" || effect.target !== "attunement_limit" || effect.mode !== "set_minimum") continue;
    limit = Math.max(limit, resolveScalingValueInContext(effect.amount, { classLevel: effect.source.progressionLevel }) ?? 0);
  }
  return limit;
}

export function collectDefensesFromEffects(parsed: ParsedFeatureEffects[], opts?: EffectStateContext): {
  resistances: string[];
  damageImmunities: string[];
  conditionImmunities: string[];
} {
  const resistances = new Set<string>();
  const damageImmunities = new Set<string>();
  const conditionImmunities = new Set<string>();

  for (const parsedFeature of parsed) {
    for (const effect of parsedFeature.effects) {
      if (effect.type !== "defense") continue;
      if (!isEffectActive(effect, opts)) continue;
      if (effect.mode === "damage_resistance") {
        effect.targets.forEach((target) => resistances.add(target));
      }
      if (effect.mode === "damage_immunity") {
        effect.targets.forEach((target) => damageImmunities.add(target));
      }
      if (effect.mode === "condition_immunity") {
        effect.targets.forEach((target) => conditionImmunities.add(target));
      }
    }
  }

  return {
    resistances: Array.from(resistances),
    damageImmunities: Array.from(damageImmunities),
    conditionImmunities: Array.from(conditionImmunities),
  };
}

export function deriveSpeedBonusFromEffects(
  parsed: ParsedFeatureEffects[],
  opts?: { armorState?: "any" | "no_armor" | "not_heavy"; raging?: boolean; level?: number | null },
): number {
  let total = 0;
  for (const parsedFeature of parsed) {
    for (const effect of parsedFeature.effects) {
      if (effect.type !== "speed" || effect.mode !== "bonus") continue;
      if (!isEffectActive(effect, opts)) continue;
      const amount = effect.amount;
      total += resolveScalingValueInContext(amount, { level: opts?.level, classLevel: effect.source.progressionLevel }) ?? 0;
    }
  }
  return total;
}

export function collectMovementModesFromEffects(
  parsed: ParsedFeatureEffects[],
  opts?: { baseWalkSpeed?: number; raging?: boolean; armorState?: "any" | "no_armor" | "not_heavy" }
): Array<{ mode: Exclude<SpeedEffect["movementMode"], "walk" | undefined>; speed: number | null }> {
  const bestByMode = new Map<Exclude<SpeedEffect["movementMode"], "walk" | undefined>, number | null>();

  for (const parsedFeature of parsed) {
    for (const effect of parsedFeature.effects) {
      if (effect.type !== "speed" || effect.mode !== "grant_mode" || !effect.movementMode || effect.movementMode === "walk") continue;
      if (!isEffectActive(effect, opts)) continue;
      const mode = effect.movementMode;
      const amount = effect.amount;
      const resolved =
        amount?.kind === "fixed" ? amount.value
        : amount?.kind === "named_progression" && amount.key === "equal_to_speed" ? (opts?.baseWalkSpeed ?? null)
        : null;
      const existing = bestByMode.get(mode);
      if (existing == null || (resolved != null && resolved > existing)) bestByMode.set(mode, resolved);
    }
  }

  return Array.from(bestByMode.entries()).map(([mode, speed]) => ({ mode, speed }));
}

export function deriveArmorClassBonusFromEffects(
  parsed: ParsedFeatureEffects[],
  opts?: {
    armorEquipped?: boolean;
    armorCategory?: "light" | "medium" | "heavy" | "shield" | "none";
    dualWielding?: boolean;
    level?: number | null;
    scores?: Partial<Record<AbilKey, number | null>>;
  }
): number {
  let total = 0;
  for (const parsedFeature of parsed) {
    for (const effect of parsedFeature.effects) {
      if (effect.type !== "armor_class" || effect.mode !== "bonus") continue;
      const gateArmorState = effect.gate?.armorState ?? "any";
      if (gateArmorState === "not_unarmored" && !opts?.armorEquipped) continue;
      if (gateArmorState === "no_armor" && opts?.armorEquipped) continue;
      if (effect.gate?.equipmentState === "dual_wielding" && !opts?.dualWielding) continue;
      if (effect.gate?.notes?.startsWith("medium_armor_dex_cap:")) {
        if (opts?.armorCategory !== "medium") continue;
        const minimumDex = Number(effect.gate.notes.split(":")[1] ?? 0);
        const dexScore = opts?.scores?.dex ?? 10;
        if (dexScore < minimumDex) continue;
      }
      const resolved = resolveScalingValueInContext(effect.bonus, { level: opts?.level, classLevel: effect.source.progressionLevel, scores: opts?.scores });
      if (resolved != null) total += resolved;
    }
  }
  return total;
}

export function deriveHitPointMaxBonusFromEffects(
  parsed: ParsedFeatureEffects[],
  opts?: { level?: number | null; scores?: Partial<Record<AbilKey, number | null>> }
): number {
  let total = 0;
  for (const parsedFeature of parsed) {
    for (const effect of parsedFeature.effects) {
      if (effect.type !== "hit_points" || effect.mode !== "max_bonus") continue;
      if (
        !("kind" in effect.amount)
        || effect.amount.kind === "per_scalar"
        || effect.amount.kind === "dice_level_table"
        || ("dice" in effect.amount)
      ) continue;
      const resolved = resolveScalingValueInContext(effect.amount, { level: opts?.level, classLevel: effect.source.progressionLevel, scores: opts?.scores });
      if (resolved != null) total += resolved;
    }
  }
  return total;
}

export function deriveModifierBonusFromEffects(
  parsed: ParsedFeatureEffects[],
  target: ModifierEffect["target"],
  opts?: {
    appliesTo?: string;
    level?: number | null;
    scores?: Partial<Record<AbilKey, number | null>>;
    raging?: boolean;
  }
): number {
  let total = 0;
  for (const parsedFeature of parsed) {
    for (const effect of parsedFeature.effects) {
      if (effect.type !== "modifier" || effect.target !== target || effect.mode !== "bonus") continue;
      if (!isEffectActive(effect, { raging: opts?.raging })) continue;
      if (effect.appliesTo?.length && opts?.appliesTo && !effect.appliesTo.some((value) => value.toLowerCase() === opts.appliesTo?.toLowerCase())) continue;
      if (effect.appliesTo?.length && !opts?.appliesTo) continue;
      const resolved = resolveScalingValueInContext(effect.amount, { level: opts?.level, classLevel: effect.source.progressionLevel, scores: opts?.scores });
      if (resolved != null) total += resolved;
    }
  }
  return total;
}

