import type { Ruleset } from "./useAvailableRulesets";

/**
 * Where to load one monster from.
 *
 * The same monster ID can exist in both editions, and the server refuses to guess between them. So
 * every lookup says which edition it wants. That is a preference, not a filter: if the monster is
 * only in the other edition, that one is still returned.
 *
 * The path names both the monster and the edition, so it also serves as the cache key.
 */
export function monsterPath(id: string, edition: Ruleset | null | undefined): string {
  const path = `/api/compendium/monsters/${encodeURIComponent(id)}`;
  return `${path}?preferRuleset=${edition ?? "5.5e"}`;
}

/** The path of a monster row from a search. Rows are only told apart by ID and edition together. */
export function monsterRowPath(row: { id: string; ruleset?: Ruleset | null | undefined }): string {
  return monsterPath(row.id, row.ruleset);
}
