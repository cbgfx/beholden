import assert from "node:assert/strict";
import test from "node:test";
import { restoreBattleSmithFacts } from "./classCompaction.js";
import { normalizeHp } from "./normalizeHp.js";

test("hit points cut short in a source file are completed from their own dice", () => {
  assert.equal(normalizeHp("13 (18d10 + 36)"), "135 (18d10 + 36)", "99 from the dice plus 36");
  assert.equal(normalizeHp("1 (5d8 - 5)"), "17 (5d8 - 5)", "a minus is taken off");
  assert.equal(normalizeHp("<b>135</b> (18d10 + 36)"), "135 (18d10 + 36)");
  // Numbers that merely differ from the average are the author's own.
  assert.equal(normalizeHp("150 (18d10 + 36)"), "150 (18d10 + 36)");
  assert.equal(normalizeHp("7 (2d6)"), "7 (2d6)");
  assert.equal(normalizeHp(42), 42);
});

test("the Steel Defender gets the numbers of its own edition", () => {
  const facts = (ruleset: string) => {
    const entry = restoreBattleSmithFacts({ id: "c_artificer", ruleset, subclasses: { options: { sc_artificer_battle_smith: { name: "Battle Smith" } } }, levels: [{ level: 3, features: [{ id: "sd", name: "Steel Defender", subclass: "sc_artificer_battle_smith" }] }] });
    // The numbers sit inside one of the features, whichever one makes the Defender.
    const find = (value: unknown): Record<string, unknown> | undefined => !value || typeof value !== "object" ? undefined
      : (value as { monsterId?: string }).monsterId === "m_steel_defender" && "hpBase" in value ? value as Record<string, unknown>
      : Object.values(value).map(find).find(Boolean);
    return find(entry)!;
  };
  const { hpBase, hpPerClassLevel, acBase } = facts("5.5e");
  assert.deepEqual({ hpBase, hpPerClassLevel, acBase }, { hpBase: 5, hpPerClassLevel: 5, acBase: 12 });
  const old = facts("5e");
  assert.deepEqual([old.hpBase, old.hpPerClassLevel, old.acBase, old.acUpgrade], [2, 5, 15, { fromLevel: 15, bonus: 2 }]);
});
