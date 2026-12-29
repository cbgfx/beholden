import { useIsNarrow } from "@beholden/shared/ui/useIsNarrow";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import * as React from "react";
import { Button } from "@/ui/Button";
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

function DeltaButton({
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
  variant: "damage" | "heal" | "neutral" | "bulk";
  children: React.ReactNode;
}) {
  const accent = {
    damage: theme.colors.red,
    heal: theme.colors.green,
    neutral: theme.colors.accentPrimary,
    bulk: theme.colors.accentWarning,
  }[variant];

  return (
    <Button
      type="button"
      variant="ghost"
      title={title}
      disabled={disabled}
      onClick={onClick}
      style={{ width: compact ? "100%" : 42, minHeight: 44, padding: 6, color: accent, borderColor: "currentColor" }}
    >
      {children}
    </Button>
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
      <div
        style={{
          display: compact ? "grid" : "flex",
          gridTemplateColumns: compact
            ? `repeat(${2 + (props.onToggleBulkMode ? 1 : 0) + (hasConditions ? 1 : 0)}, minmax(0, 1fr))`
            : undefined,
          minWidth: 0,
          width: "100%",
          boxSizing: "border-box",
          alignItems: "center",
          justifyContent: "center",
          gap: 6,
          padding: compact ? 8 : "8px 8px calc(8px + 1.2 * var(--fs-title))",
          borderRadius: theme.radius.panel,
          background: theme.colors.panelBg,
        }}
      >
        {/* Bulk Damage toggle */}
        {props.onToggleBulkMode ? (
          <div style={{ position: "relative" }}>
            <DeltaButton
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
            </DeltaButton>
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

        <DeltaButton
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
        </DeltaButton>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 2,
            minWidth: 0,
            position: "relative",
            flex: compact ? undefined : "0 1 140px",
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
              width: "100%",
              minWidth: 0,
              boxSizing: "border-box",
              minHeight: 44,
              textAlign: "center",
              padding: compact ? "6px 8px" : "10px 12px",
              borderRadius: theme.radius.control,
              border: `1px solid ${theme.colors.panelBorder}`,
              background: theme.colors.panelBg,
              color: theme.colors.text,
              fontWeight: 900,
              fontSize: compact ? "var(--fs-subtitle)" : "var(--fs-title)",
              transition: "color 200ms ease",
            }}
          />
          {value.trim() && (
            <output aria-live="polite" aria-label={translateUi("Calculated roll")} style={{
              color: theme.colors.accentPrimary,
              fontSize: "var(--fs-title)",
              fontWeight: 900,
              lineHeight: 1.2,
              fontVariantNumeric: "tabular-nums",
              ...(compact ? {} : { position: "absolute", top: "100%", maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }),
            }}>
              {calculated ?? "—"}
            </output>
          )}
        </div>

        <DeltaButton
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
        </DeltaButton>

        {hasConditions ? (
          <DeltaButton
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
          </DeltaButton>
        ) : null}
      </div>
    </>
  );
}
