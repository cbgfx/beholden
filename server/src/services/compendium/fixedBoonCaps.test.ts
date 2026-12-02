import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { expandFeatMechanics } from "./featCompaction.js";
import { fixedFeatAbilityMaximums } from "@beholden/shared/domain/featAbilityCaps";

test("every fixed-increase 2024 boon expands with the cap used for both creator and level-up", () => {
  const document = JSON.parse(fs.readFileSync(new URL("../../../../shared/src/srd/default_compendium_5.5e.json", import.meta.url), "utf8"));
  const entries = document.feats.filter((feat: any) => feat.category === "E" && Object.keys(feat.mechanics?.grants?.abilityIncreases ?? {}).length > 0);
  assert.equal(entries.length, 5);
  // Terror is supplied by an additional compendium pack, rather than the bundled SRD.
  entries.push({ name: "Boon of Terror", category: "E", mechanics: { grants: { abilityIncreases: { charisma: 1 } } } });
  for (const entry of entries) {
    const parsed = expandFeatMechanics(entry.mechanics, entry);
    const caps = fixedFeatAbilityMaximums(parsed);
    for (const ability of Object.keys(entry.mechanics.grants.abilityIncreases)) assert.equal(caps[ability.slice(0, 3)], 30, entry.name);
  }
  assert.deepEqual(fixedFeatAbilityMaximums({ category: "G", grants: { abilityIncreases: { strength: 1 } } }), {});
});
