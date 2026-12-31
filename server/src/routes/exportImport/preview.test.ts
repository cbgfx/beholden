import assert from "node:assert/strict";
import test from "node:test";
import { openDb } from "../../lib/db.js";
import { previewCampaignImport } from "./preview.js";

test("preview distinguishes same-name campaigns, reports missing links, and writes nothing", () => {
  const db = openDb(":memory:");
  try {
    db.exec(
      "INSERT INTO campaigns(id,name,created_at,updated_at) VALUES ('existing','Campaign',1,1)",
    );
    const before = db.serialize();
    const preview = previewCampaignImport(db, {
      campaign: { id: "new", name: "Campaign", binderId: "missing" },
      players: [
        { id: "hero", characterName: "Hero", characterId: "missing-character" },
      ],
    });
    assert.equal(preview.existingName, null);
    assert.deepEqual(preview.sameNameCampaigns, ["Campaign"]);
    assert.equal(preview.warnings.length, 2);
    assert.deepEqual(db.serialize(), before);
  } finally {
    db.close();
  }
});

test("preview rejects invalid files and IDs belonging to other campaigns", () => {
  const db = openDb(":memory:");
  try {
    db.exec(
      "INSERT INTO campaigns(id,name,created_at,updated_at) VALUES ('existing','Campaign',1,1)",
    );
    db.exec(
      "INSERT INTO adventures(id,campaign_id,name,created_at,updated_at) VALUES ('taken','existing','Adventure',1,1)",
    );
    assert.throws(
      () =>
        previewCampaignImport(db, {
          campaign: { id: "new" },
          adventures: [{ id: "taken" }],
        }),
      /already belongs/,
    );
    assert.throws(
      () =>
        previewCampaignImport(db, {
          campaign: { id: "new", ruleset: "invalid" },
        }),
      /Invalid campaign export/,
    );
    assert.equal(db.prepare("SELECT count(*) FROM campaigns").pluck().get(), 1);
  } finally {
    db.close();
  }
});

test("preview counts board columns, and warns when an older backup would remove them", () => {
  const db = openDb(":memory:");
  try {
    db.exec(`
      INSERT INTO campaigns(id,name,created_at,updated_at) VALUES ('ours','Ours',1,1),('theirs','Theirs',1,1);
      INSERT INTO board_columns(id,campaign_id,name,created_at) VALUES ('one','ours','Chapter 1',1),('two','ours','Chapter 2',1),('foreign','theirs','Chapter',1);
    `);
    const before = db.serialize();
    const campaign = { id: "ours", name: "Ours" };
    const columns = (preview: ReturnType<typeof previewCampaignImport>) => preview.counts.find((row) => row.collection === "boardColumns");

    const older = previewCampaignImport(db, { campaign });
    assert.deepEqual(columns(older), { collection: "boardColumns", incoming: 0, existing: 2 });
    assert.match(older.warnings.join(), /removes the 2/);

    const current = previewCampaignImport(db, { campaign, boardColumns: { one: { id: "one", name: "Chapter 1", hidden: false, sort: 1, createdAt: 1 } } });
    assert.deepEqual(columns(current), { collection: "boardColumns", incoming: 1, existing: 2 });
    assert.deepEqual(current.warnings, []);

    assert.throws(() => previewCampaignImport(db, { campaign, boardColumns: { foreign: { id: "foreign", name: "Chapter", hidden: false, sort: 1, createdAt: 1 } } }), /already belongs/);
    assert.deepEqual(db.serialize(), before);
  } finally {
    db.close();
  }
});
