import { combatantIconColor } from "@/views/CombatView/utils/combatantColors";
import { IconButton } from "@/ui/IconButton";
import { IconTrash } from "@/icons";
import "./CombatOrderRow.css";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
// web/src/views/CombatView/panels/CombatOrderPanel/components/CombatOrderRow.tsx

import type { EncounterActor } from "@/domain/types/domain";
import { hasIncapacitatingCondition } from "@beholden/shared/domain";
import { theme, withAlpha } from "@/theme/theme";
import { HealthBar, togglePillStyle } from "@beholden/shared/ui";
import { IconWorldAction, IconINPC, IconMonster, IconPlayer, IconSkull, IconInitiative } from "@/icons";
import { InitiativeInput } from "@/views/CombatView/panels/CombatOrderPanel/components/InitiativeInput";
import { TurnBadge } from "@/views/CombatView/panels/CombatOrderPanel/components/TurnBadge";
import { resolveAssetUrl } from "@/services/api";

function CombatantAvatar(props: {
  baseType: EncounterActor["baseType"];
  isDead: boolean;
  iconColor: string;
  activeAccent: string;
  isActive: boolean;
  isTarget: boolean;
  imageUrl?: string | null;
}) {
  const { baseType, isDead, iconColor, activeAccent, isActive, isTarget } = props;
  const imageUrl = resolveAssetUrl(props.imageUrl);
  const borderColor = isActive || isTarget ? iconColor : withAlpha(iconColor, 0.40);

  // Explicit JSX — don't use dynamic component variables with these icon types
  const iconEl = baseType === "world" ? <IconWorldAction size={22} />
    : isDead ? <IconSkull size={22} />
    : baseType === "player" ? <IconPlayer size={22} />
    : baseType === "inpc" ? <IconINPC size={22} />
    : <IconMonster size={22} />;

  return (
    <div style={{ position: "relative", flex: "0 0 auto", width: 36, height: 36 }}>
      <div style={{
        width: 36, height: 36, borderRadius: 8,
        background: withAlpha(iconColor, 0.12),
        border: `1px solid ${borderColor}`,
        display: "flex", alignItems: "center", justifyContent: "center",
        color: iconColor,
        boxShadow: isActive || isTarget ? `0 0 0 2px ${iconColor}` : "none",
        overflow: "hidden",
      }}>
        {imageUrl && !isDead
          ? <img src={imageUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
          : <span style={{ color: iconColor, display: "inline-flex", alignItems: "center" }}>{iconEl}</span>
        }
      </div>
      {(isActive || isTarget) && (
        <div style={{ position: "absolute", bottom: -4, right: -4, zIndex: 1 }}>
          <TurnBadge active={isActive} targeted={isTarget} activeColor={activeAccent} />
        </div>
      )}
    </div>
  );
}

export function CombatOrderRow(props: {
  combatant: EncounterActor;
  onRemoveCombatant?: (id: string) => void;
  removingId?: string | null;
  section: "upcoming" | "wrapped";
  playersById: Record<string, {
    playerName: string; characterName: string; class: string;
    species: string; level: number; ac: number;
    hpMax: number; hpCurrent: number;
    deathSaves?: { success: number; fail: number };
    imageUrl?: string | null;
  }>;
  activeId: string | null;
  targetId: string | null;
  onSelectTarget: (id: string) => void;
  onSetInitiative: (id: string, initiative: number) => void;
  onToggleReaction: (id: string) => void;
  bulkMode?: boolean;
  isBulkSelected?: boolean;
  onToggleBulkSelect?: (id: string) => void;
}) {
  const translateUi = useUiTranslation("dmUi");
  const c = props.combatant;
  const isActive = c.id === props.activeId;
  const isTarget = c.id === props.targetId;
  const targetAccent = theme.colors.accentPrimary;
  const bulkMode = Boolean(props.bulkMode);
  const isWorld = c.baseType === "world";

  const hpCurrent = Number(c.hpCurrent ?? 0);
  const rawHpMax = Number(c.hpMax ?? 1);
  const acBonus = Number(c.overrides?.acBonus ?? 0) || 0;
  const hpMod = (() => {
    const n = Number(c.overrides?.hpMaxBonus ?? 0);
    return Number.isFinite(n) ? n : 0;
  })();
  const hpMax = Math.max(1, (rawHpMax || 1) + hpMod);
  const ac = Math.max(0, Number(c.ac ?? 0) + acBonus);
  const displayName = (c.label || c.name || "(Unnamed)").trim();
  const isDead = !isWorld && hpCurrent <= 0;
  const isIncapacitated = hasIncapacitatingCondition(c.conditions);
  const dim = isDead && c.baseType !== "player";

  const iconColor = combatantIconColor(c, isDead);
  const activeAccent = iconColor;
  const rowAccent = isActive ? activeAccent : isTarget ? targetAccent : null;
  const rowBackground = rowAccent ? `color-mix(in srgb, ${rowAccent} 12%, transparent)` : undefined;

  const pct = hpMax > 0 ? Math.max(0, Math.min(1, hpCurrent / hpMax)) : 0;
  const barColor = isDead ? theme.colors.red
    : pct <= 0.25 ? theme.colors.red
    : pct <= 0.5 ? theme.colors.bloody
    : theme.colors.healthyHp;

  const tempHp = Math.max(0, Number(c.overrides?.tempHp ?? 0) || 0);
  const playerName = c.baseType === "player" ? (props.playersById[c.baseId]?.playerName ?? "") : "";
  const init = c.initiative == null ? null : Number(c.initiative);
  const hasInit = init != null && Number.isFinite(init);

  const initDisplay = (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 4, color: theme.colors.muted, fontSize: "var(--fs-small)" }}>
      <IconInitiative size={11} />
      <InitiativeInput value={hasInit ? init : null} onCommit={(n) => props.onSetInitiative(c.id, n)} />
    </span>
  );

  return (
    <div
      className="combat-order-row"
      role="button"
      aria-current={isActive ? "step" : undefined}
      aria-label={isTarget && !bulkMode ? `${displayName} / ${translateUi("Target")}` : undefined}
      tabIndex={0}
      onClick={() => bulkMode ? props.onToggleBulkSelect?.(c.id) : props.onSelectTarget(c.id)}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          bulkMode ? props.onToggleBulkSelect?.(c.id) : props.onSelectTarget(c.id);
        }
      }}
      style={{ all: "unset", cursor: "pointer", display: "block", containerType: "inline-size", minWidth: 0 }}
    >
      <div style={{
        borderRadius: theme.radius.control,
        overflow: "hidden",
        boxShadow: bulkMode && props.isBulkSelected
          ? `inset 0 0 0 1px ${theme.colors.accentWarning}`
          : rowAccent ? `inset 2px 0 ${rowAccent}` : "inset 0 -1px color-mix(in srgb, currentColor 10%, transparent)",
        opacity: dim ? 0.45 : 1, filter: dim ? "grayscale(0.85)" : "none",
        background: bulkMode && props.isBulkSelected ? `${theme.colors.accentWarning}12` : rowBackground,
      }}>

        <div className="combat-order-top" style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 10px" }}>
          {bulkMode && !isWorld && (
            <div style={{
              flexShrink: 0, width: 18, height: 18, borderRadius: 4,
              border: `2px solid ${props.isBulkSelected ? theme.colors.accentWarning : theme.colors.muted}`,
              background: props.isBulkSelected ? theme.colors.accentWarning : "transparent",
              display: "grid", placeItems: "center",
              color: theme.colors.text, fontSize: "var(--fs-small)", fontWeight: 900,
              transition: "all 120ms ease",
            }}>
              {props.isBulkSelected ? "✓" : ""}
            </div>
          )}
          <CombatantAvatar baseType={c.baseType} isDead={isDead} iconColor={iconColor} activeAccent={activeAccent} isActive={isActive} isTarget={isTarget}
            imageUrl={c.baseType === "player" ? props.playersById[c.baseId]?.imageUrl : undefined} />

          <div style={{ flex: "1 1 auto", minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" as const }}>
              <span className="combat-order-name" style={{
                fontWeight: 900, fontSize: "var(--fs-large)",
                color: isDead ? theme.colors.muted : theme.colors.text,
                textDecoration: isDead ? "line-through" : "none",
                whiteSpace: "nowrap" as const, overflow: "hidden", textOverflow: "ellipsis",
              }}>
                {displayName}
              </span>
              {playerName && <span style={{ fontSize: "var(--fs-small)", color: theme.colors.muted }}>({playerName})</span>}
              {!isWorld && <button
                type="button"
                disabled={isIncapacitated}
                title={isIncapacitated ? translateUi("Reaction unavailable while incapacitated") : c.usedReaction ? translateUi("Reaction used — click to restore") : translateUi("Reaction available — click to mark used")}
                onClick={(e) => { e.stopPropagation(); if (!isIncapacitated) props.onToggleReaction(c.id); }}
                style={{
                  ...togglePillStyle(!c.usedReaction, theme.colors.accentWarning, theme.colors.muted, theme.colors.muted),
                  padding: "1px 6px",
                  fontSize: "var(--fs-tiny)",
                  fontWeight: 900,
                  cursor: isIncapacitated ? "not-allowed" : "pointer",
                  opacity: isIncapacitated || c.usedReaction ? 0.5 : 1,
                  transition: "all 150ms ease",
                }}
              >
                ⚡R
              </button>}
            </div>
            <div style={{ marginTop: 2 }}>{initDisplay}</div>
          </div>

          {/* AC + HP — --fs-body for readability */}
          {!isWorld && <div className="combat-order-stats" style={{ flex: "0 0 auto", display: "flex", alignItems: "center", gap: 12 }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              <span style={{ opacity: 0.5, fontSize: "var(--fs-small)" }}>🛡</span>
              <span style={{ fontWeight: 900, fontSize: "var(--fs-body)", color: theme.colors.text, fontVariantNumeric: "tabular-nums" }}>{ac}</span>
            </span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              <span style={{ opacity: 0.5, fontSize: "var(--fs-small)" }}>♥</span>
              <span style={{ fontWeight: 900, fontSize: "var(--fs-body)", color: theme.colors.text, fontVariantNumeric: "tabular-nums" }}>{hpCurrent}/{hpMax}</span>
            </span>
          </div>}
          {props.onRemoveCombatant && <span className="combat-order-remove" onKeyDown={(event) => event.stopPropagation()}>
            <IconButton title={translateUi("Remove from combat")} aria-label={translateUi("Remove {{name}} from combat", { name: displayName })} disabled={props.removingId === c.id}
              onClick={(event) => { event.stopPropagation(); props.onRemoveCombatant?.(c.id); }} size="sm">
              <IconTrash size={16} />
            </IconButton>
          </span>}
        </div>

        {!isWorld && (
          <HealthBar
            current={hpCurrent}
            max={hpMax}
            temp={tempHp}
            trackColor={withAlpha(theme.colors.shadowColor, 0.5)}
            fillColor={barColor}
            tempColor={theme.colors.accentHighlight}
          />
        )}
      </div>
    </div>
  );
}
