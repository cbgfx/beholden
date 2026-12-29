import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { broadcasts, db, dmRequest, encounterId, playerCharacterId, playerCombatantId, playerRowId, playerToken, request } from "./regression.fixtures.js";
import { ensurePlayerRowsView } from "../../lib/playerRowsView.js";
import { rowToCampaignCharacter } from "../../lib/db.js";
import { toCampaignCharacterDto } from "../../lib/apiActors.js";
import { getCampaignCharacterRow } from "../../lib/db.js";
import { removePlayerCombatants } from "../../services/combat.removal.js";

const bob = {
  id: "bob", monsterId: "m_steel_defender", name: "B.O.B", label: "Construct", friendly: true, notes: "good boy",
  hpMax: 45, hpCurrent: 40, ac: 17, actsAfterOwner: true,
  attack: { actionId: "action_1", toHit: 9, damage: "1d8+7", damageType: "force" },
};
const spider = { id: "spider", monsterId: "m_spider", name: "Spider", hpMax: 1, hpCurrent: 1, ac: 12 };

type Creature = Record<string, unknown> & { id: string; hpCurrent: number };
const sheetData = () => JSON.parse(db.prepare("SELECT character_data_json FROM user_characters WHERE id = ?").pluck().get(playerCharacterId) as string) as { creatures: Creature[]; age?: number };
const onSheet = (id: string) => sheetData().creatures.find((creature) => creature.id === id)!;
type Row = { id: string; encounter_id: string; snapshot: Record<string, any>; live: Record<string, any> };
const inFight = (creatureId: string, encounter = encounterId): Row[] =>
  (db.prepare("SELECT id, encounter_id, snapshot_json, live_json FROM combatants WHERE encounter_id = ? AND json_extract(snapshot_json, '$.companion.creatureId') = ?").all(encounter, creatureId) as Array<Record<string, string>>)
    .map((row) => ({ id: row.id!, encounter_id: row.encounter_id!, snapshot: JSON.parse(row.snapshot_json!), live: JSON.parse(row.live_json!) }));
const add = (creatureId: string, encounter = encounterId) =>
  dmRequest("POST", `/api/encounters/${encounter}/combatants/addCreature`, { playerId: playerRowId, creatureId });
const change = (id: string, body: unknown) => dmRequest("PUT", `/api/encounters/${encounterId}/combatants/${id}`, body);
const saveSheet = (creatures: unknown[]) => request("PUT", `/api/me/characters/${playerCharacterId}`, { characterData: { creatures } }, playerToken);

beforeEach(() => {
  ensurePlayerRowsView(db);
  db.prepare("INSERT OR IGNORE INTO compendium_monsters (id, ruleset, name, name_key, cr, data_json) VALUES ('m_steel_defender','5e','Steel Defender','steel defender',NULL,?)")
    .run(JSON.stringify({ actions: [{ id: "action_1", name: "Force-Empowered Rend" }] }));
  db.prepare("INSERT OR IGNORE INTO encounters (id, campaign_id, adventure_id, name, created_at, updated_at) VALUES ('encounter-2','campaign-1','adventure-1','Second',1,1)").run();
  db.prepare("DELETE FROM combatants WHERE json_extract(snapshot_json, '$.companion.creatureId') IS NOT NULL").run();
  db.prepare("UPDATE combatants SET live_json = json_set(live_json, '$.initiative', NULL) WHERE id = ?").run(playerCombatantId);
  db.prepare("UPDATE user_characters SET character_data_json = ? WHERE id = ?").run(JSON.stringify({ age: 20, gender: "male", creatures: [bob, spider] }), playerCharacterId);
});

describe("a player's creature in an encounter", () => {
  it("is listed with its player, and joins once with the numbers from the sheet", async () => {
    const dto = toCampaignCharacterDto(rowToCampaignCharacter(getCampaignCharacterRow(db, playerRowId)!));
    assert.deepEqual(dto.creatures, [
      { id: "bob", monsterId: "m_steel_defender", name: "B.O.B", label: "Construct", hpMax: 45, hpCurrent: 40, ac: 17 },
      { id: "spider", monsterId: "m_spider", name: "Spider", hpMax: 1, hpCurrent: 1, ac: 12 },
    ]);

    assert.equal((await add("bob")).body.added, 1);
    assert.equal((await add("bob")).body.already, true);
    const [row, ...others] = inFight("bob");
    assert.equal(others.length, 0);
    assert.deepEqual([row!.snapshot.name, row!.snapshot.label, row!.snapshot.hpMax, row!.snapshot.ac, row!.snapshot.friendly, row!.live.hpCurrent], ["Steel Defender", "B.O.B", 45, 17, true, 40]);
    assert.deepEqual(row!.snapshot.attackOverrides, { "Force-Empowered Rend": { toHit: 9, damage: "1d8+7", damageType: "force" } });

    // A creature whose stat block is not in the compendium still joins.
    assert.equal((await add("spider")).body.added, 1);
  });

  it("is refused for another campaign's encounter, a player, or a creature that does not exist", async () => {
    db.prepare("INSERT OR IGNORE INTO campaigns (id, name, ruleset, created_at, updated_at) VALUES ('campaign-2','Other','5e',1,1)").run();
    db.prepare("INSERT OR IGNORE INTO adventures (id, campaign_id, name, created_at, updated_at) VALUES ('adventure-2','campaign-2','Other',1,1)").run();
    db.prepare("INSERT OR IGNORE INTO encounters (id, campaign_id, adventure_id, name, created_at, updated_at) VALUES ('elsewhere','campaign-2','adventure-2','Other',1,1)").run();
    assert.equal((await add("bob", "elsewhere")).status, 400);
    assert.equal((await add("nobody")).status, 404);
    assert.equal((await dmRequest("POST", `/api/encounters/${encounterId}/combatants/addCreature`, { playerId: "nope", creatureId: "bob" })).status, 404);
    assert.equal((await request("POST", `/api/encounters/${encounterId}/combatants/addCreature`, { playerId: playerRowId, creatureId: "bob" }, playerToken)).status, 403);
  });

  it("takes its damage to the sheet and to its other encounters, and nothing else on the sheet changes", async () => {
    await add("bob"); await add("bob", "encounter-2");
    broadcasts.length = 0;
    await change(inFight("bob")[0]!.id, { hpDelta: { kind: "damage", amount: 12 } });
    assert.equal(onSheet("bob").hpCurrent, 28);
    assert.equal(inFight("bob", "encounter-2")[0]!.live.hpCurrent, 28);
    assert.deepEqual(sheetData(), { age: 20, gender: "male", creatures: [{ ...bob, hpCurrent: 28 }, spider] });
    assert.ok(broadcasts.some((event) => event.type === "players:delta" && event.payload.characterId === playerCharacterId), "the open sheet reloads");

    await change(inFight("bob")[0]!.id, { hpDelta: { kind: "damage", amount: 500 } });
    assert.equal(onSheet("bob").hpCurrent, 0, "it stays on the sheet, at 0");
  });

  it("follows the sheet when the player heals it or it grows with its owner", async () => {
    await add("bob");
    const [before] = inFight("bob");
    await change(before!.id, { label: "Bob the brave", ac: 19 });
    const saved = await saveSheet([{ ...bob, hpMax: 50, hpCurrent: 45, attack: { ...bob.attack, toHit: 10 } }, spider]);
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const [row] = inFight("bob");
    assert.deepEqual([row!.live.hpCurrent, row!.snapshot.hpMax, row!.snapshot.attackOverrides["Force-Empowered Rend"].toHit], [45, 50, 10]);
    assert.deepEqual([row!.snapshot.label, row!.snapshot.ac], ["Bob the brave", 19], "what the DM set for this fight stays");
  });

  it("keeps a borrowed form's hit points off the sheet until it is itself again", async () => {
    await add("bob");
    const id = inFight("bob")[0]!.id;
    await change(id, { hpCurrent: 90, conditions: [{ key: "polymorphed", originalHpCurrent: 40, originalAcBonus: 0, originalHpMaxBonus: 0 }] });
    assert.equal(onSheet("bob").hpCurrent, 40);
    await change(id, { conditions: [] });
    assert.equal(onSheet("bob").hpCurrent, 40);
    assert.equal(inFight("bob")[0]!.live.hpCurrent, 40);
  });

  it("shares its owner's initiative, unless the DM gave it its own; a familiar rolls", async () => {
    await add("bob"); await add("spider");
    assert.equal((await dmRequest("POST", `/api/encounters/${encounterId}/combatants/${playerCombatantId}/initiative`, { initiative: 14 })).status, 200);
    assert.equal(inFight("bob")[0]!.live.initiative, 14);
    assert.equal(inFight("spider")[0]!.live.initiative, null);

    await change(playerCombatantId, { initiative: 18 });
    assert.equal(inFight("bob")[0]!.live.initiative, 18);
    await change(inFight("bob")[0]!.id, { initiative: 3 });
    await change(playerCombatantId, { initiative: 9 });
    assert.equal(inFight("bob")[0]!.live.initiative, 3);

    // One who joins late takes the place its owner already has.
    db.prepare("DELETE FROM combatants WHERE id = ?").run(inFight("bob")[0]!.id);
    await add("bob");
    assert.equal(inFight("bob")[0]!.live.initiative, 9);
  });

  it("keeps its wounds when the fight is reset, and can be undone on both sides", async () => {
    await add("bob");
    const id = inFight("bob")[0]!.id;
    await change(id, { hpDelta: { kind: "damage", amount: 15 } });
    await dmRequest("POST", `/api/encounters/${encounterId}/reset`);
    assert.equal(inFight("bob")[0]!.live.hpCurrent, 25);
    assert.equal(onSheet("bob").hpCurrent, 25);

    await change(id, { hpDelta: { kind: "damage", amount: 5 } });
    const undo = await dmRequest("GET", `/api/encounters/${encounterId}/undo`);
    assert.equal((await dmRequest("POST", `/api/encounters/${encounterId}/undo`, { version: undo.body.version })).status, 200);
    assert.equal(inFight("bob")[0]!.live.hpCurrent, 25);
    assert.equal(onSheet("bob").hpCurrent, 25);
  });

  it("stays out when all players are added, and leaves with its player", async () => {
    await dmRequest("POST", `/api/encounters/encounter-2/combatants/addPlayers`);
    assert.equal(inFight("bob", "encounter-2").length, 0);
    await add("bob", "encounter-2");
    removePlayerCombatants(db, () => {}, playerRowId);
    assert.equal(inFight("bob", "encounter-2").length, 0);
  });
});
