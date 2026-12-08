import { useIsNarrow } from "@beholden/shared/ui/useIsNarrow";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import * as React from "react";
import { theme } from "@/theme/theme";
import { IconAttack, IconHeal, IconConditions, IconBulkDamage } from "@/icons";
import {
  evaluateDiceExpr,
  sanitizeDiceInput,
} from "@beholden/shared/domain/dice";

type Props = {
  value: string;
  targetId?: string | null;
  disabled?: boolean;
  onChange: (v: string) => void;
  onApplyDamage: (resolvedValue?: string) => void;
  onApplyHeal: (resolvedValue?: string) => void;
  onOpenConditions?: () => void;
  bulkMode?: boolean;
  bulkCount?: number;
  onToggleBulkMode?: () => void;
};

// Input keeps what the shared evaluator understands; the player's HP box uses the same list.
const normalizeDeltaInput = sanitizeDiceInput;

function HexButton({
  title,
  disabled,
  onClick,
  variant,
  children,
  compact,
}: {
  title: string;
  compact?: boolean;
  disabled?: boolean;
  onClick: () => void;
  variant: "damage" | "heal" | "neutral" | "dice" | "bulk";
  children: React.ReactNode;
}) {
  const bg =
    variant === "damage"
      ? theme.colors.red
      : variant === "heal"
        ? theme.colors.green
        : variant === "dice"
          ? theme.colors.accentPrimary
          : variant === "bulk"
            ? theme.colors.accentWarning
            : theme.colors.accentPrimary;
  const fg = theme.colors.text;

  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      style={{
        width: compact ? "100%" : 56,
        minWidth: 0,
        height: compact ? 44 : 52,
        borderRadius: compact ? 8 : undefined,
        display: "grid",
        placeItems: "center",
        cursor: disabled ? "not-allowed" : "pointer",
        border: `2px solid ${theme.colors.panelBorder}`,
        background: bg,
        color: fg,
        clipPath: compact
          ? "none"
          : "polygon(25% 4%, 75% 4%, 98% 50%, 75% 96%, 25% 96%, 2% 50%)",
        boxShadow: disabled
          ? "none"
          : `0 2px 0 0 ${theme.colors.panelBorder}, 0 0 0 2px rgba(0,0,0,0.08) inset`,
        animation: disabled
          ? "none"
          : "beholdenHexPulse 2.2s ease-in-out infinite",
        opacity: disabled ? 0.5 : 1,
        transition: "transform 80ms ease, filter 120ms ease",
        userSelect: "none",
      }}
      onMouseDown={(e) => {
        if (disabled) return;
        (e.currentTarget as HTMLButtonElement).style.transform =
          "translateY(1px)";
      }}
      onMouseUp={(e) => {
        (e.currentTarget as HTMLButtonElement).style.transform =
          "translateY(0px)";
      }}
      onMouseLeave={(e) => {
        (e.currentTarget as HTMLButtonElement).style.transform =
          "translateY(0px)";
      }}
    >
      {children}
    </button>
  );
}

export function CombatDeltaControls(props: Props) {
  const translateUi = useUiTranslation("dmUi");
  const compact = useIsNarrow("(max-width: 1024px)");
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const { value } = props;

  const disabled = Boolean(props.disabled);
  const tooltip = disabled ? "Select a target" : "";
  const hasConditions = Boolean(props.onOpenConditions);
  const bulkMode = Boolean(props.bulkMode);
  const bulkCount = props.bulkCount ?? 0;

  // Keep the expression editable and reuse its displayed result for every apply action.
  // Target changes and unrelated renders must not roll the dice again.
  const calculated = React.useMemo(() => {
    const raw = value.trim();
    if (!raw) return null;
    const sign = raw[0] === "+" || raw[0] === "-" ? raw[0] : "";
    const result = evaluateDiceExpr(sign ? raw.slice(1) : raw);
    return result === null ? null : `${sign}${result}`;
  }, [value]);

  // When a new target is selected, snap focus back to the input for fast table flow.
  React.useEffect(() => {
    // Mobile selection must not summon the keyboard; users tap the field when they want it.
    if (compact || disabled) return;
    if (!props.targetId) return;
    const raf = requestAnimationFrame(() => {
      const el = document.activeElement as HTMLElement | null;
      if (el && el !== inputRef.current) {
        const tag = (el.tagName || "").toUpperCase();
        const isTextField =
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          (el as any).isContentEditable;
        if (isTextField) return;
      }
      if (!compact) inputRef.current?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [props.targetId, disabled, compact]);

  return (
    <>
      <style>
        {`@keyframes beholdenHexPulse {
            0% { filter: drop-shadow(0 0 0 rgba(0,0,0,0)); }
            50% { filter: drop-shadow(0 0 10px rgba(255,255,255,0.10)); }
            100% { filter: drop-shadow(0 0 0 rgba(0,0,0,0)); }
          }
`}
      </style>

      <div
        style={{
          display: compact ? "grid" : "flex",
          gridTemplateColumns: compact
            ? `repeat(${2 + (props.onToggleBulkMode ? 1 : 0) + (hasConditions ? 1 : 0)}, minmax(0, 1fr))`
            : undefined,
          flexWrap: "wrap",
          minWidth: 0,
          alignItems: "center",
          justifyContent: "center",
          gap: compact ? 6 : 10,
          padding: compact ? 8 : "10px 8px",
          borderRadius: 14,
          border: `1px solid ${theme.colors.panelBorder}`,
          background: theme.colors.panelBg,
        }}
      >
        {/* Bulk Damage toggle */}
        {props.onToggleBulkMode ? (
          <div style={{ position: "relative" }}>
            <HexButton
              compact={compact}
              title={
                bulkMode
                  ? translateUi(
                      "Bulk mode active - {{value1}} selected. Click to cancel.",
                      { value1: bulkCount },
                    )
                  : translateUi("Bulk Damage - select multiple targets")
              }
              disabled={false}
              onClick={props.onToggleBulkMode}
              variant="bulk"
            >
              <div
                style={{
                  opacity: bulkMode ? 1 : 0.65,
                  transition: "opacity 150ms",
                }}
              >
                <IconBulkDamage size={22} title={translateUi("Bulk Damage")} />
              </div>
            </HexButton>
            {bulkMode && bulkCount > 0 && (
              <div
                style={{
                  position: "absolute",
                  top: 2,
                  right: 2,
                  width: 16,
                  height: 16,
                  borderRadius: "50%",
                  background: theme.colors.red,
                  color: theme.colors.text,
                  fontSize: "var(--fs-tiny)",
                  fontWeight: 900,
                  display: "grid",
                  placeItems: "center",
                  pointerEvents: "none",
                }}
              >
                {bulkCount}
              </div>
            )}
          </div>
        ) : null}

        <HexButton
          compact={compact}
          title={
            bulkMode
              ? bulkCount > 0
                ? translateUi("Apply damage to {{value1}} selected", {
                    value1: bulkCount,
                  })
                : translateUi("Select combatants to update")
              : disabled
                ? tooltip
                : translateUi("Apply damage")
          }
          disabled={bulkMode ? bulkCount === 0 : disabled}
          onClick={() => {
            if (calculated !== null) props.onApplyDamage(calculated);
            if (!compact) inputRef.current?.focus();
          }}
          variant="damage"
        >
          <IconAttack size={22} title={translateUi("Damage")} />
        </HexButton>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 2,
            minWidth: 0,
            gridColumn: compact ? "1 / -1" : undefined,
            gridRow: compact ? 1 : undefined,
          }}
        >
          <input
            ref={inputRef}
            data-allow-combat-nav="true"
            value={props.value}
            inputMode="text"
            placeholder="2d6+3, (8+4)/2, 4x5"
            onChange={(e) =>
              props.onChange(normalizeDeltaInput(e.target.value))
            }
            onKeyDown={(e) => {
              const k = String(e.key || "").toLowerCase();
              const allowHotkey =
                !e.altKey &&
                !e.ctrlKey &&
                !e.metaKey &&
                (k === "n" || k === "p");
              if (!allowHotkey) e.stopPropagation();
              if (e.key === "Enter") {
                e.preventDefault();
                if (calculated !== null) props.onApplyDamage(calculated);
              }
              if (e.key === "Escape") {
                e.preventDefault();
                props.onChange("");
              }
            }}
            disabled={disabled}
            title={
              disabled
                ? tooltip
                : translateUi("Enter dice/math: 2d6+3, (8+4)/2, 4x5, +10, -2")
            }
            style={{
              width: compact ? "100%" : 140,
              minWidth: 0,
              boxSizing: "border-box",
              minHeight: 44,
              textAlign: "center",
              padding: compact ? "6px 8px" : "10px 12px",
              borderRadius: 12,
              border: `1px solid ${theme.colors.panelBorder}`,
              background: theme.colors.panelBg,
              color: theme.colors.text,
              fontWeight: 900,
              fontSize: compact ? "var(--fs-subtitle)" : "var(--fs-title)",
              outline: "none",
              transition: "color 200ms ease",
            }}
          />
          {value.trim() && (
            <output aria-live="polite" aria-label={translateUi("Calculated roll")} style={{ color: theme.colors.accentPrimary, fontWeight: 700 }}>
              {calculated ?? "—"}
            </output>
          )}
        </div>

        <HexButton
          compact={compact}
          title={
            bulkMode
              ? bulkCount > 0
                ? translateUi("Heal {{value1}} selected", { value1: bulkCount })
                : translateUi("Select combatants to update")
              : disabled
                ? tooltip
                : translateUi("Apply heal")
          }
          disabled={bulkMode ? bulkCount === 0 : disabled}
          onClick={() => {
            if (calculated !== null) props.onApplyHeal(calculated);
            if (!compact) inputRef.current?.focus();
          }}
          variant="heal"
        >
          <IconHeal size={22} title={translateUi("Heal")} />
        </HexButton>

        {hasConditions ? (
          <HexButton
            compact={compact}
            title={disabled ? tooltip : translateUi("Conditions")}
            disabled={disabled}
            onClick={() => {
              props.onOpenConditions?.();
              if (!compact) inputRef.current?.focus();
            }}
            variant="neutral"
          >
            <IconConditions size={22} title={translateUi("Conditions")} />
          </HexButton>
        ) : null}
      </div>
    </>
  );
}
