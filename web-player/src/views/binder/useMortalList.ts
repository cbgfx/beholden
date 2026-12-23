import { useEffect, useMemo, useState } from "react";
import { settingAge } from "@beholden/shared/domain/settingDate";
import { emptyFilters, type Mortal, type MortalFilters, type MortalSortKey, type PlayerBinder } from "./playerBinderTypes";

/** The search, filters and sorting of the Mortals list, remembered per character on this device. */
export function useMortalList(id: string, data: PlayerBinder | null) {
  const storedListState = useMemo(() => {
    try {
      const value = JSON.parse(localStorage.getItem(`player-binder:${id}:mortal-filters`) ?? "null") as Partial<{ query: string; filters: MortalFilters; sortKey: MortalSortKey; sortDir: "asc" | "desc" }> | null;
      return { query: value?.query ?? "", filters: value?.filters ?? emptyFilters(), sortKey: value?.sortKey ?? "name", sortDir: value?.sortDir ?? "asc" };
    } catch { return { query: "", filters: emptyFilters(), sortKey: "name" as MortalSortKey, sortDir: "asc" as const }; }
  }, [id]);
  const [query, setQuery] = useState(storedListState.query);
  const [filters, setFilters] = useState<MortalFilters>(storedListState.filters);
  const [sortKey, setSortKey] = useState<MortalSortKey>(storedListState.sortKey);
  const [sortDir, setSortDir] = useState<"asc" | "desc">(storedListState.sortDir);
  const [hydratedBinderId, setHydratedBinderId] = useState(id);

  useEffect(() => {
    if (hydratedBinderId === id) return;
    setQuery(storedListState.query);
    setFilters(storedListState.filters);
    setSortKey(storedListState.sortKey);
    setSortDir(storedListState.sortDir);
    setHydratedBinderId(id);
  }, [hydratedBinderId, id, storedListState]);
  useEffect(() => {
    if (hydratedBinderId !== id) return;
    localStorage.setItem(`player-binder:${id}:mortal-filters`, JSON.stringify({ query, filters, sortKey, sortDir }));
  }, [filters, hydratedBinderId, id, query, sortDir, sortKey]);
  const filterOptions = useMemo(() => {
    const values = (key: keyof MortalFilters) => [...new Set((data?.mortals ?? []).map((mortal) => key === "status" ? mortal.lifeStatus : mortal[key]).filter((value): value is string => Boolean(value)))].sort();
    return Object.fromEntries((Object.keys(emptyFilters()) as Array<keyof MortalFilters>).map((key) => [key, values(key)])) as Record<keyof MortalFilters, string[]>;
  }, [data]);
  const filtered = useMemo(() => data?.mortals.filter((mortal) => {
    if (!mortal.name.toLowerCase().includes(query.trim().toLowerCase())) return false;
    return (!filters.position.length || filters.position.includes(mortal.position ?? ""))
      && (!filters.organization.length || filters.organization.includes(mortal.organization ?? ""))
      && (!filters.location.length || filters.location.includes(mortal.location ?? ""))
      && (!filters.species.length || filters.species.includes(mortal.species ?? ""))
      && (!filters.gender.length || filters.gender.includes(mortal.gender ?? ""))
      && (!filters.status.length || filters.status.includes(mortal.lifeStatus ?? ""));
  }) ?? [], [data, filters, query]);
  const sorted = useMemo(() => [...filtered].sort((left, right) => {
    const value = (mortal: Mortal): string | number | null => sortKey === "age" ? settingAge(mortal, data?.binder.currentDateSort ?? null) : sortKey === "status" ? mortal.lifeStatus : mortal[sortKey];
    const a = value(left); const b = value(right);
    const result = typeof a === "number" && typeof b === "number" ? a - b : String(a ?? "").localeCompare(String(b ?? ""));
    return sortDir === "asc" ? result : -result;
  }), [data?.binder.currentDateSort, filtered, sortDir, sortKey]);
  const toggleSort = (key: MortalSortKey) => { if (key === sortKey) setSortDir((current) => current === "asc" ? "desc" : "asc"); else { setSortKey(key); setSortDir("asc"); } };
  return { query, setQuery, filters, setFilters, filterOptions, sortKey, sortDir, toggleSort, sorted };
}

export type MortalListState = ReturnType<typeof useMortalList>;
