# Beholden AI Content Authoring Guide

This file is the complete handoff contract for an AI helping design content for Beholden. Give the AI this file together with the creative material from the conversation. The Beholden source code is not required.

Last verified against the application schemas, importers, and structured-effect runtime: **2026-09-23**. Every JSON example in this guide has been run through the real validators.

## Instructions for the AI

When asked to create Beholden content:

1. Determine whether the requested output is an **adventure import**, **plot board import**, **character import**, or category-specific **Beholden Compendium batch**.
2. Preserve the user's creative decisions. Fill only genuinely missing implementation details.
3. Follow the exact field names, types, nesting, and limitations in this guide.
4. Every compendium entry requires an explicit stable `id`. Derive it once from the entry name using the prefix rules below, then use that exact ID for every reference.
5. Check encounter balance, creature quantities, HP, AC, treasure quantities, character totals, and internal consistency before answering.
6. For an import file, return exactly one valid JSON document in one `json` code block. Do not put commentary, Markdown, placeholders, ellipses, or JavaScript comments inside the JSON.
7. Use JSON `null`, booleans, and numbers—not the strings `"null"`, `"true"`, or `"10"`.
8. Use UTF-8 JSON. All object keys and string values must use double quotes.
9. Omit optional fields that add no value. Never add speculative fields in the hope that Beholden will understand them.
10. Every encounter combatant must be combat-ready. A linked monster needs an exact resolvable Compendium `baseId`; omit or set `hpMax`, `hpCurrent`, and `ac` to `null` when those values are unknown because Beholden hydrates them from the linked stat block during import. A tracker-only monster with `baseId: ""` must instead supply positive `hpMax` and `ac` plus nonnegative `hpCurrent`. Never ask the user to reproduce published HP or AC merely to link an existing Compendium monster.
11. Beholden never parses rules text for mechanics at runtime. Description prose is player-facing display only. Any benefit the app should apply — ability increases, granted spells, proficiencies, AC or modifier bonuses, resource pools, choices — must be expressed in the entry's typed fields. A benefit that exists only in prose is, by definition, resolved manually at the table.

## Choose the right output

| Request | Output | Can be uploaded directly? |
|---|---|---|
| Adventure, encounter set, adventure notes, or adventure treasure | Adventure import JSON with embedded compendium batches | Yes, through the campaign's Adventures panel → **Import adventure** |
| Campaign Notes, plot board, chapter outline, or story beats | Plot board import JSON | Yes, through the campaign's Campaign Notes panel → board icon → **Import board** |
| Player-owned character | Character import JSON | Yes, through **My Characters → Import** |
| Monsters, items, spells, class talents, classes, species, backgrounds, feats, decks, or bastions | Category-specific Beholden Compendium JSON | Yes, through **Compendium → Import → Import now** |
| Custom treasure used only by one adventure | Put it in the adventure's `treasure` array | Yes, as part of the adventure |

Beholden JSON is the canonical compendium language and authored source of truth. Do not produce or request an intermediate XML representation. Translate source material directly into the canonical schema and validate that JSON before import.

Adventure version 2 may embed those exact native batches in its `compendium` array. Embedded entries are imported first, so an adventure can carry every monster, item, and spell it needs. When a DM who is not an admin imports it, entries the server does not have yet are added and existing ones stay as they are; an admin's import replaces matching IDs. Embed only `monsters`, `items`, and `spells`: a file with any other category, such as `feats` or `classes`, is refused unless an admin imports it.

---

# Grand Beholden Compendium Schema

This section is the exhaustive, field-by-field authoring contract for every Grand
Compendium category — every nested object, union, closed enum, literal value, and
structured-effect variant. It is derived directly from the Zod schemas in
`shared/src/domain/compendium/grandCompendiumSchemas*.ts` and the structured-effect
runtime contract in `web-player/src/domain/character/featureEffects.ts`. It answers:
which fields exist, which are required, what shape they have, and what exact closed
values are accepted?

Catalogs may contain one or several category arrays. Keeping source catalogs separate is encouraged; the schema does not require combining them.

## Canonical envelope

Every compendium batch is one object per category:

```json
{
  "format": "beholden.compendium",
  "schema": "grand",
  "version": 2,
  "category": "monsters",
  "exportedAt": "2026-06-28T00:00:00.000Z",
  "entries": []
}
```

Valid categories are:

```text
monsters, items, spells, classTalents, classes, species, backgrounds, feats, decks, bastions
```

Rules:

- `format` must be exactly `"beholden.compendium"`.
- `schema` must be exactly `"grand"`.
- `version` must be exactly `2`; schema versioning belongs to the envelope, not individual entries.
- `category` must be exactly one of the valid categories above.
- `entries` is an array of canonical entries for that one category. Do not mix entries from different categories in one `entries` array.
- Every entry contains `"ruleset": "5e"` or `"ruleset": "5.5e"`.
- Imports always overwrite an existing row with the same `id`.
- Every entry must contain a non-empty stable `id`. Grand Schema imports never invent or repair missing IDs.
- Entries use one explicit canonical shape. Unknown or legacy-shaped fields are rejected rather than guessed.
- A file authoring multiple categories needs one batch object per category (an array of batch objects, or one file per category).
- **This is the only shape accepted when embedding compendium batches in an adventure's `compendium` array** (see Adventure import below) — every batch element there must be exactly this `category`/`entries` object.

For a **standalone top-level compendium import only** (Compendium → Import, not an adventure's embedded `compendium` array), Beholden also accepts an alternative flat document where each category is a top-level array property instead of a separate `category`/`entries` batch:

```json
{
  "format": "beholden.compendium",
  "schema": "grand",
  "version": 2,
  "exportedAt": "2026-06-28T00:00:00.000Z",
  "monsters": [],
  "items": []
}
```

A file may own multiple categories this way; each populated array imports atomically together. Prefer the `category`/`entries` shape above unless bundling several categories in one flat document is genuinely convenient — it is the shape every worked example in this guide uses, the shape Beholden's own per-category export produces, and the only shape accepted inside an adventure.

Common derived ID prefixes are:

```text
Monster:       m_
Item:          i_
Spell:         s_
Class:         c_
Species:       r_
Background:    bg_
Feat:          f_
Class talent:  ct_   (required by the schema; e.g. ct_invocation_agonizing_blast)
Spell list:    sl_   (declared in a class's spellLists)
Subclass:      sc_   (keys of a class's subclasses.options)
```

Deck card and Bastion IDs are free-form non-empty strings; keep them stable once published.

Use lowercase underscore keys for newly authored IDs, such as `m_orrery_guardian`. Preserve IDs exactly when editing an exported entry because adventures and characters may already reference them.

When the AI cannot inspect the destination Compendium, derive a best-effort ID from the exact entry name as follows. This is the same derivation Beholden uses when its editors create an entry, shown here for monsters:

1. Unicode-normalize the name and remove combining accents.
2. Lowercase it.
3. Remove straight and curly apostrophes.
4. Replace `+` with `_plus_`.
5. Replace every other run of characters that are not ASCII letters or digits with one underscore.
6. Collapse repeated underscores and trim leading/trailing underscores.
7. Prefix the result with `m_`.

Examples:

```text
Animated Armor             -> m_animated_armor
Adult Red Dragon           -> m_adult_red_dragon
Mordenkainen's Sword       -> m_mordenkainens_sword
Helmed Horror +1           -> m_helmed_horror_plus_1
```

This is a deterministic fallback, not proof that the destination contains that ID. Say that the ID is inferred when relevant. Beholden validates adventure monster references during import and rejects an inferred ID that does not exist. Never replace a failed guess with an empty `baseId`; request the catalog ID, embed a new monster, or obtain explicit approval for a fully statted tracker-only combatant.

Monster identity is the pair `(id, ruleset)`, not the ID alone. Campaigns declare a default ruleset: `"5e"` for the 2014 rules or `"5.5e"` for the 2024 rules. When both editions contain an ID such as `m_titivilus`, the importer selects the campaign ruleset unless the combatant explicitly supplies `baseRuleset`. Embedded monster entries always carry their own required `ruleset`, and a combatant that refers to one should use the same value. Never assume that equal IDs across rulesets describe interchangeable stat blocks.

Multi-category imports are atomic: every populated category in one file succeeds together or none are applied.

## Notation

- `field: type` means the field is required.
- `field?: type` means the field is optional and should normally be omitted when empty, false, null, or inapplicable.
- `A | B` means either shape/value is accepted.
- `literal true` means `true` is accepted and `false` is not; omit the field for false.
- Unless a shape explicitly says otherwise, objects are strict and unknown fields fail validation.
- `nonnegative integer` means an integer at least 0; `positive integer` means an integer at least 1.
- Every entry requires `ruleset: "5e" | "5.5e"`.
- `description` is not uniform across categories — check each category's own shape. `Spell.description` and `ClassTalent.description` require a non-empty string array; `Item.description` accepts a string or a string array; `Feat.description`, `Background.description`, and `Trait.description` (species/background traits) are all a single required string. Classes use `Class.descriptions`, a required non-empty string array whose first entry is the compact description. Do not copy the array form into a category that wants a plain string, or vice versa.

## Shared closed values

```text
Ruleset       = "5e" | "5.5e"
Ability       = "str" | "dex" | "con" | "int" | "wis" | "cha"
Size          = "T" | "S" | "M" | "L" | "H" | "G"
Recovery      = "short_rest" | "long_rest"
Resolution    = "automatic" | "manual" | "mixed"
```

Size meanings are Tiny, Small, Medium, Large, Huge, and Gargantuan.

## Item

### Complete shape

```text
Item = {
  id: non-empty string
  ruleset: Ruleset
  name: non-empty string
  source?: non-empty string
  type: non-empty string
  rarity: non-empty string
  magical?: true
  attunement?: true | non-empty string
  equippable?: true
  weight?: number >= 0
  value?: number >= 0
  proficiency?: non-empty string
  ammo?: AmmoFamily
  usage?: "held"
  bundle?: ItemBundle
  container?: true
  ignoreWeight?: true
  effects?: StructuredEffect[]                 // at least 1
  currencyCode?: "PP" | "GP" | "EP" | "SP" | "CP"
  uses?: ItemUses
  spells?: { [spellId matching /^s_/]: ItemSpellAccess }
  spellcasting?: "character" | ItemSpellcastingStats
  spellTemplate?: ItemSpellTemplate | ItemSpellTemplate[] // array has at least 2
  armor?: ItemArmor
  weapon?: ItemWeapon
  modifiers?: ItemModifier[]                   // at least 1
  rolls?: ItemRoll[]                           // at least 1
  description: string | string[]               // array has at least 1
}
```

Validation relationships:

- An item cannot contain both `weapon` and `armor`.
- Top-level `ammo` requires `type: "Ammunition"` exactly.
- Use `currencyCode` for coins. This makes an item count toward that denomination in the character's currency bar, including when the item is awarded as treasure. Never create an item for an adventure's gold reward; see **Adventure treasure → Coins**.
- `weapon.ammo` requires `weapon.properties` to contain `"A"`.
- `ignoreWeight: true` requires `container: true`.
- Empty nested objects and arrays are rejected where marked.

`type` and `rarity` are currently non-empty strings, not schema enums. Recommended canonical values are:

```text
type = "Light Armor" | "Medium Armor" | "Heavy Armor" | "Shield" |
       "Melee Weapon" | "Ranged Weapon" | "Ammunition" | "Potion" | "Scroll" |
       "Wand" | "Rod" | "Staff" | "Ring" | "Wondrous Item" |
       "Adventuring Gear" | "Currency" | "Other"

rarity = "common" | "uncommon" | "rare" | "very rare" | "legendary" | "artifact"
```

These are the values the item editor offers and the catalog sorts by. Validation accepts any non-empty string, but other values are shown as-is and sort after the standard rarities. Give an entry that covers versions of different rarity the rarity of its lowest version; do not use `"varies"`. Use `"rare"` for a magic item whose source gives no rarity, never `"common"` or `"unknown"`. Use `"Ammunition"`, not `"Ammo"`, and `"Wondrous Item"`, not `"Wondrous"`.

### Armor, weapon, modifiers, and rolls

```text
ItemArmor = {
  ac?: nonnegative integer
  stealthDisadvantage?: true
  strength?: nonnegative integer
}

ItemWeapon = {
  damage?: non-empty string
  twoHandedDamage?: non-empty string
  damageType?: non-empty string
  range?: non-empty string
  properties?: non-empty string[]
  mastery?: "Cleave" | "Graze" | "Nick" | "Push" | "Sap" | "Slow" | "Topple" | "Vex"
  ammo?: AmmoFamily
}

AmmoFamily = "arrow" | "bolt" | "energy-cell" | "firearm-bullet" |
             "needle" | "sling-bullet"

ItemModifier = {
  target: "ac" | "melee_attacks" | "melee_damage" | "ranged_attacks" |
          "ranged_damage" | "weapon_attacks" | "weapon_damage" |
          "saving_throws" | "ability_checks" | "spell_attack" |
          "spell_save_dc" | "initiative" | "proficiency_bonus"
  amount: nonzero integer
  weaponNames?: non-empty string[]   // only with a *_attacks or *_damage target
  requiresNoArmor?: true
  requiresNoShield?: true
}

ItemRoll = {
  formula: non-empty string
  description?: non-empty string
}
```

Recommended weapon property codes:

```text
"A" Ammunition                 "BF" Burst Fire
"F" Finesse
"H" Heavy                     "L"  Light
"LD" Loading                  "M"  Martial
"R" Reach                     "RC" Reload
"S" Special                   "T"  Thrown
"V" Versatile                 "2H" Two-Handed
```

`modifiers` are passive numeric bonuses that Beholden sums by `target`. `weaponNames` limits a weapon attack or damage bonus to the named weapons (for example a +1 bonus only with longswords). `requiresNoArmor` and `requiresNoShield` make the bonus apply only while the wearer has no armor or no shield (for example Bracers of Defense). Ability score changes are not modifiers; use an `ability_score` structured effect.

`weapon.properties` and `weapon.damageType` are strings at schema level. Recommended damage codes are `A`, `B`, `C`, `F`, `FC`, `L`, `N`, `P`, `PS`, `PY`, `R`, `S`, and `T`.

### Charges

```text
UseAmount = positive integer | dice string matching /^\d+d\d+(?:\+\d+)?$/

ItemUses = UseAmount | {
  max: UseAmount
  recover: false | UseAmount
}
```

Use the bare `UseAmount` form for a simple maximum with no explicit recovery rule. Use the object form when recovery timing matters: `recover: false` means the item never recharges (e.g. it is consumed to destruction), and any other `UseAmount` is how many charges return — pair it with a `resource_grant` structured effect (`reset`) or spend note in the description to say when. The object form must include `recover`; there is no separate charge-depletion/destruction sub-schema — a one-shot consumable that is used up is simply prose plus `uses: { max: 1, recover: false }`.

### Item spell access

```text
SpellCost = nonnegative integer | "level"

Item.spells = {
  [spellId matching /^s_/]: SpellCost | {
    cost?: SpellCost
    level?: integer 0..9
    uses?: UseAmount
    consume?: true
    maxLevel?: integer 0..9
    maxCost?: nonnegative integer
    upcast?: positive integer
    dc?: nonnegative integer
    attack?: integer
    note?: non-empty string
  }
}

ItemSpellcastingStats = {
  dc?: nonnegative integer
  attack?: integer
}
```

The object spell-access form must contain at least one field. `ItemSpellcastingStats` must contain `dc` or `attack`.

### Item spell templates

```text
BoundSpellTemplate = {
  kind: "bound"
  level?: integer 0..9
  minLevel?: integer 0..9
  maxLevel?: integer 0..9
  list?: non-empty string
  schools?: non-empty string[]
  cost?: SpellCost
  uses?: positive integer
  consume?: true
  prepared?: true
  dc?: nonnegative integer
  attack?: integer
  stats?: { [spell level "0".."9"]: { dc?: nonnegative integer, attack?: integer } }
}

StoredSpellTemplate = {
  kind: "stored"
  capacity: positive integer
  minLevel?: integer 0..9
  maxLevel?: integer 0..9
  initial?: non-empty string
}

ChoiceSpellTemplate = {
  kind: "choice"
  list: non-empty string
  level?: integer 0..9
  minLevel?: integer 0..9
  maxLevel?: integer 0..9
  uses?: positive integer
  recovery?: "short_rest" | "long_rest"
}

RandomSpellTemplate = {
  kind: "random"
  die: "1d4" | "1d6" | "1d8" | "1d10" | "1d12" | "1d20" | "1d100"
  when?: non-empty string
  outcomes: {
    [result or range matching /^\d+(?:-\d+)?$/]:
      spellId matching /^s_/ |
      { id: spellId matching /^s_/, level?: integer 0..9, note?: non-empty string }
  }
}
```

### Bundles and containers

```text
ItemBundle = {
  container: itemId matching /^i_/
  items: { [itemId matching /^i_/]: positive integer }
}
```

`items` must not be empty and must not repeat the `container` ID.

## Monster

### Complete shape

```text
Monster = {
  id: non-empty string
  ruleset: Ruleset
  name: non-empty string
  source?: non-empty string
  classification?: MonsterClassification
  description?: non-empty string
  initiativeBonus?: integer
  passivePerception?: nonnegative integer
  challenge?: { rating?: non-empty string, xp?: number >= 0 }
  armorClass?: { value: positive integer, source?: non-empty string }
  hitPoints?: { average?: positive integer, formula?: non-empty string }
  movement?: MonsterMovement
  abilities?: PartialAbilityScores
  proficiencies?: MonsterProficiencies
  defenses?: MonsterDefenses
  senses?: non-empty string[]
  languages?: non-empty string[]
  treasure?: non-empty string
  traits?: MonsterAction[]
  actions?: MonsterAction[]
  reactions?: MonsterAction[]
  legendaryActions?: MonsterAction[]
  legendaryUses?: positive integer
  lair?: { name: non-empty string, description: non-empty string }[]
  spellcasting?: MonsterAction[]
  spells?: { id: non-empty string, level?: integer 1..9 }[]
}
```

`hitPoints` must contain `average` or `formula`. `legendaryActions` and `legendaryUses` must either both exist or both be omitted. Treasure goes only in `treasure`, as the Monster Manual's hoard category text (for example `"Relics"` or `"Arcana, Armaments"`); a trait named "Treasure" is rejected. Action IDs must be unique within each action group. Every optional array in a monster (`senses`, `languages`, `environment`, `savingThrows`, `skills`, the four `defenses` lists, `traits`, `actions`, `reactions`, `legendaryActions`, `lair`, `spellcasting`, `spells`) must contain at least one element when present; omit it instead of writing `[]`.

### Classification and statistics

```text
MonsterClassification = {
  size?: Size
  type?: non-empty string
  description?: non-empty string
  alignment?: non-empty string
  environment?: non-empty string[]
}

MonsterMovement = {
  walk?: nonnegative integer
  burrow?: nonnegative integer
  climb?: nonnegative integer
  fly?: nonnegative integer
  swim?: nonnegative integer
  hover?: true
}

PartialAbilityScores = {
  str?: integer 1..30
  dex?: integer 1..30
  con?: integer 1..30
  int?: integer 1..30
  wis?: integer 1..30
  cha?: integer 1..30
}

NamedBonus = { name: non-empty string, bonus?: number }

MonsterProficiencies = {
  savingThrows?: NamedBonus[]
  skills?: NamedBonus[]
}

MonsterDefenses = {
  vulnerabilities?: non-empty string[]
  resistances?: non-empty string[]
  damageImmunities?: non-empty string[]
  conditionImmunities?: non-empty string[]
}
```

Every optional object above must contain at least one field.

### Traits, actions, reactions, spellcasting, and legendary actions

All five arrays use the same shape:

```text
MonsterAction = {
  id: non-empty string
  name: non-empty string
  description: string
  recharge?: MonsterRecharge
  spellSlots?: { [slot label]: nonnegative integer }
  attack?: MonsterAttack
  damage?: DamageComponent | DamageComponent[] // array has at least 2
  routine?: RoutineStep[]
  replace?: Replacement
  area?: "cone" | "line" | "sphere" | "cube" | "emanation"
  targets?: integer >= 2
}

MonsterRecharge =
  { roll: integer 1..6 } |
  { uses: positive integer, period: "day" | "turn" } |
  { period: "short_rest" | "long_rest" }

MonsterAttack = {
  toHit: number
  reach?: non-empty string
  range?: non-empty string
  melee?: true
  ranged?: true
}

DamageComponent = {
  roll: non-empty string
  type: non-empty string | non-empty string[] // array has at least 2
}

RoutineStep = {
  use?: non-empty action ID
  choose?: non-empty action ID[] // at least 2
  count?: integer >= 2
  optional?: true
}

Replacement = {
  count?: integer >= 2
  with: non-empty action ID[]
}
```

Each routine step requires exactly one of `use` and `choose`. `area` and `targets` are mutually exclusive. Routine and replacement references must target another ID in the monster's `actions` array and cannot reference themselves.

## Spell

```text
Spell = {
  id: non-empty string
  ruleset: Ruleset
  name: non-empty string
  source?: non-empty string
  level?: integer 0..9
  school?: SpellSchool
  casting?: SpellCasting
  ritual?: true
  access?: spell-list ID[] matching /^sl_[a-z0-9_]+$/
  check?: SpellCheck
  rolls?: SpellRoll[]
  selfCastCondition?: non-empty string
  concentrationCondition?: non-empty string
  conditionOptions?: {
    name: non-empty string
    repeatablePerCaster?: boolean
    selectAbility?: boolean
    unarmoredAc?: { base: positive integer, ability: Ability }
  }
  description: non-empty string[]
}

SpellSchool = "Abjuration" | "Conjuration" | "Divination" | "Enchantment" |
              "Evocation" | "Illusion" | "Necromancy" | "Transmutation"

SpellCheck = "attack" | "str" | "dex" | "con" | "int" | "wis" | "cha"

SpellCasting = {
  time?: non-empty string
  range?: non-empty string
  components?: SpellComponents
  duration?: SpellDuration
}

SpellComponents = {
  verbal?: true
  somatic?: true
  material?: true | non-empty string
}

SpellDuration = {
  description?: non-empty string
  concentration?: true
}

SpellRoll = {
  formula: non-empty string
  effect?: SpellRollEffect | DamageSpellRollEffect[] // damage array has at least 2
  description?: non-empty string
  level?: integer 0..20
}

SpellRollEffect = DamageSpellRollEffect | "healing" | "temp_hp"

DamageSpellRollEffect = "acid" | "bludgeoning" | "cold" | "fire" | "force" |
                        "lightning" | "necrotic" | "piercing" | "poison" |
                        "psychic" | "radiant" | "slashing" | "thunder"
```

Empty `casting`, `components`, and `duration` objects are rejected. A roll's `level` means character-level tier for a cantrip and slot level for a leveled spell.

Use `selfCastCondition` for the condition applied to the caster and `concentrationCondition` for a condition tracked with its concentrating caster. One spell can define both. Use lowercase keys with underscores, such as `mage_armor` or `hexed`. An optional `conditionOptions` object supplies the display name and can allow one instance per caster, prompt for an ability, or set unarmored AC to a base plus an ability modifier.

## Class talent

```text
ClassTalent = {
  id: string matching /^ct_[a-z0-9_]+$/
  ruleset: Ruleset
  name: non-empty string
  source?: non-empty string
  kind: "invocation" | "maneuver" | "metamagic" | "infusion"
  prerequisite?: {
    level?: integer 1..20
    talent?: class-talent ID matching /^ct_[a-z0-9_]+$/
    cantrip?: "damage" | "attack_damage"
    pactBoon?: "blade" | "chain" | "tome" | "talisman" // 2014 only; 5.5e gates on `talent`
  }
  repeatable?: true
  effects?: StructuredEffect[]                     // at least 1
  rolls?: { formula: non-empty string, description?: non-empty string }[] // at least 1
  description: non-empty string[]
}
```

When an infusion can be learned several times for different things (Replicate Magic Item), give every option its own entry, such as `Replicate: Bag of Holding`, with its own `prerequisite.level`. A single entry can only be picked once.

An existing `prerequisite` object must contain at least one field. In 2014 content, Pact Boon is a class `choices` pick rather than a talent, so an invocation that requires one uses `pactBoon`; 5.5e represents Pact Boons as invocations and uses `talent` instead.

## Class

### Complete top-level shape

```text
Class = {
  id: non-empty string
  ruleset: Ruleset
  name: non-empty string
  source?: non-empty string
  descriptions: non-empty string[]
  hitDie?: positive integer
  startingWealth?: number >= 0
  primaryAbility?: AbilityRequirement
  equipment?: Equipment
  multiclass?: MulticlassGrants
  subclasses?: SubclassRegistry
  choices?: ClassChoice[]
  spellLists?: { [ID matching /^sl_[a-z0-9_]+$/]: non-empty display name }
  proficiencies: ClassProficiencies
  spellcasting?: ClassSpellcasting
  levels: ClassLevel[]
}

AbilityRequirement = Ability |
  { any: Ability[] } |  // at least 2
  { all: Ability[] }    // at least 2
```

Class level numbers must be unique.

### Proficiencies, tools, multiclassing, and spellcasting

```text
ClassProficiencies = {
  savingThrows: Ability[]
  skills: { choose: nonnegative integer, from: string[] }
  armor: string[]
  weapons: string[]
  tools?: ToolProficiencies
}

ToolProficiencies = {
  fixed?: non-empty string[]
  choices?: { count: positive integer, from: string[] }[]
  notes?: non-empty string[]
}

MulticlassGrants = {
  requirements: {
    ability: AbilityRequirement
    minimum?: integer 1..30 // 13 is the standard threshold
  }
  skills?: { choose: positive integer, from?: string[] }
  armor?: non-empty string[]
  weapons?: non-empty string[]
  tools?: ToolProficiencies
  spellcasting?:
    { progression: "full" } |
    { progression: "half", rounding?: "down" | "up" } |
    { progression: "third" } |
    { progression: "pact" }
  exceptions?: non-empty string[]
}

ClassSpellcasting = {
  ability?: Ability
  list?: spell-list ID matching /^sl_[a-z0-9_]+$/
  slotRecovery?: "short_rest" | "long_rest"
  preparedSpellChanges?: "short_rest" | "long_rest"
  preparedFormula?: {
    classLevelDivisor?: 1 | 2        // prepared = ability modifier + class level / divisor
    rounding?: "down" | "up"
    minimum?: positive integer
  }
  cantripReplacement?: { fromLevel: integer 1..20, count: positive integer, on?: "long_rest" }
  expandedLists?: { fromLevel: integer 1..20, lists: spell-list ID[] }
}
```

`cantripReplacement` lets the player swap known cantrips when gaining a class level, or with `on: "long_rest"` after every Long Rest (the 2024 Wizard). `expandedLists` names other classes' lists this class may also pick its level 1+ spells from (Magical Secrets).

An existing `tools` object must not be empty. Every `multiclass` object must include typed ability requirements. `rounding` is valid only for half-caster contributions; omitted half-caster rounding means down. `preparedFormula` describes a 2014-style prepared-spell count (ability modifier plus full or half class level); omit it when `spellsPrepared` on each level row gives the count directly.

### Levels, resources, and features

```text
ClassLevel = {
  level: integer 1..20
  abilityScoreImprovement?: true
  cantripsKnown?: nonnegative integer
  spellsPrepared?: nonnegative integer
  spellSlots?: { [spell-level label]: nonnegative integer }
  features?: ClassFeature[]
  resources?: ClassResource[]
}

ClassResource = {
  name: non-empty string
  uses: nonnegative integer | "unlimited"
  sharedPool?: non-empty string
  spendCondition?: non-empty string
  recovery?: "short_rest" | "long_rest"
  restoreAmount?: "one"
  subclass?: subclass ID matching /^sc_[a-z0-9_]+$/
}

ClassFeature = {
  id?: non-empty string
  name: non-empty string
  description: string
  source?: non-empty string
  subclass?: subclass ID matching /^sc_[a-z0-9_]+$/
  talent?: {
    kind: "invocation" | "maneuver" | "metamagic" | "infusion"
    known: { [character level "1".."20"]: positive integer }
    replace?: true
    ability?: Ability[] // at least 2
  }
  choices?: ClassFeatureChoice[]
  requiresSelection?: { choiceId: string matching /^fc_[a-z0-9_]+$/, option: non-empty string }
  noteTemplate?: {
    id: string matching /^nt_[a-z0-9_]+$/
    title: non-empty string
    text: non-empty string
  }
  effects?: StructuredEffect[]
  scalingRolls?: ScalingRoll[]
  preparedSpellProgression?: PreparedSpellProgression[]
  companionScaling?: CompanionScaling | CompanionScaling[] // a list (2+) when the player picks between creatures
  resolution?: Resolution
  resolutionNotes?: non-empty string[]
  hidden?: true
}

CompanionScaling = { // a creature whose numbers follow its owner (Steel Defender, Primal Companion)
  monsterId: monster ID
  ability: Ability                 // the owner's ability used below
  hpBase: nonnegative integer
  hpPerClassLevel: nonnegative integer
  acBase: integer                  // the ability modifier is added
  hpUsesAbility?: boolean
  acUsesAbility?: boolean
  savesUseOwnerProficiency?: boolean
  traits?: { [trait ID]: text with {proficiency}, {ac}, {hp} or {classLevel} }
  attack?: {
    id: action ID, dice: dice formula, flatBonus: integer // the ability modifier is added
    damageType: string, label: string, reach: string
    extraText?: non-empty string   // what else a hit does
    usesProficiency?: boolean
  }
}
```

A `spell_grant` with mode `free_cast` needs a `resourceKey`: that of a `resource_grant` in the same feature, or of one of the class's own `resources` in lower case with underscores (`focus_points` for Focus Points). In the second case say what a casting costs in `riderSummary`.

`hidden: true` marks a card whose mechanics the app applies but which the player need not read; it stays a real feature but is left out of the player's Features list. Also set it when the app applies everything the text says (granted spells, proficiencies, picks made in the creator), because the spell or number already shows where it comes from. Do not add a card that is only text and never used (a subclass or "choose one" header, "Spellcasting", "Epic Boon"): leave it out and set the level's own fields, such as `abilityScoreImprovement`. Metamagic options and maneuvers go in `classTalents` only; the sheet makes a card for each one picked. Leave `hidden` off when any rule remains for the player to use, and on features with `attacks`, whose attack rows come from the visible list. `features`, `resources`, `choices`, `effects`, `scalingRolls`, and `preparedSpellProgression` must contain at least one element when present. An empty `spellSlots` object is rejected; omit it.

Feature IDs are unique across the class. Note-template IDs are unique across the class. Every feature/resource `subclass` must exist in `subclasses.options`.

### Feature choices

```text
SelectionFeatureChoice = {
  id: string matching /^fc_[a-z0-9_]+$/
  kind: "selection"
  label: non-empty string
  count?: positive integer // defaults to 1
  options: non-empty string[] // at least 2
}

FeatFeatureChoice = {
  kind: "feat"
  category: "F"
  count?: positive integer
  replace?: true
}

WeaponMasteryFeatureChoice = {
  kind: "weapon_mastery"
  known: { [character level "1".."20"]: positive integer }
  melee?: true
}

ExpertiseFeatureChoice = {
  kind: "expertise"
  known: { [character level "1".."20"]: positive integer }
  from?: non-empty string[]
  replace?: true               // unlocks re-picking a previously chosen Expertise skill/tool
}

ReplacementFeatureChoice = {
  id: string matching /^fc_[a-z0-9_]+$/
  kind: "replacement"
  target: "maneuver" | "metamagic" | "fighting_style" | "pact_boon"
  count?: positive integer     // defaults to 1
}

ProficiencyFeatureChoice = {
  kind: "proficiency"
  category: "skill" | "tool" | "language" | "saving_throw"
  count: positive integer
  from?: "class_skills" | "artisan_tools" | non-empty string[]
  ifProficient?: non-empty string
}

SpellFeatureChoice = {
  id: string matching /^fc_[a-z0-9_]+$/
  kind: "spell"
  lists: spell-list ID[] matching /^sl_[a-z0-9_]+$/
  count?: positive integer
  level?: integer 0..9
  maxLevel?: integer 0..9
  school?: non-empty string
  mode: "known" | "prepared" | "spellbook"
  replace?: true
  perNewSlotLevel?: true
  includedInKnown?: true
  freeCast?: true
  ifKnown?: non-empty string
}
```

`level` and `maxLevel` are mutually exclusive. With neither, the player may pick cantrips and any spell of a level the class has slots for. With `perNewSlotLevel`, `count` is what the feature gives when it is gained; every new spell-slot level after that adds one more spell. Set `includedInKnown` when the picks are already part of the class's Spells Known number (the 2014 Bard's Magical Secrets), so the class offers that many fewer; leave it out when they come on top.

### Subclasses and class-level option groups

```text
SubclassRegistry = {
  level: integer 1..20
  options: {
    [subclass ID matching /^sc_[a-z0-9_]+$/]:
      non-empty subclass name |
      {
        name: non-empty string
        spellcasting?: {
          ability: Ability
          list: spell-list ID matching /^sl_[a-z0-9_]+$/
          contribution?: "third"   // counts as a third-caster for multiclass slots
          cantripReplacement?: { fromLevel: integer 1..20, count: positive integer }
          progression?: SubclassSpellcastingRow[]
        }
      }
  }
}

SubclassSpellcastingRow = {
  level: integer 1..20
  cantrips?: nonnegative integer
  prepared?: nonnegative integer
  slots?: nonnegative integer[] // 1..9 entries; trailing zeroes omitted
}

ClassChoice = {
  id: string matching /^cc_[a-z0-9_]+$/
  name: non-empty string
  options: {                        // at least 2
    id: string matching /^cco_[a-z0-9_]+$/
    name: non-empty string
    features: non-empty feature ID[]
  }[]
}
```

Subclass progression rows must be non-empty and have unique levels. Class choice IDs and their option IDs must be unique; referenced feature IDs must exist.

## Species

```text
Species = {
  id: non-empty string
  ruleset: Ruleset
  name: non-empty string
  source?: non-empty string
  size?: Size
  speed: nonnegative integer
  creatureType?: non-empty string
  spellcastingAbility?: Ability
  abilityScoreIncrease?: { str?: integer, dex?: integer, con?: integer,
                           int?: integer, wis?: integer, cha?: integer }
  choices?: SpeciesChoices
  traits: Trait[]
}

SpeciesChoices = {
  hasChosenSize?: true
  skillChoice?: { count: nonnegative integer, from: string[] | null }
  toolChoice?: { count: nonnegative integer, from: string[] | null }
  languageChoice?: { count: nonnegative integer, from: string[] | null }
  hasFeatChoice?: true
  spellcastingAbilityChoice?: { options: Ability[] } // at least 2
  abilityScoreChoice?: {
    count: positive integer
    amount: positive integer
    from: Ability[] | null     // null = any of the six abilities
    flexible?: true
  }
}
```

An existing `choices` or `abilityScoreIncrease` object must not be empty. `creatureType` should be omitted for the Humanoid default.

Ability score increases are 2014-race rules; omit both fields for a 2024 species, whose ability increases come from the background. `abilityScoreIncrease` holds fixed amounts (Dwarf: `{ "con": 2 }`). `abilityScoreChoice` is the player-chosen part on top of it (Half-Elf: `count: 2, amount: 1`). `flexible: true` is the "+2 to one and +1 to another, or +1 to three" pattern (Aasimar, Goliath, Orc), where `count` is the three-score target. `spellcastingAbilityChoice` is only for traits whose spellcasting ability the player picks; use `spellcastingAbility` for a single fixed ability.

### Shared trait shape

Species and backgrounds share this trait contract:

```text
Trait = {
  id: non-empty string
  name: non-empty string
  description: string
  scalingRolls?: ScalingRoll[]
  preparedSpellProgression?: PreparedSpellProgression[]
  effects?: StructuredEffect[]
  resolution?: Resolution
  resolutionNotes?: non-empty string[]
  hidden?: true             // keep mechanics but leave the trait out of player-facing lists
}

ScalingRoll = {
  description?: non-empty string
  level?: integer 1..20
  formula: non-empty string
}

PreparedSpellProgression = {
  label: string | null
  levelLabel: string
  spellLabel: string
  rows: { level: integer 1..20, spells: string[] }[]
  choiceGroupKey?: string | null
  choicePrompt?: string | null
  choiceOptionLabel?: string | null
  choiceOptions?: string[] | null
}
```

`scalingRolls`, `preparedSpellProgression`, and `effects` on a trait must contain at least one element when present.

## Background

```text
Background = {
  id: non-empty string
  ruleset: Ruleset
  name: non-empty string
  source?: non-empty string
  description: string
  proficiencies: {
    skills?: CompactChoice
    tools?: CompactChoice
    languages?: CompactChoice
    feat?: feat ID matching /^f_[a-z0-9_:'()]+$/
    featChoice?: positive integer | {
      count: positive integer
      from: feat ID[] matching /^f_[a-z0-9_:'()]+$/ // at least 2
    }
    abilityScores?: non-empty string[]
    abilityScoreChoose?: positive integer
  }
  equipment?: Equipment
  traits?: Trait[]
}

CompactChoice = non-empty string[] | {
  fixed?: non-empty string[]
  choose: positive integer
  from?: non-empty string[]
}
```

### Equipment

The same equipment shape is used by backgrounds and classes.

```text
Equipment = {
  description?: non-empty string
  options?: EquipmentOption[]
}

EquipmentOption = {
  id: non-empty string
  entries: EquipmentEntry[]
}

EquipmentEntry =
  { kind: "item", itemId: ID matching /^[a-z0-9_]+$/, quantity: positive integer,
    sourceLabel?: non-empty string } |
  { kind: "choiceRef", choiceKey: "background.tools" | "class.tools",
    quantity: positive integer, sourceLabel: non-empty string } |
  { kind: "itemChoice", choiceKey: non-empty string,
    itemIds: ID[] matching /^[a-z0-9_]+$/, quantity: positive integer,
    sourceLabel: non-empty string } |
  { kind: "packageChoice", choiceKey: non-empty string,
    packages: { id: non-empty string, entries: (item | itemChoice)[] }[] } |
  { kind: "currency", denomination: "PP" | "GP" | "EP" | "SP" | "CP",
    amount: nonnegative integer }
```

`Equipment` requires `description` or at least one option. `itemChoice.itemIds` requires at least two IDs. Use `packageChoice`, with at least two packages, when the player picks between bundles, such as "(a) a light crossbow and 20 bolts or (b) any simple weapon". When every alternative is a single item, one `itemChoice` is enough. Give every choice its own `choiceKey`.

## Feat

### Complete shape and prerequisites

```text
Feat = {
  id: non-empty string
  ruleset: Ruleset
  name: non-empty string
  source?: non-empty string
  category?: "O" | "E" | "F"
  prerequisite?: FeatPrerequisite
  repeatable?: true
  description: string
  resolution?: Resolution
  resolutionNotes?: non-empty string[]
  mechanics?: FeatMechanics
}
```

Category codes are Origin (`O`), Epic Boon (`E`), and Fighting Style (`F`). General is the default and is omitted.

```text
FeatPrerequisite = non-empty string | integer 1..20 | {
  level?: integer 1..20
  ability?: AbilityPrerequisite | AbilityPrerequisite[] // array at least 2
  class?: "paladin"
  feature?: "spellcasting" | "fighting_style"
  training?: Training
  feat?: feat ID matching /^f_/
  anyOfFeats?: feat ID[] matching /^f_/
  noneOfFeats?: feat ID[] matching /^f_/
  campaign?: "eberron"
  any?: PrerequisiteAlternative[] // at least 2
}

// A string is rules prose (e.g. "Dexterity 13 or higher"). It is shown to the player but never
// enforced; use the integer or object form whenever the prerequisite can be expressed that way.
// Feat metadata (source, category, prerequisite, repeatable, resolution, resolutionNotes) lives
// only at the top level of the feat, never inside `mechanics`.

AbilityPrerequisite = {
  any: Ability[]
  min?: integer 1..30 // 13 is the omitted default
}

Training = "martial_weapon" | "heavy_weapon" | "light_armor" |
           "medium_armor" | "heavy_armor" | "shield"

PrerequisiteAlternative =
  { feat: feat ID matching /^f_/ } |
  { feature: "spellcasting" | "fighting_style" } |
  { training: Training }
```

### Feat mechanics

```text
FeatMechanics = {
  grants?: FeatGrants
  choices?: FeatChoice[]
  uses?: FeatUse[]
  spellsAlwaysPrepared?: true
  preparedSpellProgression?: PreparedSpellProgression[]
  rolls?: { description?: non-empty string, formula: non-empty string }[]
  spellcastingAbility?: Ability
  spellcastingAbilityFromChoiceId?: non-empty string
}

FeatGrants = {
  skills?: string[]
  tools?: string[]
  languages?: string[]
  armor?: string[]
  weapons?: string[]
  savingThrows?: string[]
  spells?: string[]
  cantrips?: string[]
  abilityIncreases?: { [ability name]: number }
  bonuses?: { target: string, value: number }[]
  effects?: StructuredEffect[]
}

FeatUse = {
  count: nonnegative integer
  countFrom?: "proficiency_bonus" | "ability_modifier"
  ability?: non-empty string
  minimum?: number
  recharge?: "short_rest" | "short_or_long_rest" // long rest is omitted default
  note: string
  grantsSpell?: non-empty spell ID/name
  grantsChoiceId?: non-empty choice ID
}
```

`grantsSpell` and `grantsChoiceId` are mutually exclusive.

Set `spellsAlwaysPrepared: true` when the feat says "You always have that spell prepared" (Magic Initiate, Fey-Touched, Ritual Caster). It covers every spell of level 1 or higher the feat grants, fixed or chosen. Leave it out when the text only says "You learn the spell".

### Feat choices

```text
FeatChoice = {
  id: string
  type: "proficiency" | "expertise" | "ability_score" | "spell" |
        "spell_list" | "weapon_mastery" | "damage_type" |
        "spellcasting_ability"
  count: nonnegative integer
  countFrom?: "proficiency_bonus"
  options?: non-empty string[]
  anyOf?: string[]
  amount?: number
  split?: true
  maximum?: integer 1..30
  level?: integer
  maxLevel?: integer 1..9
  ritual?: true
  schools?: non-empty string[]   // spell choice only: eligible spells must be in one of these schools
  linkedTo?: non-empty string
  dependsOnChoiceId?: non-empty string
  dependencyKind?: "spell_list" | "ability_score" | "replacement"
  replacementFor?: non-empty string
  distinct?: true
  note?: non-empty string
}
```

For spell choices, `level` means exactly that level and `maxLevel` means at or below that level; do not use both. An existing `mechanics` object must not be empty, and `rolls` must contain at least one element when present.

## Deck card

```text
DeckCard = {
  ruleset: Ruleset
  id: non-empty string
  deckName: non-empty string
  deckKey: non-empty string
  cardName: non-empty string
  cardKey: non-empty string
  text: string
  sort: integer
}
```

## Bastion

```text
BastionSpace = {
  ruleset: Ruleset
  kind: "space"
  id: non-empty string
  name: non-empty string
  squares: integer >= 1
  sort: integer
  nameKey?: non-empty string
  label?: string | null
  minimumLevel?: integer 1..20
  basicAdd?: { costGp: nonnegative integer, days?: nonnegative integer | null }
  basicUpgrade?: { to: non-empty string, costGp: nonnegative integer,
                   days?: nonnegative integer | null }
}

BastionOrder = {
  ruleset: Ruleset
  kind: "order"
  id: non-empty string
  name: non-empty string
  sort: integer
  nameKey?: non-empty string
  label?: string | null
  minimumLevel?: integer 1..20
}

BastionFacility = {
  ruleset: Ruleset
  kind: "facility"
  id: non-empty string
  name: non-empty string
  facilityType: non-empty string
  orders: string[]
  description: string
  nameKey?: non-empty string
  label?: string | null
  sort?: integer
  minimumLevel?: integer 0..20
  prerequisite?: string | null
  hirelings?: nonnegative integer | null
  allowMultiple?: boolean
  space?: string | null
  spaces?: non-empty string[]
  upgrade?: { to: non-empty string, costGp: nonnegative integer,
              hirelingsDelta?: integer, summary?: string }
}

BastionRules = {
  ruleset: Ruleset
  kind: "rules"
  id: non-empty string
  name: non-empty string
  nameKey?: non-empty string
  specialFacilitySlots: { level: integer 1..20, count: nonnegative integer }[] // at least 1
}

BastionEntry = BastionRules | BastionSpace | BastionOrder | BastionFacility
```

Bastion content is structure only; Beholden does not track gold, days, turns, events, or rolls, which are handled at the table. `basicAdd` is the cost (and the book's build time, shown only) to add a basic facility of that space size; `basicUpgrade` is the cost to enlarge it to the next size. A special facility's `space` is its size; a basic facility's `spaces` lists the sizes it may be built in. `upgrade` is a special facility's enlargement cost and what it adds. `BastionRules.specialFacilitySlots` gives how many special facilities a character may have from each level.

## Structured effects

Structured effects are accepted in `Item.effects`, `ClassTalent.effects`, `ClassFeature.effects`, `Trait.effects`, and `Feat.mechanics.grants.effects`.

Important validation detail: the current server schema strictly checks the effect `type` but deliberately passes through the type-specific fields. The shapes below are the complete runtime contract. Author against these shapes; merely passing server validation does not make an invented effect field useful.

Three legacy source facts are also accepted:

```text
{ kind: "source_modifier", category: string | null, value: string }
{ kind: "source_special", value: string }
{ kind: "source_proficiency", value: string }
```

### Common effect fields

Every runtime structured effect may contain:

```text
EffectBase = {
  id: string
  source: {
    id: string
    kind: "class" | "subclass" | "species" | "background" | "feat" |
          "invocation" | "item" | "other"
    name: string
    level?: number | null
    parentName?: string | null
    text?: string | null
    rawFeatureId?: string | null
  }
  summary?: string
  gate?: EffectGate
  resolution?: "automatic" | "manual"
  requiredLevel?: number
}

EffectGate = {
  duration?: "instant" | "passive" | "while_equipped" | "while_unarmored" |
             "while_not_heavy_armor" | "while_raging" | "while_wild_shaped" |
             "while_concentrating" | "until_end_of_turn" |
             "until_start_of_next_turn" | "until_end_of_next_turn" |
             "for_1_minute" | "special"
  armorState?: "any" | "no_armor" | "not_heavy" | "not_unarmored"
  equipmentState?: "dual_wielding"
  shieldAllowed?: boolean
  weaponTag?: "melee" | "ranged" | "finesse" | "light" | "simple" | "martial"
  attackAbility?: Ability
  weaponFilters?: WeaponFilter[]
  notes?: string
}

WeaponFilter = "simple_weapon" | "martial_weapon" | "melee_weapon" |
  "ranged_weapon" | "finesse_weapon" | "light_weapon" | "heavy_weapon" |
  "crossbow_weapon" | "longbow_or_shortbow" | "light_crossbow" |
  "no_two_handed" | "thrown_weapon" | "magic_weapon" | "pact_weapon" |
  "no_offhand"

ResetKind = "short_rest" | "long_rest" | "short_or_long_rest" | "initiative" |
            "turn_start" | "rage_start" | "never" | "special"
```

Canonical source data may omit generated `id` and `source` when the ingestion path supplies them, but fully materialized runtime effects contain both. `source.rawFeatureId` is the stable ID of the compendium feature that produced the effect (for example `cf_ranger_1_deft_explorer`); include it when known so choice identity remains stable across the creator, editor, and level-up flows.

Note the two different `resolution` fields are not interchangeable: an individual effect's own `resolution` (inside `EffectBase`, above) accepts only `"automatic"` or `"manual"` — never `"mixed"`. The three-value `Resolution` type (`"automatic" | "manual" | "mixed"`) applies only to the *entry-level* `resolution` field on a `Feat`, `Trait`, or `ClassFeature` (its own field, sitting beside `effects`, summarizing the whole entry).

### Scaling values, dice, and choices

```text
ScalingValue =
  { kind: "fixed", value: number } |
  { kind: "ability_mod", ability: Ability, multiplier?: number, add?: number, min?: number, max?: number } |
  { kind: "proficiency_bonus", multiplier?: number, min?: number, max?: number } |
  { kind: "class_level", className?: string | null, multiplier?: number, min?: number, max?: number } |
  { kind: "character_level", multiplier?: number, min?: number, max?: number } |
  { kind: "half_class_level", className?: string | null, round: "up" | "down", min?: number, max?: number } |
  { kind: "half_character_level", round: "up" | "down", min?: number, max?: number } |
  { kind: "named_progression", key: string }

ScalingDice =
  { kind: "fixed", dice: string } |
  { kind: "per_scalar", scalar: ScalingValue, die: string } |
  { kind: "named_progression", key: string }

ChoiceSpec = {
  count: ScalingValue
  options?: string[]
  optionCategory?: "skill" | "tool" | "language" | "weapon" |
                   "weapon_mastery" | "spell" | "feat" |
                   "subclass_option" | "damage_type" | "selection"
  choiceLabel?: string
  filters?: ("has_proficiency" | WeaponFilter)[]
  canReplaceOnReset?: ResetKind
  ifProficient?: string
}
```

### Effect variants

```text
AbilityScoreEffect = EffectBase & {
  type: "ability_score"
  mode: "fixed" | "choice" | "set_minimum"
  ability?: Ability
  chooseFrom?: Ability[]
  choiceCount: number
  amount: number
  maximum?: number
}

ResourceGrantEffect = EffectBase & {
  type: "resource_grant"
  resourceKey: string
  label: string
  max: ScalingValue
  reset?: ResetKind
  restoreAmount?: "all" | "one" | ScalingValue
  linkedSpellName?: string
  actionType?: "reaction"
}

SpellGrantEffect = EffectBase & {
  type: "spell_grant"
  spellName: string
  spellId?: string
  spellList?: string | null
  mode: "known" | "always_prepared" | "at_will" | "free_cast" | "expanded_list"
  uses?: ScalingValue
  reset?: ResetKind
  castsWithoutSlot?: boolean
  noMaterialComponents?: boolean
  noConcentration?: boolean
  resourceKey?: string
  riderSummary?: string
}

SpellChoiceEffect = EffectBase & {
  type: "spell_choice"
  mode: "learn" | "prepare" | "spellbook" | "select"
  choiceId?: string
  count: ScalingValue
  level: number | null
  spellLists: string[]
  schools?: string[]
  note?: string
  freeCast?: boolean
  ifKnown?: string
  canReplace?: boolean
  filters?: { damage?: true, attack?: true, ritual?: true, known?: true }
}

ProficiencyGrantEffect = EffectBase & {
  type: "proficiency_grant"
  category: "skill" | "tool" | "language" | "armor" | "weapon" |
            "saving_throw" | "initiative" | "selection"
  grants?: string[]
  weaponFilter?: {
    melee?: true
    martial?: true
    excludeProperties?: ("heavy" | "two_handed")[]
  }
  choice?: ChoiceSpec
  expertise?: boolean
  choiceId?: string | null
}

WeaponMasteryEffect = EffectBase & {
  type: "weapon_mastery"
  grants?: string[]
  choice?: ChoiceSpec
}

ArmorClassEffect = EffectBase & {
  type: "armor_class"
  mode: "base_formula" | "minimum_floor" | "bonus"
  base?: number
  abilities?: Ability[]
  bonus?: ScalingValue
}

SpeedEffect = EffectBase & {
  type: "speed"
  mode: "bonus" | "set" | "grant_mode"
  amount?: ScalingValue
  movementMode?: "walk" | "fly" | "swim" | "climb" | "burrow"
}

DefenseEffect = EffectBase & {
  type: "defense"
  mode: "damage_resistance" | "damage_immunity" | "condition_immunity" |
        "condition_advantage" | "save_advantage" | "save_disadvantage" |
        "attack_advantage" | "attack_disadvantage" | "escape_check_advantage"
  targets: string[]
  causeFilter?: string[]
}

ModifierEffect = EffectBase & {
  type: "modifier"
  target: "ability_check" | "initiative" | "skill_check" | "saving_throw" |
          "attack_roll" | "damage_roll" | "spell_attack" | "spell_save_dc" |
          "passive_score" | "any_d20_test" | "carrying_capacity" |
          "cantrip_damage" | "attunement_limit"  // attunement_limit: with mode "set_minimum"
  mode: "bonus" | "set_minimum" | "advantage" | "disadvantage" | "reroll"
  amount?: ScalingValue
  appliesTo?: string[]
}

HitPointEffect = EffectBase & {
  type: "hit_points"
  mode: "max_bonus" | "temp_hp" | "drop_to_floor" | "heal_pool"
  amount: ScalingValue | ScalingDice
  reset?: ResetKind
}

AttackEffect = EffectBase & {
  type: "attack"
  mode: "extra_attack" | "bonus_damage" | "damage_die_override" |
        "add_ability_to_damage" | "weapon_ability_override" |
        "replace_attack_with_cantrip" | "triggered_attack"
  amount?: ScalingValue | ScalingDice
  alternateAmount?: ScalingDice
  alternateWhen?: "no_weapon_or_shield"
  ability?: Ability
  damageType?: "same_as_attack" | string
  frequency?: "once_per_turn" | "first_hit_each_turn" | "once_per_rage" | "special"
}

CheckOverrideEffect = EffectBase & {
  type: "check_override"
  skills: string[]
  useAbility: Ability
}

ActionEffect = EffectBase & {
  type: "action"
  activation: "action" | "bonus_action" | "reaction" | "no_action"
  reset?: ResetKind
  uses?: ScalingValue
  actionKey?: string
  description: string
}

SensesEffect = EffectBase & {
  type: "senses"
  mode: "grant" | "bonus"
  senses: {
    kind: "darkvision" | "blindsight" | "tremorsense" | "truesight" | "devils_sight"
    range: number
  }[]
}

BreathingEffect = EffectBase & {
  type: "breathing"
  medium: "water"
}

ChoiceBundleEffect = EffectBase & {
  type: "choice_bundle"
  choice: ChoiceSpec
  options: {
    optionId: string
    label: string
    effects: StructuredEffect[]
  }[]
}

// The player picks one option when the character is made and keeps it (Giant Ancestry). Do not use it
// for an option picked at every use (the 2024 Celestial Revelation): describe those in the text.

NarrativeEffect = EffectBase & {
  type: "narrative"
  category: "reference" | "manual_resolution"
  description: string
}

FeatChoiceEffect = EffectBase & {
  type: "feat_choice"
  mode: "learn"
  choiceId?: string
  count: ScalingValue
  category?: "origin" | "general" | "fighting_style" | "epic_boon"
}

RestRuleEffect = EffectBase & {
  type: "rest_rule"
  mode: "long_rest_duration" | "no_sleep_required"
  hours?: number
}
```

Authoring notes for the newer typed fields:

- `ClassResource.uses: "unlimited"` means the resource no longer runs out from that level on; the sheet stops counting it. `restoreAmount: "one"` means a Short Rest gives back one use instead of all of them (a Long Rest still restores everything).
- `ClassFeature.requiresSelection` ties a feature to one option of another feature's `selection` choice: it only applies when that option is picked. Use it when each option is a feature of its own, such as the Totem Warrior's animals.
- An effect with `gate.duration: "special"` has to be activated by the player. The sheet shows the feature's text but never adds the effect's numbers, so do not use it for something that is always on.
- Use `ChoiceSpec.optionCategory: "selection"` for a choice among named class selections that are not one of the narrower categories, and provide `choiceLabel` when the UI needs a human-readable noun for that selection.
- `SpellChoiceEffect.canReplace: true` means the choice replaces an existing class selection rather than increasing the number known.
- `ProficiencyGrantEffect.category: "selection"` represents a typed non-proficiency selection carried through this shared effect shape. Give a choice-bearing proficiency grant a stable `choiceId` when known; use `null` only when the producer explicitly materializes an unknown identity.
- `ResourceGrantEffect.actionType: "reaction"` means spending the resource is itself the Reaction. Omit it for Bonus Actions, no-action riders, or shared pools whose benefits use different action types.
- `ModifierEffect.target: "cantrip_damage"` applies to every cantrip of the granting class. It is distinct from `"damage_roll"`, which is the weapon-attack damage target.
- `"pact_weapon"` narrows a weapon-gated effect to the character's current pact weapon.

The runtime also has an internal `selection_replacement` effect used after content has been interpreted. It is **not** in the server's accepted structured-effect type enum and must not be authored in import JSON.

`StructuredEffect` is the union of all variants above.

## Schema authoring checklist

Before importing a Grand document:

1. Every entry has a stable `id`, `ruleset`, and every category-specific required field.
2. Every enum or literal uses one of the exact values shown here, including capitalization.
3. Optional empty objects/arrays and false literal flags are omitted.
4. Cross-entry references use real canonical IDs (`s_`, `i_`, `f_`, `ct_`, `sl_`, and so on).
5. Mechanics exist in typed fields; prose alone is never expected to drive automation.
6. Mutually exclusive fields and relationship rules are satisfied.
7. The complete document is tested against the same Zod category schemas used by the importer.

---

# Adventure import

## Canonical shape

```json
{
  "format": "beholden.adventure",
  "version": 2,
  "compendium": [],
  "adventure": {
    "name": "Adventure Name",
    "status": "active",
    "notes": [],
    "encounters": [],
    "treasure": []
  }
}
```

`version` is required and must be exactly `1` or `2`; the import is rejected if it is missing. Use `2` for new files. `adventure.name` is required. Arrays may be empty, but they must contain objects of the shapes below when present.

`compendium` is an array of at most 20 complete native Beholden Compendium batch objects. Importing the adventure imports these batches first, then creates the adventure. For a DM, entries the server lacks are added and existing ones are kept; for an admin, matching entries are overwritten. Give changed versions of official monsters or items their own ID, so that they arrive for everyone. Use it for the monsters, items, and spells the adventure must bring with it; other categories need an admin. The whole import is atomic: if any reference or entry is invalid, nothing is created.

## Adventure fields

| Field | Type | Required | Guidance |
|---|---|---:|---|
| `name` | string | yes | Human-readable adventure title |
| `status` | string | no | Use `"active"` unless the user asks for another status |
| `notes` | note[] | no | Defaults to `[]` |
| `encounters` | encounter[] | no | Defaults to `[]` |
| `treasure` | treasure[] | no | Defaults to `[]` |

If an adventure with the same name already exists, Beholden imports this one as `Name (Imported)`.

## Notes

```json
{
  "title": "Arrival at the Observatory",
  "text": "Read-aloud text, DM information, clues, checks, consequences, and transitions.",
  "sort": 1
}
```

| Field | Type | Required | Guidance |
|---|---|---:|---|
| `title` | string | yes | Short, useful title |
| `text` | string | yes | Text with the light formatting below; encode line breaks as `\n` |
| `sort` | number | no | Use consecutive values starting at `1` |

Notes are the place for all adventure information that has no dedicated import field. A strong encounter-design note usually includes:

- scene purpose and sensory introduction;
- read-aloud text, if desired;
- creature tactics and morale;
- terrain, hazards, cover, lighting, and starting positions;
- checks with DCs and the result of success or failure;
- clues and information the party can discover;
- alternate approaches and likely consequences;
- links or transitions to the next scene;
- scaling advice when party size or level is uncertain.

Keep secrets and DM-only information in separate notes when that makes the adventure easier to run.

### Note formatting

Each of these must be on its own line, except bold, italic, and underline:

| Write | Result |
|---|---|
| `# Heading` to `###### Heading` | Heading |
| `**bold**`, `*italic*`, `__underline__` | Inline emphasis |
| `- item` | Bullet |
| `- [ ] item` | Unticked checklist item |
| `- [x] item` | Ticked checklist item |
| `---` | Divider |
| `:::toggle Title`, then the content, then `:::` | Collapsible section |

A note has one checklist. Beholden gathers its checklist items and shows them in their own section under the text, with a progress bar and boxes the DM can tick during play. Use checklists for things that will happen or be found: story beats, clues, objectives, loose ends. Use bullets for reference information that is never "done".

- Write every item as `- [ ]` unless the user says it has already happened.
- Put all items together at the end of `text`, after the prose. Do not add a heading for them or refer to them as "below" a paragraph.
- Keep each item to one line. Checklists cannot be nested. For a second checklist, write a second note.

DMs can also type `@` in the note editor to link a person, place, or other record in the campaign's Binder (but not a race, position, or domain). Do not write those links yourself: they contain record IDs that you cannot know. Write the plain name and let the DM add the mention.

## Encounters

```json
{
  "name": "Guardians in the Orrery",
  "status": "Open",
  "sort": 1,
  "combatants": []
}
```

| Field | Type | Required | Guidance |
|---|---|---:|---|
| `name` | string | yes | Distinct encounter name |
| `status` | string | no | Use `"Open"` |
| `sort` | number | no | Use consecutive values starting at `1` |
| `combatants` | combatant[] | no | Defaults to `[]` |

An encounter is a roster and combat tracker. Narrative setup, maps, tactics, hazards, waves, and rewards belong in notes.

## Combatants

```json
{
  "baseType": "monster",
  "baseId": "m_animated_armor",
  "baseRuleset": "5.5e",
  "name": "Animated Armor",
  "label": "West Gallery Armor",
  "initiative": null,
  "friendly": false,
  "color": "#888888",
  "hpMax": null,
  "hpCurrent": null,
  "hpDetails": null,
  "ac": null,
  "acDetails": null,
  "attackOverrides": null,
  "conditions": [],
  "overrides": {
    "tempHp": 0,
    "acBonus": 0,
    "hpMaxBonus": 0,
    "inspiration": false
  },
  "sort": 1
}
```

| Field | Type | Required | Default / meaning |
|---|---|---:|---|
| `baseType` | `"player"` \| `"monster"` \| `"inpc"` \| `"world"` | no | `"monster"` |
| `baseId` | string | conditional | Exact ID of the linked record. May be `""` only for an explicitly approved tracker-only monster with complete HP and AC |
| `ref` | string | no | Unique encounter-local reference for conditions that identify this combatant as their caster |
| `baseRuleset` | `"5e"` \| `"5.5e"` | no | Edition of a linked monster. Emit it whenever known; otherwise the importer uses the campaign ruleset, then a sole unambiguous catalog match |
| `name` | string | yes | Base display name |
| `label` | string | yes | Unique battlefield label; may equal `name` for a single creature |
| `initiative` | number \| null | no | `null`; roll at play time |
| `friendly` | boolean | no | `false` |
| `color` | string | no | `"#888888"`; use a CSS hex color |
| `hpMax` | number \| null | tracker-only monster: yes | Positive override; linked monsters hydrate this from the Compendium when omitted or null |
| `hpCurrent` | number \| null | tracker-only monster: yes | Nonnegative and no greater than `hpMax`; linked monsters default to their hydrated `hpMax` |
| `hpDetails` | string \| null | no | `null`; e.g. hit-dice expression |
| `ac` | number \| null | tracker-only monster: yes | Positive override; linked monsters hydrate this from the Compendium when omitted or null |
| `acDetails` | string \| null | no | `null`; e.g. `"natural armor"` |
| `attackOverrides` | object \| null | no | `null` |
| `conditions` | condition[] | no | `[]` |
| `overrides` | overrides object | no | Zeroed values shown above |
| `description` | string | no | DM-only tracker note for this specific combatant. Omit it when there is none; `null` is rejected |
| `sort` | number | no | Import order |

### Linking monsters correctly

For useful monster stat blocks and actions, `baseType` must be `"monster"` and `baseId` must exactly match a monster in the user's compendium. A display name, Binder name, prose instruction, or description such as “use this NPC's canonical stat block” is never a mechanical link and must not be used as a substitute.

Do not copy published HP or AC into a linked combatant merely to make the adventure portable. When `baseId` resolves, Beholden reads missing HP, hit-dice details, AC, and AC details from that exact `(baseId, baseRuleset)` Compendium entry. Explicit combatant values are overrides and should appear only when the encounter intentionally changes the published stat block. If the resolved Compendium entry itself has no usable HP or AC, the importer rejects it with a specific error.

Canonical monster IDs use the `m_` prefix followed by a stable lowercase underscore key, such as `m_animated_armor` or `m_adult_red_dragon`. References must use the exact authored ID; never derive a reference from a display name at runtime.

Do not use `"player"` or `"inpc"` in portable adventure files unless the user supplies IDs from the destination campaign. Those IDs are campaign-specific.

A monster with `baseId: ""` can track explicitly supplied name, HP, and AC, but it will not have a linked compendium stat block, actions, CR, XP, or full difficulty data. Use this form only after the user explicitly approves a tracker-only combatant. Never emit an empty `baseId` together with null HP or AC. For a new monster, embed a `"monsters"` Beholden Compendium batch and set the combatant's `baseId` to that entry's exact `id`.

If the creative material calls for a Binder NPC whose Binder record has no linked Compendium monster, that NPC does **not** have a usable combat stat block. Do not infer mechanics from its lore, name, portrait, or notes. Stop and request a stat block, or offer to design and embed a new monster entry. Do not silently downgrade it to a statless roster row.

### World Actions

World Actions are portable, statless turn-order entries for lair actions, hazards, weather, countdowns, environmental changes, and recurring encounter reminders. They are created directly with `baseType: "world"`; do not disguise them as monsters. Beholden assigns an internal `baseId` when the imported value is empty.

```json
{
  "baseType": "world",
  "baseId": "",
  "name": "Temple Pulse",
  "label": "Temple Pulse",
  "initiative": 20,
  "friendly": true,
  "color": "#f59e0b",
  "hpMax": null,
  "hpCurrent": null,
  "hpDetails": null,
  "ac": null,
  "acDetails": null,
  "attackOverrides": null,
  "conditions": [],
  "overrides": {
    "tempHp": 0,
    "acBonus": 0,
    "hpMaxBonus": 0,
    "inspiration": false
  },
  "description": "On initiative count 20, the temple emits a pulse. Each creature in the chamber makes a DC 15 Constitution save or takes 2d6 force damage.",
  "sort": 1
}
```

World Actions intentionally have null HP and AC, cannot be damaged or targeted as creatures, and do not contribute monster XP or difficulty. Put the complete resolution reminder in `description`. Use a fixed `initiative` when the effect occurs at a defined count; otherwise use `null` to roll at combat start.

### Repeated creatures

Create one combatant object per creature. Reuse the same `baseId` and `name`, but give each a distinct `label`, such as `"Goblin 1"`, `"Goblin 2"`, or a role-based label. Give each object its own `sort`.

### Attack overrides

`attackOverrides` changes attacks on an existing linked monster. Keys must exactly match action names in that monster's stat block.

```json
{
  "Longsword": {
    "toHit": 6,
    "damage": "1d8 + 4",
    "damageType": "slashing"
  }
}
```

Each attack override may contain:

| Field | Type |
|---|---|
| `toHit` | number |
| `damage` | string |
| `damageType` | string |

This cannot create a brand-new action. Use `null` unless the user explicitly wants a known linked monster attack adjusted.

### Conditions

```json
{
  "key": "poisoned"
}
```

Built-in condition keys are:

```text
blinded, charmed, deafened, frightened, grappled, incapacitated,
invisible, paralyzed, petrified, poisoned, prone, restrained, slow,
stunned, unconscious, concentration, disadvantage
```

Installed compendium spells can add condition keys such as `hexed`, `marked`, and `mage_armor`. A condition object may also carry `expiresAtRound` (a positive integer round number) when it should end automatically at that round. `hexed` may also have `hexAbility` set to `"str"`, `"dex"`, `"con"`, `"int"`, `"wis"`, or `"cha"`. `hexed` and `marked` may have a `casterId` and a `concentrationId`, but portable files can set `casterId` to the caster combatant's `ref` within the same encounter. Give the caster and its dependent effect the same `concentrationId` to link the session. Omit caster-linked effects when the caster is absent. Prefer `conditions: []` unless the encounter begins with a deliberate condition whose references are not required.

### Overrides

```json
{
  "tempHp": 0,
  "acBonus": 0,
  "hpMaxBonus": 0,
  "inspiration": false,
  "abilityScores": {
    "str": -2
  }
}
```

`tempHp`, `acBonus`, and `hpMaxBonus` are numbers. `inspiration` is a boolean. `abilityScores` is optional; each supplied value is an integer adjustment from -30 through 30. For example, `"str": -2` reduces Strength by 2. An optional `permanent` object (`{ "acBonus"?: boolean, "hpMaxBonus"?: boolean, "abilityScores"?: boolean }`) marks which bonuses survive a long rest; omit it in adventure files.

## Adventure treasure

Treasure can include `encounterIndex`, the zero-based position of its encounter in `adventure.encounters`. For example, `"encounterIndex": 0` attaches loot to the first encounter. Omit the field or use `null` for adventure-level treasure.

### Custom treasure

```json
{
  "source": "custom",
  "itemId": null,
  "name": "Moon-Silver Observatory Key",
  "rarity": "uncommon",
  "type": "Wondrous Item",
  "type_key": "wondrous_item",
  "attunement": false,
  "magic": true,
  "text": "This key opens the sealed doors of the old observatory. Under moonlight, its teeth rearrange to fit the nearest lock made by its original artificer.",
  "qty": 1,
  "sort": 1
}
```

### Coins

Coins are always plain coins. Use one treasure entry per denomination, put the number of coins in `qty`, and use one of these exact names:

| Coin | `name` |
|---|---|
| pp | `"Platinum Piece (PP)"` |
| gp | `"Gold Piece (GP)"` |
| ep | `"Electrum Piece (EP)"` |
| sp | `"Silver Piece (SP)"` |
| cp | `"Copper Piece (CP)"` |

For example, a 250 gp reward is:

```json
{
  "source": "custom",
  "itemId": null,
  "name": "Gold Piece (GP)",
  "rarity": "common",
  "type": "Currency",
  "type_key": "currency",
  "attunement": false,
  "magic": false,
  "text": "Payment for the rescue.",
  "qty": 250,
  "sort": 1
}
```

- Never rename coins after their source, owner, or purpose. `"Rescue Payment (Gold Piece)"`, `"250 gp"`, and `"Pouch of Gold"` are all wrong. Beholden adds coins to a purse by these exact names, and the import rejects any other custom treasure marked as Currency. Put the story detail in `text`.
- Split mixed amounts: 100 gp and 50 sp is two entries, one with `qty` 100 and one with `qty` 50.
- Never create or embed a compendium item for coins.
- In custom treasure, use `Currency` only for these five coins. Gems, art objects, trade goods, and other valuables use another type, such as `"Other"`, with their gp value in `text`.

### Existing compendium treasure

```json
{
  "source": "compendium",
  "itemId": "i_potion_of_healing",
  "name": "Potion of Healing",
  "rarity": "common",
  "type": "Potion",
  "type_key": "potion",
  "attunement": false,
  "magic": true,
  "text": "A creature that drinks this potion regains hit points.",
  "qty": 2,
  "sort": 2
}
```

| Field | Type | Required | Default / guidance |
|---|---|---:|---|
| `source` | `"custom"` \| `"compendium"` | no | `"custom"` |
| `itemId` | string \| null | no | `null`; exact compendium ID when source is `"compendium"` |
| `name` | string | no | `"New Item"`; always provide a meaningful name |
| `rarity` | string \| null | no | Lowercase standard rarity when applicable |
| `type` | string \| null | no | Human-readable type |
| `type_key` | string \| null | no | Lowercase type with spaces replaced by underscores |
| `attunement` | boolean | no | `false` |
| `magic` | boolean | no | `false` |
| `text` | string | no | `""` |
| `qty` | positive integer | no | `1` |
| `sort` | number | no | Import order |

Standard rarity values are `"common"`, `"uncommon"`, `"rare"`, `"very rare"`, `"legendary"`, and `"artifact"`.

Canonical item IDs use `i_` followed by a stable lowercase underscore key, for example `i_potion_of_healing`. Use `"compendium"` only if the exact destination item ID is known or the item is embedded in the adventure's `compendium` array; the import is rejected if a compendium treasure `itemId` does not exist. Otherwise use `"custom"` and `null`.

## Complete adventure example

```json
{
  "format": "beholden.adventure",
  "version": 2,
  "compendium": [
    {
      "format": "beholden.compendium",
      "schema": "grand",
      "version": 2,
      "category": "monsters",
      "exportedAt": "2026-06-28T00:00:00.000Z",
      "entries": [
        {
          "id": "m_orrery_guardian",
          "ruleset": "5.5e",
          "name": "Orrery Guardian",
          "source": "The Silent Orrery",
          "classification": {
            "size": "M",
            "type": "construct",
            "description": "Medium construct",
            "alignment": "unaligned",
            "environment": ["urban"]
          },
          "description": "A tireless brass guardian built to protect the orrery.",
          "initiativeBonus": 0,
          "passivePerception": 6,
          "challenge": {
            "rating": "1",
            "xp": 200
          },
          "armorClass": {
            "value": 18,
            "source": "brass plating"
          },
          "hitPoints": {
            "formula": "6d8 + 6"
          },
          "movement": {
            "walk": 25
          },
          "abilities": {
            "str": 14,
            "dex": 11,
            "con": 13,
            "int": 1,
            "wis": 3,
            "cha": 1
          },
          "defenses": {
            "damageImmunities": ["poison", "psychic"],
            "conditionImmunities": ["blinded", "charmed", "deafened", "exhaustion", "frightened", "paralyzed", "petrified", "poisoned"]
          },
          "senses": ["blindsight 60 ft. (blind beyond this radius)", "passive Perception 6"],
          "languages": ["understands the languages of its creator but can't speak"],
          "traits": [
            {
              "id": "antimagic_susceptibility",
              "name": "Antimagic Susceptibility",
              "description": "The guardian is incapacitated while in the area of an antimagic field."
            }
          ],
          "actions": [
            {
              "id": "brass_fist",
              "name": "Brass Fist",
              "description": "Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) bludgeoning damage.",
              "attack": {
                "toHit": 4,
                "reach": "5ft",
                "melee": true
              },
              "damage": { "roll": "1d6+2", "type": "bludgeoning" }
            }
          ]
        }
      ]
    }
  ],
  "adventure": {
    "name": "The Silent Orrery",
    "status": "active",
    "notes": [
      {
        "title": "Adventure Overview",
        "text": "The observatory has awakened after a century of silence. The party must recover the moon-silver key before the mechanism completes its final alignment.\n\nRecommended flow: Arrival, investigation, guardian encounter, then the sealed lens chamber.\n\n- [ ] The party learns why the observatory woke\n- [ ] The moon-silver key is recovered\n- [ ] The lens chamber is opened",
        "sort": 1
      },
      {
        "title": "Guardians in the Orrery",
        "text": "The two suits stand motionless among the brass rings until a creature touches the central controls.\n\nTactics: The guardians block the narrow approaches and focus on anyone carrying the key. A guardian reduced below half its hit points retreats onto the rotating platform to force pursuit.\n\nTerrain: The waist-high control consoles grant half cover. On initiative count 20, the outer ring turns; each creature on it must succeed on a DC 12 Dexterity saving throw or move 10 feet clockwise.",
        "sort": 2
      }
    ],
    "encounters": [
      {
        "name": "Guardians in the Orrery",
        "status": "Open",
        "sort": 1,
        "combatants": [
          {
            "baseType": "monster",
            "baseId": "m_orrery_guardian",
            "name": "Orrery Guardian",
            "label": "North Gallery Armor",
            "initiative": null,
            "friendly": false,
            "color": "#7c8ca0",
            "hpMax": 33,
            "hpCurrent": 33,
            "hpDetails": "6d8 + 6",
            "ac": 18,
            "acDetails": "natural armor",
            "attackOverrides": null,
            "conditions": [],
            "overrides": {
              "tempHp": 0,
              "acBonus": 0,
              "hpMaxBonus": 0,
              "inspiration": false
            },
            "sort": 1
          },
          {
            "baseType": "monster",
            "baseId": "m_orrery_guardian",
            "name": "Orrery Guardian",
            "label": "South Gallery Armor",
            "initiative": null,
            "friendly": false,
            "color": "#7c8ca0",
            "hpMax": 33,
            "hpCurrent": 33,
            "hpDetails": "6d8 + 6",
            "ac": 18,
            "acDetails": "natural armor",
            "attackOverrides": null,
            "conditions": [],
            "overrides": {
              "tempHp": 0,
              "acBonus": 0,
              "hpMaxBonus": 0,
              "inspiration": false
            },
            "sort": 2
          }
        ]
      }
    ],
    "treasure": [
      {
        "source": "custom",
        "itemId": null,
        "name": "Moon-Silver Observatory Key",
        "rarity": "uncommon",
        "type": "Wondrous Item",
        "type_key": "wondrous_item",
        "attunement": false,
        "magic": true,
        "text": "This key opens the sealed doors of the old observatory.",
        "qty": 1,
        "sort": 1
      }
    ]
  }
}
```

## Adventure final check

Before returning the file, verify:

- `format` is `"beholden.adventure"` and `version` is exactly `2`;
- every embedded compendium object is a valid Grand Schema category batch;
- every note has both `title` and `text`;
- every encounter has `name`;
- every combatant has both `name` and `label`;
- each creature has its own combatant object and unique label;
- every tracker-only monster has positive `hpMax` and `ac` plus nonnegative `hpCurrent`;
- linked monsters use null/omitted HP and AC for normal Compendium hydration unless an intentional encounter-specific override is required;
- every non-empty monster `baseId` resolves to an existing or embedded Compendium monster;
- every known monster edition is emitted as `baseRuleset`, and it matches the linked or embedded monster's `ruleset`;
- an empty monster `baseId` appears only after explicit user approval of a tracker-only combatant;
- no description or DM note is being used as a substitute for a mechanical stat-block link;
- `hpCurrent` is not greater than `hpMax`;
- exact compendium IDs are used only when justified;
- custom treasure uses `"source": "custom"` and `"itemId": null`;
- all `qty` values are positive integers;
- all coins use the exact names under **Coins**, with one entry per denomination and the amount in `qty`;
- sort values are consecutive and reflect play order;
- every new linked compendium entry is embedded and its `id` exactly matches all references.

---

# Plot board import

A plot board is the DM's outline of a campaign, in the style of Trello: columns the DM names, each holding cards. Use it for the shape of the story: what happens, in what order, and what is still open. DMs open it from the board icon on the campaign's **Campaign Notes** panel, and import the file there with **Import board**.

A board is not an adventure. It holds no encounters, combatants, treasure, or compendium entries, and its columns do not create adventures. When the user wants something to run at the table, make an adventure import. When they want both, return two separate files.

## Chapters in the Plot Board and Campaign Notes

For a request like ?Organize this adventure into chapters on my Plot Board and in Campaign Notes,? produce **one** `beholden.board` file. Both views use the same campaign notes. Import the file once. An adventure supplied as source material does not need to be imported again.

1. Put facts that span chapters in `board.cards`. These appear in the fixed **Campaign Notes** column and above the chapter headings on the campaign page. Leave this array empty when there are no shared notes.
2. Create one entry in `board.columns` per chapter, in story order. Preserve the user's chapter titles and divisions. If the source has no chapters, split at major changes of goal or location and give each part a distinct name such as ?Chapter 2: The Blightspawn?.
3. Put each scene, clue, decision, or unresolved thread in its chapter's `cards` array, in play order. Use a checklist for the steps within a scene. Where the source gives a lead into the next chapter, include it on the card where the party can discover it.
4. Keep each note in one place. A chapter name belongs in the column's `name`, so there is no need to repeat it on every card or copy the cards into `board.cards`.

On the campaign page, each visible chapter with at least one unfinished card gets a collapsible heading. Empty chapters, hidden chapters, and completed cards stay off that page. For a new outline, leave all chapters visible unless asked otherwise. If the DM wants only the current chapter on the campaign page, set `hidden: true` on the other chapters. They remain on the Plot Board.

## Board shape

```json
{
  "format": "beholden.board",
  "version": 1,
  "board": {
    "cards": [],
    "columns": [
      {
        "name": "Chapter 1: In Service to the Crown",
        "hidden": false,
        "cards": []
      }
    ]
  }
}
```

| Field | Type | Required | Guidance |
|---|---|---:|---|
| `format` | string | yes | Exactly `"beholden.board"` |
| `version` | number | yes | Exactly `1` |
| `board.cards` | card[] | no | Defaults to `[]`. Cards for the board's fixed first column, **Campaign Notes**: facts that matter throughout the campaign |
| `board.columns` | column[] | no | Defaults to `[]`. The DM's own columns, from left to right |

Each column:

| Field | Type | Required | Guidance |
|---|---|---:|---|
| `id` | string | no | Only from an export. See **Changing an existing board** |
| `name` | string | yes | 1–200 characters. Use the user's own names. Columns may be chapters, acts, places, factions, or anything else |
| `hidden` | boolean | no | Defaults to `false`. `true` keeps the column's cards off the campaign page; the board still shows them. Use it only when asked |
| `cards` | card[] | no | Defaults to `[]`. From top to bottom |

Array order is the order on the board. There is no `sort` field. Unlike in other imports, an unknown or misspelled field is an error.

Do not add a column named "Campaign Notes". Put those cards in `board.cards`.

## Cards

```json
{
  "title": "The Wanted Signs",
  "text": "Posters of the party appear overnight. **Truth:** the guild paid for them.\n- [ ] The party sees a poster\n- [ ] Someone recognizes them\n- [ ] They learn who paid",
  "done": false
}
```

| Field | Type | Required | Guidance |
|---|---|---:|---|
| `id` | string | no | Only from an export. See **Changing an existing board** |
| `title` | string | yes | Up to 500 characters, but keep it to a few words: it is what the DM scans for |
| `text` | string | no | Defaults to `""`. The same formatting as adventure notes; see **Note formatting**. Encode line breaks as `\n` |
| `done` | boolean | no | Defaults to `false`. `true` means this has already been played, and takes the card off the campaign page. Use it only when the user says so |

Writing good cards:

- One card is one beat, scene, clue, secret, or open question. Split a card that covers several.
- Start `text` with one or two sentences that remind the DM what the card is about. The board previews only the first few lines.
- Use the checklist for what has to happen or be found on that card. Leave it out when there is nothing to tick.
- Leave out read-aloud text and full stat blocks. They belong in an adventure.

## Changing an existing board

Boards exported from Beholden have an `id` on every column and card. The `id` is what lets the DM import your version straight over the old one: Beholden finds the card by its `id` and updates it, however much you rewrote it.

- **Keep every `id` exactly as it is** on the column or card it came with, also when you rename, rewrite, or reorder it, or move the card to another column.
- **Never invent an `id`**, and never copy one to a second card. New columns and cards have no `id`.
- When you split a card, one part keeps the `id` and the others have none. When you merge cards, keep one `id`.
- You may leave out cards and columns you did not change; they stay as they are. In a column or card with an `id`, any optional field you leave out also stays as it is, and so does a card's `title`. Always give the column's `name`.
- To move a card, list it under its new column with its `id`.
- An import never deletes anything. When a card should go, tell the user which one so they can delete it on the board.
- Leave `done`, and ticked checklist items, as they are unless asked: they record what has been played.

This example renames a column, rewrites one of its cards, and adds another:

```json
{
  "format": "beholden.board",
  "version": 1,
  "board": {
    "columns": [
      {
        "id": "4f0c2a51-7d1e-4b0f-9a53-0d6f7f1c2b10",
        "name": "Chapter 2: The Rot",
        "cards": [
          {
            "id": "b7e19c3d-2f64-4c1a-8f0e-5a9d3e6c7f21",
            "title": "The dying orchard",
            "text": "Every tree died in one night, and the farmers blame the party.\n- [ ] They calm the farmers\n- [ ] They find Darion's camp"
          },
          {
            "title": "The farmer who saw him",
            "text": "Old Maren hid Darion in her cellar and will only admit it to someone she trusts."
          }
        ]
      }
    ]
  }
}
```

Without an `id`, a column whose name is already on the board, ignoring capitals, receives the cards at its end, and a card identical to one already in that column is skipped.

## Complete board example

```json
{
  "format": "beholden.board",
  "version": 1,
  "board": {
    "cards": [
      {
        "title": "What the King is hiding",
        "text": "The King's missing heir, Darion, was not taken. He ran, because he learned what keeps the King alive."
      }
    ],
    "columns": [
      {
        "name": "Chapter 1: In Service to the Crown",
        "cards": [
          {
            "title": "The King's Request",
            "text": "The King hires the party to bring Darion home quietly.\n- [ ] They meet the King\n- [ ] They notice he never eats\n- [ ] They accept the job"
          },
          {
            "title": "The Smear Campaign",
            "text": "Someone at court wants the search to fail and turns the town against the party.\n- [ ] A shopkeeper refuses to serve them\n- [ ] They trace the rumors to the royal steward"
          }
        ]
      },
      {
        "name": "Chapter 2: The Blightspawn",
        "cards": [
          {
            "title": "The dying orchard",
            "text": "Darion's trail leads through farmland that is rotting from the roots up. The rot spreads whenever the King recovers.\n- [ ] They find Darion's camp\n- [ ] They link the rot to the King"
          },
          {
            "title": "Open question: who warned Darion?",
            "text": "Decide before the party reaches his camp. The steward and the court physician both had the chance."
          }
        ]
      }
    ]
  }
}
```

## Board final check

- `format` is `"beholden.board"` and `version` is exactly `1`;
- every requested chapter has its own column in order, with a distinct name even when compared without regard to case;
- each chapter intended to appear in Campaign Notes is visible and has at least one unfinished card;
- `board.cards` contains only general notes, with no duplicate chapter cards;
- every card has a short `title`;
- cards use only `id`, `title`, `text`, and `done`; columns use only `id`, `name`, `hidden`, and `cards`;
- checklist items are at the end of `text`, one per line;
- nothing is marked `done` unless the user said it was played;
- when changing an exported board, every kept column and card still has its own `id`, and nothing new has one.

---

# Standalone item batch

Items use the same native batch pipeline as every other compendium category. The file can be imported directly through **Compendium → Import → Import now**, embedded in an adventure's `compendium` array, or exported again after editing in Beholden.

## Full item shape

```json
{
  "format": "beholden.compendium",
  "schema": "grand",
  "version": 2,
  "category": "items",
  "exportedAt": "2026-06-28T00:00:00.000Z",
  "entries": [
    {
      "id": "i_gloamglass_dagger",
      "ruleset": "5.5e",
      "name": "Gloamglass Dagger",
      "source": "The Silent Orrery",
      "type": "Melee Weapon",
      "rarity": "uncommon",
      "magical": true,
      "attunement": true,
      "equippable": true,
      "weight": 1,
      "value": 500,
      "proficiency": "Simple Weapons",
      "weapon": {
        "damage": "1d4",
        "damageType": "P",
        "range": "20/60",
        "properties": ["F", "L", "T"]
      },
      "modifiers": [
        { "target": "weapon_attacks", "amount": 1 },
        { "target": "weapon_damage", "amount": 1 }
      ],
      "description": [
        "You gain a +1 bonus to attack and damage rolls made with this magic weapon.",
        "While holding the dagger in dim light or darkness, you can take the Hide action as a bonus action."
      ]
    }
  ]
}
```

Grand Schema item entries are sparse: omit defaults, nulls, empty arrays, and inapplicable armor/weapon blocks. Older verbose exports are rejected.

| Field | Type | Guidance |
|---|---|---|
| `id` | stable `i_` ID | Required; imports never invent or repair IDs |
| `name` | non-empty string | Required display name |
| `type` | non-empty string | Item category; the filter key is derived automatically |
| `rarity` | non-empty string | Item rarity |
| `magical` | literal `true` | Omit for nonmagical items |
| `attunement` | `true` or string | Omit when not required; use a string for requirements |
| `equippable` | literal `true` | Omit when false |
| `weight`, `value` | nonnegative number | Omit when unknown |
| `proficiency` | string | Omit when none |
| `armor` | object | Optional `ac`, `stealthDisadvantage: true`, and `strength` |
| `weapon` | object | Damage formulas, damage type, range, and properties |
| `modifiers` | object[] | Omit when empty; each object is a typed fact `{ "target", "amount" }` with optional `weaponNames`, `requiresNoArmor`, and `requiresNoShield` (see Item above). Targets: `ac`, `melee_attacks`, `melee_damage`, `ranged_attacks`, `ranged_damage`, `weapon_attacks`, `weapon_damage`, `saving_throws`, `ability_checks`, `spell_attack`, `spell_save_dc`, `initiative`, `proficiency_bonus`. Ability-score changes go in `effects` (`ability_score`), never here |
| `rolls` | object[] | Omit when empty; each has `formula` and optional `description` |
| `description` | string or string[] | Prefer a string; use an array only for separate blocks |

Known item types:

```text
Light Armor, Medium Armor, Heavy Armor, Shield,
Melee Weapon, Ranged Weapon, Ammunition,
Potion, Scroll, Wand, Rod, Staff, Ring,
Wondrous Item, Adventuring Gear, Currency, Other
```

`Ammunition` is required exactly when the item sets a top-level `ammo` family (`arrow`, `bolt`, `energy-cell`, `firearm-bullet`, `needle`, `sling-bullet`). Use `Wondrous Item`, not `Wondrous`.

Recognized damage type codes:

| Code | Type | Code | Type |
|---|---|---|---|
| `B` | Bludgeoning | `P` | Piercing |
| `S` | Slashing | `A` | Acid |
| `C` | Cold | `F` | Fire |
| `FC` | Force | `L` | Lightning |
| `N` | Necrotic | `PS` | Poison |
| `PY` | Psychic | `R` | Radiant |
| `T` | Thunder |  |  |

Recognized property codes:

| Code | Property | Code | Property |
|---|---|---|---|
| `A` | Ammunition | `BF` | Burst Fire |
| `F` | Finesse | `H` | Heavy |
| `L` | Light | `LD` | Loading |
| `M` | Martial | `R` | Reach |
| `RC` | Reload | `S` | Special |
| `T` | Thrown | `V` | Versatile |
| `2H` | Two-Handed |  |  |

The app's New Item form is a convenience editor; exported native files use the sparse Grand Schema shape above.

Beholden's item editor creates a new item ID from the name with the same derivation shown for monsters above, using the `i_` prefix (`Bag of Holding +1` becomes `i_bag_of_holding_plus_1`). Item identity is the pair `(id, ruleset)`: the same ID can exist once in 5e and once in 5.5e, while importing the same pair replaces that edition's existing record.

## Item final check

- The rules text states activation, range, target, duration, save DC, recharge, charges, and reset timing whenever they matter.
- Weapon and armor stats agree with the narrative rules.
- `attunement` is present only when required, and `magical` is present only when true.
- `rarity` is proportionate to the item's power.
- Damage and property codes use the recognized codes when possible.
- `description` contains final player-facing rules, not design notes or unresolved alternatives.

---

# Other native category entries

Wrap each entry below in the canonical batch envelope and set the matching `category`. Use exactly the documented fields: the Grand Schema rejects unknown additions and legacy aliases.

## Spells

```json
{
  "id": "s_starfall_lance",
  "ruleset": "5.5e",
  "name": "Starfall Lance",
  "level": 3,
  "school": "Evocation",
  "casting": {
    "time": "Action",
    "range": "120 feet",
    "components": {
      "verbal": true,
      "somatic": true,
      "material": "a sliver of meteoric iron"
    },
    "duration": {
      "description": "Instantaneous"
    }
  },
  "access": ["sl_sorcerer", "sl_wizard"],
  "rolls": [
    {
      "description": "Radiant Damage",
      "level": 3,
      "formula": "6d6"
    },
    {
      "description": "Radiant Damage",
      "level": 4,
      "formula": "7d6"
    }
  ],
  "description": [
    "A streak of white fire strikes one creature you can see within range. The target makes a Dexterity saving throw, taking 6d6 radiant damage on a failed save or half as much on a successful one.",
    "At Higher Levels. The damage increases by 1d6 for each slot level above 3."
  ]
}
```

`name` is required. `level` should be an integer from 0 through 9. Use a full
school name: `Abjuration`, `Conjuration`, `Divination`, `Enchantment`,
`Evocation`, `Illusion`, `Necromancy`, or `Transmutation`. Canonical casting
times use a number and title-cased unit, such as `1 Action`, `1 Bonus Action`,
`1 Reaction`, or `10 Minutes`; append a reaction trigger after a comma.
`access` contains stable `sl_` IDs declared once in the owning Class record's
`spellLists` registry. Casting time, range,
components, duration, concentration, and dice
formulas are explicit and are never inferred from rules prose. Omit false
booleans, absent values, and empty arrays. A material component is `true` when
it has no useful description, or its description string when it does.
Concentration and ritual are written only as `true`. A roll's optional
`level` (0-20) is a character-level tier on a cantrip and a slot level on a
leveled spell — the scaling basis is derived from the spell's own `level`,
never stored per row.

## Classes

```json
{
  "id": "c_wayfinder",
  "ruleset": "5.5e",
  "name": "Wayfinder",
  "source": "Homebrew",
  "descriptions": ["Wayfinders explore dangerous frontiers and guide others through them."],
  "hitDie": 10,
  "proficiencies": {
    "savingThrows": ["dex", "wis"],
    "skills": {
      "choose": 2,
      "from": ["Athletics", "Insight", "Nature", "Perception", "Stealth", "Survival"]
    },
    "armor": ["Light Armor", "Medium Armor", "Shields"],
    "weapons": ["Simple Weapons", "Martial Weapons"]
  },
  "spellcasting": {
    "slotRecovery": "long_rest"
  },
  "levels": [
    {
      "level": 1,
      "features": [
        {
          "id": "trailwise",
          "name": "Trailwise",
          "description": "You gain the benefits described by this feature."
        }
      ]
    }
  ]
}
```

`id`, `ruleset`, `name`, `descriptions`, `proficiencies`, and `levels` are required; `hitDie` and `spellcasting` are optional but should be supplied for any class a character can take.
Use `descriptions` to preserve every class-level lore block; the first paragraph
is the compact description shown in lists. A class has at most one object for each
level; duplicate level rows are invalid. Omit nulls, empty collections, `false`
booleans, and absent optionals (`source`, `startingWealth`, `spellcasting.ability`,
`tools`, `abilityScoreImprovement`, `cantripsKnown`, `spellSlots`). A feature
without `resolution` is resolved at the table; supply `resolution` when the
feature's `effects` handle it fully (`"automatic"`) or partly (`"mixed"`).

## Species

```json
{
  "id": "r_emberkin",
  "ruleset": "5.5e",
  "name": "Emberkin",
  "size": "M",
  "speed": 30,
  "traits": [
    {
      "id": "fire_resistance",
      "name": "Fire Resistance",
      "description": "You have resistance to fire damage.",
      "resolution": "automatic",
      "effects": [{ "type": "defense", "mode": "damage_resistance", "targets": ["Fire"] }]
    }
  ]
}
```

`name`, `speed`, and `traits` are required. Trait objects use `id`, `name`, and `description`; a trait with deterministic mechanics should also set `resolution` (`"automatic"` when `effects` fully describes it, `"mixed"` when some remainder stays in prose, `"manual"` only for genuine table adjudication) and an `effects` array of typed facts consumed directly — not recovered by parsing the trait's own `description` at runtime. Express resistances and senses as `defense` and `senses` effects on the trait that grants them; a species has no top-level `resistances` or `vision` field, and adding one fails validation. Omit nulls, empty collections, and absent optionals (`source`, `size`, `spellcastingAbility`, `abilityScoreIncrease`, `choices`).

## Backgrounds

```json
{
  "id": "bg_stargazer",
  "ruleset": "5.5e",
  "name": "Stargazer",
  "description": "You chart the night sky and interpret the movements of distant stars.",
  "proficiencies": {
    "skills": ["Arcana", "Perception"],
    "languages": {
      "choose": 2
    },
    "featChoice": 1,
    "abilityScores": ["Intelligence", "Wisdom", "Charisma"],
    "abilityScoreChoose": 3
  },
  "equipment": {
    "options": [
      {
        "id": "A",
        "entries": [
          { "kind": "item", "itemId": "i_star_chart", "quantity": 1 },
          { "kind": "item", "itemId": "i_spyglass", "quantity": 1 },
          { "kind": "item", "itemId": "i_travelers_clothes", "quantity": 1 },
          { "kind": "currency", "denomination": "GP", "amount": 15 }
        ]
      },
      {
        "id": "B",
        "entries": [
          { "kind": "currency", "denomination": "GP", "amount": 50 }
        ]
      }
    ]
  }
}
```

The surrounding document declares the Grand Schema version, so entries do not repeat
`schemaVersion`. Fixed proficiencies are arrays; use `{ "choose": N, "from":
[...] }` only for real choices. Omit nulls, empty collections, and zero-valued
defaults. Equipment with structured options does not repeat its prose list.
Fixed feats reference their canonical `f_` IDs; Feat mechanics live only on the
referenced Feat record and character creation resolves them from that owner.

## Feats

A feat that is entirely adjudicated at the table needs only prose:

```json
{
  "id": "f_orbit_step",
  "ruleset": "5.5e",
  "name": "Orbit Step",
  "prerequisite": { "level": 4 },
  "description": "Immediately after you take the Dash action, you can teleport up to 10 feet to an unoccupied space you can see.",
  "resolution": "manual",
  "resolutionNotes": ["Resolve the Dash trigger and teleport manually."]
}
```

Any benefit Beholden should apply must live in `mechanics` — the description is
never parsed. A typical mixed feat:

```json
{
  "id": "f_wardbearer",
  "ruleset": "5.5e",
  "name": "Wardbearer",
  "prerequisite": { "level": 4, "feature": "spellcasting" },
  "description": "You gain the following benefits. Ability Score Increase. Increase your Charisma score by 1, to a maximum of 20. Warded Mind. You have Advantage on Constitution saving throws that you make to maintain Concentration. Lore of Wards. You gain proficiency in Arcana, History, or Religion. Ward Touch. A number of times equal to your Proficiency Bonus, you can end one spell of level 3 or lower on a willing creature you touch; you regain all expended uses when you finish a Long Rest.",
  "resolution": "mixed",
  "mechanics": {
    "grants": {
      "abilityIncreases": { "charisma": 1 },
      "effects": [
        {
          "type": "modifier",
          "target": "saving_throw",
          "mode": "advantage",
          "appliesTo": ["Constitution"],
          "gate": { "notes": "Only saving throws made to maintain Concentration" },
          "summary": "Advantage on Constitution saves to maintain Concentration"
        }
      ]
    },
    "choices": [
      { "id": "skill_1", "type": "proficiency", "count": 1, "options": ["Arcana", "History", "Religion"] }
    ],
    "uses": [
      { "count": 1, "countFrom": "proficiency_bonus", "note": "a number of times equal to your Proficiency Bonus" }
    ]
  }
}
```

- `name` is required. Write deterministic rules text: specify trigger, action
  cost, range, target, duration, limits, and reset timing when applicable.
- `grants` holds unconditional facts: `abilityIncreases`, granted `spells`/
  `cantrips`, proficiency lists, and `effects` (typed shapes such as
  `modifier`, `armor_class`, `defense`, `spell_grant`, `action`,
  `resource_grant`; give conditional effects a `gate` so the app stays honest
  about when they apply).
- `choices` holds player decisions (`proficiency`, `expertise`,
  `ability_score`, `spell`, `spell_list`, `weapon_mastery`, `damage_type`,
  `spellcasting_ability`). Spell choices constrain with typed fields — `level`
  (exactly), `maxLevel` ("at or below"), `ritual: true`, `schools` — never with
  wording in a note.
- `uses` describes a limited-use pool; Beholden derives the tracked resource
  from it. Never author a `resource_grant` effect for the same pool — that
  duplicates the fact.
- `source`, `category`, `prerequisite`, `repeatable`, `resolution`, and
  `resolutionNotes` sit at the top level of the entry. `mechanics` does not
  accept them.
- Write `prerequisite` as a level number or a structured object whenever
  possible so Beholden can check eligibility. A prose string is displayed but
  never enforced.

Use `"resolution": "automatic"` only when every benefit has been reviewed and is
fully handled by Beholden. Use `"manual"` when the feat is entirely adjudicated
at the table, and `"mixed"` when Beholden applies some structured benefits but
the remaining prose still requires manual resolution. Add `resolutionNotes`
only when they provide specific information beyond the resolution value and
description. Omit nulls, false defaults, and empty collections. Beholden records mechanics and
bonuses; it never resolves dice or makes table decisions.

## Decks

The `"decks"` category contains one entry per card:

```json
{
  "ruleset": "5.5e",
  "id": "deck:omens:the-comet",
  "deckName": "Deck of Omens",
  "deckKey": "omens",
  "cardName": "The Comet",
  "cardKey": "the-comet",
  "text": "A distant opportunity arrives sooner than expected.",
  "sort": 1
}
```

Every field shown is required. Reuse the same `deckName` and `deckKey` for every card in one deck, give each card a unique `id` and `cardKey`, and number `sort` in draw-table order.

## Bastions

The `"bastions"` category contains four entry kinds: the three shown here and a single `rules` entry (see the Bastion schema above).

Space:

```json
{
  "ruleset": "5.5e",
  "kind": "space",
  "id": "bastion-space:roomy",
  "name": "Roomy",
  "nameKey": "roomy",
  "squares": 16,
  "label": "Roomy (16 squares)",
  "sort": 1
}
```

Order:

```json
{
  "ruleset": "5.5e",
  "kind": "order",
  "id": "bastion-order:craft",
  "name": "Craft",
  "nameKey": "craft",
  "sort": 1
}
```

Facility:

```json
{
  "ruleset": "5.5e",
  "kind": "facility",
  "id": "bastion-facility:observatory",
  "name": "Observatory",
  "nameKey": "observatory",
  "facilityType": "special",
  "minimumLevel": 9,
  "prerequisite": null,
  "orders": ["Research"],
  "space": "Roomy",
  "hirelings": 1,
  "allowMultiple": false,
  "description": "A chamber equipped to study the movements and influence of celestial bodies."
}
```

Every bastion entry requires `ruleset`, `kind`, `id`, and `name`. Valid kinds are `"rules"`, `"space"`, `"order"`, and `"facility"`. Facility `orders` use order names (`"Craft"`, `"Trade"`, `"Recruit"`, `"Harvest"`, `"Research"`, `"Empower"`), and `space` uses a space name (`"Cramped"`, `"Roomy"`, `"Vast"`).

---

# Character import

## Canonical envelope

```json
{
  "format": "beholden.character",
  "version": 2,
  "exportedAt": "2026-06-28T00:00:00.000Z",
  "character": {
    "name": "Mira Vale",
    "ruleset": "5.5e",
    "className": "Fighter",
    "species": "Human",
    "level": 1,
    "hpMax": 12,
    "hpCurrent": 12,
    "ac": 16,
    "speed": 30,
    "strScore": 16,
    "dexScore": 12,
    "conScore": 14,
    "intScore": 10,
    "wisScore": 13,
    "chaScore": 8,
    "color": "#d4a72c",
    "characterData": {
      "age": 24,
      "gender": "female",
      "classes": [
        {
          "id": "class_fighter",
          "classId": "c_fighter",
          "className": "Fighter",
          "level": 1,
          "subclass": null
        }
      ],
      "raceId": "r_human",
      "bgId": "bg_soldier",
      "hd": 10,
      "xp": 0,
      "proficiencies": {
        "skills": [],
        "expertise": [],
        "saves": [],
        "armor": [],
        "weapons": [],
        "tools": [],
        "languages": [],
        "spells": [],
        "invocations": [],
        "maneuvers": [],
        "plans": []
      },
      "inventory": [],
      "inventoryContainers": [],
      "creatures": [],
      "playerNotesList": [],
      "resources": [],
      "chosenCantrips": [],
      "chosenSpells": [],
      "preparedSpells": [],
      "chosenInvocations": [],
      "usedSpellSlots": {},
      "customResistances": [],
      "customImmunities": [],
      "customTools": [],
      "customLanguages": [],
      "exhaustion": 0,
      "concentrationSpell": null
    }
  }
}
```

Always use the envelope and write `"version": 2`. A wrapped file must have `"format": "beholden.character"` and a version of `1` or `2`; any other format or a higher version is rejected. `exportedAt`, when present, must be an ISO date-time string. Version 1 files still import. The importer also accepts a bare character object without the envelope, but that form is for older files only.

## Imported top-level character fields

| Field | Type | Required | Default / constraint |
|---|---|---:|---|
| `name` | non-empty string | yes | Character name |
| `ruleset` | `"5e"` \| `"5.5e"` | no | `"5.5e"`; `"2014"` and `"2024"` are read as `"5e"` and `"5.5e"`. Must match the compendium content the character references |
| `playerName` | string | no | The server replaces it with the importing account's name |
| `className` | string | no | `""`; should match the primary class |
| `species` | string | no | `""` |
| `level` | integer | no | `1`, clamped to 1–20 |
| `hpMax` | integer | no | `0` minimum |
| `hpCurrent` | integer | no | Defaults to `hpMax`; keep from 0 through `hpMax` |
| `ac` | integer | no | `10` |
| `speed` | integer | no | `30` |
| `strScore` | integer \| null | no | 1–30 or `null` |
| `dexScore` | integer \| null | no | 1–30 or `null` |
| `conScore` | integer \| null | no | 1–30 or `null` |
| `intScore` | integer \| null | no | 1–30 or `null` |
| `wisScore` | integer \| null | no | 1–30 or `null` |
| `chaScore` | integer \| null | no | 1–30 or `null` |
| `color` | string | no | CSS color, normally hex |
| `characterData` | object | yes | Rich sheet details described below; `age` and `gender` inside it are required |
| `conditions` | condition[] | no | Current conditions, as in adventure combatants (at most 100) |
| `overrides` | overrides object | no | Temp HP, AC and max-HP bonuses, inspiration, ability overrides, as in adventure combatants |
| `deathSaves` | `{ "success": 0..3, "fail": 0..3 }` | no | Current death-save tallies |
| `sharedNotes` | string | no | Notes shared with the DM |
| `isActive` | boolean | no | `true`; `false` files the character as inactive |

Live state (`conditions`, `overrides`, `deathSaves`, `sharedNotes`, `isActive`) is restored from version 2 files; omit it for a new character. IDs, user IDs, campaign assignments, portrait URLs, and timestamps from an exported file are never used: Beholden assigns a new character ID and owner. Portraits are not part of the file.

The import normalizer may recalculate obvious summaries. For example, it can correct HP that is below its inferred class/level/Constitution baseline and infer some AC or speed values from recognizable inventory and features. Supply correct totals anyway.

## `characterData`

`characterData` is flexible, but the following keys are understood by the character sheet. Omit systems the character does not use or use their empty value.

### Identity and advancement

| Field | Type | Meaning |
|---|---|---|
| `classes` | class[] | One entry per class |
| `raceId` | string | Exact compendium species/race ID |
| `bgId` | string | Exact compendium background ID |
| `age` | positive integer | **Required.** 1 through 10,000; the import is rejected without it |
| `gender` | `"male"` \| `"female"` | **Required.** The import is rejected without it |
| `alignment`, `hair`, `skin`, `height`, `weight` | string \| null | Optional biography |
| `hd` | number \| null | Primary hit-die size, e.g. `10`, not `"d10"` |
| `hitDiceCurrent` | number \| null | Unspent hit dice |
| `xp` | number | Current XP |
| `exhaustion` | number | Exhaustion level |

Class entry:

```json
{
  "id": "class_fighter",
  "classId": "c_fighter",
  "className": "Fighter",
  "level": 5,
  "subclass": "Champion"
}
```

`classId` must be an exact compendium ID. Canonical class, species, background, feat, spell, and item IDs follow:

```text
Class:       c_name_with_underscores
Race:        r_name_with_underscores
Background:  bg_name_with_underscores
Feat:        f_name_with_underscores
Spell:       s_name_with_underscores
Item:        i_name_with_underscores
```

Derive a missing ID from the entry name with the same steps shown for monsters in the Grand Compendium section (accents removed, apostrophes dropped, `+` becomes `_plus_`, every other run of non-alphanumeric characters becomes one underscore). Exact IDs from the user's compendium are always safer than derived IDs.

### Creator choices and feature references

These fields preserve choices used by Beholden's creator and level-up flows:

```text
abilityMethod
chosenOptionals
selectedFeatureNames
chosenClassFeatIds
chosenLevelUpFeats
chosenRaceFeatId
chosenBgOriginFeatId
chosenSkills
chosenClassLanguages
chosenFeatOptions
chosenFeatureChoices
chosenCantrips
chosenSpells
preparedSpells
chosenInvocations
extraFeatIds
extraFeatAbilityChoices
```

Only include these when their IDs and choice keys are known. Arbitrary names in ID fields do not create compendium content and can produce incomplete features. When exact references are unavailable, prefer a mechanically honest minimal character with explicit proficiencies, inventory, resources, and notes.

`preparedSpells` stores normalized spell names/keys used for preparation tracking. `chosenCantrips`, `chosenSpells`, and `chosenInvocations` normally store exact compendium IDs.

### Proficiencies

Provide all categories, even if some are empty:

```json
{
  "skills": [
    {
      "name": "Athletics",
      "source": "Fighter"
    }
  ],
  "expertise": [],
  "saves": [
    {
      "name": "Strength",
      "source": "Fighter"
    }
  ],
  "armor": [
    {
      "name": "Heavy Armor",
      "source": "Fighter"
    }
  ],
  "weapons": [
    {
      "name": "Martial Weapons",
      "source": "Fighter"
    }
  ],
  "tools": [],
  "languages": [
    {
      "name": "Common",
      "source": "Human"
    }
  ],
  "spells": [],
  "invocations": [],
  "maneuvers": [],
  "metamagic": [],
  "infusions": [],
  "weaponMasteries": [],
  "plans": []
}
```

`weaponMasteries` is the one exception to the tagged-item shape below: it is a plain array of weapon name strings the character has chosen Weapon Mastery for (2024 rules), distinct from `weapons`, which holds broad category proficiencies like "Martial Weapons" as tagged items.

Every other category — including `metamagic` and `invocations` — is an array of tagged proficiency objects:

| Field | Type | Required |
|---|---|---:|
| `name` | string | yes |
| `source` | string | yes |
| `id` | string | no |
| `ability` | `"str"` \| `"dex"` \| `"con"` \| `"int"` \| `"wis"` \| `"cha"` \| null | no |
| `sourceKey` | string \| null | no |
| `classEntryId` | string \| null | no |
| `weaponFilter` | `{ melee?: true, martial?: true, excludeProperties?: ("heavy" \| "two_handed")[] }` | no |

### Inventory

```json
{
  "id": "inv_longsword_1",
  "name": "Longsword",
  "quantity": 1,
  "equipped": true,
  "equipState": "mainhand-1h",
  "containerId": null,
  "source": "compendium",
  "itemId": "i_longsword",
  "rarity": null,
  "type": "Melee Weapon",
  "attunement": false,
  "attuned": false,
  "magic": false,
  "silvered": false,
  "equippable": true,
  "weight": 3,
  "value": 15,
  "dmg1": "1d8",
  "dmg2": "1d10",
  "dmgType": "S",
  "properties": ["M", "V"],
  "description": ""
}
```

Always supply `id`, `name`, `quantity`, and `equipped`. The server rejects the whole character when any of these rules is broken:

- `id` is non-empty, at most 128 characters, and unique within this character; `name` is non-empty and at most 500 characters.
- `quantity` is an integer from 1 through 1,000,000.
- `equipState` is one of `"backpack"`, `"mainhand-1h"`, `"mainhand-2h"`, `"offhand"`, or `"worn"`.
- Each hand slot (`"mainhand-1h"`, `"mainhand-2h"`, `"offhand"`) holds at most one item, and a `"mainhand-2h"` item cannot be combined with another held item.
- At most three items have `attuned: true`.
- `charges` and `chargesMax` are nonnegative integers, and `charges` is not greater than `chargesMax`.
- `linkedAmmoId` names another inventory item whose `ammo` family equals this weapon's `weaponAmmo`.
- A non-null `containerId` matches an inventory container ID.

Use `"source": "compendium"` and `itemId` only when the exact compendium item is known. For a custom possession, use `"source": "custom"` and omit `itemId`.

Optional inventory fields:

```text
proficiency, equipState, containerId, notes, source, itemId, rarity, type,
attunement, attuned, magic, silvered, equippable, weight, value, ac,
stealthDisadvantage, dmg1, dmg2, dmgType, properties, mastery, description,
chargesMax, charges, ammo, weaponAmmo, usage, linkedAmmoId,
modifiers, uses, spells, spellcasting, spellTemplate, effects, currencyCode
```

`modifiers`, `uses`, `spells`, `spellcasting`, `spellTemplate`, and `effects` carry the same shapes as the matching fields on a compendium `Item` (see the Item schema above) — an inventory row can embed full item mechanics directly instead of only referencing `itemId`. `ammo` mirrors an item's top-level ammo family; `weaponAmmo` and `linkedAmmoId` track loaded/linked ammunition for a specific weapon instance.

The inventory item's weapon-facing fields use different names than the compendium `Item.weapon` object: it is `dmg1`/`dmg2`/`dmgType` here, not `damage`/`twoHandedDamage`/`damageType`. Do not copy field names across the two shapes.

Inventory container:

```json
{
  "id": "container_backpack",
  "name": "Backpack",
  "ignoreWeight": false
}
```

Every non-null inventory `containerId` must match one of the character's container IDs.

### Resources

```json
{
  "key": "second_wind",
  "name": "Second Wind",
  "current": 1,
  "max": 1,
  "reset": "S",
  "restoreAmount": "all"
}
```

A resource can also carry `sharedPool` to group counters and `spendCondition` to apply a condition when a use is spent, such as `rage`.

Each resource requires `key`, `name`, `current`, `max`, and `reset`. `reset` is a rest code: `"S"` recharges on a short or long rest, `"L"` only on a long rest, and `"SL"` on either. Any other value (such as `"short"`) never recharges. `restoreAmount` may be `"all"`, `"one"`, or a number. Use stable lowercase underscore keys. Keep `current` between `0` and `max`.

### Notes, creatures, and spell state

Player note:

```json
{
  "id": "note_backstory_1",
  "title": "Old Regimental Contact",
  "text": "Captain Elian Voss still owes Mira a favor."
}
```

Tracked creature:

```json
{
  "id": "creature_familiar_1",
  "monsterId": "m_owl",
  "name": "Owl",
  "label": "Sable",
  "friendly": true,
  "hpMax": 1,
  "hpCurrent": 1,
  "hpDetails": "1d4 - 1",
  "ac": 11,
  "acDetails": null,
  "notes": null
}
```

Spell and other live sheet fields:

| Field | Type |
|---|---|
| `chosenCantrips` | string[] |
| `chosenSpells` | string[] |
| `preparedSpells` | string[] |
| `chosenInvocations` | string[] |
| `usedSpellSlots` | object mapping slot level to number used |
| `concentrationSpell` | string \| null |
| `customResistances` | string[] |
| `customImmunities` | string[] |
| `customTools` | string[] |
| `customLanguages` | string[] |

Do not invent spell or feature IDs. Without the user's compendium/catalog context, omit those optional references. If the missing ID is essential to the request, ask for it before producing the final JSON.

## Character final check

- The file uses the `beholden.character` envelope with `"version": 2`.
- The file has one non-empty `character.name`.
- `characterData.age` is a positive integer and `characterData.gender` is `"male"` or `"female"`.
- `level` is an integer from 1 through 20.
- Ability scores are integers from 1 through 30 or `null`.
- `hpCurrent` is between 0 and `hpMax`.
- Class levels add up to the top-level level.
- `className`, primary class entry, hit die, HP, saves, armor, and weapons agree.
- AC agrees with equipped armor, shield, Dexterity, and known bonuses.
- Every inventory item has a unique `id`, positive quantity, and valid container reference.
- Equipped items have non-conflicting equip states, and no more than three items are attuned.
- Every resource has `0 <= current <= max` and a `reset` of `"S"`, `"L"`, or `"SL"`.
- Compendium ID fields contain exact or safely derived IDs, never prose placeholders.
- No campaign IDs, owner IDs, or fake database IDs are included.

---

# Recommended request wording

After giving this guide to the AI, use a request like:

> Using the Beholden guide, turn everything we designed in this conversation into a complete version 2 adventure import. The party is level 5 with four characters. Preserve our story decisions, add runnable DM notes and tactics where needed, embed native compendium batches for every new monster, item, or spell the adventure needs, validate every reference, and output only the final JSON code block.

For a plot board:

> Using the Beholden guide, turn the plot we outlined in this conversation into a Beholden plot board import. Make one column per chapter, using our chapter names, and one card per story beat, clue, or open question. Give each card a short title, a sentence or two of context, and a checklist of what has to happen. Output only the final JSON code block.

To rework a board, export it and send the file along with:

> Using the Beholden guide, rework Chapter 2 of this plot board as we discussed. Keep the id of every column and card you keep, leave new ones without an id, and output only the final JSON code block. If any cards should be deleted, list them after it.

For an item:

> Using the Beholden guide, turn our final item design into one importable Grand Schema Beholden Compendium `items` batch. Resolve any remaining wording into concise player-facing rules and output only the JSON.

For a character:

> Using the Beholden guide, turn our character into a Beholden character import. Use a minimal mechanically complete characterData object, do not invent unknown compendium IDs, check HP/AC/proficiencies/inventory, and output only the final JSON code block.
