import { expect, it } from "vitest";
import type { MonsterDetail } from "@/domain/types/compendium";
import { metricsKey, monsterMetricsFor } from "./monsterMetrics";

it("keeps monsters with the same ID and different editions separate", () => {
  const older = { id: "m_test", ruleset: "5e", cr: 1 } as MonsterDetail;
  const newer = { id: "m_test", ruleset: "5.5e", cr: 7 } as MonsterDetail;
  const cache = { [metricsKey("m_test", "5e")]: older, [metricsKey("m_test", "5.5e")]: newer };
  expect(monsterMetricsFor(cache, "m_test", "5e", "5.5e")).toBe(older);
  expect(monsterMetricsFor(cache, "m_test", "5.5e", "5e")).toBe(newer);
  expect(monsterMetricsFor(cache, "m_test", undefined, "5e")).toBe(older);
  expect(monsterMetricsFor({ [metricsKey("m_test", "5e")]: older }, "m_test", "5.5e")).toBeUndefined();
});
