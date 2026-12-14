import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { db, broadcasts, encounterId, monsterCombatantId, monster2CombatantId, playerCombatantId, playerCharacterId, playerToken, request, dmRequest, liveOf } from './regression.fixtures.js';

describe("condition write conflicts", () => {
    it("atomically restores pre-polymorph HP and overrides when a generic condition edit removes the form", async () => {
      await dmRequest("PUT", `/api/encounters/${encounterId}/combatants/${monsterCombatantId}`, {
        hpCurrent: 7,
        overrides: { tempHp: 0, acBonus: 5, hpMaxBonus: 20, inspiration: false },
        conditions: [{ key: "polymorphed", originalHpCurrent: 13, originalAcBonus: 1, originalHpMaxBonus: 2 }],
      });
      const { body } = await dmRequest("PUT", `/api/encounters/${encounterId}/combatants/${monsterCombatantId}`, {
        conditions: [],
      });
      const live = body.live as { hpCurrent: number; overrides: { acBonus: number; hpMaxBonus: number }; conditions: unknown[] };
      assert.equal(live.hpCurrent, 13);
      assert.equal(live.overrides.acBonus, 1);
      assert.equal(live.overrides.hpMaxBonus, 2);
      assert.deepEqual(live.conditions, []);
    });

    it("rejects a stale DM condition list instead of overwriting a newer edit", async () => {
      const { body: beforeBody } = await dmRequest("GET", `/api/encounters/${encounterId}/combatants/${monsterCombatantId}`);
      const before = liveOf(beforeBody).conditions ?? [];
      await dmRequest("PUT", `/api/encounters/${encounterId}/combatants/${monsterCombatantId}`, {
        conditions: [{ key: "poisoned" }], previousConditions: before,
      });
      const stale = await dmRequest("PUT", `/api/encounters/${encounterId}/combatants/${monsterCombatantId}`, {
        conditions: [{ key: "prone" }], previousConditions: before,
      });
      assert.equal(stale.status, 409);
      assert.equal((stale.body as { code?: string }).code, "conditions-conflict");
      const { body } = await dmRequest("GET", `/api/encounters/${encounterId}/combatants/${monsterCombatantId}`);
      assert.deepEqual(liveOf(body).conditions, [{ key: "poisoned" }]);
    });

    it("rejects a stale player condition list instead of overwriting a DM edit", async () => {
      await dmRequest("PUT", `/api/encounters/${encounterId}/combatants/${playerCombatantId}`, {
        conditions: [{ key: "poisoned" }],
      });
      const stale = await request(
        "PATCH", `/api/me/characters/${playerCharacterId}/conditions`,
        { conditions: [{ key: "prone" }], previousConditions: [] }, playerToken,
      );
      assert.equal(stale.status, 409);
      assert.equal((stale.body as { code?: string }).code, "conditions-conflict");
    });

    it("accepts reordered condition keys and ignores caster display labels in conflict checks", async () => {
      const combatantPath = "/api/encounters/" + encounterId + "/combatants/" + playerCombatantId;
      const playerPath = "/api/me/characters/" + playerCharacterId + "/conditions";
      const existing = { key: "hexed", casterId: monsterCombatantId, hexAbility: "str" };
      const projected = { sourceName: "Caster", hexAbility: "str", casterName: "Caster", casterId: monsterCombatantId, key: "hexed" };
      assert.equal((await dmRequest("PUT", combatantPath, { conditions: [existing] })).status, 200);
      assert.equal((await request("PATCH", playerPath, {
        previousConditions: [projected], conditions: [projected, { key: "prone" }],
      }, playerToken)).status, 200);
      assert.equal((await dmRequest("PUT", combatantPath, {
        previousConditions: [projected, { key: "prone" }], conditions: [existing],
      })).status, 200);
    });

    it("uses damage before temporary HP absorption for player concentration saves", async () => {
      const path = "/api/encounters/" + encounterId + "/combatants/" + playerCombatantId;
      for (const [amount, tempHp, dc] of [[12, 12, 10], [26, 10, 13]]) {
        const prepared = await dmRequest("PUT", path, {
          hpCurrent: 30,
          conditions: [{ key: "concentration" }],
          overrides: { tempHp, abilityScores: { con: -2 } },
        });
        assert.equal(prepared.status, 200);
        broadcasts.length = 0;
        assert.equal((await dmRequest("PUT", path, { hpDelta: { kind: "damage", amount } })).status, 200);
        assert.equal(broadcasts.find((event) => event.type === "concentration:check")?.payload.dc, dc);
      }
    });

    it("commits condition and resource changes together and rejects stale retries", async () => {
      const path = "/api/me/characters/" + playerCharacterId;
      const resource = { key: "rage", name: "Rage", current: 2, max: 2, reset: "long" };
      const spent = { ...resource, current: 1 };
      db.prepare("UPDATE user_characters SET character_data_json = json_set(COALESCE(character_data_json, '{}'), '$.resources', json(?)) WHERE id = ?")
        .run(JSON.stringify([resource]), playerCharacterId);
      await dmRequest("PUT", "/api/encounters/" + encounterId + "/combatants/" + playerCombatantId, { conditions: [{ key: "poisoned" }] });
      const resourceChange = { previous: [resource], next: [spent] };
      const stale = await request("PATCH", path + "/conditions", {
        conditions: [{ key: "rage" }], previousConditions: [], resourceChange,
      }, playerToken);
      assert.equal(stale.status, 409);
      const readResources = () => JSON.parse(db.prepare("SELECT character_data_json FROM user_characters WHERE id = ?")
        .pluck().get(playerCharacterId) as string).resources;
      assert.deepEqual(readResources(), [resource]);

      const applied = await request("PATCH", path + "/conditions", {
        conditions: [{ key: "poisoned" }, { key: "rage" }], previousConditions: [{ key: "poisoned" }], resourceChange,
      }, playerToken);
      assert.equal(applied.status, 200);
      assert.deepEqual(applied.body.conditions, [{ key: "poisoned" }, { key: "rage" }]);
      assert.deepEqual(readResources(), [spent]);

      const retry = await request("PATCH", path + "/conditions", {
        conditions: [], previousConditions: applied.body.conditions, resourceChange,
      }, playerToken);
      assert.equal(retry.status, 409);
      assert.equal(retry.body.code, "resources-conflict");
      assert.deepEqual(readResources(), [spent]);
    });
  });


  describe("concentration ownership — sweeping dependent conditions when a caster loses concentration", () => {
    it("stamps player-started concentration with a stable session id", async () => {
      const { status, body } = await request(
        "PATCH", `/api/me/characters/${playerCharacterId}/conditions`,
        { conditions: [{ key: "concentration" }] }, playerToken,
      );
      assert.equal(status, 200);
      const concentrationId = (body as { conditions?: Array<{ key: string; concentrationId?: string }> }).conditions
        ?.find((condition) => condition.key === "concentration")?.concentrationId;
      assert.ok(concentrationId);

      const { body: combatantBody } = await dmRequest("GET", `/api/encounters/${encounterId}/combatants/${playerCombatantId}`);
      assert.equal(liveOf(combatantBody).conditions?.find((condition) => condition.key === "concentration")?.concentrationId, concentrationId);
      await request("PATCH", `/api/me/characters/${playerCharacterId}/conditions`, { conditions: [] }, playerToken);
    });

    it("removes a dependent condition owned by the caster, but not one owned by a different caster, on DM-driven HP loss", async () => {
      const { body: casterBody } = await dmRequest(
        "PUT", `/api/encounters/${encounterId}/combatants/${playerCombatantId}`,
        { hpCurrent: 20, conditions: [{ key: "concentration" }] },
      );
      const concentrationId = liveOf(casterBody).conditions?.find((c) => c.key === "concentration")?.concentrationId ?? null;
      assert.ok(concentrationId, "applyCombatantTransition should auto-stamp a concentrationId");

      await dmRequest(
        "PUT", `/api/encounters/${encounterId}/combatants/${monster2CombatantId}`,
        {
          conditions: [
            { key: "hexed", casterId: playerCombatantId, concentrationId, hexAbility: "wis" },
            { key: "marked", casterId: monsterCombatantId },
            { key: "poisoned" },
          ],
        },
      );

      await dmRequest("PUT", `/api/encounters/${encounterId}/combatants/${playerCombatantId}`, { hpCurrent: 0 });

      const { body } = await dmRequest("GET", `/api/encounters/${encounterId}/combatants/${monster2CombatantId}`);
      const conditions = liveOf(body).conditions ?? [];
      assert.ok(!conditions.some((c) => c.key === "hexed"), "the caster's own dependent should be removed");
      assert.ok(conditions.some((c) => c.key === "marked"), "a different caster's dependent must survive");
      assert.ok(conditions.some((c) => c.key === "poisoned"), "a condition with no casterId at all must never be touched");
    });

    it("also sweeps dependent conditions when concentration ends via the player-originated conditions PATCH", async () => {
      const { body: casterBody } = await dmRequest(
        "PUT", `/api/encounters/${encounterId}/combatants/${playerCombatantId}`,
        { hpCurrent: 20, conditions: [{ key: "concentration" }] },
      );
      const concentrationId = liveOf(casterBody).conditions?.find((c) => c.key === "concentration")?.concentrationId ?? null;

      await dmRequest(
        "PUT", `/api/encounters/${encounterId}/combatants/${monster2CombatantId}`,
        { conditions: [{ key: "hexed", casterId: playerCombatantId, concentrationId, hexAbility: "wis" }] },
      );

      const { status } = await request(
        "PATCH", `/api/me/characters/${playerCharacterId}/conditions`, { conditions: [] }, playerToken,
      );
      assert.equal(status, 200);

      const { body } = await dmRequest("GET", `/api/encounters/${encounterId}/combatants/${monster2CombatantId}`);
      const conditions = liveOf(body).conditions ?? [];
      assert.ok(!conditions.some((c) => c.key === "hexed"), "player-ended concentration should sweep its dependent too");
    });

    it("sweeps Hex when the concentrating character is reduced to 0 through the character sheet", async () => {
      const { body: casterBody } = await dmRequest(
        "PUT", `/api/encounters/${encounterId}/combatants/${playerCombatantId}`,
        { hpCurrent: 20, conditions: [{ key: "concentration" }] },
      );
      const concentrationId = liveOf(casterBody).conditions?.find((c) => c.key === "concentration")?.concentrationId ?? null;
      assert.ok(concentrationId);

      await dmRequest(
        "PUT", `/api/encounters/${encounterId}/combatants/${monster2CombatantId}`,
        { conditions: [{ key: "hexed", casterId: playerCombatantId, concentrationId, hexAbility: "wis" }] },
      );

      const { status } = await request(
        "PUT", `/api/me/characters/${playerCharacterId}`, { hpCurrent: 0 }, playerToken,
      );
      assert.equal(status, 200);

      const { body } = await dmRequest("GET", `/api/encounters/${encounterId}/combatants/${monster2CombatantId}`);
      assert.ok(!(liveOf(body).conditions ?? []).some((condition) => condition.key === "hexed"));
    });

    it("sweeps dependent conditions when the caster's own concentration expires via round progression", async () => {
      const { body: casterBody } = await dmRequest(
        "PUT", `/api/encounters/${encounterId}/combatants/${monsterCombatantId}`,
        { conditions: [{ key: "concentration", expiresAtRound: 3 }] },
      );
      const concentrationId = liveOf(casterBody).conditions?.find((c) => c.key === "concentration")?.concentrationId ?? null;

      await dmRequest(
        "PUT", `/api/encounters/${encounterId}/combatants/${monster2CombatantId}`,
        { conditions: [{ key: "marked", casterId: monsterCombatantId, concentrationId }] },
      );

      await dmRequest("PUT", `/api/encounters/${encounterId}/combatState`, { round: 3 });

      const { body } = await dmRequest("GET", `/api/encounters/${encounterId}/combatants/${monster2CombatantId}`);
      const conditions = liveOf(body).conditions ?? [];
      assert.ok(!conditions.some((c) => c.key === "marked"), "expiring the caster's concentration should sweep its dependent");
    });

    it("sweeps dependent conditions when the concentrating combatant is removed", async () => {
      const { body: casterBody } = await dmRequest(
        "PUT", `/api/encounters/${encounterId}/combatants/${monsterCombatantId}`,
        { conditions: [{ key: "concentration" }] },
      );
      const concentrationId = liveOf(casterBody).conditions?.find((c) => c.key === "concentration")?.concentrationId ?? null;
      await dmRequest(
        "PUT", `/api/encounters/${encounterId}/combatants/${monster2CombatantId}`,
        { conditions: [{ key: "marked", casterId: monsterCombatantId, concentrationId }] },
      );

      assert.equal((await dmRequest("DELETE", `/api/encounters/${encounterId}/combatants/${monsterCombatantId}`)).status, 200);
      const { body } = await dmRequest("GET", `/api/encounters/${encounterId}/combatants/${monster2CombatantId}`);
      assert.ok(!(liveOf(body).conditions ?? []).some((condition) => condition.key === "marked"));
    });

    it("preserves a same-caster dependent tagged to a DIFFERENT concentrationId than the one ending", async () => {
      // A dependent stamped with some other session's id (e.g. never cleaned up when an earlier,
      // untracked session ended) must not be swept just because the caster happens to be
      // concentrating again right now and that session, too, eventually ends.
      const { body: casterBody } = await dmRequest(
        "PUT", `/api/encounters/${encounterId}/combatants/${playerCombatantId}`,
        { hpCurrent: 20, conditions: [{ key: "concentration" }] },
      );
      const currentConcentrationId = liveOf(casterBody).conditions?.find((c) => c.key === "concentration")?.concentrationId ?? null;
      assert.ok(currentConcentrationId, "applyCombatantTransition should auto-stamp a concentrationId");

      await dmRequest(
        "PUT", `/api/encounters/${encounterId}/combatants/${monster2CombatantId}`,
        { conditions: [{ key: "hexed", casterId: playerCombatantId, concentrationId: "stale-untracked-session", hexAbility: "wis" }] },
      );

      // End the CURRENT session — its id doesn't match the stale dependent's, so it must survive.
      await dmRequest("PUT", `/api/encounters/${encounterId}/combatants/${playerCombatantId}`, { hpCurrent: 0 });

      const { body } = await dmRequest("GET", `/api/encounters/${encounterId}/combatants/${monster2CombatantId}`);
      const conditions = liveOf(body).conditions ?? [];
      assert.ok(
        conditions.some((c) => c.key === "hexed" && c.concentrationId === "stale-untracked-session"),
        "a dependent tagged to a different concentrationId must survive an unrelated session ending",
      );
    });
  });
