import { useChoicePreview } from "@/views/character-progression/useChoicePreview";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import React from "react";
import { C, withAlpha } from "@/lib/theme";
import { IconButton } from "@/ui/IconButton";
import { classTalentPrerequisiteLabel } from "@/views/character/CharacterSheetUtils";
import type { LevelUpSpellSummary } from "./LevelUpTypes";

function levelGroupLabel(level: number | null | undefined): string {
  if (level == null) return "Options";
  const value = Number(level ?? 0);
  return value > 0 ? `Level ${value}` : "Cantrips";
}

function normalizeOptionName(name: string): string {
  return String(name ?? "").replace(/^maneuver:\s*/i, "").trim();
}

function optionLevelLabel(level: number | null | undefined): string | null {
  if (level == null) return null;
  return Number(level) > 0 ? `Level ${level}` : "Cantrip";
}

function cleanedDescription(text: string | null | undefined): string {
  return String(text ?? "").replace(/Source:.*$/ms, "").trim();
}

function normalizeSpellName(name: string): string {
  return String(name ?? "").trim().toLowerCase();
}

export function LevelUpSpellChoiceList({
  title,
  caption,
  spells,
  chosen,
  max,
  onToggle,
  isAllowed,
  disabledIds,
  disabledNames,
}: {
  title: string;
  caption: string;
  spells: LevelUpSpellSummary[];
  chosen: string[];
  max: number;
  onToggle: (id: string, action?: "add" | "remove") => void;
  isAllowed?: (spell: LevelUpSpellSummary) => boolean;
  disabledIds?: string[];
  disabledNames?: string[];
}) {
  const translateUi = useUiTranslation("playerUi");

  const visibleSpells = React.useMemo(() => spells, [spells]);
  const disabledIdSet = React.useMemo(() => new Set(disabledIds ?? []), [disabledIds]);
  const disabledNameSet = React.useMemo(() => new Set((disabledNames ?? []).map(normalizeSpellName)), [disabledNames]);
  // Talent prerequisite dependencies resolve their display name from the option list itself.
  const talentNameById = React.useMemo(() => new Map(spells.map((spell) => [spell.id, spell.name])), [spells]);
  const groupedSpells = React.useMemo(() => {
    const groups = new Map<string, LevelUpSpellSummary[]>();
    for (const spell of visibleSpells) {
      const key = levelGroupLabel(spell.level);
      const existing = groups.get(key);
      if (existing) existing.push(spell);
      else groups.set(key, [spell]);
    }
    return Array.from(groups.entries()).sort((a, b) => {
      const toSortValue = (group: string) => {
        if (group === "Cantrips") return 0;
        if (group === "Options") return Number.NEGATIVE_INFINITY;
        return Number(group.replace("Level ", ""));
      };
      const aLevel = toSortValue(a[0]);
      const bLevel = toSortValue(b[0]);
      return aLevel - bLevel;
    });
  }, [visibleSpells]);

  const { activeItem: activeSpell, setActiveId } = useChoicePreview(visibleSpells);

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 8 }}>
        <div style={{ fontSize: "var(--fs-subtitle)", fontWeight: 800, color: C.text }}>{title}</div>
        <div style={{ fontSize: "var(--fs-small)", color: C.muted }}>
          {chosen.length} / {max} · {caption}
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {groupedSpells.map(([groupLabel, group]) => (
          <div key={groupLabel}>
            {groupLabel !== "Options" && (
              <div style={{ fontSize: "var(--fs-tiny)", color: C.muted, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 6 }}>
                {groupLabel}
              </div>
            )}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(118px, 1fr))", gap: 6 }}>
              {group.map((spell) => {
                const active = chosen.includes(spell.id);
                const selectedCount = chosen.filter((id) => id === spell.id).length;
                const focused = activeSpell?.id === spell.id;
                const allowed = isAllowed ? isAllowed(spell) : true;
                const disabledElsewhere = !active && (disabledIdSet.has(spell.id) || disabledNameSet.has(normalizeSpellName(spell.name)));
                const blocked = !active && (chosen.length >= max || !allowed || disabledElsewhere);
                const prerequisite = classTalentPrerequisiteLabel(spell.prerequisite, (id) => talentNameById.get(id), spell.kind);
                const levelLabel = optionLevelLabel(spell.level);
                const button = (
                  <button
                    key={spell.id}
                    type="button"
                    onClick={() => {
                      setActiveId(spell.id);
                      if (!blocked) onToggle(spell.id, active ? "remove" : "add");
                    }}
                    style={{
                      padding: "6px 8px",
                      borderRadius: "var(--radius-ctrl)",
                      cursor: blocked ? "not-allowed" : "pointer",
                      border: `1px solid ${active || focused ? C.accentHl : C.panelBorder}`,
                      background: active ? withAlpha(C.accentHl, 0.14) : focused ? withAlpha(C.accentHl, 0.08) : "transparent",
                      color: blocked ? C.muted : C.text,
                      textAlign: "left",
                      opacity: blocked ? 0.6 : 1,
                      minHeight: 44,
                    }}
                  >
                    <div style={{ fontSize: "var(--fs-subtitle)", fontWeight: 800, lineHeight: 1.15 }}>{normalizeOptionName(spell.name)}{selectedCount > 1 ? ` ×${selectedCount}` : ""}</div>
                    {levelLabel ? (
                      <div style={{ fontSize: "var(--fs-tiny)", color: C.muted, marginTop: 2 }}>
                        {levelLabel}
                      </div>
                    ) : null}
                    {disabledElsewhere && (
                      <div style={{ marginTop: 4, fontSize: "var(--fs-tiny)", color: C.muted, fontWeight: 700 }}>
                        {translateUi("Already selected")}
                      </div>
                    )}
                    {prerequisite && (
                      <div style={{ marginTop: 4, fontSize: "var(--fs-tiny)", lineHeight: 1.25 }}>
                        <span style={{ color: allowed ? C.colorGold : C.colorPinkRed, fontWeight: 800, textTransform: "uppercase", letterSpacing: 0.5 }}>
                          {translateUi("Prerequisite")}
                        </span>
                        <span style={{ color: allowed ? withAlpha(C.colorGold, 0.92) : "#fca5a5" }}> {prerequisite}</span>
                      </div>
                    )}
                    {!allowed && prerequisite && (
                      <div style={{ marginTop: 4, fontSize: "var(--fs-tiny)", color: C.colorPinkRed, fontWeight: 700 }}>
                        {translateUi("Prerequisite not met")}
                      </div>
                    )}
                  </button>
                );
                if (!spell.repeatable || !active) return button;
                return <div key={spell.id} style={{ display: "flex", gap: 4 }}>{React.cloneElement(button, { key: `${spell.id}:main`, style: { ...button.props.style, flex: 1 } })}<IconButton variant="accent" size="sm" disabled={chosen.length >= max || !allowed} onClick={() => onToggle(spell.id, "add")}>+</IconButton></div>;
              })}
            </div>
          </div>
        ))}
      </div>
      {activeSpell && (
        <div
          style={{
            marginTop: 10,
            padding: "12px 14px",
            borderRadius: "var(--radius-ctrl)",
            border: `1px solid ${C.panelBorder}`,
            background: C.panelBg,
          }}
        >
          <div style={{ fontWeight: 800, fontSize: "var(--fs-subtitle)", color: C.accentHl }}>
            {normalizeOptionName(activeSpell.name)}
            {optionLevelLabel(activeSpell.level) ? (
              <span style={{ color: C.muted, marginLeft: 6, fontSize: "var(--fs-small)" }}>
                {optionLevelLabel(activeSpell.level)}
              </span>
            ) : null}
          </div>
          {classTalentPrerequisiteLabel(activeSpell.prerequisite, (id) => talentNameById.get(id), activeSpell.kind) && (
            <div style={{ marginTop: 8, fontSize: "var(--fs-small)", lineHeight: 1.45 }}>
              <span style={{ color: C.colorGold, fontWeight: 800, textTransform: "uppercase", letterSpacing: 0.5 }}>
                {translateUi("Prerequisite")}
              </span>
              <span style={{ color: withAlpha(C.colorGold, 0.92) }}> {classTalentPrerequisiteLabel(activeSpell.prerequisite, (id) => talentNameById.get(id), activeSpell.kind)}</span>
            </div>
          )}
          {cleanedDescription(activeSpell.text) && (
            <div
              style={{
                marginTop: 8,
                fontSize: "var(--fs-small)",
                lineHeight: 1.55,
                color: "rgba(191,227,255,0.82)",
                whiteSpace: "pre-wrap",
              }}
            >
              {cleanedDescription(activeSpell.text)}
            </div>
          )}
        </div>
      )}
      {visibleSpells.length === 0 && (
        <div style={{ fontSize: "var(--fs-small)", color: C.muted }}>{translateUi("No eligible options found in compendium.")}</div>
      )}
    </div>
  );
}
