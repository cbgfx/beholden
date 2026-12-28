import type { FeatureAttack } from "@beholden/shared/domain/compendium/grandCompendiumSchemas";
import { useIsNarrow } from "@beholden/shared/ui/useIsNarrow";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import React from "react";
import { rollDiceExpr } from "@beholden/shared/domain/dice";
import type { ClassFeatureEntry } from "@/views/character/CharacterSheetTypes";
import { C, withAlpha } from "@/lib/theme";
import type { ParsedFeatureEffects } from "@/domain/character/featureEffects";
import {
  averageDice,
  deriveAttackAbilityOverrideFromEffects,
  deriveAttackDamageBonusFromEffects,
  deriveAttackDamageDiceOverrideFromEffects,
  deriveAttackRollBonusFromEffects,
} from "@/domain/character/parseFeatureEffects";
import { IconInitiative, IconShield, IconSpeed } from "@/icons";
import { CollapsiblePanel, Tooltip } from "@/views/character/CharacterViewParts";
import { PANEL_IDS } from "@/views/character/layout/panelRegistry";
import { abilityMod, formatModifier } from "@/views/character/CharacterSheetUtils";
import { getExhaustedSpeed, getExhaustionD20Penalty, hasExhaustionAttackAndSaveDisadvantage } from "@/views/character/combat/CharacterExhaustion";
import {
  type InventoryItem,
  type ProficiencyMapLike,
  addsAbilityModToOffhandDamage,
  formatItemDamageType,
  formatItemProperties,
  getEquipState,
  getWeaponMasteryName,
  hasArmorProficiency,
  hasItemProperty,
  hasWeaponMastery,
  hasWeaponProficiency,
  isRangedWeapon,
  isShieldItem,
  isCompatibleAmmunition,
  isMonkWeapon,
  isWeaponItem,
  weaponAttackModifierBonus,
  weaponDamageModifierBonus,
  wornWeaponModifierBonus,
  weaponAbilityMod,
  weaponAttackAbility,
  weaponDamageDice,
} from "@/views/character/inventory/CharacterInventory";


export interface CharacterCombatPanelsProps {
  ruleset?: "5e" | "5.5e";
  effectiveAc: number;
  speed: number;
  movementModes?: Array<{ mode: "fly" | "swim" | "climb" | "burrow"; speed: number | null }>;
  level: number;
  initiativeBonus: number;
  strScore: number | null;
  dexScore: number | null;
  chaScore: number | null;
  intScore?: number | null;
  wisScore?: number | null;
  conScore?: number | null;
  pb: number;
  passivePerc: number;
  accentColor: string;
  inventory: InventoryItem[];
  classFeaturesList?: ClassFeatureEntry[];
  prof?: ProficiencyMapLike | null;
  parsedFeatureEffects?: ParsedFeatureEffects[] | null;
  nonProficientArmorPenalty: boolean;
  hasDisadvantage?: boolean;
  rageDamageBonus?: number;
  unarmedRageDamageBonus?: number;
  rageActive?: boolean;
  activeConditionKeys?: string[];
  embeddedStats?: boolean;
  showStats?: boolean;
  showActions?: boolean;
  exhaustion?: number;
  reactionUsed?: boolean;
  onToggleReaction?: (() => void) | null;
  incapacitated?: boolean;
}

export function featureBonusDamageFormula(feature: ClassFeatureEntry, fallbackLevel: number): string | undefined {
  const level = feature.progressionLevel ?? fallbackLevel;
  return feature.bonusDamage?.rolls
    .filter((roll) => (roll.level ?? 0) <= level)
    .sort((a, b) => (b.level ?? 0) - (a.level ?? 0))[0]?.formula;
}

function PassiveDamageRow({
  name,
  subtitle,
  damage,
  typeLabel,
  appliesTo,
}: {
  name: string;
  subtitle: string;
  damage: string;
  typeLabel: string;
  appliesTo: string;
}) {
  return (
    <div className="character-hover-row" style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto auto minmax(0,1fr)", gap: "0 8px", alignItems: "center", margin: "0 -8px", padding: "6px 8px", borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
      <div>
        <div style={{ fontSize: "var(--fs-subtitle)", fontWeight: 800, color: C.text }}>{name}</div>
        <div style={{ fontSize: "var(--fs-tiny)", color: C.muted }}>{subtitle}</div>
      </div>
      <div style={{ fontSize: "var(--fs-small)", color: C.muted, textAlign: "center" }}>{appliesTo}</div>
      <div style={{ fontSize: "var(--fs-small)", color: C.muted, textAlign: "center" }}>-</div>
      <div>
        <div style={{ fontSize: "var(--fs-subtitle)", fontWeight: 700, color: C.text }}>+{damage}</div>
        <div style={{ fontSize: "var(--fs-small)", color: C.muted }}>{typeLabel}</div>
      </div>
    </div>
  );
}

function FeatureAttackRow({ attack, toHit, modifier, disadvantage }: {
  attack: FeatureAttack;
  toHit: number;
  modifier: number;
  disadvantage: boolean;
}) {
  const translateUi = useUiTranslation("playerUi");
  const [result, setResult] = React.useState<{ label: "Attack roll" | "Damage roll"; total: number } | null>(null);
  const damage = `${attack.damageDice}${modifier ? formatModifier(modifier) : ""}`;

  function rollAttack() {
    const first = rollDiceExpr("1d20");
    const die = disadvantage ? Math.min(first, rollDiceExpr("1d20")) : first;
    setResult({ label: "Attack roll", total: die + toHit });
  }

  return (
    <div className="character-hover-row" style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto auto minmax(0,1fr)", gap: "0 8px", alignItems: "center", margin: "0 -8px", padding: "6px 8px", borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
      <div>
        <div style={{ fontSize: "var(--fs-subtitle)", fontWeight: 800, color: C.text }}>
          {attack.name}
        </div>
        <div style={{ fontSize: "var(--fs-tiny)", color: C.muted }}>
          {attack.usage}
        </div>
      </div>
      <div style={{ fontSize: "var(--fs-small)", color: C.muted, textAlign: "center" }}>{attack.range}</div>
      <div>
        <button type="button" title={translateUi("Attack roll")} onClick={rollAttack}>
          {formatModifier(toHit)}{disadvantage ? " D" : ""}
        </button>
      </div>
      <div>
        <button type="button" title={translateUi("Damage roll")} onClick={() => setResult({ label: "Damage roll", total: rollDiceExpr(damage) })}>
          {damage} {attack.damageType}
        </button>
        <div style={{ fontSize: "var(--fs-small)", color: C.muted }}>
          {attack.properties?.join(", ")}
        </div>
      </div>
      <div aria-live="polite" style={{ gridColumn: "3 / -1", fontSize: "var(--fs-small)", color: C.text }}>
        {result && `${translateUi(result.label)} · ${result.total}`}
      </div>
    </div>
  );
}

export function CharacterCombatPanels({
  ruleset,
  effectiveAc,
  speed,
  movementModes = [],
  level,
  initiativeBonus,
  strScore,
  dexScore,
  chaScore,
  intScore = null,
  wisScore = null,
  conScore = null,
  pb,
  passivePerc,
  accentColor,
  inventory,
  classFeaturesList = [],
  prof,
  parsedFeatureEffects,
  nonProficientArmorPenalty,
  hasDisadvantage = false,
  rageDamageBonus = 0,
  unarmedRageDamageBonus = 0,
  rageActive = false,
  activeConditionKeys = [],
  embeddedStats = false,
  showStats = true,
  showActions = true,
  exhaustion = 0,
  reactionUsed = false,
  onToggleReaction = null,
  incapacitated = false,
}: CharacterCombatPanelsProps) {
  const translateUi = useUiTranslation("playerUi");
  const compact = useIsNarrow("(max-width: 1024px)");
  const exhaustionPenalty = getExhaustionD20Penalty(ruleset, exhaustion);
  const displaySpeed = getExhaustedSpeed(ruleset, speed, exhaustion);
  const exhaustionAttackDisadvantage = hasExhaustionAttackAndSaveDisadvantage(ruleset, exhaustion);
  const speedAccent = exhaustion >= 6 ? "#dc2626" : exhaustion > 0 ? "#f59e0b" : undefined;
  const attackDisadvantage = nonProficientArmorPenalty || hasDisadvantage || exhaustionAttackDisadvantage;
  const actionItems = inventory.filter((it) => getEquipState(it) !== "backpack" && isWeaponItem(it) && (!it.attunement || it.attuned));
  const heldShield = inventory.some((it) =>
    getEquipState(it) !== "backpack"
    && isShieldItem(it)
    && (!it.attunement || it.attuned)
  );
  const nonProficientArmorItems = inventory.filter((it) => getEquipState(it) !== "backpack" && (isShieldItem(it) || /\barmor\b/i.test(it.type ?? "")) && !hasArmorProficiency(it, prof ?? undefined));
  const strMod = abilityMod(strScore);
  const dexMod = abilityMod(dexScore);
  const featureAttacks = classFeaturesList.flatMap((feature) =>
    (feature.attacks ?? []).map((attack, index) => ({ key: `${feature.id}:${index}`, attack })),
  );
  const attackCount = actionItems.length + featureAttacks.length + 1;
  const abilityModifiers = { str: strMod, dex: dexMod, con: abilityMod(conScore ?? null), int: abilityMod(intScore ?? null), wis: abilityMod(wisScore ?? null), cha: abilityMod(chaScore) };
  const unarmedAbilityOverride = deriveAttackAbilityOverrideFromEffects(parsedFeatureEffects ?? [], { raging: rageActive, isUnarmed: true });
  // Using Dexterity is an option (Martial Arts), so it only replaces a lower Strength.
  const unarmedUsesDex = unarmedAbilityOverride === "dex" && dexMod > strMod;
  const unarmedAttackAbilityMod = unarmedUsesDex ? dexMod : strMod;
  const unarmedDamageDice = deriveAttackDamageDiceOverrideFromEffects(parsedFeatureEffects ?? [], {
    level,
    scores: { str: strScore, dex: dexScore },
    raging: rageActive,
    isUnarmed: true,
    noWeaponOrShield: actionItems.length === 0 && !heldShield,
  });
  const unarmedAttackRollBonus = deriveAttackRollBonusFromEffects(parsedFeatureEffects ?? [], {
    level,
    scores: { str: strScore, dex: dexScore },
    raging: rageActive,
    item: null,
  });
  const unarmedToHit = unarmedAttackAbilityMod + pb + unarmedAttackRollBonus - exhaustionPenalty;
  const unarmedDamageBonus = unarmedAttackAbilityMod + (rageActive && !unarmedUsesDex ? unarmedRageDamageBonus : 0);
  const unarmedDmg = unarmedDamageDice
    ? `${unarmedDamageDice}${unarmedDamageBonus === 0 ? "" : `${unarmedDamageBonus >= 0 ? "+" : ""}${unarmedDamageBonus}`}`
    : String(1 + unarmedDamageBonus);

  function splitDamageDiceBonus(value: string | null | undefined): { dice: string; bonus: number } | null {
    const raw = String(value ?? "").trim();
    if (!raw) return null;
    const match = raw.match(/^(.+?)([+-]\d+)\s*$/);
    if (!match) return { dice: raw, bonus: 0 };
    return {
      dice: match[1].trim(),
      bonus: Number(match[2]) || 0,
    };
  }

  return (
    <>
      {showStats && <CollapsiblePanel
        title={translateUi("Combat Stats")}
        color={accentColor}
        storageKey={PANEL_IDS.combatStats}
        summary={`AC ${effectiveAc} · Init ${formatModifier(initiativeBonus)} · ${displaySpeed} ft${exhaustion > 0 ? " (exhausted)" : ""} · PP ${passivePerc}`}
        embedded={embeddedStats}
      >
        <div style={{ display: compact ? "grid" : "flex", gridTemplateColumns: compact ? "repeat(2, minmax(0, 1fr))" : undefined, borderRadius: "var(--radius-ctrl)", background: "rgba(255,255,255,0.04)", border: `1px solid ${C.panelBorder}`, overflow: "hidden" }}>
          {([
            { label: translateUi("Armor Class"), value: String(effectiveAc), icon: <IconShield size={13} />, accent: accentColor },
            { label: translateUi("Speed"),       value: `${displaySpeed} ft`,          icon: <IconSpeed size={13} />, accent: speedAccent },
            { label: translateUi("Initiative"),  value: formatModifier(initiativeBonus), icon: <IconInitiative size={13} />, accent: accentColor },
            { label: translateUi("Proficiency"), value: `+${pb}`,               accent: accentColor },
            { label: translateUi("Passive Perc."), value: String(passivePerc) },
          ] as Array<{ label: string; value: string; icon?: React.ReactNode; accent?: string }>).map(({ label, value, icon, accent }, i, arr) => (
            <div key={i} style={{ flex: 1, textAlign: "center", padding: "8px 6px", borderRight: i < arr.length - 1 ? "1px solid rgba(255,255,255,0.07)" : undefined }}>
              <div style={{ fontSize: "var(--fs-tiny)", fontWeight: 700, color: C.muted, textTransform: "uppercase", letterSpacing: "0.07em", marginBottom: 4 }}>{label}</div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 5, fontSize: "var(--fs-body)", fontWeight: 800, color: accent ?? C.text }}>
                {icon}
                {value}
              </div>
            </div>
          ))}
        </div>
        {movementModes.length > 0 && (
          <div style={{ marginTop: 10 }}>
            <div style={{ fontSize: "var(--fs-tiny)", fontWeight: 800, color: C.muted, textTransform: "uppercase", letterSpacing: "0.07em", marginBottom: 6 }}>
              {translateUi("Special Movement")}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {movementModes.map((entry) => (
                <span
                  key={entry.mode}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    fontSize: "var(--fs-small)",
                    fontWeight: 700,
                    color: accentColor,
                    background: `${accentColor}18`,
                    border: `1px solid ${accentColor}44`,
                    borderRadius: 999,
                    padding: "3px 10px",
                  }}
                >
                  {entry.mode[0].toUpperCase() + entry.mode.slice(1)} {entry.speed != null ? translateUi("{{value1}} ft", { value1: entry.speed }) : ""}
                </span>
              ))}
            </div>
          </div>
        )}
        {rageActive && (
          <div style={{ marginTop: 10 }}>
            <div style={{ fontSize: "var(--fs-tiny)", fontWeight: 800, color: C.muted, textTransform: "uppercase", letterSpacing: "0.07em", marginBottom: 6 }}>
              {translateUi("Rage")}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: "var(--fs-small)",
                  fontWeight: 700,
                  color: C.red,
                  background: `${C.red}18`,
                  border: `1px solid ${C.red}44`,
                  borderRadius: 999,
                  padding: "3px 10px",
                }}
              >
                {translateUi("Active")}
              </span>
              {rageDamageBonus > 0 && (
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    fontSize: "var(--fs-small)",
                    fontWeight: 700,
                    color: accentColor,
                    background: `${accentColor}18`,
                    border: `1px solid ${accentColor}44`,
                    borderRadius: 999,
                    padding: "3px 10px",
                  }}
                >
                  {translateUi("Rage Damage +")}{rageDamageBonus}
                </span>
              )}
            </div>
          </div>
        )}
      </CollapsiblePanel>}

      {showActions && <CollapsiblePanel
        title={translateUi("Actions")}
        color={accentColor}
        storageKey={PANEL_IDS.actions}
        summary={`${attackCount} attack${attackCount === 1 ? "" : "s"}`}
      >
        {onToggleReaction ? (
          <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 10 }}>
            <button
              type="button"
              disabled={incapacitated}
              onClick={() => { if (!incapacitated) onToggleReaction(); }}
              title={incapacitated ? translateUi("Reaction unavailable while incapacitated") : reactionUsed ? translateUi("Reaction used — click to restore") : translateUi("Reaction available — click to mark used")}
              style={{
                all: "unset",
                cursor: incapacitated ? "not-allowed" : "pointer",
                padding: "1px 6px",
                borderRadius: 999,
                fontSize: "var(--fs-tiny)",
                fontWeight: 900,
                border: `1px solid ${reactionUsed ? C.muted : "#ff8c42"}`,
                color: reactionUsed ? C.muted : "#ff8c42",
                background: reactionUsed ? "transparent" : "rgba(255,140,66,0.094)",
                opacity: incapacitated || reactionUsed ? 0.5 : 1,
                transition: "all 150ms ease",
              }}
            >
              ⚡R
            </button>
          </div>
        ) : null}
        {incapacitated ? (
          <div style={{ marginBottom: 10, color: C.colorPinkRed, fontSize: "var(--fs-small)", fontWeight: 800 }}>
            {translateUi("Incapacitated — actions and reactions are unavailable.")}
          </div>
        ) : null}
        {nonProficientArmorItems.length > 0 && (
          <div style={{
            marginBottom: 10,
            padding: "8px 10px",
            borderRadius: "var(--radius-ctrl)",
            border: "1px solid rgba(248,113,113,0.35)",
            background: "rgba(248,113,113,0.10)",
            color: "#fca5a5",
            fontSize: "var(--fs-small)",
            fontWeight: 700,
          }}>
            {translateUi("Not proficient with equipped armor: disadvantage on STR/DEX attacks and you can't cast spells.")}
          </div>
        )}
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto auto minmax(0,1fr)", gap: "0 8px", marginBottom: 6 }}>
          {(["ATTACK", "RANGE", "HIT / DC", "DAMAGE / NOTES"] as const).map((h) => (
            <div key={h} style={{ fontSize: "var(--fs-tiny)", fontWeight: 900, letterSpacing: "0.07em", textTransform: "uppercase", color: C.muted, paddingBottom: 4, borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
              {h}
            </div>
          ))}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          {actionItems.map((it) => {
            const state = getEquipState(it);
            const attackState = state === "mainhand-2h" ? "mainhand-2h" : state === "offhand" ? "offhand" : "mainhand-1h";
            const weaponDice = weaponDamageDice(it, attackState);
            // Martial Arts lets a monk weapon roll the Martial Arts die when that is better.
            const martialArtsDice = isMonkWeapon(it)
              ? deriveAttackDamageDiceOverrideFromEffects(parsedFeatureEffects ?? [], { level, raging: rageActive, isWeapon: true, isMonkWeapon: true })
              : null;
            const dmg = martialArtsDice && averageDice(martialArtsDice) > averageDice(weaponDice ?? "")
              ? `${martialArtsDice}${splitDamageDiceBonus(weaponDice)?.bonus ? `+${splitDamageDiceBonus(weaponDice)!.bonus}` : ""}`
              : weaponDice;
            const weaponScores = { strScore, dexScore, chaScore, intScore, wisScore, conScore };
            const attackAbility = weaponAttackAbility(it, weaponScores, parsedFeatureEffects);
            const ability = weaponAbilityMod(it, weaponScores, parsedFeatureEffects);
            const proficient = hasWeaponProficiency(it, prof ?? undefined);
            const masteryKnown = hasWeaponMastery(it, prof ?? undefined);
            const masteryName = masteryKnown ? getWeaponMasteryName(it) : null;
            const ranged = isRangedWeapon(it);
            const linkedAmmoCandidate = ranged && it.linkedAmmoId ? inventory.find((entry) => entry.id === it.linkedAmmoId) ?? null : null;
            const linkedAmmo = linkedAmmoCandidate && isCompatibleAmmunition(it, linkedAmmoCandidate) ? linkedAmmoCandidate : null;
            const attackMagicBonus = weaponAttackModifierBonus(it, ranged)
              + (linkedAmmo ? weaponAttackModifierBonus(linkedAmmo, ranged) : 0)
              + wornWeaponModifierBonus(inventory, it, ranged, "attacks");
            const damageMagicBonus = weaponDamageModifierBonus(it, ranged)
              + (linkedAmmo ? weaponDamageModifierBonus(linkedAmmo, ranged) : 0)
              + wornWeaponModifierBonus(inventory, it, ranged, "damage");
            const featureAttackRollBonus = deriveAttackRollBonusFromEffects(parsedFeatureEffects ?? [], {
              level,
              scores: { str: strScore, dex: dexScore, cha: chaScore, int: intScore, wis: wisScore, con: conScore },
              raging: rageActive,
              item: it,
            });
            const toHit = ability + (proficient ? pb : 0) + attackMagicBonus + featureAttackRollBonus - exhaustionPenalty;
            const damageAbility = attackState === "offhand" && !addsAbilityModToOffhandDamage(it, parsedFeatureEffects) ? 0 : ability;
            const rageBonus = rageActive && attackAbility === "str" ? rageDamageBonus : 0;
            const featureDamageBonus = deriveAttackDamageBonusFromEffects(parsedFeatureEffects ?? [], {
              level,
              scores: { str: strScore, dex: dexScore, cha: chaScore, int: intScore, wis: wisScore, con: conScore },
              // Rage is added separately above to avoid double-counting.
              raging: false,
              isWeapon: true,
              attackAbility,
              item: it,
              hasOtherWeapon: actionItems.some((other) => other.id !== it.id),
            });
            const damageType = formatItemDamageType(it.dmgType);
            const props = formatItemProperties(it.properties);
            const isReach = hasItemProperty(it, "R");
            const rangeLabel = ranged ? (it.properties?.find((p) => /^\d/.test(p)) ?? "Range") : `${isReach ? "10" : "5"} ft.`;
            const parsedDmg = splitDamageDiceBonus(dmg);
            const totalFlatBonus = damageAbility + rageBonus + featureDamageBonus + damageMagicBonus + (parsedDmg?.bonus ?? 0);
            const flatBonusText = totalFlatBonus === 0 ? "" : `${totalFlatBonus >= 0 ? "+" : ""}${totalFlatBonus}`;
            const dmgText = parsedDmg ? `${parsedDmg.dice}${flatBonusText}${damageType ? ` ${damageType}` : ""}` : "-";
            const modeLabel = attackState === "mainhand-2h" ? "2H" : attackState === "offhand" ? "Offhand" : null;

            return (
              <div key={`${it.id}:${attackState}`} className="character-hover-row" style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto auto minmax(0,1fr)", gap: "0 8px", alignItems: "center", margin: "0 -8px", padding: "6px 8px", borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <span style={{ fontSize: "var(--fs-subtitle)", fontWeight: 800, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{it.name}</span>
                    {modeLabel && <span style={{ fontSize: "var(--fs-tiny)", fontWeight: 800, color: accentColor, border: `1px solid ${accentColor}44`, background: `${accentColor}18`, borderRadius: 999, padding: "1px 5px" }}>{modeLabel}</span>}
                    {masteryName && <Tooltip text={`Weapon Mastery: ${masteryName}`} multiline><span style={{ fontSize: "var(--fs-tiny)", fontWeight: 800, color: C.colorGold, border: `1px solid ${withAlpha(C.colorGold, 0.35)}`, background: withAlpha(C.colorGold, 0.12), borderRadius: 999, padding: "1px 5px", cursor: "help" }}>{masteryName}</span></Tooltip>}
                    {linkedAmmo && <span title={translateUi("Loaded ammunition: {{value1}}", { value1: linkedAmmo.name })} style={{ fontSize: "var(--fs-tiny)", fontWeight: 800, color: "#34d399", border: "1px solid rgba(52,211,153,0.4)", background: "rgba(52,211,153,0.12)", borderRadius: 999, padding: "1px 5px" }}>{linkedAmmo.name}</span>}
                    {!proficient && <span style={{ fontSize: "var(--fs-tiny)", color: C.red, fontWeight: 700 }}>{translateUi("No proficiency")}</span>}
                    {attackDisadvantage && <span style={{ fontSize: "var(--fs-tiny)", color: C.colorPinkRed, fontWeight: 700 }}>D</span>}
                  </div>
                  <div style={{ fontSize: "var(--fs-tiny)", color: C.muted }}>{isWeaponItem(it) ? (isRangedWeapon(it) ? "Ranged Weapon" : "Melee Weapon") : it.type ?? ""}</div>
                </div>
                <div style={{ fontSize: "var(--fs-small)", color: C.muted, textAlign: "center", whiteSpace: "nowrap" }}>{rangeLabel}</div>
                <div
                  style={{
                    fontSize: "var(--fs-title)",
                    fontWeight: 900,
                    color: attackDisadvantage ? C.colorPinkRed : C.text,
                    textAlign: "center",
                    minWidth: 36,
                    border: `1px solid ${proficient ? accentColor + "55" : C.panelBorder}`,
                    borderRadius: "var(--radius-ctrl)",
                    padding: "3px 6px",
                    background: "rgba(255,255,255,0.04)",
                  }}
                >
                  {formatModifier(toHit)}{attackDisadvantage ? " D" : ""}
                </div>
                <div>
                  <div style={{ fontSize: "var(--fs-subtitle)", fontWeight: 700, color: C.text }}>{dmgText}</div>
                  {props && <div style={{ fontSize: "var(--fs-small)", color: C.muted }}>{props}</div>}
                </div>
              </div>
            );
          })}

          {featureAttacks.map(({ key, attack }) => {
            const modifier = Math.max(...attack.abilities.map((ability) => abilityModifiers[ability]));
            return (
              <FeatureAttackRow
                key={key}
                attack={attack}
                toHit={modifier + (attack.proficient ? pb : 0) - exhaustionPenalty}
                modifier={modifier}
                disadvantage={Boolean(attackDisadvantage)}
              />
            );
          })}

          {classFeaturesList.map((feature) => {
            const bonus = feature.bonusDamage;
            if (!bonus || (bonus.requiredCondition && !activeConditionKeys.includes(bonus.requiredCondition))) return null;
            const damage = featureBonusDamageFormula(feature, level);
            return damage && (
              <PassiveDamageRow
                key={feature.id}
                name={bonus.name}
                subtitle={bonus.usage}
                damage={damage}
                typeLabel={bonus.damageType}
                appliesTo={bonus.appliesTo}
              />
            );
          })}

          <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto auto minmax(0,1fr)", gap: "0 8px", alignItems: "center", padding: "6px 0" }}>
            <div>
              <div style={{ fontSize: "var(--fs-subtitle)", fontWeight: 800, color: C.text }}>{translateUi("Unarmed Strike")}</div>
              <div style={{ fontSize: "var(--fs-tiny)", color: C.muted }}>{translateUi("Melee Attack")}</div>
            </div>
            <div style={{ fontSize: "var(--fs-small)", color: C.muted, textAlign: "center", whiteSpace: "nowrap" }}>{translateUi("5 ft.")}</div>
            <div style={{ fontSize: "var(--fs-title)", fontWeight: 900, color: attackDisadvantage ? C.colorPinkRed : C.text, textAlign: "center", minWidth: 36, border: `1px solid ${C.panelBorder}`, borderRadius: "var(--radius-ctrl)", padding: "3px 6px", background: "rgba(255,255,255,0.04)" }}>
              {formatModifier(unarmedToHit)}{attackDisadvantage ? " D" : ""}
            </div>
            <div>
              <div style={{ fontSize: "var(--fs-subtitle)", fontWeight: 700, color: C.text }}>{unarmedDmg}</div>
              <div style={{ fontSize: "var(--fs-small)", color: C.muted }}>{translateUi("Bludgeoning")}</div>
            </div>
          </div>
        </div>
      </CollapsiblePanel>}
    </>
  );
}
