import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { repoRootDir } from "../../config/installation.js";
import { compactClassEntry } from "./classCompaction.js";
import { lostFields } from "./lostFields.js";
import { parseNativeCompendiumDocument } from "./nativeCompendiumParsing.js";

test("the importer keeps every field of the bundled content", () => {
  const document = JSON.parse(fs.readFileSync(path.join(repoRootDir, "shared/src/srd/default_compendium_5.5e.json"), "utf8"));
  for (const { category, entries } of parseNativeCompendiumDocument(document)) {
    entries.forEach((entry, index) => {
      const raw = document[category][index];
      assert.deepEqual(lostFields(raw, entry), [], `${category} ${raw.name ?? raw.id}`);
    });
  }
});

test("hidden features and note templates survive the import", () => {
  const noteTemplate = { id: "nt_plans", title: "Plans Known", text: "Plan 1:" };
  const compact = compactClassEntry({
    id: "c_test", ruleset: "5.5e", name: "Test", levels: [{ level: 1, features: [
      { id: "cf_quiet", name: "Weapon Mastery", description: "", hidden: true },
      { id: "cf_notes", name: "Plans", description: "", noteTemplate },
      { id: "cf_plain", name: "Rage", description: "" },
    ] }],
  }) as { levels: Array<{ features: Array<Record<string, unknown>> }> };
  const [quiet, notes, plain] = compact.levels[0]!.features;
  assert.equal(quiet!.hidden, true);
  assert.deepEqual(notes!.noteTemplate, noteTemplate);
  assert.equal("hidden" in plain!, false);
});

test("a forgotten field is reported, a default that is left out is not", () => {
  const raw = { name: "Rage", description: "Grr", hidden: true, recovery: "long_rest", choices: [], levels: [{ id: "a", note: "x" }, { id: "b" }] };
  assert.deepEqual(lostFields(raw, { name: "Rage", descriptions: ["Grr"], levels: [{ id: "new" }, { id: "a" }, { id: "b" }] }), ["hidden", "levels[a].note"]);
  assert.deepEqual(lostFields({ levels: [{ id: "a" }, { id: "b" }] }, { levels: [{ id: "a" }] }), ["levels (entries)"]);
});
