import type { AbilKey } from "@/views/character/CharacterSheetTypes";
import {
  canAddAbilityModifierToExtraAttackDamageFromEffects,
  canUseWeaponForBonusAttackFromEffects,
  deriveAttackAbilityOverrideFromEffects,
} from "@/domain/character/parseFeatureEffects";
import { formatItemDamageType, formatItemProperties, isCurrencyName, normalizeInventoryItemLookupName, itemModifierBonus } from "@beholden/shared/domain";
import type { ParsedFeatureEffects } from "@/domain/character/featureEffects";
import { abilityMod, normalizeWeaponProficiencyName, splitArmorProficiencyNames } from "@/views/character/CharacterSheetUtils";
import { rollDiceExpr } from "@beholden/shared/domain/dice";
import {
  initializeItemUsesMaximum as sharedInitializeItemUsesMaximum,
  recoverItemCharges as sharedRecoverItemCharges,
} from "@beholden/shared/domain/longRest";
import type {
  CharacterLike,
  EquipState,
  InventoryContainer,
  InventoryItem,
  ItemSpells,
  ItemSummaryRow,
  ItemUses,
  ParsedItemSpell,
  ProficiencyMapLike,
} from "@/views/character/inventory/CharacterInventoryTypes";

export * from "@/views/character/inventory/CharacterInventoryTypes";
export { formatItemDamageType, formatItemProperties, normalizeInventoryItemLookupName };

export function singularizeInventoryLookupName(name: string): string {
  const trimmed = String(name ?? "").trim();
  const lowered = trimmed.toLowerCase();
  if (lowered === "daggers") return "Dagger";
  if (/ies$/i.test(trimmed)) return `${trimmed.slice(0, -3)}y`;
  if (/es$/i.test(trimmed) && /(ches|shes|sses|xes|zes)$/i.test(trimmed)) return trimmed.slice(0, -2);
  if (/s$/i.test(trimmed) && !/ss$/i.test(trimmed)) return trimmed.slice(0, -1);
  return trimmed;
}

/** Merges a stored inventory item with its live catalog record. Catalog-linked items are read
 * live, not frozen at add-time: every definitional fact (AC, damage, modifiers, spell grants,
 * ...) is overwritten from the current catalog record every time it's fetched, so a compendium
 * fix reaches every character that holds the item without a manual backfill. Only genuinely
 * player-owned state — quantity, equip/container placement, and the item's *current* charge
 * count — stays local; those aren't touched here. Custom items (no itemId, source "custom") are
 * exempt: there's no catalog record to defer to. */
export function mergeCatalogItem(item: InventoryItem, summary: ItemSummaryRow, chargesMax: number | null): InventoryItem {
  const isLinked = item.source !== "custom";
  function catalog<T>(fromCatalog: T | null | undefined, fromStored: T | null | undefined): T | null | undefined {
    return isLinked && fromCatalog != null ? fromCatalog : fromStored;
  }
  const resolvedChargesMax = isLinked ? chargesMax : (item.chargesMax ?? chargesMax);
  const resolvedCharges = item.charges == null
    ? resolvedChargesMax
    : resolvedChargesMax == null ? item.charges : Math.min(item.charges, resolvedChargesMax);
  const merged: InventoryItem = {
    ...item,
    name: item.source === "custom"
      ? item.name
      : summary.name.replace(/\s+\[(?:2024|5\.5e)\]\s*$/i, "").trim(),
    source: item.source === "custom" ? item.source : "compendium",
    itemId: item.itemId ?? summary.id,
    itemRuleset: item.itemRuleset ?? summary.ruleset,
    type: catalog(summary.type, item.type),
    rarity: catalog(summary.rarity, item.rarity),
    magic: catalog(summary.magic, item.magic) ?? undefined,
    attunement: catalog(summary.attunement, item.attunement) ?? undefined,
    equippable: catalog(summary.equippable, item.equippable) ?? undefined,
    weight: catalog(summary.weight, item.weight) ?? null,
    value: catalog(summary.value, item.value) ?? null,
    ac: catalog(summary.ac, item.ac) ?? null,
    stealthDisadvantage: catalog(summary.stealthDisadvantage, item.stealthDisadvantage) ?? false,
    dmg1: catalog(summary.dmg1, item.dmg1) ?? null,
    dmg2: catalog(summary.dmg2, item.dmg2) ?? null,
    dmgType: catalog(summary.dmgType, item.dmgType) ?? null,
    properties: catalog(summary.properties, item.properties) ?? [],
    mastery: catalog(summary.mastery, item.mastery) ?? null,
    modifiers: catalog(summary.modifiers, item.modifiers) ?? [],
    uses: item.uses ?? summary.uses ?? null,
    spells: catalog(summary.spells, item.spells) ?? null,
    spellcasting: catalog(summary.spellcasting, item.spellcasting) ?? null,
    spellTemplate: catalog(summary.spellTemplate, item.spellTemplate) ?? null,
    ammo: catalog(summary.ammo, item.ammo) ?? null,
    weaponAmmo: catalog(summary.weaponAmmo, item.weaponAmmo) ?? null,
    usage: catalog(summary.usage, item.usage) ?? null,
    effects: catalog(summary.effects, item.effects) ?? null,
    chargesMax: resolvedChargesMax,
    charges: resolvedCharges,
  };
  const catalogDisablesWearing = isLinked
    && summary.equippable === false
    && !isWeaponItem(merged)
    && !isArmorItem(merged)
    && !isShieldItem(merged);
  return catalogDisablesWearing && getEquipState(merged) === "worn"
    ? { ...merged, equipped: false, equipState: "backpack" }
    : merged;
}

/** Returns the mastery assignment authored on the canonical weapon record. */
export function getWeaponMasteryName(item: Pick<InventoryItem, "mastery"> | null | undefined): string | null {
  return String(item?.mastery ?? "").trim() || null;
}

/**
 * Reads a weapon's magic attack-roll bonus from its compendium `modifiers` (e.g. a "+1" weapon's
 * `{ text: "weapon attacks +1" }`, or a bow's `{ text: "ranged attacks +1" }`) rather than
 * regexing a "+N" out of the item's name — the name isn't guaranteed to spell out the bonus, and
 * the modifiers are already the compendium's own structured record of it. Checks both the
 * generic "weapon" category and the melee/ranged-specific one, since the compendium uses either
 * depending on the item (compare Returning Dagger's "weapon attacks" to Longbow +1's
 * "ranged attacks").
 */
export function weaponAttackModifierBonus(
  item: Pick<InventoryItem, "modifiers"> | null | undefined,
  isRanged: boolean,
): number {
  return itemModifierBonus(item?.modifiers, "weapon_attacks")
    + itemModifierBonus(item?.modifiers, isRanged ? "ranged_attacks" : "melee_attacks");
}

/** Damage-roll counterpart to {@link weaponAttackModifierBonus}. */
export function weaponDamageModifierBonus(
  item: Pick<InventoryItem, "modifiers"> | null | undefined,
  isRanged: boolean,
): number {
  return itemModifierBonus(item?.modifiers, "weapon_damage")
    + itemModifierBonus(item?.modifiers, isRanged ? "ranged_damage" : "melee_damage");
}

// Weapon Mastery is a 2024-only mechanic, and only applies to the specific weapons a character has
// chosen mastery for (`prof.weaponMasteries`) — not every weapon they merely have proficiency with.
// 5e (2014) items can also carry a `mastery` value baked in (they're shared/deduped against their
// 5.5e equivalents at import time), so this must be gated on the character's ruleset too.
export function hasWeaponMastery(
  item: Pick<InventoryItem, "name"> | null | undefined,
  prof: ProficiencyMapLike | undefined,
  ruleset?: "5e" | "5.5e",
): boolean {
  if (ruleset === "5e" || !item) return false;
  const itemName = normalizeWeaponProficiencyName(item.name).toLowerCase();
  return (prof?.weaponMasteries ?? []).some((name) => normalizeWeaponProficiencyName(name).toLowerCase() === itemName);
}

function isShieldOrHeld(item: InventoryItem): boolean {
  return isShieldItem(item) || item.usage === "held";
}

export function isArmorItem(item: InventoryItem): boolean {
  return /^(?:light|medium|heavy) armor$/i.test(String(item.type ?? "").trim());
}

export function hasStealthDisadvantage(item: { stealthDisadvantage?: boolean }): boolean {
  return item.stealthDisadvantage === true;
}

export function isCurrencyItem(item: Pick<InventoryItem, "name"> | null | undefined): boolean {
  return isCurrencyName(item?.name);
}

export function addsAbilityModToOffhandDamage(
  item: InventoryItem,
  parsedFeatureEffects: ParsedFeatureEffects[] | null | undefined
): boolean {
  return canAddAbilityModifierToExtraAttackDamageFromEffects(parsedFeatureEffects ?? [], item);
}

export function isShieldItem(item: InventoryItem): boolean {
  return /^shield$/i.test(String(item.type ?? "").trim());
}

export function requiresTwoHands(item: InventoryItem): boolean {
  return isWeaponItem(item) && hasItemProperty(item, "2H");
}

function armorProficiencyNameForItem(item: InventoryItem): "Light Armor" | "Medium Armor" | "Heavy Armor" | "Shields" | null {
  if (isShieldItem(item)) return "Shields";
  const type = String(item.type ?? "").toLowerCase();
  if (type.includes("light armor")) return "Light Armor";
  if (type.includes("medium armor")) return "Medium Armor";
  if (type.includes("heavy armor")) return "Heavy Armor";
  if (type.includes("shield")) return "Shields";
  return null;
}

export function hasArmorProficiency(item: InventoryItem, prof: ProficiencyMapLike | undefined): boolean {
  const required = armorProficiencyNameForItem(item);
  if (!required) return true;
  const names = (prof?.armor ?? []).flatMap((entry) => splitArmorProficiencyNames(String(entry.name ?? "")).map((name) => name.toLowerCase()));
  return names.includes(required.toLowerCase());
}

export function getEquipState(item: InventoryItem): EquipState {
  return item.equipState ?? "backpack";
}

export function isWeaponItem(item: InventoryItem): boolean {
  return Boolean(item.dmg1 || item.dmg2);
}

/** Items that are worn/held as wondrous gear (rings, rods, wands, amulets, etc.) but are not weapons or armor. */
export function isWearableItem(item: InventoryItem): boolean {
  if (isWeaponItem(item) || isArmorItem(item) || isShieldItem(item)) return false;
  return item.equippable === true;
}

export function getItemSpells(spells: ItemSpells | null | undefined): ParsedItemSpell[] {
  return Object.entries(spells ?? {}).map(([id, access]) => {
    if (typeof access === "number" || access === "level") return { id, cost: access };
    return { id, ...access, cost: access.cost ?? 0 };
  });
}

/** Attack or damage bonuses supplied by other worn items. Optional weapon-name scopes live in
 * compendium data, so every item uses this same path without item-name checks in combat code. */
export function wornWeaponModifierBonus(
  inventory: readonly InventoryItem[],
  weapon: Pick<InventoryItem, "id" | "name">,
  isRanged: boolean,
  kind: "attacks" | "damage",
): number {
  const weaponName = normalizeInventoryItemLookupName(weapon.name).toLowerCase();
  return inventory.reduce((total, item) => {
    if (item.id === weapon.id || getEquipState(item) !== "worn") return total;
    const targets = kind === "attacks"
      ? ["weapon_attacks", isRanged ? "ranged_attacks" : "melee_attacks"]
      : ["weapon_damage", isRanged ? "ranged_damage" : "melee_damage"];
    return total + (item.modifiers ?? []).reduce((bonus, modifier) => {
      if (!targets.includes(String(modifier.target))) return bonus;
      const scopes = modifier.weaponNames ?? [];
      if (scopes.length > 0 && !scopes.some((name) => normalizeInventoryItemLookupName(name).toLowerCase() === weaponName)) return bonus;
      const amount = Number(modifier.amount);
      return Number.isFinite(amount) ? bonus + amount : bonus;
    }, 0);
  }, 0);
}

export function getStoredItemSpells(spells: InventoryItem["storedSpells"]): ParsedItemSpell[] {
  return (spells ?? []).map((spell) => ({
    id: spell.id,
    cost: 0,
    level: spell.slotLevel,
    dc: spell.saveDc ?? undefined,
    attack: spell.attackBonus ?? undefined,
    stored: true,
  }));
}

/** Compatibility for catalog records imported before the Pact Keeper's once-per-rest use was
 * represented structurally. */
export function resolveItemUses(itemId: string | null | undefined, uses: ItemUses | null | undefined): ItemUses | null {
  if (uses != null) return uses;
  return /^i_rod_of_the_pact_keeper_plus_[123]$/.test(String(itemId ?? ""))
    ? { max: 1, recover: 1 }
    : null;
}

// Charge rules are shared with the DM's party-wide Full Rest, which recovers charges on the server.
export function initializeItemUsesMaximum(
  uses: ItemUses | null | undefined,
  roll: (formula: string) => number = rollDiceExpr,
): number | null {
  return sharedInitializeItemUsesMaximum(uses, roll);
}

export function recoverItemCharges(
  item: InventoryItem,
  roll: (formula: string) => number = rollDiceExpr,
): InventoryItem {
  return sharedRecoverItemCharges(item, roll);
}

export function hasItemProperty(item: InventoryItem, code: string): boolean {
  return (item.properties ?? []).some((p) => String(p).trim().toUpperCase() === code.toUpperCase());
}

export function canEquipOffhand(
  item: InventoryItem,
  parsedFeatureEffects: ParsedFeatureEffects[] | null | undefined
): boolean {
  if (isShieldOrHeld(item)) return true;
  if (!isWeaponItem(item) || requiresTwoHands(item)) return false;
  // Crossbow Expert grants damage on the Light extra attack rather than a triggered attack.
  if (isRangedWeapon(item) && hasItemProperty(item, "L") && addsAbilityModToOffhandDamage(item, parsedFeatureEffects)) return true;
  if (!isRangedWeapon(item) && hasItemProperty(item, "L")) return true;
  if (canUseWeaponForBonusAttackFromEffects(parsedFeatureEffects ?? [], item)) return true;
  return false;
}

export function canUseTwoHands(item: InventoryItem): boolean {
  return isWeaponItem(item) && (requiresTwoHands(item) || Boolean(item.dmg2));
}

function isMartialWeapon(item: InventoryItem): boolean {
  return hasItemProperty(item, "M");
}

function isMonkWeapon(item: InventoryItem): boolean {
  if (!isWeaponItem(item) || isRangedWeapon(item)) return false;
  if (isSimpleWeapon(item)) return !hasItemProperty(item, "2H") && !hasItemProperty(item, "H");
  return isMartialWeapon(item) && hasItemProperty(item, "L");
}

export function isRangedWeapon(item: InventoryItem): boolean {
  return /ranged/i.test(item.type ?? "");
}

export function isAmmunitionItem(item: InventoryItem): boolean {
  return item.ammo != null;
}

export function isCompatibleAmmunition(weapon: InventoryItem, ammunition: InventoryItem): boolean {
  return weapon.weaponAmmo != null && weapon.weaponAmmo === ammunition.ammo;
}

export function weaponAttackAbility(
  item: InventoryItem,
  char: CharacterLike,
  parsedFeatureEffects?: ParsedFeatureEffects[] | null,
): AbilKey {
  if (item.pactWeapon) return "cha";
  const strMod = abilityMod(char.strScore);
  const dexMod = abilityMod(char.dexScore);
  const normal: AbilKey = hasItemProperty(item, "F") ? (strMod >= dexMod ? "str" : "dex") : isRangedWeapon(item) ? "dex" : "str";
  const override = deriveAttackAbilityOverrideFromEffects(parsedFeatureEffects ?? [], {
    isWeapon: true,
    isMonkWeapon: isMonkWeapon(item),
    item,
  });
  if (!override) return normal;
  const score = char[`${override}Score` as keyof CharacterLike];
  const normalScore = char[`${normal}Score` as keyof CharacterLike];
  // Substitution is optional: retain the ordinary ability when it is at least as good.
  return score != null && abilityMod(score) > abilityMod(normalScore) ? override : normal;
}

export function weaponAbilityMod(
  item: InventoryItem,
  char: CharacterLike,
  parsedFeatureEffects?: ParsedFeatureEffects[] | null,
): number {
  return abilityMod(char[`${weaponAttackAbility(item, char, parsedFeatureEffects)}Score` as keyof CharacterLike]);
}

export function weaponDamageDice(item: InventoryItem, state: "mainhand-1h" | "mainhand-2h" | "offhand"): string | null {
  if (state === "mainhand-2h") return item.dmg2 ?? item.dmg1 ?? null;
  return item.dmg1 ?? item.dmg2 ?? null;
}

export function totalInventoryWeight(items: InventoryItem[], containers: InventoryContainer[] = []): number {
  const ignoredContainerIds = new Set(
    containers
      .filter((container) => container.ignoreWeight)
      .map((container) => container.id)
  );
  return items.reduce((sum, item) => {
    if (item.containerId && ignoredContainerIds.has(item.containerId)) return sum;
    const weight = typeof item.weight === "number" && Number.isFinite(item.weight) ? item.weight : 0;
    const qty = typeof item.quantity === "number" && Number.isFinite(item.quantity) ? item.quantity : 1;
    return sum + (weight * Math.max(1, qty));
  }, 0);
}

export function formatWeight(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function isSimpleWeapon(item: InventoryItem): boolean {
  return isWeaponItem(item) && !isMartialWeapon(item);
}

function weaponMatchesQualifier(item: InventoryItem, qualifier: string): boolean {
  const normalized = normalizeWeaponProficiencyName(qualifier).toLowerCase();
  if (!normalized) return false;
  if (normalized === "simple weapons") return isSimpleWeapon(item);
  if (normalized === "martial weapons") return isMartialWeapon(item);
  if (normalized === "improvised weapons") return /improvised/i.test(item.type ?? "") || /improvised/i.test(item.name);
  if (normalized === "light weapons") return isWeaponItem(item) && hasItemProperty(item, "L");
  if (normalized === "finesse weapons") return isWeaponItem(item) && hasItemProperty(item, "F");
  if (normalized === "thrown weapons") return isWeaponItem(item) && hasItemProperty(item, "T");
  if (normalized === "heavy weapons") return isWeaponItem(item) && hasItemProperty(item, "H");
  if (normalized === "ranged weapons") return isRangedWeapon(item);
  if (normalized === "versatile weapons") return isWeaponItem(item) && hasItemProperty(item, "V");
  if (normalized === "two-handed weapons") return isWeaponItem(item) && hasItemProperty(item, "2H");
  if (normalized === "special weapons") return isWeaponItem(item) && hasItemProperty(item, "S");
  if (normalized === "reach weapons") return isWeaponItem(item) && hasItemProperty(item, "R");
  if (normalized === "loading weapons") return isWeaponItem(item) && hasItemProperty(item, "LD");
  return false;
}

function weaponMatchesProficiency(item: InventoryItem, proficiencyName: string): boolean {
  const normalized = normalizeWeaponProficiencyName(proficiencyName).toLowerCase();
  // Class/feat text grants proficiency with specific weapons in plural form ("Rapiers"), while an
  // item's own base-weapon identity (name and `proficiency` field) is singular ("Rapier") -- compare
  // both forms so a plural grant still matches the singular item.
  const singularNormalized = normalizeWeaponProficiencyName(singularizeInventoryLookupName(proficiencyName)).toLowerCase();
  const itemName = normalizeInventoryItemLookupName(item.name);
  const baseWeapon = normalizeWeaponProficiencyName(String(item.proficiency ?? "").split(",").at(-1) ?? "").toLowerCase();

  if (!normalized) return false;
  if (normalized === itemName || singularNormalized === itemName) return true;
  // `baseWeapon` comes from the item's `proficiency` field, not its display name, so this match
  // survives the player renaming the item (e.g. a Rapier +3 renamed to a custom weapon name).
  if (baseWeapon && (normalized === baseWeapon || singularNormalized === baseWeapon)) return true;
  if (weaponMatchesQualifier(item, normalized)) return true;
  return false;
}

export function formatWeaponProficiencyName(name: string): string {
  return normalizeWeaponProficiencyName(name);
}

export function hasWeaponProficiency(item: InventoryItem, prof: ProficiencyMapLike | undefined): boolean {
  return (prof?.weapons ?? []).some((entry) => {
    const filter = entry.weaponFilter;
    if (filter) {
      if (filter.melee && isRangedWeapon(item)) return false;
      if (filter.martial && !isMartialWeapon(item)) return false;
      if (filter.excludeProperties?.includes("heavy") && hasItemProperty(item, "H")) return false;
      if (filter.excludeProperties?.includes("two_handed") && hasItemProperty(item, "2H")) return false;
      return isWeaponItem(item);
    }
    return weaponMatchesProficiency(item, entry.name);
  });
}

/** A character can be attuned to at most three magic items at once. */
export const ATTUNEMENT_LIMIT = 3;
