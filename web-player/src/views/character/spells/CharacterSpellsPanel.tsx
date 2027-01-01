import { SectionTitle } from "@/ui/SectionTitle";
import { useIsNarrow } from "@beholden/shared/ui/useIsNarrow";
import { countOrdinaryPreparations } from "@beholden/shared/domain/progressionRequirements";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import React from "react";
import { api } from "@/services/api";
import { C } from "@/lib/theme";
import { CollapsiblePanel, PanelHeaderAddButton } from "@/views/character/CharacterViewParts";
import { PANEL_IDS } from "@/views/character/layout/panelRegistry";
import type { ConditionInstance, GrantedSpellCast, ResourceCounter } from "@/views/character/CharacterSheetTypes";
import type { ClassRestDetail } from "@/views/character/spells/SpellSlotsPanel";
import { formatModifier, normalizeAbilityKey, normalizeSpellTrackingKey, normalizeSpellTrackingName } from "@/views/character/CharacterSheetUtils";
import { AddSpellDrawer, SpellDrawer } from "@/views/character/spells/CharacterSpellDrawers";
import {
  type FetchedSpellDetail,
  DMG_COLORS,
  LEVEL_LABELS,
  getScaledSpellDamage,
  highestAvailableSlotLevel,
  slotButtonStyle,
  SPELL_ROW_GRID,
  SPELL_ROW_GRID_WITH_MARKER,
  spellColumnHeaderStyle,
  spendSpellSlot,
} from "@/views/character/spells/CharacterSpellShared";
import { CharacterSpellsGrantedSection, SpellGrantOptions, type GrantedSpellEntry } from "@/views/character/spells/CharacterSpellsGrantedSection";
import { CharacterSpellRow } from "@/views/character/spells/CharacterSpellRow";
import type { MulticlassSpellSlotState } from "@/domain/character/multiclassSpellcasting";

type SpellLookupRow = {
  query: string;
  match: (FetchedSpellDetail & { text?: string | null }) | null;
};

function enrichSpellDetail(detail: FetchedSpellDetail): FetchedSpellDetail {
  return detail;
}

// ---------------------------------------------------------------------------
// RichSpellsPanel
// ---------------------------------------------------------------------------

export function RichSpellsPanel({
  spells,
  grantedSpells = [],
  resources = [],
  pb,
  scores,
  accentColor,
  classDetail,
  ruleset,
  spellSlotState,
  classSpellcastingStates = [],
  charLevel,
  preparedLimit = 0,
  usesFlexiblePreparedList = false,
  usedSpellSlots,
  preparedSpells,
  onSlotsChange,
  onPreparedChange,
  onAddSpell,
  onRemoveSpell,
  addSpellSourceLabel,
  onResourceChange,
  spellcastingBlocked = false,
  spellDamageBonuses = {},
  spellSaveDcBonus = 0,
  spellAttackBonus = 0,
  conditions = [],
  onCastCondition,
}: {
  spells: {
    name: string;
    source: string;
    id?: string;
    level?: number | null;
    ability?: "str" | "dex" | "con" | "int" | "wis" | "cha" | null;
    classEntryId?: string | null;
    sourceKey?: string | null;
    featId?: string;
    featureId?: string;
    invocationId?: string;
    sourceKind?: "species" | "background" | "core" | "sheet";
    buildParentId?: string;
  }[];
  grantedSpells?: GrantedSpellCast[];
  resources?: ResourceCounter[];
  pb: number;
  scores: Record<"str" | "dex" | "con" | "int" | "wis" | "cha", number | null>;
  accentColor: string;
  classDetail: ClassRestDetail | null;
  ruleset?: "5e" | "5.5e" | null;
  spellSlotState?: MulticlassSpellSlotState;
  classSpellcastingStates?: Array<{
    classEntryId: string;
    className: string;
    classLevel: number;
    ability: "str" | "dex" | "con" | "int" | "wis" | "cha" | null;
    saveDc: number | null;
    attackBonus: number | null;
    preparedLimit: number;
    /** False when every spell of the class is ready at all times (Bard, Sorcerer, Warlock). */
    prepares?: boolean;
    preparedSpells: string[];
    pactMagic: boolean;
  }>;
  charLevel: number;
  preparedLimit?: number;
  usesFlexiblePreparedList?: boolean;
  usedSpellSlots: Record<string, number>;
  preparedSpells: string[];
  onSlotsChange: (next: Record<string, number>) => Promise<void>;
  onPreparedChange: (next: string[]) => Promise<void>;
  onAddSpell?: (spell: { name: string; id?: string; level?: number | null }) => Promise<void> | void;
  onRemoveSpell?: (spellName: string) => Promise<void> | void;
  addSpellSourceLabel?: string;
  onResourceChange?: (key: string, delta: number) => Promise<void> | void;
  spellcastingBlocked?: boolean;
  spellDamageBonuses?: Record<string, number>;
  spellSaveDcBonus?: number;
  spellAttackBonus?: number;
  conditions?: ConditionInstance[];
  onCastCondition?: (key: string, spend?: { slots: Record<string, number> }) => Promise<void>;
}) {
  const translateUi = useUiTranslation("playerUi");
  const phone = useIsNarrow("(max-width: 760px)");
  const [details, setDetails] = React.useState<Record<string, FetchedSpellDetail>>({});
  const [selectedSpell, setSelectedSpell] = React.useState<{ detail: FetchedSpellDetail; source?: string | null; rawName: string; removable: boolean } | null>(
    null,
  );
  const [collapsedSections, setCollapsedSections] = React.useState<Record<string, boolean>>({});
  const [addSpellOpen, setAddSpellOpen] = React.useState(false);
  const [spellSearch, setSpellSearch] = React.useState("");
  const [spellSearchResults, setSpellSearchResults] = React.useState<FetchedSpellDetail[]>([]);
  const [spellSearchLoading, setSpellSearchLoading] = React.useState(true);
  const [searchFailed, setSearchFailed] = React.useState(false);
  const [retrySearch, retrySpellSearch] = React.useReducer((n: number) => n + 1, 0);
  const [spellSaveError, setSpellSaveError] = React.useState<string | null>(null);

  const runSpellSave = React.useCallback(
    async (action: () => Promise<void>): Promise<boolean> => {
      setSpellSaveError(null);
      try {
        await action();
        return true;
      } catch (error) {
        setSpellSaveError(error instanceof Error ? error.message : translateUi("Unable to save spell changes."));
        return false;
      }
    },
    [translateUi],
  );

  const classSourceNames = React.useMemo(() => {
    const names = new Set<string>(["manual"]);
    if (addSpellSourceLabel) names.add(addSpellSourceLabel.trim().toLowerCase());
    if (classDetail?.name) names.add(classDetail.name.trim().toLowerCase());
    for (const state of classSpellcastingStates) {
      if (state.className) names.add(state.className.trim().toLowerCase());
    }
    return names;
  }, [addSpellSourceLabel, classDetail?.name, classSpellcastingStates]);

  const hasKnownClassSources = Boolean(addSpellSourceLabel || classDetail?.name || classSpellcastingStates.length > 0);

  const trackedEntries = React.useMemo(
    () =>
      spells.map((sp) => {
        const hasGrantMetadata = Boolean(
          sp.featId
          || sp.featureId
          || sp.invocationId
          || sp.buildParentId
          || sp.sourceKind === "species"
          || sp.sourceKind === "background"
          || (sp.sourceKey && !sp.sourceKey.startsWith("class:")),
        );
        const normalizedSource = String(sp.source ?? "").trim().toLowerCase();
        const isNonClassGrantSource = hasKnownClassSources
          && Boolean(normalizedSource)
          && !classSourceNames.has(normalizedSource);
        return {
          rawName: sp.name,
          source: sp.source,
          level: sp.level ?? null,
          spellId: sp.id ? String(sp.id) : null,
          ability: sp.ability ?? null,
          classEntryId: sp.classEntryId ?? null,
          searchName: normalizeSpellTrackingName(sp.name),
          key: normalizeSpellTrackingKey(sp.name),
          removable: !hasGrantMetadata && !isNonClassGrantSource,
          forcedPrepared: false,
        };
      }),
    [classSourceNames, hasKnownClassSources, spells],
  );
  const grantedEntries = React.useMemo(
    () =>
      grantedSpells.map((sp) => ({
        ...sp,
        spellId: sp.spellId ? String(sp.spellId) : null,
        searchName: normalizeSpellTrackingName(sp.spellName),
        key: normalizeSpellTrackingKey(sp.spellName),
        grantKey: sp.key,
      })),
    [grantedSpells],
  );
  const specialGrantedEntries = React.useMemo(() => grantedEntries.filter((entry) => entry.mode === "at_will" || entry.mode === "limited"), [grantedEntries]);
  const entries = React.useMemo(() => {
    const merged = new Map<
      string,
      {
        rawName: string;
        source: string;
        spellId: string | null;
        ability: "str" | "dex" | "con" | "int" | "wis" | "cha" | null;
        classEntryId: string | null;
        searchName: string;
        key: string;
        removable: boolean;
        forcedPrepared: boolean;
      }
    >();
    trackedEntries.forEach((entry) => merged.set(entry.key, entry));
    grantedEntries
      .filter((entry) => entry.mode === "known" || entry.mode === "always_prepared")
      .forEach((entry) => {
        const existing = merged.get(entry.key);
        if (existing) {
          existing.removable = false;
          existing.spellId = existing.spellId ?? entry.spellId;
          // A spell the character also has from a class keeps being cast as that class's spell.
          if (!existing.classEntryId) existing.ability = existing.ability ?? entry.ability ?? null;
          if (entry.mode === "always_prepared") existing.forcedPrepared = true;
          return;
        }
        merged.set(entry.key, {
          rawName: entry.spellName,
          source: entry.sourceName,
          spellId: entry.spellId ?? null,
          ability: entry.ability ?? null,
          classEntryId: null,
          searchName: entry.searchName,
          key: entry.key,
          removable: false,
          forcedPrepared: entry.mode === "always_prepared",
        });
      });
    return Array.from(merged.values()).sort((a, b) => a.searchName.localeCompare(b.searchName));
  }, [grantedEntries, trackedEntries]);
  const forcedPreparedKeys = React.useMemo(() => new Set(entries.filter((entry) => entry.forcedPrepared).map((entry) => entry.key)), [entries]);
  const knownSpellKeys = React.useMemo(() => new Set(entries.map((entry) => entry.key)), [entries]);
  // Only spells the player chooses to prepare count, not those of a class that simply knows them.
  const preparedListCount = React.useMemo(() => countOrdinaryPreparations(classSpellcastingStates.some((state) => state.prepares === false)
    ? Array.from(new Set(classSpellcastingStates.filter((state) => state.prepares !== false).flatMap((state) => state.preparedSpells)))
    : preparedSpells, forcedPreparedKeys), [classSpellcastingStates, forcedPreparedKeys, preparedSpells]);
  const spellGrantsByKey = React.useMemo(() => {
    const groups = new Map<string, GrantedSpellEntry[]>();
    for (const entry of specialGrantedEntries) {
      const existing = groups.get(entry.key);
      if (existing) existing.push(entry);
      else groups.set(entry.key, [entry]);
    }
    return groups;
  }, [specialGrantedEntries]);
  const listedIds = React.useMemo(() => new Set(
    [...entries, ...specialGrantedEntries].map(entry => entry.spellId).filter((id): id is string => Boolean(id))
  ), [entries, specialGrantedEntries]);
  const standaloneGrants = Array.from(spellGrantsByKey)
    .filter(([key]) => !knownSpellKeys.has(key))
    .map(([, grants]) => grants);

  React.useEffect(() => {
    const allEntries = [...entries, ...specialGrantedEntries];
    const missingEntries = allEntries.filter((entry) => !details[entry.key]);
    if (missingEntries.length === 0) return;
    let alive = true;

    const directEntries = missingEntries.filter((entry) => entry.spellId);
    const unresolvedByName = new Map<string, typeof missingEntries>();
    for (const entry of missingEntries) {
      if (entry.spellId) continue;
      const bucket = unresolvedByName.get(entry.searchName) ?? [];
      bucket.push(entry);
      unresolvedByName.set(entry.searchName, bucket);
    }

    const load = async () => {
      const updates: Record<string, FetchedSpellDetail> = {};

      const unresolvedNames = Array.from(unresolvedByName.keys());
      const directIds = directEntries.map((entry) => String(entry.spellId ?? "").trim()).filter(Boolean);
      if (directIds.length > 0 || unresolvedNames.length > 0) {
        try {
          const payload = await api<{ rows: SpellLookupRow[] }>("/api/spells/lookup", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ids: directIds, names: unresolvedNames, includeText: true, ruleset: ruleset ?? undefined }),
          });
          const byQuery = new Map(
            (payload.rows ?? []).filter((row): row is SpellLookupRow => Boolean(row?.query)).map((row) => [row.query, row.match] as const),
          );
          for (const entry of directEntries) {
            const id = String(entry.spellId ?? "").trim();
            const detail = id ? byQuery.get(id) : null;
            if (!detail) continue;
            updates[entry.key] = enrichSpellDetail(detail);
          }
          for (const [query, groupedEntries] of unresolvedByName.entries()) {
            const detail = byQuery.get(query);
            if (!detail) continue;
            const enriched = enrichSpellDetail(detail);
            for (const entry of groupedEntries) updates[entry.key] = enriched;
          }
        } catch {
          // ignore
        }
      }

      if (!alive) return;
      if (Object.keys(updates).length > 0) setDetails((prev) => ({ ...prev, ...updates }));
    };

    void load();
    return () => {
      alive = false;
    };
  }, [details, entries, specialGrantedEntries, ruleset]);

  function abilityModFor(key: "str" | "dex" | "con" | "int" | "wis" | "cha" | null | undefined): number {
    const score = key ? scores[key] : null;
    return Math.floor((((score ?? 10) as number) - 10) / 2);
  }
  // The Arcane Trickster's and Eldritch Knight's ability comes with the subclass, not the class.
  const classSpellAbility = classSpellcastingStates.find((state) => state.ability)?.ability ?? normalizeAbilityKey(classDetail?.spellAbility);
  const fallbackMentalAbilities = ["int", "wis", "cha"] as const;
  const fallbackSpellAbility = fallbackMentalAbilities.reduce((best, ability) => (abilityModFor(ability) > abilityModFor(best) ? ability : best));
  const spellAbility = classSpellAbility ?? fallbackSpellAbility;
  const spellMod = abilityModFor(spellAbility);
  const spellAbilLabel = spellAbility.toUpperCase();
  const saveDc = 8 + pb + spellMod + spellSaveDcBonus;
  const spellAtk = pb + spellMod + spellAttackBonus;

  // Spell slots for current level
  const levelSlots = spellSlotState ? spellSlotState.sharedSlots : (classDetail?.autolevels?.find((al) => al.level === charLevel)?.slots ?? null);
  const maxPactSlotLevel = Math.max(0, ...(spellSlotState?.pactPools.map((pool) => highestAvailableSlotLevel(pool.slots)) ?? []));
  const maxSpellSlotLevel = Math.max(highestAvailableSlotLevel(levelSlots), maxPactSlotLevel);

  const isPactMagic = !spellSlotState && classDetail?.slotsReset === "S";
  const usesPreparedSpellSelection = usesFlexiblePreparedList;
  const showLimit = usesFlexiblePreparedList && preparedLimit > 0;
  const statColumns = showLimit ? (phone ? 2 : 4) : 3;


  // Group by spell level; for Pact Magic, all leveled spells are always cast at the current slot level
  const groups = new Map<number, typeof entries>();
  for (const e of entries) {
    const baseLevel = details[e.key]?.level ?? -1;
    const level = isPactMagic && baseLevel > 0 && maxSpellSlotLevel > 0 ? maxSpellSlotLevel : baseLevel;
    if (!groups.has(level)) groups.set(level, []);
    groups.get(level)!.push(e);
  }
  // Slots above the known spells are still there to spend, on a lower spell cast at a higher level.
  if (!isPactMagic) for (const [level, count] of (levelSlots ?? []).entries()) {
    if (level > 0 && count > 0 && !groups.has(level)) groups.set(level, []);
  }

  function togglePrepared(key: string) {
    if (!usesPreparedSpellSelection) return;
    if (forcedPreparedKeys.has(key)) return;
    const isPrepared = preparedSpells.includes(key);
    if (!isPrepared && preparedLimit > 0 && preparedListCount >= preparedLimit) return;
    const next = isPrepared ? preparedSpells.filter((k) => k !== key) : [...preparedSpells, key];
    void runSpellSave(() => onPreparedChange(next));
  }

  function toggleSlot(spellLevel: number, slotIndex: number) {
    const key = String(spellLevel);
    const used = usedSpellSlots[key] ?? 0;
    const max = levelSlots && spellLevel > 0 ? (levelSlots[spellLevel] ?? 0) : 0;
    const remaining = Math.max(0, max - used);
    const next = slotIndex < remaining ? Math.max(0, max - slotIndex) : Math.max(0, max - (slotIndex + 1));
    void runSpellSave(() => onSlotsChange({ ...usedSpellSlots, [key]: next }));
  }

  function togglePactSlot(poolKey: string, slots: number[], slotIndex: number) {
    const spellLevel = highestAvailableSlotLevel(slots);
    const key = `${poolKey}:${spellLevel}`;
    const max = slots[spellLevel] ?? 0;
    const used = usedSpellSlots[key] ?? 0;
    const remaining = Math.max(0, max - used);
    const next = slotIndex < remaining ? Math.max(0, max - slotIndex) : Math.max(0, max - (slotIndex + 1));
    void runSpellSave(() => onSlotsChange({ ...usedSpellSlots, [key]: next }));
  }

  function toggleSection(key: string) {
    setCollapsedSections((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  React.useEffect(() => {
    if (!addSpellOpen) return;
    const controller = new AbortController();
    const { signal } = controller;
    const query = spellSearch.trim();
    setSpellSearchLoading(true);
    setSearchFailed(false);
    const load = async () => {
      const limit = 250;
      const params = new URLSearchParams({ limit: String(limit), excludeSpecial: "1" });
      if (ruleset) params.set("ruleset", ruleset);
      // Browse the lightweight catalog, fetching descriptions only for a targeted search.
      if (query) params.set("q", query);
      if (query.length >= 2) params.set("includeText", "1");
      else params.set("compact", "1");
      const results: FetchedSpellDetail[] = [];
      while (!signal.aborted) {
        params.set("offset", String(results.length));
        const page = await api<FetchedSpellDetail[]>("/api/spells/search?" + params, { signal });
        if (signal.aborted) return;
        results.push(...page);
        if (page.length < limit) break;
      }
      if (!signal.aborted) setSpellSearchResults(results);
    };
    load().catch(() => {
      if (!signal.aborted) setSearchFailed(true);
    }).finally(() => {
      if (!signal.aborted) setSpellSearchLoading(false);
    });
    return () => controller.abort();
  }, [addSpellOpen, spellSearch, ruleset, retrySearch]);

  return (
    <>
      <CollapsiblePanel
        title={translateUi("Spells")}
        color={accentColor}
        storageKey={PANEL_IDS.spells}
        actions={onAddSpell ? <PanelHeaderAddButton color={accentColor} onClick={() => setAddSpellOpen(true)} title={translateUi("Add spell")} /> : undefined}
      >
        {spellSaveError ? (
          <div role="alert" style={{ color: C.red, fontSize: "var(--fs-small)", marginBottom: 8 }}>
            {spellSaveError}
          </div>
        ) : null}
        {classSpellcastingStates.length > 1 ? (
          <div style={{ display: "grid", gap: 6, marginBottom: 12 }}>
            {classSpellcastingStates.map((state) => (
              <div
                key={state.classEntryId}
                style={{
                  display: "grid",
                  gridTemplateColumns: phone ? "repeat(2, minmax(0,1fr))" : "minmax(0,1fr) repeat(3, auto)",
                  gap: 12,
                  alignItems: "center",
                  padding: "7px 10px",
                  borderRadius: "var(--radius-ctrl)",
                  background: C.chrome,
                }}
              >
                <span style={{ minWidth: 0, color: accentColor, fontWeight: 800 }}>
                  {state.className} {state.classLevel}
                  {state.pactMagic ? translateUi(" · Pact Magic") : ""}
                </span>
                <span style={{ color: C.muted, fontSize: "var(--fs-tiny)", fontWeight: 800 }}>{state.ability?.toUpperCase() ?? "—"}</span>
                <span style={{ color: spellcastingBlocked ? C.colorPinkRed : C.text, fontSize: "var(--fs-small)", fontWeight: 800 }}>
                  {translateUi("DC")} {state.saveDc == null ? "—" : state.saveDc + spellSaveDcBonus}
                  {spellcastingBlocked ? " X" : ""}
                </span>
                <span style={{ color: spellcastingBlocked ? C.colorPinkRed : C.text, fontSize: "var(--fs-small)", fontWeight: 800 }}>
                  {translateUi("ATK")} {state.attackBonus == null ? "—" : formatModifier(state.attackBonus + spellAttackBonus)}
                  {spellcastingBlocked ? " X" : ""}
                </span>
                {state.preparedLimit > 0 && (
                  <span style={{ gridColumn: "1 / -1", color: C.muted, fontSize: "var(--fs-tiny)" }}>
                    {translateUi("Prepared:")} {countOrdinaryPreparations(state.preparedSpells, forcedPreparedKeys)} / {state.preparedLimit}
                  </span>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div style={{
            display: "grid", gridTemplateColumns: "repeat(" + statColumns + ", minmax(0, 1fr))",
            marginBottom: 12, background: C.chrome, borderRadius: "var(--radius-ctrl)", overflow: "hidden",
          }}>
            {[
              { label: translateUi("ABILITY"), value: spellAbilLabel, color: accentColor },
              { label: translateUi("SAVE DC"), value: String(saveDc), color: C.text },
              { label: translateUi("ATK BONUS"), value: formatModifier(spellAtk), color: C.text },
              ...(showLimit ? [{
                label: translateUi("Prepared"), value: preparedListCount + "/" + preparedLimit, color: accentColor,
                title: translateUi("Always-prepared spells do not count against this limit."),
              }] : []),
            ].map((stat, i) => (
              <div key={stat.label} title={"title" in stat ? stat.title : undefined}
                style={{ display: "grid", justifyItems: "center", gap: 2, padding: "7px 2px",
                  borderLeft: i % statColumns ? "1px solid " + C.panelBorder : undefined }}>
                <span style={{ ...spellColumnHeaderStyle, textAlign: "center" }}>{stat.label}</span>
                <span style={{ color: spellcastingBlocked && (i === 1 || i === 2) ? C.colorPinkRed : stat.color,
                  fontSize: "var(--fs-medium)", fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>
                  {stat.value}{spellcastingBlocked && (i === 1 || i === 2) ? " X" : ""}
                </span>
              </div>
            ))}
          </div>
        )}
        {spellcastingBlocked && (
          <div
            style={{
              marginBottom: 10,
              padding: "8px 10px",
              borderRadius: "var(--radius-ctrl)",
              border: "1px solid rgba(248,113,113,0.35)",
              background: "rgba(248,113,113,0.10)",
              color: "#fca5a5",
              fontSize: "var(--fs-small)",
              fontWeight: 700,
            }}
          >
            {translateUi("You can't cast spells while wearing armor or a shield without proficiency.")}
          </div>
        )}
        {isPactMagic && maxSpellSlotLevel > 0 && (
          <div style={{ fontSize: "var(--fs-tiny)", color: C.muted, fontWeight: 700, marginBottom: 12 }}>
            {translateUi("Pact Magic: cast Warlock spells using level")} {maxSpellSlotLevel} {translateUi("slots.")}
          </div>
        )}
        {spellSlotState?.pactPools.map((pool) => {
          const level = highestAvailableSlotLevel(pool.slots);
          const max = pool.slots[level] ?? 0;
          const key = `${pool.key}:${level}`;
          const remaining = Math.max(0, max - (usedSpellSlots[key] ?? 0));
          return max > 0 ? (
            <div
              key={pool.key}
              style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, marginBottom: 10, color: C.muted, fontSize: "var(--fs-tiny)", fontWeight: 700 }}
            >
              <span>
                {pool.className} {translateUi("Pact Magic · level")} {level} · {remaining}/{max}
              </span>
              {Array.from({ length: max }).map((_, index) => (
                <button
                  key={index} type="button"
                  aria-label={index < remaining ? translateUi("Expend Pact Magic slot") : translateUi("Regain Pact Magic slot")}
                  title={index < remaining ? translateUi("Expend Pact Magic slot") : translateUi("Regain Pact Magic slot")}
                  onClick={() => togglePactSlot(pool.key, pool.slots, index)}
                  style={slotButtonStyle(index < remaining, accentColor)}
                />
              ))}
            </div>
          ) : null;
        })}


        <div style={{ opacity: spellcastingBlocked ? 0.65 : 1 }}>
          <CharacterSpellsGrantedSection
            groups={standaloneGrants}
            details={details}
            resources={resources}
            accentColor={accentColor}
            collapsed={Boolean(collapsedSections.granted)}
            onToggleCollapse={() => toggleSection("granted")}
            onSelectSpell={(detail, source) => setSelectedSpell({ detail, source, rawName: detail.name, removable: false })}
            onResourceChange={onResourceChange}
          />
        </div>

        <div style={{ opacity: spellcastingBlocked ? 0.65 : 1 }}>
          {entries.length === 0 && specialGrantedEntries.length === 0 && (
            <div
              style={{
                padding: "10px 0 4px",
                fontSize: "var(--fs-small)",
                color: C.muted,
                lineHeight: 1.6,
              }}
            >
              {translateUi("No spells on this character yet. Use")} <strong style={{ color: C.text }}>{translateUi("Add Spell")}</strong>{" "}
              {translateUi("to track spells found, learned, or granted at the table.")}
            </div>
          )}
          {[...groups.entries()]
            .sort(([a], [b]) => a - b)
            .map(([level, groupEntries]) => {
              const sectionKey = `level:${level}`;
              const isCollapsed = Boolean(collapsedSections[sectionKey]);
              const maxSlots = levelSlots && level > 0 ? (levelSlots[level] ?? 0) : 0;
              const usedCount = usedSpellSlots[String(level)] ?? 0;
              const remaining = Math.max(0, maxSlots - usedCount);
              const showPrep = usesFlexiblePreparedList;
              const spellRowGrid = showPrep ? SPELL_ROW_GRID_WITH_MARKER : SPELL_ROW_GRID;

              return (
                <div key={level} style={{ marginBottom: 18 }}>
                  <SectionTitle color={accentColor} collapsed={isCollapsed} onToggle={() => toggleSection(sectionKey)}
                    wrap={phone} marginBottom={8} fontSize="var(--fs-small)"
                    actions={maxSlots > 0 && (
                      <div style={{ display: "flex", alignItems: "center", gap: 5, flexWrap: "wrap", letterSpacing: 0 }}>
                        <span style={{ fontSize: "var(--fs-tiny)", color: C.muted, textTransform: "none", marginRight: 3 }}>
                          {translateUi("slots")} {remaining}/{maxSlots}
                        </span>
                        {Array.from({ length: maxSlots }, (_, i) => (
                          <button key={i} type="button" aria-label={i < remaining ? translateUi("Expend slot") : translateUi("Regain slot")}
                            title={i < remaining ? translateUi("Expend slot") : translateUi("Regain slot")}
                            onClick={() => toggleSlot(level, i)} style={slotButtonStyle(i < remaining, accentColor)} />
                        ))}
                      </div>
                    )}>
                    <button type="button" aria-expanded={!isCollapsed}
                      style={{ color: "inherit", background: "none", border: 0, padding: 0, font: "inherit", textTransform: "inherit", letterSpacing: "inherit", cursor: "pointer" }}>
                      {level === -1 ? translateUi("Unresolved Spells") : level === 0 ? translateUi("Cantrips")
                        : (LEVEL_LABELS[level] ?? translateUi("Level {{value1}}", { value1: level }))}
                    </button>
                  </SectionTitle>

                  {!isCollapsed && groupEntries.length > 0 && (
                    <>
                      {/* Column headers */}
                      <div hidden={phone} style={{ display: phone ? "none" : "grid", gridTemplateColumns: spellRowGrid, gap: "0 8px", alignItems: "end", marginBottom: 4 }}>
                        {showPrep && <div aria-hidden="true" />}
                        <div style={spellColumnHeaderStyle}>{translateUi("NAME")}</div>
                        <div style={{ ...spellColumnHeaderStyle, textAlign: "center" }}>{translateUi("TIME")}</div>
                        <div style={{ ...spellColumnHeaderStyle, textAlign: "center" }}>{translateUi("HIT / DC")}</div>
                        <div style={{ ...spellColumnHeaderStyle, textAlign: "center" }}>{translateUi("EFFECT")}</div>
                      </div>

                      {groupEntries.map((e) => {
                        const d = details[e.key];
                        const grants = spellGrantsByKey.get(e.key);
                        const entryAbility = e.ability ?? null;
                        const entrySpellMod = entryAbility ? abilityModFor(entryAbility) : spellMod;
                        // Leveled spells' rolls are slot-keyed (level 1 Healing Word has a separate row per
                        // upcast level 1-9) — show the row for THIS section's slot level, not the character's
                        // overall max slot level, or a 1st-level slot listing shows the 9th-level upcast roll.
                        const scaledDamage = d ? getScaledSpellDamage(d, charLevel, level > 0 ? level : maxSpellSlotLevel, entrySpellMod) : null;
                        // spellDamageBonuses (e.g. Potent Spellcasting) covers all of the granting class's
                        // spells, not just cantrips -- it can't tell the difference upstream (see
                        // buildClassFeatureCantripDamageBonuses), so only apply it to rows we've resolved
                        // as actual cantrips here, where the real spell level is known.
                        const spellDamageBonus = level === 0 ? (spellDamageBonuses[e.key] ?? 0) : 0;
                        const scaledDamageText = scaledDamage
                          ? `${scaledDamage.dice}${spellDamageBonus === 0 ? "" : `${spellDamageBonus > 0 ? "+" : ""}${spellDamageBonus}`}`
                          : null;
                        const dmgColor = scaledDamage ? (DMG_COLORS[scaledDamage.type] ?? C.text) : null;
                        const entrySpellAtk = pb + entrySpellMod;
                        const isCantrip = level === 0;
                        const isAlwaysPrepared = e.forcedPrepared;
                        const ownerPrepares = usesPreparedSpellSelection
                          && classSpellcastingStates.find((state) => state.classEntryId === e.classEntryId)?.prepares !== false;
                        const isPrepared = isCantrip || isAlwaysPrepared || !ownerPrepares || preparedSpells.includes(e.key);
                        const fallbackPreparedClass = classSpellcastingStates.find((state) => state.preparedLimit > 0) ?? classSpellcastingStates[0];
                        const preparedClass = classSpellcastingStates.find((state) => state.classEntryId === e.classEntryId) ?? fallbackPreparedClass;
                        const rowPreparedLimit = preparedClass?.preparedLimit ?? preparedLimit;
                        const userPreparedCount = countOrdinaryPreparations(preparedClass?.preparedSpells ?? preparedSpells, forcedPreparedKeys);
                        const preparedLocked =
                          ownerPrepares &&
                          !isCantrip &&
                          !isAlwaysPrepared &&
                          !isPrepared &&
                          rowPreparedLimit > 0 &&
                          userPreparedCount >= rowPreparedLimit;
                        const selfCastConditionKey = d?.selfCastCondition;
                        const isSelfCastActive = Boolean(selfCastConditionKey) && conditions.some((condition) => condition.key === selfCastConditionKey);
                        const nextSlotsAfterCast = spendSpellSlot({
                          spellLevel: d?.level ?? level,
                          usedSpellSlots,
                          sharedSlots: levelSlots,
                          pactPools: spellSlotState?.pactPools,
                        });
                        const castToggle =
                          selfCastConditionKey && onCastCondition
                            ? {
                                active: isSelfCastActive,
                                disabled: !isSelfCastActive && (spellcastingBlocked || nextSlotsAfterCast === null),
                                onToggle: async () => {
                                  if (isSelfCastActive) {
                                    await runSpellSave(() => onCastCondition(selfCastConditionKey));
                                  } else if (!spellcastingBlocked && nextSlotsAfterCast !== null) {
                                    await runSpellSave(() => onCastCondition(selfCastConditionKey, { slots: nextSlotsAfterCast }));
                                  }
                                },
                              }
                            : undefined;
                        return (
                          <CharacterSpellRow
                            key={e.key}
                            entry={e}
                            detail={d}
                            isCantrip={isCantrip}
                            accentColor={accentColor}
                            spellRowGrid={spellRowGrid}
                            usesFlexiblePreparedList={showPrep}
                            usesPreparedSpellSelection={ownerPrepares}
                            isPrepared={isPrepared}
                            preparedLocked={preparedLocked}
                            preparedLimit={rowPreparedLimit}
                            entrySpellAtk={entrySpellAtk}
                            scaledDamageText={scaledDamageText}
                            scaledDamageTypes={scaledDamage?.types ?? []}
                            dmgColor={dmgColor}
                            spellcastingBlocked={spellcastingBlocked}
                            castToggle={castToggle}
                            grantOptions={grants && <SpellGrantOptions entries={grants} resources={resources} onResourceChange={onResourceChange} />}
                            onTogglePrepared={() => togglePrepared(e.key)}
                            onSelect={() => {
                              if (d) setSelectedSpell({ detail: d, source: e.source, rawName: e.rawName, removable: e.removable });
                            }}
                          />
                        );
                      })}
                    </>
                  )}
                </div>
              );
            })}
        </div>
        {selectedSpell && (
          <SpellDrawer
            spell={selectedSpell.detail}
            sourceLabel={selectedSpell.source ?? null}
            onClose={() => setSelectedSpell(null)}
            charLevel={charLevel}
            maxSlotLevel={maxSpellSlotLevel}
            spellMod={spellMod}
            removable={selectedSpell.removable}
            onRemove={
              selectedSpell.removable && onRemoveSpell
                ? () => {
                    void runSpellSave(async () => { await onRemoveSpell(selectedSpell.rawName); setSelectedSpell(null); });
                  }
                : undefined
            }
          />
        )}
      </CollapsiblePanel>
      {addSpellOpen && (
        <AddSpellDrawer
          saveError={spellSaveError}
          accentColor={accentColor}
          entries={entries}
          knownSpellKeys={knownSpellKeys}
          grantedSpellKeys={spellGrantsByKey}
          listedIds={listedIds}
          searchFailed={searchFailed}
          retrySearch={retrySpellSearch}
          addSpellSourceLabel={addSpellSourceLabel}
          flexiblePreparedLimit={usesFlexiblePreparedList ? preparedLimit : 0}
          flexiblePreparedCount={usesFlexiblePreparedList ? preparedListCount : 0}
          spellSearch={spellSearch}
          onSpellSearchChange={setSpellSearch}
          spellSearchLoading={spellSearchLoading}
          spellSearchResults={spellSearchResults}
          onAddSpell={onAddSpell ? async (spell) => { await runSpellSave(async () => { await onAddSpell(spell); }); } : undefined}
          onRemoveSpell={onRemoveSpell ? async (name) => { await runSpellSave(async () => { await onRemoveSpell(name); }); } : undefined}
          onClose={() => {
            setAddSpellOpen(false);
            setSpellSearch("");
          }}
        />
      )}
    </>
  );
}
