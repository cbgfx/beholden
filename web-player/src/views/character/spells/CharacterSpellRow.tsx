import { formatModifier } from "@/views/character/CharacterSheetUtils";
import { compactSpellComponents } from "@beholden/shared/domain";
import type { ReactNode } from "react";
import { useIsNarrow } from "@beholden/shared/ui/useIsNarrow";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { C } from "@/lib/theme";
import { Button } from "@/ui/Button";
import { DMG_EMOJI, abbrevTime, type FetchedSpellDetail } from "@/views/character/spells/CharacterSpellShared";

function spellUsesSave(d: FetchedSpellDetail | undefined): boolean {
  return Boolean(d?.check && d.check !== "attack");
}
function spellUsesAttack(d: FetchedSpellDetail | undefined): boolean {
  return d?.check === "attack";
}

export interface SpellRowEntry {
  key: string;
  searchName: string;
  source: string;
  level?: number | null;
  forcedPrepared: boolean;
  classEntryId?: string | null;
}

export function CharacterSpellRow({
  entry,
  detail,
  isCantrip,
  accentColor,
  spellRowGrid,
  usesFlexiblePreparedList,
  usesPreparedSpellSelection,
  isPrepared,
  preparedLocked,
  preparedLimit,
  entrySpellAtk,
  scaledDamageText,
  scaledDamageTypes,
  dmgColor,
  spellcastingBlocked,
  castToggle,
  grantOptions,
  onTogglePrepared,
  onSelect,
}: {
  entry: SpellRowEntry;
  detail: FetchedSpellDetail | undefined;
  isCantrip: boolean;
  accentColor: string;
  spellRowGrid: string;
  usesFlexiblePreparedList: boolean;
  usesPreparedSpellSelection: boolean;
  isPrepared: boolean;
  preparedLocked: boolean;
  preparedLimit: number;
  entrySpellAtk: number;
  scaledDamageText: string | null;
  scaledDamageTypes: string[];
  dmgColor: string | null;
  spellcastingBlocked: boolean;
  /** Present only for spells with a known self-toggle effect (e.g. Mage Armor) — renders a CAST/END button in the Effect column. */
  castToggle?: { active: boolean; disabled?: boolean; onToggle: () => void | Promise<void> };
  grantOptions?: ReactNode;
  onTogglePrepared: () => void;
  onSelect: () => void;
}) {
  const translateUi = useUiTranslation("playerUi");
  const phone = useIsNarrow("(max-width: 760px)");
  const d = detail;
  const spellMeta = compactSpellComponents(d?.components, d?.costlyMaterial);
  const isAlwaysPrepared = entry.forcedPrepared;
  const fixed = !usesPreparedSpellSelection || isCantrip || isAlwaysPrepared;
  const conc = d ? Boolean(d.concentration) : false;
  const usesSave = spellUsesSave(d);
  const usesAtk = spellUsesAttack(d);

  return (
    <div className="character-hover-row" style={{
      display: "grid",
      gridTemplateColumns: phone ? "repeat(2, minmax(0, 1fr))" : spellRowGrid,
      overflowWrap: phone ? "anywhere" : undefined,
      alignItems: "center", gap: phone ? "8px" : "0 8px",
      margin: "0 -6px", padding: "6px", borderBottom: "1px solid rgba(255,255,255,0.04)",
      cursor: d ? "pointer" : "default",
    }}
      onClick={(ev) => {
        if ((ev.target as HTMLElement).closest("button")) return;
        if (d) onSelect();
      }}
    >
      {/* Preparation status */}
      {usesFlexiblePreparedList && (
        <button
          onClick={() => {
            if (usesPreparedSpellSelection && !isCantrip && !isAlwaysPrepared && !preparedLocked) {
              onTogglePrepared();
            }
          }}
          title={
            !usesPreparedSpellSelection
              ? isCantrip
                ? translateUi("Known cantrip")
                : usesFlexiblePreparedList
                  ? translateUi("On your prepared spell list")
                  : translateUi("Known spell")
              : isCantrip
                ? translateUi("Cantrip (always prepared)")
                : isAlwaysPrepared
                  ? translateUi("Always prepared")
                : isPrepared
                  ? translateUi("Mark unprepared")
                  : preparedLocked
                    ? translateUi("Prepared limit reached ({{value1}})", { value1: preparedLimit })
                    : translateUi("Mark prepared")
          }
          type="button" aria-label={entry.searchName} aria-pressed={isPrepared} aria-disabled={fixed || preparedLocked}
          style={{
            width: phone ? 44 : 20, height: phone ? 44 : 20, borderRadius: "50%", padding: 0,
            cursor: !usesPreparedSpellSelection || isCantrip || isAlwaysPrepared || preparedLocked ? "default" : "pointer",
            border: `2px solid ${
              isAlwaysPrepared
                ? "rgba(196,181,253,0.95)"
                : isPrepared
                  ? accentColor
                  : "rgba(255,255,255,0.25)"
            }`,
            background: isAlwaysPrepared ? "rgba(196,181,253,0.28)" : isPrepared ? accentColor : preparedLocked ? "rgba(255,255,255,0.05)" : "transparent",
            opacity: preparedLocked ? 0.65 : 1,
            flexShrink: 0,
          }}
        />
      )}

      {/* Name + meta */}
      <div style={{ minWidth: 0, ...(phone ? { gridColumn: "1 / -1", gridRow: 1 } : {}) }} title={entry.source ? translateUi("Granted by: {{value1}}{{value2}}", { value1: entry.source, value2: entry.level != null ? ` (Level ${entry.level})` : "" }) : undefined}>
        <div style={{ fontWeight: 700, fontSize: "var(--fs-subtitle)", color: isPrepared ? C.text : C.muted }}>
          {entry.searchName}
          {conc && <span title={translateUi("Concentration")} style={{ marginLeft: 5, fontSize: "var(--fs-tiny)", color: C.colorRitual }}>◆</span>}
        </div>
        {spellMeta && <div style={{ fontSize: "var(--fs-tiny)", color: C.muted }}>{spellMeta}</div>}
      </div>

      {/* Time */}
      <div style={{ minWidth: 0, fontSize: "var(--fs-small)", color: C.muted, textAlign: "center", lineHeight: 1.25 }}>
        {phone ? `${translateUi("TIME")}: ` : ""}{d ? abbrevTime(d.time ?? "—") : ""}
      </div>

      {/* HIT / SAVE */}
      {d && (usesSave || usesAtk) ? (
        <div style={{ minWidth: 0, textAlign: "center" }}>
          <div style={{ fontSize: "var(--fs-tiny)", color: C.muted, fontWeight: 700 }}>
            {usesSave ? translateUi("SAVE") : translateUi("ATK")}
          </div>
          <div style={{ fontWeight: 900, fontSize: "var(--fs-body)", color: spellcastingBlocked ? C.colorPinkRed : accentColor, lineHeight: 1.2 }}>
            {usesSave ? `${(d.check ?? "").toUpperCase()}${spellcastingBlocked ? " X" : ""}` : `${formatModifier(entrySpellAtk)}${spellcastingBlocked ? " X" : ""}`}
          </div>
        </div>
      ) : <div />}

      {/* Effect */}
      {scaledDamageText ? (
        <div style={{
          minWidth: 0,
          padding: "4px 7px", borderRadius: 6, border: `1px solid ${dmgColor}55`,
          background: `${dmgColor}15`, textAlign: "center", overflowWrap: "anywhere",
        }}>
          <span style={{ fontWeight: 800, fontSize: "var(--fs-subtitle)", color: C.text }}>{scaledDamageText}</span>
          <span style={{ fontSize: "var(--fs-small)", marginLeft: 3 }}>{scaledDamageTypes.map((type) => DMG_EMOJI[type] ?? "◆").join(" ")}</span>
        </div>
      ) : castToggle ? (
        <Button
          type="button"
          variant={castToggle.active ? "danger" : "primary"}
          disabled={castToggle.disabled}
          onClick={(event) => { event.stopPropagation(); void castToggle.onToggle(); }}
          title={castToggle.active ? translateUi("End this spell's effect") : castToggle.disabled ? translateUi("No spell slots remaining") : translateUi("Cast this spell")}
          style={{
            minWidth: 0,
            padding: "4px 10px", borderRadius: 6,
            fontWeight: 800, fontSize: "var(--fs-tiny)", textTransform: "uppercase", letterSpacing: "0.04em",
            // "Cast" follows the character's accent color like the rest of the
            // row (ATK/SAVE, damage box); "End" stays the semantic danger red.
            ...(castToggle.active ? {} : { background: accentColor, color: "#fff" }),
          }}
        >
          {castToggle.active ? translateUi("End") : translateUi("Cast")}
        </Button>
      ) : <div />}
      {grantOptions && <div style={{ gridColumn: usesFlexiblePreparedList && !phone ? "2 / -1" : "1 / -1" }}>{grantOptions}</div>}
    </div>
  );
}
