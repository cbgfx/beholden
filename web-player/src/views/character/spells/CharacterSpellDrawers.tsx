import { normalizeSpellTrackingKey } from "@/views/character/CharacterSheetUtils";
import { SectionTitle } from "@/ui/SectionTitle";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import React from "react";
import { EmptyState, ListShell, SubsectionLabel, Tag } from "@beholden/shared/ui";
import { C } from "@/lib/theme";
import { IconButton } from "@/ui/IconButton";
import { RightDrawer } from "@/ui/RightDrawer";
import { useIsNarrow } from "@beholden/shared/ui/useIsNarrow";
import type { FetchedSpellDetail } from "@/views/character/spells/CharacterSpellShared";

export { SpellDrawer } from "./CharacterSpellDrawer";


interface AddSpellDrawerEntry {
  key: string;
  rawName: string;
  searchName: string;
  level?: number | null;
  removable?: boolean;
}

const LEVEL_GROUP_ORDER = [-1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

function formatSpellLevelLabel(level: number | null | undefined): string {
  if (level == null || level < 0) return "Unknown";
  if (level === 0) return "Cantrips";
  if (level === 1) return "1st Level";
  if (level === 2) return "2nd Level";
  if (level === 3) return "3rd Level";
  return `${level}th Level`;
}

// "Current Spells" groups by the character level a spell was *learned* at (not its D&D spell
// level -- a level-7 pick can be a cantrip), so it needs its own label distinct from the D&D
// spell-level wording `formatSpellLevelLabel` uses for the "Find Spells" search results below.
function formatAcquiredLevelLabel(level: number | null | undefined): string {
  return level == null || level < 0 ? "Unknown" : `Level: ${level}`;
}

export function AddSpellDrawer({
  accentColor,
  entries,
  knownSpellKeys,
  grantedSpellKeys,
  listedIds,
  searchFailed,
  retrySearch,
  addSpellSourceLabel,
  flexiblePreparedLimit,
  flexiblePreparedCount,
  spellSearch,
  onSpellSearchChange,
  spellSearchLoading,
  spellSearchResults,
  saveError,
  onAddSpell,
  onRemoveSpell,
  onClose,
}: {
  accentColor: string;
  entries: AddSpellDrawerEntry[];
  knownSpellKeys: Set<string>;
  grantedSpellKeys: ReadonlyMap<string, unknown>;
  listedIds: Set<string>;
  searchFailed: boolean;
  retrySearch: () => void;
  addSpellSourceLabel?: string;
  flexiblePreparedLimit?: number;
  flexiblePreparedCount?: number;
  spellSearch: string;
  onSpellSearchChange: (v: string) => void;
  spellSearchLoading: boolean;
  spellSearchResults: FetchedSpellDetail[];
  saveError?: string | null;
  onAddSpell?: (spell: { name: string; id?: string; level?: number | null }) => Promise<void> | void;
  onRemoveSpell?: (name: string) => Promise<void> | void;
  onClose: () => void;
}) {
  const translateUi = useUiTranslation("playerUi");
  const phone = useIsNarrow("(max-width: 760px)");
  const removableEntries = React.useMemo(
    () =>
      entries
        .filter((entry) => entry.removable)
        .sort((a, b) => (a.level ?? 99) - (b.level ?? 99) || a.searchName.localeCompare(b.searchName)),
    [entries]
  );
  const groupedRemovableEntries = React.useMemo(() => {
    const grouped = new Map<number, AddSpellDrawerEntry[]>();
    for (const entry of removableEntries) {
      const level = typeof entry.level === "number" ? entry.level : -1;
      if (!grouped.has(level)) grouped.set(level, []);
      grouped.get(level)!.push(entry);
    }
    return LEVEL_GROUP_ORDER
      .filter((level) => grouped.has(level))
      .map((level) => ({
        level,
        spells: (grouped.get(level) ?? []).slice().sort((a, b) => a.searchName.localeCompare(b.searchName)),
      }));
  }, [removableEntries]);

  const groupedResults = React.useMemo(() => {
    const grouped = new Map<number, FetchedSpellDetail[]>();
    for (const spell of spellSearchResults) {
      const key = normalizeSpellTrackingKey(spell.name);
      if (listedIds.has(spell.id) || knownSpellKeys.has(key) || grantedSpellKeys.has(key)) continue;
      const level = typeof spell.level === "number" ? spell.level : -1;
      if (!grouped.has(level)) grouped.set(level, []);
      grouped.get(level)!.push(spell);
    }
    return LEVEL_GROUP_ORDER
      .filter((level) => grouped.has(level))
      .map((level) => ({
        level,
        spells: (grouped.get(level) ?? []).slice().sort((a, b) => a.name.localeCompare(b.name)),
      }));
  }, [spellSearchResults, listedIds, knownSpellKeys, grantedSpellKeys]);

  return (
    <RightDrawer
      onClose={onClose}
      title={
        <>
          <div style={{ fontWeight: 900, fontSize: "var(--fs-title)", color: C.text }}>{translateUi("Add Spell")}</div>
          {addSpellSourceLabel && (
            <div style={{ fontSize: "var(--fs-small)", color: C.muted, marginTop: 3 }}>{translateUi("as")} {addSpellSourceLabel}</div>
          )}
        </>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 14, minHeight: 0 }}>
        {flexiblePreparedLimit && flexiblePreparedLimit > 0 && (
          <div style={{ fontSize: "var(--fs-small)", color: C.muted, lineHeight: 1.5 }}>
            {translateUi("Prepared spell list:")} {Math.min(flexiblePreparedCount ?? 0, flexiblePreparedLimit)} / {flexiblePreparedLimit}
          </div>
        )}

        {saveError && <p role="alert" style={{ color: C.red }}>{saveError}</p>}
        <div style={{ display: "grid", gap: 8 }}>
          <SubsectionLabel>{translateUi("Find Spells")}</SubsectionLabel>
          <input
            autoFocus
            type="search"
            value={spellSearch}
            onChange={(e) => onSpellSearchChange(e.target.value)}
            placeholder={translateUi("Search spells...")}
            style={{
              width: "100%",
              boxSizing: "border-box",
              padding: "10px 12px",
              borderRadius: "var(--radius-ctrl)",
              border: `1px solid ${C.panelBorder}`,
              background: "rgba(255,255,255,0.05)",
              color: C.text,
              fontSize: "var(--fs-medium)",
              outline: "none",
            }}
          />
        </div>

        <ListShell
          style={{
            borderColor: "rgba(255,255,255,0.10)",
            background: "rgba(255,255,255,0.02)",
            flex: "0 0 auto",
            maxHeight: "min(60dvh, 820px)",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: 10 }}>
            {spellSearchLoading ? (
              <EmptyState textColor={C.muted}>{translateUi("Searching...")}</EmptyState>
            ) : searchFailed ? (
              <div role="alert">
                {translateUi("Failed to load")} <button type="button" onClick={retrySearch}>{translateUi("Retry")}</button>
              </div>
            ) : groupedResults.length === 0 ? (
              <EmptyState textColor={C.muted}>{translateUi("No matching spells found.")}</EmptyState>
            ) : (
              groupedResults.map(({ level, spells }) => (
                <div key={level}>
                  <SectionTitle color={accentColor}>{formatSpellLevelLabel(level)}</SectionTitle>
                  <div style={{ display: "grid", gap: 6, marginTop: 8 }}>
                    {spells.map((spell) => {
                      const preview = (Array.isArray(spell.text) ? spell.text.join(" ") : String(spell.text ?? ""))
                        .replace(/\s+/g, " ")
                        .trim();

                      return (
                        <button
                          key={spell.id}
                          aria-label={translateUi("Add") + " " + spell.name}
                          type="button"
                          disabled={!onAddSpell}
                          onClick={() => {
                            void onAddSpell?.({ name: spell.name, id: spell.id, level: spell.level });
                          }}
                          style={{
                            padding: "9px 10px",
                            borderRadius: "var(--radius-ctrl)",
                            border: `1px solid ${C.panelBorder}`,
                            background: "rgba(255,255,255,0.025)",
                            color: C.text,
                            cursor: "pointer",
                            textAlign: "left",
                            display: "grid",
                            gridTemplateColumns: phone ? "minmax(0,1fr)" : "1fr auto",
                            gap: 10,
                            alignItems: "center",
                          }}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: "var(--fs-subtitle)", fontWeight: 800, color: C.text }}>
                              {spell.name}
                            </div>
                            <div style={{ fontSize: "var(--fs-tiny)", color: C.muted, marginTop: 2 }}>
                              {spell.level === 0 ? translateUi("Cantrip") : translateUi("Level {{value1}}", { value1: spell.level ?? "-" })}
                              {spell.school ? ` - ${spell.school}` : ""}
                            </div>
                            {preview && (
                              <div style={{ marginTop: 5, fontSize: "var(--fs-tiny)", color: C.muted, lineHeight: 1.4 }}>
                                {preview.slice(0, 120)}{preview.length > 120 ? "..." : ""}
                              </div>
                            )}
                          </div>
                          <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                              <div
                                style={{
                                  padding: "6px 9px",
                                  borderRadius: "var(--radius-ctrl)",
                                  border: `1px solid ${accentColor}55`,
                                  background: `${accentColor}18`,
                                  color: accentColor,
                                  fontSize: "var(--fs-small)",
                                  fontWeight: 800,
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {translateUi("Add")}
                              </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        </ListShell>
        {removableEntries.length > 0 && onRemoveSpell && (
          <div>
            <SubsectionLabel>{translateUi("Learned at:")}</SubsectionLabel>
            <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 8 }}>
              {groupedRemovableEntries.map(({ level, spells }) => (
                <div key={`current:${level}`}>
                  <div style={{ fontSize: "var(--fs-tiny)", fontWeight: 800, color: C.muted, textTransform: "uppercase", letterSpacing: "0.07em", marginBottom: 6 }}>
                    {formatAcquiredLevelLabel(level)}
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {spells.map((entry) => (
                      <div key={entry.key} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        <Tag label={entry.searchName} color={C.text} />
                        <IconButton
                          variant="ghost"
                          size="sm"
                          onClick={() => void onRemoveSpell(entry.rawName)}
                          title={translateUi("Remove {{value1}}", { value1: entry.searchName })}
                        >
                          x
                        </IconButton>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </RightDrawer>
  );
}

