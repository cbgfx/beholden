import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { broadcasts, db, dmRequest, encounterId, monster2CombatantId, monsterCombatantId, playerCharacterId, playerCombatantId } from "./regression.fixtures.js";

const liveJson = (id: string) => JSON.parse(db.prepare("SELECT live_json FROM combatants WHERE id = ?").pluck().get(id) as string) as Record<string, any>;
const setLive = (id: string, live: Record<string, unknown>) =>
  db.prepare("UPDATE combatants SET live_json = ? WHERE id = ?").run(JSON.stringify(live), id);
const sheetConditions = () => (JSON.parse(db.prepare("SELECT live_json FROM user_characters WHERE id = ?").pluck().get(playerCharacterId) as string).conditions ?? []) as Array<{ key: string }>;

describe("Reset Fight", () => {
  it("puts monsters back to their own full HP with nothing spent, and leaves players as they are", async () => {
    // The goblin (7 HP, +3 from the DM) was hurt to 2, then turned into something with 40.
    setLive(monsterCombatantId, {
      initiative: 12, hpCurrent: 31, overrides: { tempHp: 6, acBonus: 5, hpMaxBonus: 33 },
      conditions: [{ key: "polymorphed", originalHpCurrent: 2, originalAcBonus: 1, originalHpMaxBonus: 3 }, { key: "concentration", concentrationId: "hex-1" }],
      usedReaction: true, usedLegendaryActions: 2, usedLegendaryResistances: 3, usedSpellSlots: { "1": 2 }, engagedWithPlayers: true,
    });
    db.prepare("UPDATE user_characters SET hp_current = 4, live_json = ? WHERE id = ?")
      .run(JSON.stringify({ conditions: [{ key: "poisoned" }, { key: "hexed", casterId: monsterCombatantId, concentrationId: "hex-1" }] }), playerCharacterId);
    db.prepare("UPDATE encounters SET status = 'In Progress', combat_round = 4, combat_active_combatant_id = ?, xp_awarded_at = 5 WHERE id = ?").run(monsterCombatantId, encounterId);

    assert.equal((await dmRequest("POST", `/api/encounters/${encounterId}/reset`)).status, 200);

    const goblin = liveJson(monsterCombatantId);
    assert.equal(goblin.hpCurrent, 10, "its own 7 plus the DM's 3, not the 2 it had when transformed");
    assert.deepEqual([goblin.overrides.tempHp, goblin.overrides.acBonus, goblin.overrides.hpMaxBonus], [0, 1, 3]);
    assert.deepEqual(goblin.conditions ?? [], []);
    assert.equal(goblin.initiative ?? null, null);
    assert.deepEqual([goblin.usedReaction ?? false, goblin.usedLegendaryActions ?? 0, goblin.usedLegendaryResistances ?? 0, goblin.usedSpellSlots ?? {}, goblin.engagedWithPlayers ?? false], [false, 0, 0, {}, false]);

    assert.equal(db.prepare("SELECT hp_current FROM user_characters WHERE id = ?").pluck().get(playerCharacterId), 4, "player HP is the player's");
    assert.deepEqual(sheetConditions().map((condition) => condition.key), ["poisoned"], "only what the monster was sustaining ends");
    assert.equal(liveJson(playerCombatantId).initiative ?? null, null);
    assert.deepEqual({ ...(db.prepare("SELECT status, combat_round AS round, combat_active_combatant_id AS active, xp_awarded_at AS xp FROM encounters WHERE id = ?").get(encounterId) as object) },
      { status: "Open", round: 1, active: null, xp: null });
  });

  it("ending a polymorph during the fight still returns the HP from before it", async () => {
    setLive(monsterCombatantId, { hpCurrent: 31, overrides: { tempHp: 0, acBonus: 0, hpMaxBonus: 33 }, conditions: [{ key: "polymorphed", originalHpCurrent: 2, originalAcBonus: 0, originalHpMaxBonus: 0 }] });
    await dmRequest("PUT", `/api/encounters/${encounterId}/combatants/${monsterCombatantId}`, { conditions: [] });
    assert.equal(liveJson(monsterCombatantId).hpCurrent, 2);
  });

  it("refuses an unknown encounter", async () => {
    assert.equal((await dmRequest("POST", "/api/encounters/nope/reset")).status, 404);
  });
});

describe("damage to a concentrating player", () => {
  it("asks for a save while they stand, and not once they are down", async () => {
    const url = `/api/encounters/${encounterId}/combatants/${playerCombatantId}`;
    const checks = () => broadcasts.filter((event) => event.type === "concentration:check").length;
    db.prepare("UPDATE user_characters SET hp_current = 20, live_json = ? WHERE id = ?").run(JSON.stringify({ conditions: [{ key: "concentration" }] }), playerCharacterId);
    broadcasts.length = 0;
    await dmRequest("PUT", url, { hpDelta: { kind: "damage", amount: 3 } });
    assert.equal(checks(), 1);
    await dmRequest("PUT", url, { hpDelta: { kind: "damage", amount: 50 } });
    assert.equal(checks(), 1);
  });
});

describe("bulk damage", () => {
  it("announces nothing when it is rolled back", async () => {
    broadcasts.length = 0;
    db.exec(`CREATE TRIGGER fail_second BEFORE UPDATE ON combatants WHEN NEW.id = '${monster2CombatantId}' BEGIN SELECT RAISE(ABORT, 'disk full'); END`);
    try {
      const result = await dmRequest("POST", `/api/encounters/${encounterId}/combatants/bulkHp`, { ids: [monsterCombatantId, monster2CombatantId], kind: "damage", amount: 1 });
      assert.equal(result.status, 500);
    } finally { db.exec("DROP TRIGGER fail_second"); }
    assert.equal(liveJson(monsterCombatantId).hpCurrent, 2, "rolled back");
    assert.deepEqual(broadcasts, []);
  });
});

describe("The start of a turn", () => {
  it("gives a legendary creature its actions and reaction back, but not its resistances, and nobody else's", async () => {
    const spent = { initiative: 5, hpCurrent: 7, usedReaction: true, usedLegendaryActions: 2, usedLegendaryResistances: 1 };
    setLive(monsterCombatantId, spent);
    setLive(monster2CombatantId, spent);
    const turn = await dmRequest("PUT", `/api/encounters/${encounterId}/combatState`, { round: 2, activeCombatantId: monsterCombatantId });
    assert.equal(turn.status, 200);
    const used = (id: string) => { const live = liveJson(id); return [live.usedReaction ?? false, live.usedLegendaryActions ?? 0, live.usedLegendaryResistances ?? 0]; };
    assert.deepEqual(used(monsterCombatantId), [false, 0, 1]);
    assert.deepEqual(used(monster2CombatantId), [true, 2, 1]);
  });
});
