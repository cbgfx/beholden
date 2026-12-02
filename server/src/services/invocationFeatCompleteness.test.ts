import assert from "node:assert/strict";
import test from "node:test";
import Database from "better-sqlite3";
import { characterBuildDefinitionProblem } from "./characterBuildService.js";
import { withCharacterBuild } from "@beholden/shared/domain/characterBuildView";
import type { Db } from "../lib/db.js";
test("server rejects empty and partially filled repeated Lessons grants", () => {
  const db = new Database(":memory:");
  db.exec("CREATE TABLE compendium_classes(id TEXT,ruleset TEXT,data_json TEXT); CREATE TABLE compendium_class_talents(kind TEXT,ruleset TEXT,data_json TEXT);");
  const detail = { id: "warlock", name: "Warlock", levels: [{ level: 1, features: [{ id: "invocations", name: "Invocations", talent: { kind: "invocation", known: { 1: 2 } } }] }] };
  const talent = { id: "lessons", name: "Lessons", effects: [{ type: "feat_choice", mode: "learn", choiceId: "lesson", count: { kind: "fixed", value: 1 } }] };
  db.prepare("INSERT INTO compendium_classes VALUES (?,?,?)").run("warlock", "5.5e", JSON.stringify(detail));
  db.prepare("INSERT INTO compendium_class_talents VALUES (?,?,?)").run("invocation", "5.5e", JSON.stringify(talent));
  try {
    for (const values of [[], ["alert"], ["alert", "tough"]]) {
      const data = withCharacterBuild({ classes: [{ id: "warlock", classId: "warlock", level: 2 }], classSpellSelections: { warlock: { chosenInvocations: ["lessons", "lessons"] } }, chosenFeatOptions: { "invocation:lesson": values } }, { classes: [{ owner: "warlock", level: 2, detail }], talents: [talent] });
      const problem = characterBuildDefinitionProblem(db as Db, data, "5.5e");
      if (values.length === 2) assert.equal(problem, null); else assert.match(problem!, /Complete the feat selection/);
    }
  } finally { db.close(); }
});
