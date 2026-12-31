import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { openDb } from "../../lib/db.js";
import type { ServerContext } from "../../server/context.js";
import { exportBinderDocument } from "./nativeBinder.js";
import { findExportedBinder, importBinderNotes, planBinderNotes } from "./binderNotesImport.js";

function setup() {
  const db = openDb(":memory:");
  db.prepare("INSERT INTO users (id,username,passhash,name,is_admin,created_at,updated_at) VALUES ('owner','owner','h','Owner',0,1,1)").run();
  db.prepare("INSERT INTO binders (id,owner_user_id,name,name_key,color,current_date_text,current_date_sort,created_at,updated_at) VALUES ('b','owner','Tarentha','tarentha','#38b6ff','1',1,1,1)").run();
  for (const id of ["aela", "bjorn"]) {
    db.prepare("INSERT INTO binder_records (id,binder_id,record_type,name,name_key,visibility,created_at,updated_at) VALUES (?,'b','mortal',?,?,'dm',1,1)").run(id, id, id);
    db.prepare("INSERT INTO mortals (id,gender,life_status,mortal_type,description,dm_notes,image_url,created_at,updated_at) VALUES (?,'female','alive','npc','old',?,'/pic.webp',1,10)").run(id, "secret");
  }
  const ctx = { db, helpers: { uid: randomUUID, now: () => 100 } } as unknown as ServerContext;
  const file = exportBinderDocument(db, "b") as unknown as { records: unknown[]; data: { mortals: Array<Record<string, unknown>> } };
  // The file links to Bjorn through another Binder's address, and to a record that is not here.
  file.data.mortals[0]!.description = "Knows [Bjorn](/binder/elsewhere/mortals/bjorn) and [Nobody](/binder/b/mortals/gone).";
  file.data.mortals[1]!.description = "from file";
  const saved = (id: string) => db.prepare("SELECT description,dm_notes,image_url FROM mortals WHERE id=?").get(id) as Record<string, string>;
  return { db, ctx, file, saved };
}

test("updating notes keeps pictures, repairs links and leaves later edits alone", () => {
  const { db, ctx, file, saved } = setup();
  try {
    db.prepare("UPDATE mortals SET description='edited here',updated_at=50 WHERE id='bjorn'").run();
    assert.deepEqual(planBinderNotes(db, file, "b").map((c) => [c.id, c.field, c.editedSince]), [["aela", "description", false], ["bjorn", "description", true]]);
    assert.deepEqual(importBinderNotes(ctx, file, "b", "update"), { updated: 1, kept: 1 });
    assert.deepEqual(saved("aela"), { description: "Knows [Bjorn](/binder/b/mortals/bjorn) and Nobody.", dm_notes: "secret", image_url: "/pic.webp" });
    assert.equal(saved("bjorn").description, "edited here");
    assert.deepEqual(db.prepare("SELECT source_record_id s,target_record_id t FROM binder_record_mentions").all(), [{ s: "aela", t: "bjorn" }]);
    assert.equal(db.prepare("SELECT count(*) FROM binders").pluck().get(), 1);
  } finally { db.close(); }
});

test("replacing notes also overwrites later edits, and a second import changes nothing", () => {
  const { db, ctx, file, saved } = setup();
  try {
    db.prepare("UPDATE mortals SET description='edited here',updated_at=50 WHERE id='bjorn'").run();
    assert.deepEqual(importBinderNotes(ctx, file, "b", "replace"), { updated: 2, kept: 0 });
    assert.equal(saved("bjorn").description, "from file");
    assert.deepEqual(importBinderNotes(ctx, file, "b", "replace"), { updated: 0, kept: 0 });
  } finally { db.close(); }
});

test("a file is matched by its record IDs, only to a Binder the user may edit", () => {
  const { db, file } = setup();
  try {
    assert.deepEqual(findExportedBinder(db, file, () => true), { binderId: "b", name: "Tarentha" });
    assert.equal(findExportedBinder(db, file, () => false), null);
    assert.equal(findExportedBinder(db, { ...file, records: [], data: {} }, () => true), null);
  } finally { db.close(); }
});
