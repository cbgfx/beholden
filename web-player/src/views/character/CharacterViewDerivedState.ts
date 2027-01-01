import type { AbilKey, CharacterData, ProficiencyMap, ResourceCounter } from "@/views/character/CharacterSheetTypes";
import { hasZeroSpeedCondition, itemModifierBonus, SLOW_SPEED_PENALTY } from "@beholden/shared/domain";
import type { ItemModifierTarget } from "@beholden/shared/domain/items";
import {
  applyItemAbilityScoreOverrides,
  buildAbilityScoreExplanations,
  collectClassResources,
  collectUnlimitedResources,
  coalesceSharedClassResources,
  isInventoryItemActiveForCharacterEffects,
  mergeResourceState,
  normalizeProficiencies,
  getPrimaryCharacterClassEntry,
  stripEditionTag,
  XP_TO_LEVEL,
  type EditableSheetOverrideField,
} from "@/views/character/CharacterViewHelpers";
import {
  buildAppliedCharacterFeatures,
  buildDisplayPlayerFeatures,
  buildPreparedSpellProgressionGrants,
} from "@/domain/character/characterFeatures";
import { applyExtraFeatAbilityScores } from "@/domain/character/extraFeatAbilityScores";
import {
  buildGrantedSpellDataFromEffects,
  collectDefensesFromEffects,
  collectMovementModesFromEffects,
  collectSensesFromEffects,
  collectTaggedGrantsFromEffects,
  deriveArmorClassBonusFromEffects,
  deriveAttackDamageBonusFromEffects,
  deriveHitPointMaxBonusFromEffects,
  deriveModifierBonusFromEffects,
  deriveSpeedBonusFromEffects,
  deriveUnarmoredDefenseFromEffects,
  keepApplicableEffects,
  parseFeatureEffects,
  type ParseFeatureEffectsInput,
} from "@/domain/character/parseFeatureEffects";
import {
  abilityMod,
  getInitiativeBonus,
  normalizeAbilityKey,
  normalizeResourceKey,
  normalizeSpellTrackingKey,
  proficiencyBonus,
} from "@/views/character/CharacterSheetUtils";
import {
  getEquipState,
  hasArmorProficiency,
  hasStealthDisadvantage,
  isArmorItem,
  isRangedWeapon,
  isShieldItem,
  isWeaponItem,
  requiresTwoHands,
} from "@/views/character/inventory/CharacterInventory";
import { getPreparedSpellCount, usesFlexiblePreparedSpells } from "@/views/character-creator/utils/CharacterCreatorUtils";
import {
  buildClassFeatureCantripDamageBonuses,
  buildInvocationSpellDamageBonuses,
  buildModifierStateMaps,
  buildPassiveScores,
  buildSkillBonuses,
  buildSaveBonuses,
  buildTransformedCombatStats,
} from "@/views/character/CharacterViewDerivedComputations";
import type { CharacterViewDerivedState, CharacterViewDerivedStateArgs } from "@/views/character/CharacterViewDerivedTypes";
import type { AppliedCharacterFeatureEntry } from "@/domain/character/characterFeatures";
import type { TaggedItem } from "@/views/character/CharacterSheetTypes";
import type { CharacterClassDetailSelection, ClassRestDetail } from "@/views/character/CharacterViewHelpers";
import { deriveMulticlassSpellSlots } from "@/domain/character/multiclassSpellcasting";
import { preparedSpellKeys, preparedSpellKeysByClass } from "@beholden/shared/domain/spellPreparation";
import { hitDicePools, type HitDicePool, type HitDiceSpent } from "@beholden/shared/domain/hitDice";
import { getExhaustionHpMaxMultiplier, hasExhaustionAbilityCheckDisadvantage, hasExhaustionAttackAndSaveDisadvantage } from "@/views/character/combat/CharacterExhaustion";

function emptyProficiencyMap(): ProficiencyMap {
  return {
    skills: [], expertise: [], saves: [], armor: [], weapons: [], weaponMasteries: [], tools: [], languages: [],
    spells: [], invocations: [], maneuvers: [], metamagic: [], infusions: [], plans: [],
  };
}

/** Fixed class proficiencies are canonical class facts. Reconcile them at read time so
 * older or partially saved characters cannot lose armor/weapon/save proficiency. */
export function mergeFixedClassProficiencies(
  stored: ProficiencyMap | undefined,
  classDetail: ClassRestDetail | null,
): ProficiencyMap | undefined {
  if (!stored && !classDetail) return undefined;
  const merged = stored
    ? Object.fromEntries(Object.entries(stored).map(([key, values]) => [key, [...values]])) as unknown as ProficiencyMap
    : emptyProficiencyMap();
  if (!classDetail) return merged;

  const add = (target: TaggedItem[], name: string) => {
    const trimmed = name.trim();
    if (!trimmed || target.some((entry) => entry.name.trim().toLowerCase() === trimmed.toLowerCase())) return;
    target.push({ name: trimmed, source: classDetail.name });
  };
  const split = (value: string | null | undefined) => String(value ?? "").split(",").map((entry) => entry.trim()).filter(Boolean);
  const armor = classDetail.proficiencies?.armor ?? split(classDetail.armor);
  const weapons = classDetail.proficiencies?.weapons ?? split(classDetail.weapons);
  for (const name of armor) add(merged.armor, name);
  for (const name of weapons) add(merged.weapons, name);
  for (const name of classDetail.proficiencies?.tools?.fixed ?? []) add(merged.tools, name);
  for (const name of classDetail.proficiencies?.savingThrows ?? []) add(merged.saves, name);
  return merged;
}

export function mergeAllClassProficiencies(
  stored: ProficiencyMap | undefined,
  selections: CharacterClassDetailSelection[],
): ProficiencyMap | undefined {
  if (selections.length === 0) return stored;
  let merged = mergeFixedClassProficiencies(stored, selections[0]!.detail);
  for (const selection of selections.slice(1)) {
    const grants = selection.detail.multiclass;
    if (!grants) continue;
    merged ??= emptyProficiencyMap();
    const add = (target: TaggedItem[], name: string) => {
      const trimmed = String(name ?? "").trim();
      if (!trimmed || target.some((entry) => entry.name.trim().toLowerCase() === trimmed.toLowerCase())) return;
      target.push({ name: trimmed, source: selection.detail.name });
    };
    for (const name of grants.armor ?? []) add(merged.armor, name);
    for (const name of grants.weapons ?? []) add(merged.weapons, name);
    for (const name of grants.tools?.fixed ?? []) add(merged.tools, name);
  }
  return merged;
}

/**
 * Hit dice pools: each die size's maximum from the class levels, less what was spent. A character
 * whose class details are not loaded falls back to its stored die (`fallbackDie`) at its level.
 */
export function buildHitDicePools(
  selections: CharacterClassDetailSelection[],
  spent?: HitDiceSpent | null,
  fallback?: { die: number | null; level: number },
): HitDicePool[] {
  const maximumByDie = new Map<number, number>();
  for (const { entry, detail } of selections) {
    const dieSize = Math.floor(Number(detail.hd));
    if (!Number.isFinite(dieSize) || dieSize <= 0) continue;
    maximumByDie.set(dieSize, (maximumByDie.get(dieSize) ?? 0) + Math.max(0, entry.level));
  }
  const fallbackDie = Math.floor(Number(fallback?.die));
  if (maximumByDie.size === 0 && fallbackDie > 0) maximumByDie.set(fallbackDie, Math.max(0, fallback!.level));
  return hitDicePools(maximumByDie, spent);
}

/** The spells the player picked for one choice of a feat. */
/** Where the picks of one feat's choice can be saved, depending on how the feat was gained. */
function featChoiceKeys(feature: AppliedCharacterFeatureEntry, choiceId: string): string[] {
  const directPrefixes = [
    feature.id.startsWith("levelupfeat:") ? feature.id : null,
    feature.id.startsWith("race-feat:") ? `race:${feature.name}` : null,
    feature.id.startsWith("bg-feat:") ? `bg:${feature.name}` : null,
    feature.id.startsWith("class-feat:") ? `classfeat:${feature.name}` : null,
    feature.id.startsWith("extra-feat:") ? `extra-feat:${feature.name}` : null,
    feature.id.startsWith("extra-feat:") ? `extra:${feature.id.slice("extra-feat:".length)}` : null,
  ].filter((value): value is string => Boolean(value));
  return directPrefixes.map((prefix) => `${prefix}:${choiceId}`);
}

/** The ability of a feat's spells: fixed by the feat, or the one the player picked for it. */
function resolveFeatSpellcastingAbility(feature: AppliedCharacterFeatureEntry, chosenFeatOptions: Record<string, string[]>): AbilKey | null {
  const mechanics = feature.featMechanics;
  const choiceId = mechanics?.spellcastingAbilityFromChoiceId;
  // Many feats name this choice the same, so only this feat's own keys count.
  const picked = choiceId ? featChoiceKeys(feature, choiceId).flatMap((key) => chosenFeatOptions[key] ?? [])[0] : null;
  return normalizeAbilityKey(picked) ?? normalizeAbilityKey(mechanics?.spellcastingAbility);
}

function resolveChosenFeatSpells(args: {
  feature: AppliedCharacterFeatureEntry;
  choiceId: string;
  chosenFeatOptions: Record<string, string[]>;
  knownSpells: TaggedItem[];
}): TaggedItem[] {
  const directKeys = featChoiceKeys(args.feature, args.choiceId);
  const fallbackKeys = Object.keys(args.chosenFeatOptions)
    .filter((key) => key.endsWith(`:${args.choiceId}`));
  // Two feats can share a choice id (Magic Initiate for Cleric and for Wizard), so other keys only
  // count when this feat has no picks under its own.
  const direct = directKeys.flatMap((key) => args.chosenFeatOptions[key] ?? []);
  const selected = direct.length > 0 ? direct : fallbackKeys.flatMap((key) => args.chosenFeatOptions[key] ?? []);
  if (selected.length === 0) return [];

  const selectedKeys = new Set(selected.map((value) => String(value).trim().toLowerCase()));
  return args.knownSpells.filter((spell) =>
    (spell.id && selectedKeys.has(String(spell.id).trim().toLowerCase()))
    || selectedKeys.has(spell.name.trim().toLowerCase()));
}

export function buildCharacterViewDerivedState(args: CharacterViewDerivedStateArgs): CharacterViewDerivedState {
  const currentCharacterData: CharacterData = args.char.characterData ?? {};
  const primaryClassLevel = getPrimaryCharacterClassEntry(currentCharacterData)?.level ?? args.char.level;
  const classSelections = args.classSelections?.length ? args.classSelections : [];
  const classPresentation = classSelections.map(({ entry, detail }) => {
    const selectedSubclass = String(entry.subclass ?? "").trim();
    const subclass = selectedSubclass
      ? detail.subclassDetails?.[selectedSubclass]
        ?? Object.values(detail.subclassDetails ?? {}).find((option) => typeof option !== "string" && option.name === selectedSubclass)
      : null;
    return {
      classEntryId: entry.id,
      className: detail.name || entry.className || "Class",
      classLevel: entry.level,
      subclassName: subclass
        ? (typeof subclass === "string" ? subclass : subclass.name)
        : selectedSubclass || null,
      hitDieSize: Number.isFinite(Number(detail.hd)) ? Number(detail.hd) : null,
    };
  });
  let prof = classSelections.length > 0 ? mergeAllClassProficiencies(
    normalizeProficiencies(currentCharacterData.proficiencies),
    classSelections,
  ) : mergeFixedClassProficiencies(normalizeProficiencies(currentCharacterData.proficiencies), args.classDetail);
  // Characters saved before weaponMasteries existed on ProficiencyMap only have it on the raw
  // top-level chosenWeaponMasteries field (persisted at creation/level-up, previously never read
  // back). Fall back to it here rather than losing their mastery picks until their next re-save.
  if (prof && prof.weaponMasteries.length === 0 && currentCharacterData.chosenWeaponMasteries?.length) {
    prof = { ...prof, weaponMasteries: currentCharacterData.chosenWeaponMasteries };
  }
  // A flat bonus from what is worn or held, and attuned where it has to be (Cloak of Protection,
  // Stone of Good Luck). AC is worked out separately below, as armor and shields count differently.
  const itemBonus = (target: ItemModifierTarget) => (currentCharacterData.inventory ?? [])
    .filter(isInventoryItemActiveForCharacterEffects)
    .reduce((total, item) => total + itemModifierBonus(item.modifiers, target), 0);
  const pb = proficiencyBonus(args.char.level) + itemBonus("proficiency_bonus");
  const hd = currentCharacterData.hd ?? null;
  const hitDieSize = hd ?? args.classDetail?.hd ?? null;
  const hitDicePools = buildHitDicePools(classSelections, currentCharacterData.hitDiceSpent, { die: hitDieSize, level: args.char.level });
  const hitDiceMax = hitDicePools.length > 0 ? hitDicePools.reduce((sum, pool) => sum + pool.max, 0) : Math.max(0, args.char.level);
  const hitDiceCurrent = hitDicePools.length > 0 ? hitDicePools.reduce((sum, pool) => sum + pool.current, 0) : hitDiceMax;
  const getSubclassSpellcasting = ({ entry, detail }: CharacterClassDetailSelection) => {
    const selected = String(entry.subclass ?? "").trim();
    if (!selected) return null;
    const value = detail.subclassDetails?.[selected]
      ?? Object.values(detail.subclassDetails ?? {}).find((option) => typeof option !== "string" && option.name === selected);
    return value && typeof value !== "string" ? value.spellcasting ?? null : null;
  };
  const spellcastingSelections = classSelections.filter((selection) => Boolean(
    selection.detail.spellAbility
    || selection.detail.multiclass?.spellcasting
    || getSubclassSpellcasting(selection),
  ));
  const spellcastingSources = spellcastingSelections
    .map((selection) => {
      const { entry, detail } = selection;
      const subclassSpellcasting = getSubclassSpellcasting(selection);
      return {
      classEntryId: entry.id,
      classId: detail.id,
      className: detail.name,
      classLevel: entry.level,
      subclass: entry.subclass ?? null,
      ability: detail.spellAbility ?? subclassSpellcasting?.ability ?? null,
      slotsReset: detail.slotsReset ?? null,
      contribution: detail.multiclass?.spellcasting?.progression ?? (subclassSpellcasting ? "third" : null),
      };
    });
  const spellSlotState = deriveMulticlassSpellSlots(classSelections);
  const inventory = currentCharacterData.inventory ?? [];
  // The character's bonuses come with the character; they are not kept in its data.
  const overrides = args.char.overrides ?? { tempHp: 0, acBonus: 0, hpMaxBonus: 0 };
  const baseScores: Record<AbilKey, number | null> = {
    str: args.char.strScore,
    dex: args.char.dexScore,
    con: args.char.conScore,
    int: args.char.intScore,
    wis: args.char.wisScore,
    cha: args.char.chaScore,
  };
  const extraFeatAbilityResult = applyExtraFeatAbilityScores(
    baseScores,
    args.extraFeatDetails,
    currentCharacterData.extraFeatAbilityChoices,
  );
  const itemAdjustedScores = applyItemAbilityScoreOverrides(extraFeatAbilityResult.scores, inventory);
  const scores = (() => {
    const next = { ...itemAdjustedScores };
    const abilityScores = overrides.abilityScores;
    if (!abilityScores || typeof abilityScores !== "object") return next;
    // Permanent Buffs is a bonus stacked on top of the score (like AC/HP max
    // bonus), not a replacement -- a +2 buff on an 18 should read 20, not
    // silently reset a magic-item-adjusted score down to 2.
    for (const ability of Object.keys(next) as AbilKey[]) {
      const base = next[ability];
      const bonus = Math.floor(Number(abilityScores[ability]));
      if (base == null || !Number.isFinite(bonus) || bonus === 0) continue;
      next[ability] = Math.max(1, Math.min(30, base + bonus));
    }
    return next;
  })();
  const scoreExplanations = buildAbilityScoreExplanations(
    baseScores,
    scores,
    inventory,
    extraFeatAbilityResult.applications,
  );
  const featureArgs = {
    charData: currentCharacterData,
    characterLevel: args.char.level,
    classLevel: primaryClassLevel,
    classDetail: args.classDetail,
    classSelections,
    raceDetail: args.raceDetail,
    backgroundDetail: args.backgroundDetail,
    bgOriginFeatDetail: args.bgOriginFeatDetail,
    raceFeatDetail: args.raceFeatDetail,
    classFeatDetails: args.classFeatDetails.map((entry) => entry.feat),
    levelUpFeatDetails: args.levelUpFeatDetails,
    invocationDetails: args.invocationDetails,
    extraFeatDetails: args.extraFeatDetails,
  };
  const appliedFeatures = buildAppliedCharacterFeatures(featureArgs);
  const classFeaturesList = buildDisplayPlayerFeatures(featureArgs);
  const spellLinkedResourceKeys = new Set<string>();
  const parsedFeatureEffects = appliedFeatures.map((feature, index) => {
    const parsed = parseFeatureEffects({
      source: { id: `feature:${index}:${feature.id}`, kind: feature.kind, name: feature.name, text: feature.text, progressionLevel: feature.progressionLevel },
      text: feature.text,
      suppressStructuredSpellGrants: Boolean(feature.preparedSpellProgression?.length),
      classEffects: feature.classEffects,
      classChoices: feature.classChoices,
      traitEffects: feature.traitEffects,
      featMechanics: feature.featMechanics,
    } satisfies ParseFeatureEffectsInput);
    for (const [useIndex, use] of (feature.featMechanics?.uses ?? []).entries()) {
      if (use.grantsSpell || use.grantsChoiceId) {
        spellLinkedResourceKeys.add(`${parsed.source.id}:use:${useIndex + 1}`);
      }
      if (!use.grantsChoiceId) continue;
      const [spell] = resolveChosenFeatSpells({
        feature,
        choiceId: use.grantsChoiceId,
        chosenFeatOptions: currentCharacterData.chosenFeatOptions ?? {},
        knownSpells: prof?.spells ?? [],
      });
      if (!spell) continue;
      parsed.effects.push({
        id: `${parsed.source.id}:spell_grant:${parsed.effects.length + 1}`,
        source: parsed.source,
        type: "spell_grant",
        spellName: spell.name,
        spellId: spell.id,
        mode: "free_cast",
        castsWithoutSlot: true,
        resourceKey: `${parsed.source.id}:use:${useIndex + 1}`,
      });
    }
    if (feature.featMechanics?.spellsAlwaysPrepared) {
      for (const choice of feature.featMechanics.choices ?? []) {
        if (choice.type !== "spell" || !choice.id || choice.level === 0) continue;
        for (const spell of resolveChosenFeatSpells({
          feature,
          choiceId: choice.id,
          chosenFeatOptions: currentCharacterData.chosenFeatOptions ?? {},
          knownSpells: prof?.spells ?? [],
        })) parsed.effects.push({
          id: `${parsed.source.id}:spell_grant:${parsed.effects.length + 1}`,
          source: parsed.source,
          type: "spell_grant",
          spellName: spell.name,
          spellId: spell.id,
          mode: "always_prepared",
        });
      }
    }
    const spellAbility = resolveFeatSpellcastingAbility(feature, currentCharacterData.chosenFeatOptions ?? {});
    if (spellAbility) for (const effect of parsed.effects) if (effect.type === "spell_grant") effect.ability = spellAbility;
    return parsed;
  });
  const parsedItemEffects = inventory
    .filter((item) => isInventoryItemActiveForCharacterEffects(item))
    .map((item, index) => {
      if (!Array.isArray(item.effects) || item.effects.length === 0) return null;
      return parseFeatureEffects({
        source: { id: `item:${index}:${item.id}`, kind: "item", name: item.name, text: "" },
        text: "",
        traitEffects: item.effects,
      } satisfies ParseFeatureEffectsInput);
    })
    .filter((entry): entry is ReturnType<typeof parseFeatureEffects> => Boolean(entry));
  const wornShield = inventory.find((item) => getEquipState(item) === "offhand" && isShieldItem(item));
  const wornArmor = inventory.find((item) => getEquipState(item) === "worn" && isArmorItem(item) && (item.ac ?? 0) > 0);
  const speedArmorState = !wornArmor ? "no_armor" : /\bheavy armor\b/i.test(wornArmor.type ?? "") ? "any" : "not_heavy";
  const parsedAllEffects = keepApplicableEffects([...parsedFeatureEffects, ...parsedItemEffects], {
    level: args.char.level,
    armorState: speedArmorState,
    shieldEquipped: Boolean(wornShield),
    wildShaped: Boolean(args.polymorphCondition),
  });
  // Reconcile fixed feature grants for older saves as well as freshly created characters.
  const featureGrants = collectTaggedGrantsFromEffects(parsedAllEffects);
  for (const key of Object.keys(featureGrants) as Array<keyof typeof featureGrants>) {
    if (featureGrants[key].length === 0) continue;
    prof ??= emptyProficiencyMap();
    for (const grant of featureGrants[key]) {
      if (!prof[key].some((existing) => existing.name.trim().toLowerCase() === grant.name.trim().toLowerCase())) {
        prof[key].push(grant);
      }
    }
  }
  const progressionGrantedSpells = buildPreparedSpellProgressionGrants(appliedFeatures, args.char.level, currentCharacterData.chosenFeatureChoices).map((entry) => ({
    key: entry.key,
    spellName: entry.spellName,
    sourceName: entry.sourceName,
    mode: "always_prepared" as const,
    note: entry.note,
    ability: entry.ability ?? null,
  }));
  const classResources = coalesceSharedClassResources(classSelections.length > 0
      ? classSelections.flatMap(({ entry, detail }) => collectClassResources(detail, entry.level, entry.subclass, entry.id))
      : collectClassResources(args.classDetail, primaryClassLevel, args.subclass));
  const grantedSpellData = (() => {
    const base = buildGrantedSpellDataFromEffects(parsedAllEffects, scores, args.char.level, classResources);
    // A free casting of a spell (the Cartographer's Faerie Fire) does not make it prepared, so only
    // entries that already are always prepared count as seen.
    const seen = new Set(base.spells.filter((entry) => entry.mode === "always_prepared").map((entry) => normalizeSpellTrackingKey(entry.spellName)));
    for (const spell of progressionGrantedSpells) {
      const normalized = normalizeSpellTrackingKey(spell.spellName);
      if (!normalized || seen.has(normalized)) continue;
      base.spells.push(spell);
      seen.add(normalized);
    }
    return base;
  })();
  const unlimitedResources = classSelections.flatMap(({ entry, detail }) => collectUnlimitedResources(detail, entry.level, entry.subclass));
  const derivedResources = (() => {
    const byKey = new Map<string, ResourceCounter>();
    for (const resource of [
      ...classResources,
      ...grantedSpellData.resources,
    ]) {
      if (!byKey.has(resource.key)) byKey.set(resource.key, resource);
    }
    return Array.from(byKey.values());
  })();
  const inventoryItemNames = new Set(inventory.map((item) => normalizeResourceKey(item.name)).filter(Boolean));
  const hasArcaneJolt = derivedResources.some(resource => resource.key === "arcane_jolt");
  const savedResources = currentCharacterData.resources?.filter(resource =>
    hasArcaneJolt || !/^(arcane_jolt|class:[^:]+:arcane-jolt)$/.test(resource.key));
  const classResourcesWithSpellCasts = mergeResourceState(savedResources, derivedResources, inventoryItemNames,
    new Set(unlimitedResources.map((resource) => normalizeResourceKey(resource.name))));
  // Conditions a class can switch on (Rage). An unlimited resource has no counter but keeps its button.
  const resourceConditions = [...classResourcesWithSpellCasts, ...unlimitedResources].flatMap(({ name, spendCondition }) =>
    spendCondition ? [{ key: spendCondition, name }] : []);
  const polymorphName = stripEditionTag(args.polymorphCondition?.polymorphName ?? "");
  const rageActive = (args.char.conditions ?? []).some((condition) => condition.key === "rage");
  const effectDefenses = collectDefensesFromEffects(parsedAllEffects, { raging: rageActive });
  const effectSenses = collectSensesFromEffects(parsedAllEffects);
  const parsedDefenses = {
    resistances: effectDefenses.resistances,
    damageImmunities: effectDefenses.damageImmunities,
    conditionImmunities: effectDefenses.conditionImmunities,
    vulnerabilities: [] as string[],
  };
  const classPreparationRules = spellcastingSelections.map((selection) => {
    const { entry, detail } = selection;
    const pactMagic = detail.multiclass?.spellcasting?.progression === "pact" || detail.slotsReset === "S";
    const flexible = usesFlexiblePreparedSpells(detail);
    return {
      entry,
      detail,
      pactMagic,
      flexible,
      limit: flexible && !pactMagic ? getPreparedSpellCount(detail, entry.level, entry.subclass ?? "", detail.spellAbility ? scores[normalizeAbilityKey(detail.spellAbility) ?? "int"] : null) : 0,
    };
  });
  const usesFlexiblePreparedList = classPreparationRules.length > 0
    ? classPreparationRules.some((rule) => rule.flexible)
    : usesFlexiblePreparedSpells(args.classDetail);
  const preparedSpellLimit = classPreparationRules.length > 0
    ? classPreparationRules.reduce((sum, rule) => sum + rule.limit, 0)
    : args.classDetail && args.classDetail.slotsReset !== "S"
      ? getPreparedSpellCount(args.classDetail, primaryClassLevel, args.subclass ?? "", args.classDetail.spellAbility ? scores[normalizeAbilityKey(args.classDetail.spellAbility) ?? "int"] : null)
      : 0;
  // Prepared spells are read from the spells' own flags; a spell with no class counts toward the
  // first class that prepares (as it always did).
  const trackedSpellEntries = currentCharacterData.proficiencies?.spells ?? [];
  const preparedByClass = preparedSpellKeysByClass(
    trackedSpellEntries,
    classPreparationRules.map(({ entry }) => entry.id),
    (classPreparationRules.find((rule) => rule.limit > 0) ?? classPreparationRules[0])?.entry.id,
  );
  const classSpellcastingStates = classPreparationRules.map(({ entry, detail, pactMagic, flexible, limit }) => {
    const ability = normalizeAbilityKey(detail.spellAbility ?? getSubclassSpellcasting({ entry, detail })?.ability);
    const scoped = currentCharacterData.classSpellSelections?.[entry.id];
    return {
      classEntryId: entry.id,
      className: detail.name,
      classLevel: entry.level,
      ability,
      saveDc: ability ? 8 + pb + abilityMod(scores[ability]) : null,
      attackBonus: ability ? pb + abilityMod(scores[ability]) : null,
      preparedLimit: limit,
      prepares: flexible,
      preparedSpells: preparedByClass[entry.id] ?? [],
      chosenCantrips: scoped?.chosenCantrips ?? [],
      chosenSpells: scoped?.chosenSpells ?? [],
      chosenInvocations: scoped?.chosenInvocations ?? [],
      pactMagic,
    };
  });
  const preparedSpells = classSpellcastingStates.length > 0
    ? Array.from(new Set(classSpellcastingStates.flatMap((state) => state.preparedSpells)))
    : preparedSpellKeys(trackedSpellEntries);
  const spellDamageAbilityBonuses = {
    ...buildInvocationSpellDamageBonuses({
      invocationDetails: args.invocationDetails,
      prof: prof ?? undefined,
      currentCharacterData,
      scores,
    }),
    ...buildClassFeatureCantripDamageBonuses({
      parsedFeatureEffects: parsedAllEffects,
      classSpellcastingStates,
      prof: prof ?? undefined,
      scores,
    }),
  };

  const accentColor = args.char.color ?? "#38b6ff";
  const exhaustion = currentCharacterData.exhaustion ?? 0;
  const exhaustionHpMaxMultiplier = getExhaustionHpMaxMultiplier(args.char.ruleset, exhaustion);
  const conScoreDeltaPerLevel = abilityMod(scores.con) - abilityMod(args.char.conScore);
  const featureHpMaxBonus = deriveHitPointMaxBonusFromEffects(parsedAllEffects, { level: args.char.level, scores });
  const conScoreDeltaWithoutOverrides = abilityMod(itemAdjustedScores.con) - abilityMod(args.char.conScore);
  const effectiveHpMaxWithoutOverrides = Math.max(1, Math.floor((args.char.hpMax + (conScoreDeltaWithoutOverrides * args.char.level) + featureHpMaxBonus) * exhaustionHpMaxMultiplier));
  // The exhaustion multiplier applies only to the "natural" max, not the manual override bonus —
  // otherwise `effectiveHpMax - overrides.hpMaxBonus` (how callers recover the pre-override value,
  // e.g. to sync it to the DM's view) would no longer equal the actual natural max.
  const effectiveHpMax = Math.max(1, Math.floor((args.char.hpMax + (conScoreDeltaPerLevel * args.char.level) + featureHpMaxBonus) * exhaustionHpMaxMultiplier) + (overrides.hpMaxBonus ?? 0));
  const xpEarned = currentCharacterData.xp ?? 0;
  const xpNeeded = XP_TO_LEVEL[args.char.level + 1] ?? 0;
  const xpLevelStart = XP_TO_LEVEL[args.char.level] ?? 0;
  const dualWielding = ["mainhand-1h", "offhand"].every((equipState) =>
    inventory.some((item) =>
      getEquipState(item) === equipState
      && isWeaponItem(item)
      && !isRangedWeapon(item)
      && !requiresTwoHands(item)
    )
  );
  // Every shield grants a flat +2 (that's a rule keyed off the item's structured `type`, not
  // inferred from its name) plus whatever magic enchantment bonus the compendium's `modifiers`
  // carries for this specific item (e.g. a Shield +1 adds another +1) — see itemModifierBonus.
  const shieldBonus = wornShield ? 2 + itemModifierBonus(wornShield.modifiers, "ac") : 0;
  const otherEquippedAcBonus = inventory
    .filter((item) => item !== wornArmor && item !== wornShield && isInventoryItemActiveForCharacterEffects(item))
    .reduce((total, item) => total + itemModifierBonus(item.modifiers, "ac", {
      armorEquipped: Boolean(wornArmor),
      shieldEquipped: Boolean(wornShield),
    }), 0);
  const armorWithoutProficiency = Boolean(wornArmor && !hasArmorProficiency(wornArmor, prof ?? undefined));
  const shieldWithoutProficiency = Boolean(wornShield && !hasArmorProficiency(wornShield, prof ?? undefined));
  const nonProficientArmorPenalty = armorWithoutProficiency || shieldWithoutProficiency;
  const hasDisadvantage = (args.char.conditions ?? []).some((condition) => condition.key === "disadvantage");
  const stealthDisadvantage = Boolean((wornArmor && hasStealthDisadvantage(wornArmor)) || nonProficientArmorPenalty);
  const dexMod = abilityMod(scores.dex);
  const conMod = abilityMod(scores.con);
  const hasJackOfAllTrades = parsedAllEffects.some(({ effects }) => effects.some((effect) =>
    effect.type === "modifier" && effect.target === "ability_check" && effect.mode === "bonus"
    && effect.amount?.kind === "proficiency_bonus" && effect.amount.multiplier === 0.5,
  ));
  const scoresByAbility: Record<AbilKey, number | null> = {
    str: scores.str,
    dex: scores.dex,
    con: scores.con,
    int: scores.int,
    wis: scores.wis,
    cha: scores.cha,
  };
  const wornArmorAc = (() => {
    if (!wornArmor || !wornArmor.ac) return null;
    // Magic armor's enchantment bonus (e.g. Studded Leather Armor +1) lives in the item's
    // `modifiers`, separate from its base `ac` — add it before the Dex-cap math below, same as
    // the base AC itself.
    const armorBase = wornArmor.ac + itemModifierBonus(wornArmor.modifiers, "ac");
    const armorType = String(wornArmor.type ?? "").toLowerCase();
    if (armorType.includes("heavy")) return armorBase;
    if (armorType.includes("medium")) return armorBase + Math.min(2, dexMod);
    return armorBase + dexMod;
  })();
  // Unarmored Defense (Barbarian's Dex+Con, Monk's Dex+Wis, etc.) is derived entirely from the
  // class feature's own text via parseArmorClassEffects — no class-name check needed here.
  // Confirmed both Barbarian's and Monk's real compendium text parse correctly, including which
  // two abilities to use and whether a shield disables it.
  const unarmoredDefenseAc = deriveUnarmoredDefenseFromEffects(parsedAllEffects, scoresByAbility, {
    armorEquipped: Boolean(wornArmor),
    shieldEquipped: Boolean(wornShield),
  });
  const featureAcBonus = deriveArmorClassBonusFromEffects(parsedAllEffects, {
    armorEquipped: Boolean(wornArmor),
    dualWielding,
    armorCategory:
      wornArmor && /\bheavy\b/i.test(wornArmor.type ?? "") ? "heavy"
      : wornArmor && /\bmedium\b/i.test(wornArmor.type ?? "") ? "medium"
      : wornArmor && /\blight\b/i.test(wornArmor.type ?? "") ? "light"
      : wornShield ? "shield"
      : "none",
    level: args.char.level,
    scores: scoresByAbility,
  });
  const naturalAc = 10 + dexMod;
  // Spells such as Mage Armor set a base AC while unarmored; the numbers come from the spell's
  // compendium entry. It doesn't stack with real armor — folded into the same "best base AC"
  // comparison as natural/worn/Unarmored Defense.
  const activeConditionKeys = new Set((args.char.conditions ?? []).map((condition) => condition.key));
  const spellConditionAc = wornArmor ? 0 : Math.max(0, ...(args.spellConditions ?? []).map(({ key, unarmoredAc }) =>
    unarmoredAc && activeConditionKeys.has(key) ? unarmoredAc.base + abilityMod(scoresByAbility[unarmoredAc.ability]) : 0));
  const effectiveAc = Math.max(naturalAc, wornArmorAc ?? 0, unarmoredDefenseAc ?? 0, spellConditionAc)
    + featureAcBonus
    + otherEquippedAcBonus
    + (overrides.acBonus ?? 0)
    + shieldBonus;
  const speedBonus = deriveSpeedBonusFromEffects(parsedAllEffects, { armorState: speedArmorState, raging: rageActive, level: args.char.level });
  const baseWalkSpeed = args.raceDetail?.speed ?? args.char.speed;
  let effectiveSpeed = (baseWalkSpeed ?? 0) + speedBonus;
  if (hasZeroSpeedCondition(args.char.conditions)) {
    effectiveSpeed = 0;
  } else if ((args.char.conditions ?? []).some((c) => c.key === "slow")) {
    effectiveSpeed = Math.max(0, effectiveSpeed - SLOW_SPEED_PENALTY);
  }
  const movementModes = collectMovementModesFromEffects(parsedAllEffects, {
    baseWalkSpeed: effectiveSpeed,
    armorState: speedArmorState,
    raging: rageActive,
  });
  const tempHp = overrides.tempHp ?? 0;
  const abilityCheckBonus = itemBonus("ability_checks");
  const passives = buildPassiveScores({
    parsedFeatureEffects: parsedAllEffects,
    level: args.char.level,
    pb,
    scoresByAbility,
    prof: prof ?? undefined,
    hasJackOfAllTrades,
    raging: rageActive,
  });
  const passivePerc = passives.passivePerc + abilityCheckBonus;
  const passiveInv = passives.passiveInv + abilityCheckBonus;
  // Initiative is a Dexterity check, so a bonus to every ability check counts here too.
  const initiativeBonus = abilityCheckBonus + itemBonus("initiative") + getInitiativeBonus(scores.dex, args.char.level, { jackOfAllTrades: hasJackOfAllTrades })
    + deriveModifierBonusFromEffects(parsedAllEffects, "initiative", { level: args.char.level, scores: scoresByAbility, raging: rageActive });
  const spellSaveDcBonus = deriveModifierBonusFromEffects(parsedAllEffects, "spell_save_dc", {
    level: args.char.level,
    scores: scoresByAbility,
    raging: rageActive,
  }) + itemBonus("spell_save_dc");
  const spellAttackBonus = deriveModifierBonusFromEffects(parsedAllEffects, "spell_attack", {
    level: args.char.level,
    scores: scoresByAbility,
    raging: rageActive,
  }) + itemBonus("spell_attack");
  const transformedCombatStats = buildTransformedCombatStats({
    monster: args.polymorphMonsterState.monster,
    effectiveAc,
    effectiveSpeed,
    passiveInv,
    className: args.char.className,
    fallbackStrScore: scores.str,
  });
  const saveBonuses = buildSaveBonuses({
    parsedFeatureEffects: parsedAllEffects,
    level: args.char.level,
    scoresByAbility,
    raging: rageActive,
    everySave: itemBonus("saving_throws"),
  });
  const skillBonuses = buildSkillBonuses({
    parsedFeatureEffects: parsedAllEffects,
    level: args.char.level,
    scoresByAbility,
    raging: rageActive,
    everyCheck: abilityCheckBonus,
  });
  const {
    abilityCheckAdvantages,
    abilityCheckDisadvantages,
    saveAdvantages,
    saveDisadvantages,
    skillAdvantages,
    skillDisadvantages,
    initiativeAdvantage,
  } = buildModifierStateMaps({
    parsedFeatureEffects: parsedAllEffects,
    raging: rageActive,
    exhaustionAbilityCheckDisadvantage: hasExhaustionAbilityCheckDisadvantage(args.char.ruleset, exhaustion),
    exhaustionSaveDisadvantage: hasExhaustionAttackAndSaveDisadvantage(args.char.ruleset, exhaustion),
  });
  const rageDamageBonus = deriveAttackDamageBonusFromEffects(parsedAllEffects, {
    level: args.char.level,
    scores: scoresByAbility,
    raging: rageActive,
    attackAbility: "str",
    isWeapon: true,
  });
  const unarmedRageDamageBonus = deriveAttackDamageBonusFromEffects(parsedAllEffects, {
    level: args.char.level,
    scores: scoresByAbility,
    raging: rageActive,
    attackAbility: "str",
    isUnarmed: true,
  });
  const senses = effectSenses.map((sense) => `${sense.kind === "devils_sight" ? "Devil's Sight" : `${sense.kind[0].toUpperCase()}${sense.kind.slice(1)}`} ${sense.range} ft.`);
  const editableOverrideFields: EditableSheetOverrideField[] = [
    { key: "tempHp", label: "Temp HP", help: "Current temporary hit points." },
    { key: "acBonus", label: "AC Bonus", help: "Bonus applied on top of normal armor class." },
    { key: "hpMaxBonus", label: "Max HP Modifier", help: "Bonus or penalty to maximum hit points." },
  ];
  const identityFields = [
    ["Alignment", currentCharacterData.alignment],
    ["Gender", typeof currentCharacterData.gender === "string"
      ? currentCharacterData.gender.charAt(0).toUpperCase() + currentCharacterData.gender.slice(1).toLocaleLowerCase()
      : currentCharacterData.gender],
    ["Age", currentCharacterData.age],
    ["Height", currentCharacterData.height],
    ["Weight", currentCharacterData.weight],
    ["Hair", currentCharacterData.hair],
    ["Skin", currentCharacterData.skin],
  ].filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1].trim().length > 0);

  return {
    currentCharacterData,
    prof,
    pb,
    hd,
    hitDieSize,
    hitDiceMax,
    hitDiceCurrent,
    hitDicePools,
    classPresentation,
    spellcastingSources,
    spellSlotState,
    classSpellcastingStates,
    inventory,
    baseScores,
    scores,
    scoreExplanations,
    appliedFeatures,
    classFeaturesList,
    acquisitionLevels: (currentCharacterData.acquisitionLevels ?? {}) as Record<string, number | null>,
    parsedFeatureEffects: parsedAllEffects,
    grantedSpellData,
    spellLinkedResourceKeys,
    classResourcesWithSpellCasts,
    resourceConditions,
    polymorphName,
    rageActive,
    parsedDefenses,
    usesFlexiblePreparedList,
    preparedSpellLimit,
    preparedSpells,
    spellDamageAbilityBonuses,
    accentColor,
    overrides,
    effectiveHpMax,
    effectiveHpMaxWithoutOverrides,
    xpEarned,
    xpNeeded,
    xpLevelStart,
    nonProficientArmorPenalty,
    hasDisadvantage,
    stealthDisadvantage,
    dexMod,
    conMod,
    hasJackOfAllTrades,
    effectiveAc,
    effectiveSpeed,
    movementModes,
    tempHp,
    passivePerc,
    passiveInv,
    initiativeBonus,
    initiativeAdvantage,
    spellSaveDcBonus,
    spellAttackBonus,
    transformedCombatStats,
    saveBonuses,
    skillBonuses,
    abilityCheckAdvantages,
    abilityCheckDisadvantages,
    saveAdvantages,
    saveDisadvantages,
    skillAdvantages,
    skillDisadvantages,
    rageDamageBonus,
    unarmedRageDamageBonus,
    senses,
    editableOverrideFields,
    identityFields,
  };
}
