import { describe, expect, it } from "vitest";

import { coalesceSharedClassResources, collectClassResources, collectUnlimitedResources, isSpellLinkedResource, mergeResourceState, shouldResetOnRest } from "./CharacterViewResourceHelpers";
import type { ClassRestDetail } from "./CharacterViewTypes";
import type { ResourceCounter } from "./CharacterSheetTypes";

describe("collectClassResources", () => {
  it("handles compact class records without autolevels", () => {
    const classDetail = {
      id: "fighter",
      name: "Fighter",
      hd: 10,
      autolevels: undefined,
    } as unknown as ClassRestDetail;

    expect(collectClassResources(classDetail, 1)).toEqual([]);
  });

  it("derives Barbarian's Rage uses from the compendium's per-level resource table, with no class-name-specific code", () => {
    // Shape matches the real compendium data verbatim: Barbarian's `resources` array only
    // appears at levels where the Rage use count changes (2 at level 1, 3 at level 3), not at
    // every level — collectClassResources must scan up to the character's level and keep the
    // most recent value, the same way it would for any other class's named resource.
    const classDetail = {
      id: "c_barbarian",
      name: "Barbarian",
      hd: 12,
      autolevels: [
        { level: 1, slots: null, counters: [{ name: "Rage", value: 2, reset: "L" }] },
        { level: 2, slots: null, counters: [] },
        { level: 3, slots: null, counters: [{ name: "Rage", value: 3, reset: "L" }] },
      ],
    } as unknown as ClassRestDetail;

    expect(collectClassResources(classDetail, 1)).toEqual([
      { key: "rage", name: "Rage", current: 2, max: 2, reset: "L", restoreAmount: "all" },
    ]);
    expect(collectClassResources(classDetail, 2)).toEqual([
      { key: "rage", name: "Rage", current: 2, max: 2, reset: "L", restoreAmount: "all" },
    ]);
    expect(collectClassResources(classDetail, 3)).toEqual([
      { key: "rage", name: "Rage", current: 3, max: 3, reset: "L", restoreAmount: "all" },
    ]);
  });
});

describe("rest resets", () => {
  it("resets Short-or-Long-Rest resources such as Hexblade's Curse on a Long Rest", () => {
    expect(shouldResetOnRest("SL", "short")).toBe(true);
    expect(shouldResetOnRest("SL", "long")).toBe(true);
  });
});

describe("coalesceSharedClassResources", () => {
  it("uses one Channel Divinity pool with the highest explicitly granted use count", () => {
    expect(coalesceSharedClassResources([
      { key: "class:cleric:channel_divinity", name: "Sacred Pool", sharedPool: "channel_divinity", current: 2, max: 2, reset: "S", restoreAmount: "all" },
      { key: "class:paladin:channel_divinity", name: "Sacred Pool", sharedPool: "channel_divinity", current: 1, max: 1, reset: "S", restoreAmount: "all" },
      { key: "class:paladin:lay_on_hands", name: "Lay on Hands", current: 15, max: 15, reset: "L", restoreAmount: "all" },
    ])).toEqual([
      { key: "class:paladin:lay_on_hands", name: "Lay on Hands", current: 15, max: 15, reset: "L", restoreAmount: "all" },
      { key: "class:shared:channel_divinity", name: "Sacred Pool", sharedPool: "channel_divinity", current: 2, max: 2, reset: "S", restoreAmount: "all" },
    ]);
  });
});

describe("mergeResourceState", () => {
  it("does not duplicate a resource whose saved key predates a class/feat migration to a new key format, and carries its current value forward", () => {
    // Reproduces the real bug: a class feature migrated from a counter-table resource (saved
    // under normalizeResourceKey's hyphenated slug, e.g. "beguiling-magic") to a structured
    // resource_grant effect (derived key is the effect's own snake_case resourceKey, "beguiling_magic").
    // Same resource, same name, two different key formats — only the name still ties them together.
    const saved: ResourceCounter[] = [
      { key: "beguiling-magic", name: "Beguiling Magic", current: 0, max: 1, reset: "L", restoreAmount: "all" },
    ];
    const derived: ResourceCounter[] = [
      { key: "beguiling_magic", name: "Beguiling Magic", current: 1, max: 1, reset: "L", restoreAmount: "all" },
    ];

    const result = mergeResourceState(saved, derived);

    expect(result).toEqual([
      { key: "beguiling_magic", name: "Beguiling Magic", current: 0, max: 1, reset: "L", restoreAmount: "all" },
    ]);
  });

  it("does not duplicate a resource whose saved key AND label predate a compendium label change, carrying its current value forward", () => {
    // Reproduces the real bug: Light Domain Cleric's Warding Flare resource label was shortened
    // in the compendium from "Warding Flare (Light Domain)" to "Warding Flare", which changed
    // both its auto-derived key (normalizeResourceKey(name)) and its name at once -- so neither
    // the key nor the exact-name fallback matches the saved entry, and it showed up as a second,
    // stale "Warding Flare" resource alongside the freshly-derived one.
    const saved: ResourceCounter[] = [
      { key: "warding-flare-light-domain", name: "Warding Flare (Light Domain)", current: 3, max: 4, reset: "L", restoreAmount: "all" },
    ];
    const derived: ResourceCounter[] = [
      { key: "warding-flare", name: "Warding Flare", current: 4, max: 4, reset: "L", restoreAmount: "all" },
    ];

    const result = mergeResourceState(saved, derived);

    expect(result).toEqual([
      { key: "warding-flare", name: "Warding Flare", current: 3, max: 4, reset: "L", restoreAmount: "all" },
    ]);
  });

  it("drops a stale item-charge resource (e.g. a Staff of Defense) instead of showing it alongside the item's own charge tracker", () => {
    // Reproduces a real save: an older version of the app synthesized a class-style Resource for
    // an item's charges ("Staff of Defense Charges"). Item charges are tracked on the inventory
    // item itself (item.charges/chargesMax) and shown via the Item Spells panel's charge dots --
    // they must never also appear in the generic Resources list.
    const saved: ResourceCounter[] = [
      { key: "bardic-inspiration", name: "Bardic Inspiration", current: 4, max: 4, reset: "SL", restoreAmount: "all" },
      { key: "staff-of-defense-charges", name: "Staff of Defense Charges", current: 9, max: 10, reset: "L", restoreAmount: "all" },
    ];
    const derived: ResourceCounter[] = [
      { key: "bardic_inspiration", name: "Bardic Inspiration", current: 4, max: 4, reset: "SL", restoreAmount: "all" },
    ];
    const itemNames = new Set(["staff-of-defense"]);

    const result = mergeResourceState(saved, derived, itemNames);

    expect(result).toEqual([
      { key: "bardic_inspiration", name: "Bardic Inspiration", current: 4, max: 4, reset: "SL", restoreAmount: "all" },
    ]);
  });

  it("keeps a genuinely different saved resource that has no derived counterpart", () => {
    const saved: ResourceCounter[] = [
      { key: "custom-boon", name: "Custom Boon", current: 1, max: 2, reset: "L", restoreAmount: "all" },
    ];
    const derived: ResourceCounter[] = [
      { key: "bardic_inspiration", name: "Bardic Inspiration", current: 4, max: 4, reset: "SL", restoreAmount: "all" },
    ];

    const result = mergeResourceState(saved, derived);

    expect(result).toEqual([
      { key: "bardic_inspiration", name: "Bardic Inspiration", current: 4, max: 4, reset: "SL", restoreAmount: "all" },
      { key: "custom-boon", name: "Custom Boon", current: 1, max: 2, reset: "L", restoreAmount: "all" },
    ]);
  });
});

describe("isSpellLinkedResource", () => {
  it("hides both current feat-use pools and Alarion's legacy Misty Step tracker", () => {
    const grantedSpells = [{
      key: "granted-spell:feat:fey:use:1",
      spellName: "Misty Step",
      sourceName: "Fey-Touched (Intelligence)",
      mode: "limited" as const,
      note: "Free cast once per Long Rest.",
      resourceKey: "feat:fey:use:1",
    }];
    const spellLinkedResourceKeys = new Set(["feat:fey:use:1", "feat:fey:use:2"]);

    expect(isSpellLinkedResource({
      resource: { key: "feat:fey:use:2", name: "Fey-Touched (Intelligence) (2)", current: 1, max: 1, reset: "L" },
      grantedSpells,
      spellLinkedResourceKeys,
    })).toBe(true);
    expect(isSpellLinkedResource({
      resource: { key: "fey-touched-intelligence-misty-step", name: "Misty Step (Fey-Touched (Intelligence))", current: 1, max: 1, reset: "L" },
      grantedSpells,
      spellLinkedResourceKeys,
    })).toBe(true);
  });
});

describe("resource recovery and unlimited uses", () => {
  const barbarian = {
    id: "c_barbarian", name: "Barbarian", hd: 12,
    autolevels: [
      { level: 1, slots: null, counters: [{ name: "Rage", value: 2, reset: "S", restoreAmount: "one" }] },
      { level: 20, slots: null, counters: [{ name: "Rage", value: "unlimited", reset: "L", spendCondition: "rage" }] },
    ],
  } as unknown as ClassRestDetail;

  it("gives one use back on a Short Rest, also for characters saved with the old rule", () => {
    const derived = collectClassResources(barbarian, 1);
    expect(derived).toMatchObject([{ name: "Rage", max: 2, reset: "S", restoreAmount: "one" }]);
    // The old save recorded "all"; the uses left are the player's, the recovery rule is not.
    const saved: ResourceCounter[] = [{ key: "rage", name: "Rage", current: 0, max: 2, reset: "L", restoreAmount: "all" }];
    expect(mergeResourceState(saved, derived)).toMatchObject([{ name: "Rage", current: 0, restoreAmount: "one" }]);
  });

  it("stops counting a resource once it is unlimited and drops its saved counter", () => {
    expect(collectClassResources(barbarian, 20)).toEqual([]);
    expect(collectUnlimitedResources(barbarian, 19)).toEqual([]);
    expect(collectUnlimitedResources(barbarian, 20)).toMatchObject([{ name: "Rage", spendCondition: "rage" }]);
    const saved: ResourceCounter[] = [{ key: "rage", name: "Rage", current: 1, max: 6, reset: "L" }];
    expect(mergeResourceState(saved, [], new Set(), new Set(["rage"]))).toEqual([]);
  });
});

describe("class resource die size derivation", () => {
  const psiWarrior = {
    id: "c_fighter",
    name: "Fighter",
    hd: 10,
    autolevels: [
      {
        level: 3,
        slots: null,
        counters: [{ name: "Psionic Energy Dice", value: 4, reset: "S", restoreAmount: "one", subclass: "Psi Warrior" }],
        features: [{
          name: "Level 3: Psionic Power (Psi Warrior)",
          text: "It is represented by your Psionic Energy Dice.\n\nEnergy Dice:\nFighter level | Die Size | Number\n3 | D6 | 4\n5 | D8 | 6\n9 | D8 | 8\n11 | D10 | 8\n13 | D10 | 10\n17 | D12 | 12",
        }],
      },
      {
        level: 5,
        slots: null,
        counters: [{ name: "Psionic Energy Dice", value: 6, reset: "S", restoreAmount: "one", subclass: "Psi Warrior" }],
      },
      {
        level: 11,
        slots: null,
        counters: [{ name: "Psionic Energy Dice", value: 8, reset: "S", restoreAmount: "one", subclass: "Psi Warrior" }],
      },
      {
        level: 17,
        slots: null,
        counters: [{ name: "Psionic Energy Dice", value: 12, reset: "S", restoreAmount: "one", subclass: "Psi Warrior" }],
      },
    ],
  } as unknown as ClassRestDetail;

  it("derives Psionic Energy Dice die size from the feature table across levels", () => {
    expect(collectClassResources(psiWarrior, 3, "Psi Warrior")).toMatchObject([{ name: "Psionic Energy Dice", max: 4, displayRoll: "d6" }]);
    expect(collectClassResources(psiWarrior, 5, "Psi Warrior")).toMatchObject([{ name: "Psionic Energy Dice", max: 6, displayRoll: "d8" }]);
    expect(collectClassResources(psiWarrior, 11, "Psi Warrior")).toMatchObject([{ name: "Psionic Energy Dice", max: 8, displayRoll: "d10" }]);
    expect(collectClassResources(psiWarrior, 17, "Psi Warrior")).toMatchObject([{ name: "Psionic Energy Dice", max: 12, displayRoll: "d12" }]);
  });

  it("derives Superiority Dice die size from reached feature prose", () => {
    const battleMaster = {
      id: "c_fighter",
      name: "Fighter",
      hd: 10,
      autolevels: [
        {
          level: 3,
          slots: null,
          counters: [{ name: "Superiority Dice", value: 4, reset: "S", subclass: "Battle Master" }],
          features: [{
            name: "Level 3: Combat Superiority (Battle Master)",
            text: "You have four Superiority Dice, which are d8s.",
          }],
        },
        {
          level: 10,
          slots: null,
          counters: [],
          features: [{
            name: "Level 10: Improved Combat Superiority (Battle Master)",
            text: "Your Superiority Die becomes a d10.",
          }],
        },
        {
          level: 18,
          slots: null,
          counters: [],
          features: [{
            name: "Level 18: Relentless (Battle Master)",
            text: "Your Superiority Die becomes a d12.",
          }],
        },
      ],
    } as unknown as ClassRestDetail;

    expect(collectClassResources(battleMaster, 3, "Battle Master")).toMatchObject([{ name: "Superiority Dice", max: 4, displayRoll: "d8" }]);
    expect(collectClassResources(battleMaster, 10, "Battle Master")).toMatchObject([{ name: "Superiority Dice", max: 4, displayRoll: "d10" }]);
    expect(collectClassResources(battleMaster, 18, "Battle Master")).toMatchObject([{ name: "Superiority Dice", max: 4, displayRoll: "d12" }]);
  });
});
