import { compactSpellComponents } from "@beholden/shared/domain";
import { ItemChargeStepper, MAX_CHARGE_PIPS } from "@/views/character/inventory/ItemChargeStepper";
import { useIsNarrow } from "@beholden/shared/ui/useIsNarrow";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import React from "react";
import { api } from "@/services/api";
import { C } from "@/lib/theme";
import { Button } from "@/ui/Button";
import { CollapsiblePanel, inventoryRarityColor } from "@/views/character/CharacterViewParts";
import { PANEL_IDS } from "@/views/character/layout/panelRegistry";
import { type InventoryItem, type ParsedItemSpell, getEquipState, getItemSpells, getStoredItemSpells } from "@/views/character/inventory/CharacterInventory";
import type { ConditionInstance } from "@/views/character/CharacterSheetTypes";
import {
  FetchedSpellDetail,
  DMG_COLORS,
  DMG_EMOJI,
  LEVEL_LABELS,
  SPELL_ROW_GRID_WITH_MARKER,
  abbrevTime,
  getScaledSpellDamage,
  spellColumnHeaderStyle,
} from "@/views/character/spells/CharacterSpellShared";
import { SpellDrawer } from "@/views/character/spells/CharacterSpellDrawers";

type SpellLookupRow = {
  query: string;
  match: (FetchedSpellDetail & { text?: string | null }) | null;
};

export function ItemSpellsPanel({
  items,
  pb,
  intScore,
  wisScore,
  chaScore,
  ruleset,
  accentColor,
  onChargeChange,
  spellcastingBlocked = false,
  spellSaveDcBonus = 0,
  conditions = [],
  onCastCondition,
}: {
  items: InventoryItem[];
  pb: number;
  intScore: number | null;
  wisScore: number | null;
  chaScore: number | null;
  ruleset?: "5e" | "5.5e";
  accentColor: string;
  onChargeChange: (itemId: string, charges: number) => Promise<void> | void;
  spellcastingBlocked?: boolean;
  spellSaveDcBonus?: number;
  conditions?: ConditionInstance[];
  onCastCondition?: (key: string, spend?: { itemId: string; charges: number }) => Promise<void> | void;
}) {
  const translateUi = useUiTranslation("playerUi");
  const phone = useIsNarrow("(max-width: 760px)");
  const [details, setDetails] = React.useState<Record<string, FetchedSpellDetail>>({});
  const [selectedSpell, setSelectedSpell] = React.useState<FetchedSpellDetail | null>(null);
  const [chargeSavingId, setChargeSavingId] = React.useState<string | null>(null);
  const [chargeError, setChargeError] = React.useState<{ itemId: string; message: string } | null>(null);
  const failedKeysRef = React.useRef<Set<string>>(new Set());

  const saveCharges = async (itemId: string, charges: number, save = onChargeChange) => {
    setChargeSavingId(itemId);
    setChargeError(null);
    try {
      await save(itemId, charges);
      return true;
    } catch (error) {
      setChargeError({
        itemId,
        message: error instanceof Error ? error.message : translateUi("Inventory changed. The latest sheet has been reloaded; redo the charge change."),
      });
      return false;
    } finally {
      setChargeSavingId(null);
    }
  };

  const itemsWithSpells = React.useMemo(
    () =>
      items
        .filter((item) => getEquipState(item) !== "backpack")
        .filter((item) => !item.attunement || item.attuned)
        .map((item) => ({ item, spells: [...getItemSpells(item.spells), ...getStoredItemSpells(item.storedSpells)] }))
        .filter(({ item, spells }) => spells.length > 0 || (item.chargesMax ?? 0) > 0),
    [items]
  );

  const allKeys = React.useMemo(
    () =>
      itemsWithSpells.flatMap(({ spells }) =>
        spells.map((spell) => spell.id)
      ),
    [itemsWithSpells]
  );
  React.useEffect(() => {
    const missingIds = allKeys.filter((id) => !details[id] && !failedKeysRef.current.has(id));
    if (missingIds.length === 0) return;
    let alive = true;
    api<{ rows: SpellLookupRow[] }>("/api/spells/lookup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: missingIds, includeText: true, ruleset }),
    })
      .then((payload) => {
        if (!alive) return;
        const updates: Record<string, FetchedSpellDetail> = {};
        for (const row of payload.rows ?? []) {
          if (!row?.match?.id) continue;
          const detail = row.match;
          const enriched: FetchedSpellDetail = {
            ...detail,
          };
          updates[row.query] = enriched;
        }
        if (Object.keys(updates).length > 0) {
          setDetails((prev) => ({ ...prev, ...updates }));
        }
      })
      .catch(() => {
        if (!alive) return;
        for (const id of missingIds) failedKeysRef.current.add(id);
      });
    return () => {
      alive = false;
    };
  }, [allKeys, details, ruleset]);

  if (!itemsWithSpells.length) return null;

  const spellMod = Math.max(
    Math.floor(((intScore ?? 10) - 10) / 2),
    Math.floor(((wisScore ?? 10) - 10) / 2),
    Math.floor(((chaScore ?? 10) - 10) / 2),
  );
  const saveDc = 8 + pb + spellMod + spellSaveDcBonus;
  const spellAtk = pb + spellMod;

  return (
    <>
      {itemsWithSpells.map(({ item, spells }) => {
        const chargesMax = item.chargesMax ?? 0;
        const charges = item.charges ?? chargesMax;
        const itemSaveDc = item.spellcasting && typeof item.spellcasting === "object" && item.spellcasting.dc !== undefined
          ? item.spellcasting.dc
          : saveDc;
        const itemSpellAtk = item.spellcasting && typeof item.spellcasting === "object" && item.spellcasting.attack !== undefined
          ? item.spellcasting.attack
          : spellAtk;
        const groups = new Map<number, ParsedItemSpell[]>();

        for (const spell of spells) {
          const level = spell.level ?? details[spell.id]?.level ?? -1;
          if (!groups.has(level)) groups.set(level, []);
          groups.get(level)!.push(spell);
        }

        return (
          <CollapsiblePanel
            key={item.id}
            title={item.name.replace(/\s*\[.+\]$/, "")}
            color={inventoryRarityColor(item.rarity ?? null)}
            storageKey={`${PANEL_IDS.itemSpells}-${item.id}`}
            actions={chargesMax > 0 ? (
              <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 5 }}>
                <span style={{ fontSize: "var(--fs-tiny)", color: C.muted, marginRight: 3 }}>{translateUi("charges")} {charges}/{chargesMax}</span>
                {chargesMax > MAX_CHARGE_PIPS ? (
                  <ItemChargeStepper current={charges} max={chargesMax}
                    disabled={chargeSavingId === item.id}
                    onChange={(next) => { void saveCharges(item.id, next); }} />
                ) : Array.from({ length: chargesMax }).map((_, i) => {
                  const filled = i < charges;
                  return (
                    <button
                      key={i}
                      title={filled ? translateUi("Use charge") : translateUi("Recover charge")}
                      disabled={chargeSavingId === item.id}
                      onClick={() => { void saveCharges(item.id, i < charges ? i : i + 1); }}
                      style={{
                        width: 16, height: 16, borderRadius: "50%", padding: 0, cursor: "pointer",
                        border: `2px solid ${filled ? "#ef4444" : C.panelBorder}`,
                        background: filled ? "#ef4444" : "transparent",
                      }}
                    />
                  );
                })}
              </div>
            ) : undefined}
          >
            {chargeError?.itemId === item.id ? (
              <div role="alert" style={{ color: C.red, fontSize: "var(--fs-small)", marginBottom: 8 }}>{chargeError.message}</div>
            ) : null}
            {spells.length === 0 ? (
              <div style={{ color: C.muted, fontSize: "var(--fs-small)" }}>{translateUi("Track this item's use with the resource above. It recovers on a Long Rest.")}</div>
            ) : null}
            {spellcastingBlocked && spells.length > 0 && (
              <div style={{
                marginBottom: 10, padding: "8px 10px", borderRadius: "var(--radius-ctrl)",
                border: "1px solid rgba(248,113,113,0.35)", background: "rgba(248,113,113,0.10)",
                color: "#fca5a5", fontSize: "var(--fs-small)", fontWeight: 700,
              }}>
                {translateUi("You can't cast spells while wearing armor or a shield without proficiency.")}
              </div>
            )}

            <div style={{ opacity: spellcastingBlocked ? 0.65 : 1 }}>
              {[...groups.entries()].sort(([a], [b]) => a - b).map(([level, groupSpells]) => (
                <div key={level} style={{ marginBottom: 14 }}>
                  <div style={{
                    fontSize: "var(--fs-small)", fontWeight: 800, color: accentColor, textTransform: "uppercase",
                    letterSpacing: 1, paddingBottom: 5, borderBottom: `1px solid ${accentColor}40`, marginBottom: 8,
                  }}>
                    {level === -1 ? (groupSpells.every((spell) => failedKeysRef.current.has(spell.id)) ? "Unknown level" : "Loading...") : LEVEL_LABELS[level] ?? translateUi("Level {{value1}}", { value1: level })}
                  </div>

                  <div hidden={phone} style={{ display: phone ? "none" : "grid", gridTemplateColumns: SPELL_ROW_GRID_WITH_MARKER, gap: "0 8px", alignItems: "end", marginBottom: 4 }}>
                    <div style={spellColumnHeaderStyle}>{translateUi("CST")}</div>
                    <div style={spellColumnHeaderStyle}>{translateUi("NAME")}</div>
                    <div style={{ ...spellColumnHeaderStyle, textAlign: "center" }}>{translateUi("TIME")}</div>
                    <div style={{ ...spellColumnHeaderStyle, textAlign: "center" }}>{translateUi("HIT / DC")}</div>
                    <div style={{ ...spellColumnHeaderStyle, textAlign: "center" }}>{translateUi("EFFECT")}</div>
                  </div>

                  {groupSpells.map((spell, i) => {
                    const detail = details[spell.id];
                    const damage = detail ? getScaledSpellDamage(detail, 1, Math.max(1, detail.level ?? 1), spellMod) : null;
                    const dmgColor = damage ? (DMG_COLORS[damage.type] ?? C.text) : null;
                    const concentration = detail ? Boolean(detail.concentration) : false;
                    const check = detail?.check;
                    const usesSave = Boolean(check && check !== "attack");
                    const usesAtk = check === "attack";
                    const compactComponents = compactSpellComponents(detail?.components, detail?.costlyMaterial);
                    const selfCastConditionKey = detail?.selfCastCondition;
                    const isSelfCastActive = Boolean(selfCastConditionKey) && conditions.some((condition) => condition.key === selfCastConditionKey);
                    const chargeCost = spell.cost === "level" ? (detail?.level ?? 1) : spell.cost;
                    const canAffordCast = charges >= chargeCost;
                    const castToggle = selfCastConditionKey && onCastCondition && !spell.stored
                      ? {
                          active: isSelfCastActive,
                          disabled: !isSelfCastActive && (spellcastingBlocked || !canAffordCast),
                          onToggle: async () => {
                            if (isSelfCastActive) {
                              await saveCharges(item.id, charges, () => onCastCondition(selfCastConditionKey));
                            } else if (!spellcastingBlocked && canAffordCast) {
                              await saveCharges(item.id, charges - chargeCost, (itemId, nextCharges) =>
                                onCastCondition(selfCastConditionKey, { itemId, charges: nextCharges }));
                            }
                          },
                        }
                      : undefined;

                    return (
                      <div
                        key={i}
                        className="character-hover-row"
                        style={{
                          display: "grid", gridTemplateColumns: phone ? "repeat(2, minmax(0,1fr))" : SPELL_ROW_GRID_WITH_MARKER,
                          ...(phone ? { overflowWrap: "anywhere" } : {}),
                          alignItems: "center", gap: phone ? "8px" : "0 8px",
                          margin: "0 -8px", padding: "7px 8px", borderBottom: "1px solid rgba(255,255,255,0.04)",
                          cursor: detail ? "pointer" : "default",
                        }}
                        onClick={() => { if (detail) setSelectedSpell(detail); }}
                      >
                        <div title={spell.stored ? translateUi("Stored spell") : translateUi("{{value1}} charge{{value2}}", { value1: spell.cost === "level" ? "Spell level" : spell.cost, value2: spell.cost !== 1 ? "s" : "" })} style={{
                          width: phone ? 44 : 20, height: phone ? 44 : 20, borderRadius: "50%",
                          background: accentColor, display: "grid", placeItems: "center", flexShrink: 0,
                        }}>
                          <span style={{ color: "#fff", fontSize: "var(--fs-tiny)", fontWeight: 900, lineHeight: 1 }}>{spell.stored ? "S" : spell.cost === "level" ? "L" : spell.cost}</span>
                        </div>

                        <div style={{ minWidth: 0, ...(phone ? { gridColumn: "1 / -1", gridRow: 1 } : {}) }}>
                          <div style={{ fontWeight: 700, fontSize: "var(--fs-subtitle)", color: C.text }}>
                            {detail?.name ?? spell.id}
                            {concentration && <span title={translateUi("Concentration")} style={{ marginLeft: 5, fontSize: "var(--fs-tiny)", color: C.colorRitual }}>◆</span>}
                          </div>
                          {compactComponents && <div style={{ fontSize: "var(--fs-tiny)", color: C.muted }}>{compactComponents}</div>}
                        </div>

                        <div style={{ minWidth: 0, fontSize: "var(--fs-small)", color: C.muted, textAlign: "center", lineHeight: 1.25 }}>
                          {detail ? abbrevTime(detail.time ?? "-") : ""}
                        </div>

                        {detail && (usesSave || usesAtk) ? (
                          <div style={{ minWidth: 0, textAlign: "center" }}>
                            <div style={{ fontSize: "var(--fs-tiny)", color: C.muted, fontWeight: 700 }}>{usesSave ? (detail.save ?? "SAVE") : translateUi("ATK")}</div>
                            <div style={{ fontWeight: 900, fontSize: "var(--fs-body)", color: spellcastingBlocked ? C.colorPinkRed : accentColor, lineHeight: 1.2 }}>
                              {usesSave ? `${spell.dc ?? itemSaveDc}${spellcastingBlocked ? " X" : ""}` : `${(spell.attack ?? itemSpellAtk) >= 0 ? "+" : ""}${spell.attack ?? itemSpellAtk}${spellcastingBlocked ? " X" : ""}`}
                            </div>
                          </div>
                        ) : <div />}

                          {damage ? (
                          <div style={{
                            minWidth: 0,
                            padding: "4px 7px", borderRadius: 6, border: `1px solid ${dmgColor}55`,
                            background: `${dmgColor}15`, textAlign: "center", whiteSpace: "nowrap",
                          }}>
                            <span style={{ fontWeight: 800, fontSize: "var(--fs-subtitle)", color: C.text }}>{damage.dice}</span>
                            <span style={{ fontSize: "var(--fs-small)", marginLeft: 3 }}>{damage.types.map((type) => DMG_EMOJI[type] ?? "◆").join(" ")}</span>
                          </div>
                        ) : castToggle ? (
                          <Button
                            type="button"
                            variant={castToggle.active ? "danger" : "primary"}
                            disabled={castToggle.disabled}
                            onClick={(event) => { event.stopPropagation(); void castToggle.onToggle(); }}
                            title={castToggle.active ? translateUi("End this spell's effect") : castToggle.disabled ? translateUi("Not enough charges remaining") : translateUi("Cast this spell")}
                            style={{
                              minWidth: 0,
                              padding: "4px 10px", borderRadius: 6,
                              fontWeight: 800, fontSize: "var(--fs-tiny)", textTransform: "uppercase", letterSpacing: "0.04em",
                              // "Cast" follows the character's accent color like the rest of the
                              // row (ATK/SAVE, cost markers); "End" stays the semantic danger red.
                              ...(castToggle.active ? {} : { background: accentColor, color: "#fff" }),
                            }}
                          >
                            {castToggle.active ? translateUi("End") : translateUi("Cast")}
                          </Button>
                        ) : <div />}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </CollapsiblePanel>
        );
      })}
      {selectedSpell && (
        <SpellDrawer spell={selectedSpell} onClose={() => setSelectedSpell(null)} spellMod={spellMod} />
      )}
    </>
  );
}
