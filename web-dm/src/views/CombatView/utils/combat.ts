import type { MonsterDetail } from "@/domain/types/compendium";

export function dexModFromMonster(d: MonsterDetail | null): number {
  const raw = d?.raw_json as Record<string, unknown> | undefined;
  const value = d?.dex ?? raw?.["dex"];
  // No DEX score means "unknown", not a score of 0: Number(null) is 0, which would give -5.
  if (value == null || value === "") return 0;
  const dex = Number(value);
  if (!Number.isFinite(dex)) return 0;
  return Math.floor((dex - 10) / 2);
}

