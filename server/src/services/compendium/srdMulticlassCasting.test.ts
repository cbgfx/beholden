import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

type ClassEntry = { name?: string; multiclass?: { spellcasting?: { progression?: string; rounding?: string } } };

/** Every class entry in the document, wherever its batch sits. */
function classEntries(value: unknown): ClassEntry[] {
  if (!value || typeof value !== "object") return [];
  const nested = Object.values(value).flatMap(classEntries);
  return "multiclass" in value && "hitDie" in value ? [value as ClassEntry, ...nested] : nested;
}

test("2024 half casters round up when multiclass spell slots are combined", () => {
  const document = JSON.parse(fs.readFileSync(new URL("../../../../shared/src/srd/default_compendium_5.5e.json", import.meta.url), "utf8")) as unknown;
  const halfCasters = classEntries(document).filter((entry) => entry.multiclass?.spellcasting?.progression === "half");
  assert.deepEqual(halfCasters.map((entry) => entry.name).sort(), ["Paladin", "Ranger"]);
  assert.ok(halfCasters.every((entry) => entry.multiclass?.spellcasting?.rounding === "up"));
});
