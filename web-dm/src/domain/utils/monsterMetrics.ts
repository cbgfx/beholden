import type { MonsterDetail } from "@/domain/types/compendium";

export type MonsterRuleset = "5e" | "5.5e";

export const metricsKey = (id: string, ruleset: MonsterRuleset) => "metrics:" + ruleset + ":" + id;

export function monsterMetricsFor(
  details: Readonly<Record<string, MonsterDetail>>,
  id: string,
  ruleset: MonsterRuleset | undefined,
  campaignRuleset: MonsterRuleset = "5.5e",
) {
  const preferred = ruleset ?? campaignRuleset;
  return details[metricsKey(id, preferred)]
    ?? (ruleset ? undefined : details[metricsKey(id, preferred === "5e" ? "5.5e" : "5e")]);
}
