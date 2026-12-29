export function steelDefenderEntry(ruleset: "5e" | "5.5e") {
  const legacy = ruleset === "5e";
  return {
    id: "m_steel_defender", ruleset, name: "Steel Defender",
    source: legacy ? "Tasha's Cauldron of Everything" : "Eberron: Forge of the Artificer",
    classification: { size: "M", type: "construct" },
    armorClass: { value: legacy ? 15 : 12 },
    hitPoints: { average: legacy ? 7 : 10 },
    movement: { walk: 40 },
    abilities: { str: 14, dex: 12, con: 14, int: 4, wis: 10, cha: 6 },
    defenses: { damageImmunities: ["Poison"], conditionImmunities: ["Charmed", "Exhaustion", "Poisoned"] },
    senses: ["Darkvision 60 ft."],
    languages: ["Understands its owner's languages"],
    passivePerception: 10,
    traits: [
      { id: "action_1", name: "Proficiency Bonus", description: "Uses its owner's proficiency bonus." },
      { id: "action_2", name: "Armor Class", description: "Calculated from the Battle Smith feature." },
      { id: "action_3", name: "Hit Points", description: "Scales with Artificer level." },
      legacy
        ? { id: "action_4", name: "Vigilant", description: "The defender cannot be surprised." }
        : { id: "action_4", name: "Steel Bond", description: "The owner's proficiency bonus applies to the defender's ability checks and saving throws." },
    ],
    actions: [
      { id: "action_1", name: "Force-Empowered Rend", description: "Melee attack with a 5-foot reach. Uses the Artificer's spell attack modifier and deals Force damage." },
      { id: "action_2", name: "Repair (3/Day)", description: "Repairs itself or a Construct or object within 5 feet.", recharge: { uses: 3, period: "day" } },
    ],
    reactions: [
      { id: "action_1", name: "Deflect Attack", description: "When a creature the defender can see within 5 feet attacks another creature, the defender can impose disadvantage on the attack." },
    ],
  };
}
