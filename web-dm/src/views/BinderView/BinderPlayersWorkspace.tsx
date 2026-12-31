import { settingAge } from "@beholden/shared/domain/settingDate";
import { BinderFilterChips } from "@beholden/shared/ui/BinderFilterChips";
import { useUiMessages, useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { fetchBinderMortals, fetchMortalOptions, type BinderMortal, type MortalOptions } from "@/services/binderMortalApi";
import { Input } from "@/ui/Input";
import { Button } from "@/ui/Button";
import { theme } from "@/theme/theme";
import { BinderListEmpty, BinderListError, BinderListHeader, BinderListLoading, BinderRecordThumbnail, useBinderListSort } from "@/components/BinderListTable";
import { SearchableMultiFilter } from "@/components/SearchableSelect";
import { useIsNarrow } from "@beholden/shared/ui/useIsNarrow";
import { BinderCompactCard } from "@beholden/shared/ui/BinderCompactCard";
import { useRefreshOnFocus } from "./useRefreshOnFocus";

const NONE = "__none__";
type FilterKey = "className" | "race" | "status" | "campaign" | "player";
type Filters = Record<FilterKey, string[]>;
type SortKey = "name" | "class" | "race" | "age" | "status" | "campaign" | "player";
const emptyFilters = (): Filters => ({ className: [], race: [], status: [], campaign: [], player: [] });

function storedState(binderId: string): { query: string; filters: Filters } {
  try {
    const parsed = JSON.parse(localStorage.getItem(`binder:${binderId}:players-filters`) ?? "null") as Partial<{ query: unknown; filters: Partial<Record<FilterKey, unknown>> }> | null;
    const filters = emptyFilters();
    for (const key of Object.keys(filters) as FilterKey[]) {
      const values = parsed?.filters?.[key];
      if (Array.isArray(values)) filters[key] = values.filter((value): value is string => typeof value === "string");
    }
    return { query: typeof parsed?.query === "string" ? parsed.query : "", filters };
  } catch {
    return { query: "", filters: emptyFilters() };
  }
}

function matches(value: string | null | undefined, selected: string[]) {
  return !selected.length || selected.some((item) => item === NONE ? !value : item === value);
}

function matchesAny(values: string[], selected: string[]) {
  return !selected.length || selected.some((item) => item === NONE ? !values.length : values.includes(item));
}

export function BinderPlayersWorkspace({ binderId, binderCurrentDate, accent }: { binderId: string; binderCurrentDate: number | null; accent: string }) {
  const translateMessage = useUiMessages("dmUi");
  const translateUi = useUiTranslation("dmUi");
  const navigate = useNavigate();
  const compact = useIsNarrow("(max-width: 1100px)");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [players, setPlayers] = useState<MortalOptions["players"]>([]);
  const [mortals, setMortals] = useState<BinderMortal[]>([]);
  const initialState = useMemo(() => storedState(binderId), [binderId]);
  const [query, setQuery] = useState(initialState.query);
  const [filters, setFilters] = useState<Filters>(initialState.filters);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { sortKey, sortDir, toggleSort } = useBinderListSort<SortKey>("name");

  useEffect(() => {
    localStorage.setItem(`binder:${binderId}:players-filters`, JSON.stringify({ query, filters }));
  }, [binderId, filters, query]);

  const hasLoadedRef = useRef(false);
  const load = useCallback(() => {
    if (!hasLoadedRef.current) setLoading(true);
    return Promise.all([fetchMortalOptions(binderId), fetchBinderMortals(binderId)])
      .then(([options, mortalRecords]) => {
        setPlayers(options.players);
        setMortals(mortalRecords);
        setError(null);
        hasLoadedRef.current = true;
      })
      .catch((cause) => setError(cause instanceof Error ? cause.message : translateMessage("Unable to load players.")))
      .finally(() => setLoading(false));
  }, [binderId, translateMessage]);

  useEffect(() => {
    hasLoadedRef.current = false;
    void load();
  }, [load]);

  useRefreshOnFocus(() => { void load(); });

  const playersById = useMemo(() => new Map(players.map((player) => [player.id, player])), [players]);
  const playersByCharacterId = useMemo(
    () => new Map(players.filter((player) => player.characterId).map((player) => [player.characterId!, player])),
    [players],
  );
  const resolvePlayer = useCallback(
    (mortal: BinderMortal) =>
      (mortal.player ? playersById.get(mortal.player.id) : undefined)
      ?? (mortal.characterId ? playersByCharacterId.get(mortal.characterId) : undefined),
    [playersById, playersByCharacterId],
  );
  const resolveClassName = useCallback(
    (mortal: BinderMortal, linked = resolvePlayer(mortal)) =>
      (linked?.className || mortal.className || "").trim() || null,
    [resolvePlayer],
  );
  const pcs = useMemo(() => mortals.filter((mortal) => mortal.mortalType === "player_character"), [mortals]);
  const choices = useMemo(() => {
    const unique = (values: Array<[string, string]>) => [...new Map(values).entries()]
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label));
    const classEntries: Array<[string, string]> = [
      ...players.filter((p) => p.className?.trim()).map((p) => [p.className!.trim(), p.className!.trim()] as [string, string]),
      ...pcs.map((pc) => resolveClassName(pc)).filter((name): name is string => Boolean(name)).map((name) => [name, name] as [string, string]),
    ];
    return {
      className: [{ value: NONE, label: translateUi("None") }, ...unique(classEntries)],
      race: [{ value: NONE, label: translateUi("None") }, ...unique(pcs.filter((p) => p.race).map((p) => [p.race!.id, p.race!.name]))],
      status: [{ value: "alive", label: translateUi("Alive") }, { value: "dead", label: translateUi("Dead") }],
      campaign: [{ value: NONE, label: translateUi("None") }, ...unique(players.flatMap((p) => p.campaignNames.map((name) => [name, name] as [string, string])))],
      player: [{ value: NONE, label: translateUi("None") }, ...unique(players.filter((p) => p.playerName).map((p) => [p.playerName!, p.playerName!]))],
    } satisfies Record<FilterKey, Array<{ value: string; label: string }>>;
  }, [pcs, players, resolveClassName, translateUi]);

  const filtered = useMemo(() => pcs.filter((mortal) => {
    const linked = resolvePlayer(mortal);
    const className = resolveClassName(mortal, linked);
    return mortal.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())
      && matches(className, filters.className)
      && matches(mortal.race?.id, filters.race)
      && matches(mortal.lifeStatus ?? "alive", filters.status)
      && matchesAny(linked?.campaignNames ?? [], filters.campaign)
      && matches(linked?.playerName, filters.player);
  }), [filters, pcs, query, resolveClassName, resolvePlayer]);

  const columns = "minmax(220px,1.4fr) minmax(150px,1fr) minmax(140px,.85fr) 90px 90px minmax(190px,1.2fr) minmax(160px,1fr)";
  const headers: Array<{ label: string; key: SortKey }> = [
    { label: translateUi("Name"), key: "name" },
    { label: translateUi("Class"), key: "class" },
    { label: translateUi("Race"), key: "race" },
    { label: translateUi("Age"), key: "age" },
    { label: translateUi("DoA"), key: "status" },
    { label: translateUi("Campaign"), key: "campaign" },
    { label: translateUi("Player"), key: "player" },
  ];
  const labels: Record<FilterKey, string> = { className: "Class", race: "Race", status: "DoA", campaign: "Campaign", player: "Player" };
  const cell = { color: theme.colors.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;

  const sorted = useMemo(() => {
    const dir = sortDir === "asc" ? 1 : -1;
    const rows = filtered.map((mortal) => {
      const player = resolvePlayer(mortal);
      return {
        mortal,
        player,
        className: resolveClassName(mortal, player),
        age: settingAge(mortal, binderCurrentDate),
      };
    });
    rows.sort((a, b) => {
      switch (sortKey) {
        case "name": return a.mortal.name.localeCompare(b.mortal.name) * dir;
        case "class": return (a.className ?? "").localeCompare(b.className ?? "") * dir;
        case "race": return (a.mortal.race?.name ?? "").localeCompare(b.mortal.race?.name ?? "") * dir;
        case "age": return ((a.age ?? -1) - (b.age ?? -1)) * dir;
        case "status": return ((a.mortal.lifeStatus === "dead" ? 1 : 0) - (b.mortal.lifeStatus === "dead" ? 1 : 0)) * dir;
        case "campaign": return (a.player?.campaignName ?? "").localeCompare(b.player?.campaignName ?? "") * dir;
        case "player": return (a.player?.playerName ?? "").localeCompare(b.player?.playerName ?? "") * dir;
        default: return 0;
      }
    });
    return rows;
  }, [filtered, resolvePlayer, resolveClassName, binderCurrentDate, sortKey, sortDir]);

  return <div style={{ display: "grid", gap: 12 }}>
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
      <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={translateUi("Search players…")} style={{ width: compact ? "100%" : 260 }} />
      {compact ? <Button variant="ghost" aria-expanded={filtersOpen} style={{ minHeight: 44 }} onClick={() => setFiltersOpen((open) => !open)}>{filtersOpen ? translateUi("Hide filters") : translateUi("Filters")}</Button> : null}
      <div hidden={compact && !filtersOpen} style={{ display: compact && !filtersOpen ? "none" : "contents" }}>
      {(Object.keys(labels) as FilterKey[]).map((key) => <SearchableMultiFilter key={key} label={labels[key]} selected={filters[key]} options={choices[key]} onAdd={(value) => setFilters((current) => current[key].includes(value) ? current : { ...current, [key]: [...current[key], value] })} />)}
      {Object.values(filters).some((values) => values.length) ? <Button variant="ghost" onClick={() => setFilters(emptyFilters())}>{translateUi("Clear")}</Button> : null}
      </div>
    </div>
    <BinderFilterChips filters={filters} accent={accent} theme={theme.colors}
        label={(key) => labels[key]}
        valueLabel={(key, value) => choices[key].find((item) => item.value === value)?.label ?? value}
        removeLabel={(label, value) => translateUi("Remove {{value1}} {{value2}} filter", { value1: label, value2: value })}
        onRemove={(key, value) => setFilters((current) => ({ ...current, [key]: current[key].filter((item) => item !== value) }))} />
    <div className="dm-binder-table dm-binder-table-scroll">
      {!compact && <BinderListHeader
        columns={headers.map(({ label, key }) => ({ key, label, sortable: true }))}
        gridTemplateColumns={columns}
        accent={accent}
        sortKey={sortKey}
        sortDir={sortDir}
        onSort={(key) => toggleSort(key as SortKey)}
      />}
      {loading ? <BinderListLoading />
        : error ? <BinderListError message={error} />
        : sorted.length ? sorted.map(({ mortal, player, className, age }) => {
          const dead = mortal.lifeStatus === "dead";
          if (compact) return <BinderCompactCard theme={theme.colors} key={mortal.id} title={mortal.name} onOpen={() => navigate(`/binder/${binderId}/mortals/${mortal.id}`)} icon={<BinderRecordThumbnail imageUrl={mortal.imageUrl} imageUpdatedAt={mortal.imageUpdatedAt} accent={accent} />} badge={<span style={{ color: dead ? theme.colors.red : theme.colors.green }}>{dead ? translateUi("Dead") : translateUi("Alive")}</span>}>
            {[className, mortal.race?.name, age != null ? `${translateUi("Age")}: ${age}` : null].filter(Boolean).join(" · ")}
            <span style={{ display: "block" }}>{translateUi("Campaign")}: {player?.campaignNames.join(", ") || translateUi("None")}</span>
            <span style={{ display: "block" }}>{translateUi("Player")}: {player?.playerName || translateUi("None")}</span>
          </BinderCompactCard>;
          return (
            <button
              key={mortal.id}
              type="button"
              onClick={() => navigate(`/binder/${binderId}/mortals/${mortal.id}`)}
              style={{
                minWidth: 1120,
                width: "100%",
                display: "grid",
                gridTemplateColumns: columns,
                gap: 10,
                padding: "6px 12px",
                border: 0,
                borderTop: `1px solid ${theme.colors.panelBorder}`,
                background: "transparent",
                color: theme.colors.text,
                alignItems: "center",
                textAlign: "left",
                cursor: "pointer",
                font: "inherit",
                fontSize: "var(--fs-small)",
              }}
            >
              <span title={mortal.name} style={{ ...cell, color: theme.colors.text, fontWeight: 750, display: "flex", alignItems: "center", gap: 9 }}>
                <BinderRecordThumbnail imageUrl={mortal.imageUrl} imageUpdatedAt={mortal.imageUpdatedAt} accent={accent} />
                <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{mortal.name}</span>
              </span>
              <span title={className || translateUi("None")} style={cell}>
                {className || translateUi("None")}
              </span>
              <span title={mortal.race?.name ?? translateUi("None")} style={cell}>
                {mortal.race?.name ?? "None"}
              </span>
              <span style={cell}>{age ?? "None"}</span>
              <span
                style={{
                  justifySelf: "start",
                  display: "inline-flex",
                  padding: "2px 7px",
                  borderRadius: 5,
                  color: "#fff",
                  background: dead ? theme.colors.red : theme.colors.green,
                  fontSize: "var(--fs-small)",
                  lineHeight: 1.3,
                  fontWeight: 800,
                }}
              >
                {dead ? translateUi("Dead") : translateUi("Alive")}
              </span>
              <span title={player?.campaignName || translateUi("None")} style={{ ...cell, whiteSpace: "normal" }}>
                {player?.campaignNames.length
                  ? player.campaignNames.map((name) => <span key={name} style={{ display: "block" }}>{name}</span>)
                  : "None"}
              </span>
              <span title={player?.playerName || translateUi("None")} style={cell}>
                {player?.playerName || "None"}
              </span>
            </button>
          );
        }) : <BinderListEmpty>{pcs.length ? translateUi("No Player Characters match the current filters.") : translateUi("No Player Character Mortals exist in this Binder.")}</BinderListEmpty>}
    </div>
  </div>;
}
