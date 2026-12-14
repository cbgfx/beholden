import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

type Resource = { name: string; uses: number | "unlimited"; recovery?: string; restoreAmount?: string };
type Effect = { type: string; label?: string; restoreAmount?: string; max?: { rows?: Array<{ level: number; value: number }> } };
type ClassEntry = { name: string; levels: Array<{ level: number; resources?: Resource[]; features?: Array<{ effects?: Effect[] }> }> };

/** Every class entry in the document, wherever its batch sits. */
function classEntries(value: unknown): ClassEntry[] {
  if (!value || typeof value !== "object") return [];
  const nested = Object.values(value).flatMap(classEntries);
  return "hitDie" in value && "levels" in value ? [value as unknown as ClassEntry, ...nested] : nested;
}

const document = JSON.parse(fs.readFileSync(new URL("../../../../shared/src/srd/default_compendium_5.5e.json", import.meta.url), "utf8")) as unknown;
const classes = classEntries(document);
/** The rows where this class's resource changes, as [class level, row]. */
const rows = (className: string, resource: string) => classes.find((entry) => entry.name === className)!.levels
  .flatMap((row) => (row.resources ?? []).filter((entry) => entry.name === resource).map((entry) => [row.level, entry] as const));

test("2024 Rage, Channel Divinity and Second Wind give one use back on a Short Rest", () => {
  for (const [className, resource] of [["Barbarian", "Rage"], ["Cleric", "Channel Divinity"], ["Paladin", "Channel Divinity"], ["Fighter", "Second Wind"]] as const) {
    const found = rows(className, resource);
    assert.ok(found.length > 0, `${className} has ${resource}`);
    assert.ok(found.every(([, entry]) => entry.recovery === "short_rest" && entry.restoreAmount === "one"), `${className}: ${resource}`);
  }
});

test("2024 Druids have 2, 3, then 4 uses of Wild Shape, one back on a Short Rest", () => {
  // Wild Shape is stored on its feature instead of in the class's resource table.
  const wildShape = classes.find((entry) => entry.name === "Druid")!.levels
    .flatMap((row) => row.features ?? []).flatMap((feature) => feature.effects ?? [])
    .filter((effect) => effect.type === "resource_grant" && effect.label === "Wild Shape");
  assert.equal(wildShape.length, 1);
  assert.equal(wildShape[0]!.restoreAmount, "one");
  assert.deepEqual(wildShape[0]!.max?.rows, [{ level: 2, value: 2 }, { level: 6, value: 3 }, { level: 17, value: 4 }]);
});

test("2024 species abilities with limited uses have a counter on the sheet", () => {
  type Trait = { name: string; effects?: Array<Effect & { uses?: unknown; gate?: { duration?: string } }> };
  const traits = (value: unknown): Trait[] => {
    if (!value || typeof value !== "object") return [];
    return [...("traits" in value && Array.isArray(value.traits) ? value.traits as Trait[] : []), ...Object.values(value).flatMap(traits)];
  };
  const all = traits(document);
  // An "action" effect only describes the uses; the sheet counts them through a resource grant.
  const uncounted = all.filter((trait) => trait.effects?.some((effect) => effect.type === "action" && effect.uses)
    && !trait.effects.some((effect) => effect.type === "resource_grant"));
  assert.deepEqual(uncounted.map((trait) => trait.name), []);
  // Stonecunning's Tremorsense has to be activated, so it must not show as a permanent sense.
  const stonecunning = all.find((trait) => trait.name === "Stonecunning")!;
  assert.equal(stonecunning.effects?.find((effect) => effect.type === "senses")?.gate?.duration, "special");
});
