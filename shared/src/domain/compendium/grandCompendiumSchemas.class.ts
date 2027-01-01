import { z } from "zod";
import {
  nonnegInt,
  isNonEmptyObject,
  RECOVERY,
  ABILITY,
  StructuredFeatureEffectSchema,
  CompactScalingRollSchema,
  PreparedSpellProgressionSchema,
  compendiumEntryFields,
  checkUniqueIds,
  CLASS_LEVEL_KEY,
  resolutionFields,
  TALENT_KIND,
  CharacterLevelSchema,
  SpellLevelSchema,
  SpellListIdSchema,
} from "./grandCompendiumSchemas.shared.js";
import { EquipmentSchema } from "./grandCompendiumSchemas.background.js";

const FeatureAttackSchema = z.object({
  name: z.string().min(1),
  range: z.string().min(1),
  usage: z.string().min(1),
  properties: z.array(z.string().min(1)).optional(),
  abilities: z.array(ABILITY).min(1),
  proficient: z.boolean(),
  damageDice: z.string().regex(/^[1-9]\d*d[1-9]\d*$/u),
  damageType: z.string().min(1),
}).strict();

export type FeatureAttack = z.infer<typeof FeatureAttackSchema>;

const FeatureBonusDamageSchema = z.object({
  name: z.string().min(1),
  usage: z.string().min(1),
  appliesTo: z.string().min(1),
  damageType: z.string().min(1),
  requiredCondition: z.string().min(1).optional(),
  rolls: z.array(CompactScalingRollSchema).min(1),
}).strict();

export type FeatureBonusDamage = z.infer<typeof FeatureBonusDamageSchema>;

const CLASS_FEATURE_ID = z.string().regex(/^fc_[a-z0-9_]+$/u);
const SUBCLASS_ID = z.string().regex(/^sc_[a-z0-9_]+$/u);

const AbilityRequirementSchema = z.union([
  ABILITY,
  z.object({ any: z.array(ABILITY).min(2) }).strict(),
  z.object({ all: z.array(ABILITY).min(2) }).strict(),
]);

const MulticlassSpellcastingSchema = z.discriminatedUnion("progression", [
  z.object({ progression: z.literal("full") }).strict(),
  z.object({ progression: z.literal("half"), rounding: z.enum(["down", "up"]).optional() }).strict(),
  z.object({ progression: z.literal("third") }).strict(),
  z.object({ progression: z.literal("pact") }).strict(),
]);

const ClassFeatureChoiceSchema = z.discriminatedUnion("kind", [
  z.object({
    id: CLASS_FEATURE_ID,
    kind: z.literal("selection"),
    label: z.string().min(1),
    count: z.number().int().positive().default(1),
    options: z.array(z.string().min(1)).min(2),
  }).strict(),
  z.object({
    kind: z.literal("feat"),
    category: z.literal("F"),
    count: z.number().int().positive().optional(),
    replace: z.literal(true).optional(),
  }).strict(),
  z.object({
    kind: z.literal("weapon_mastery"),
    known: z.record(CLASS_LEVEL_KEY, z.number().int().positive()),
    melee: z.literal(true).optional(),
  }).strict(),
  z.object({
    kind: z.literal("expertise"),
    known: z.record(CLASS_LEVEL_KEY, z.number().int().positive()),
    from: z.array(z.string().min(1)).min(1).optional(),
    /** This entry unlocks re-picking one previously chosen Expertise skill/tool instead of increasing the total known (e.g. Bardic Versatility). */
    replace: z.literal(true).optional(),
  }).strict(),
  z.object({
    id: CLASS_FEATURE_ID,
    kind: z.literal("replacement"),
    target: z.enum(["maneuver", "metamagic", "fighting_style", "pact_boon"]),
    count: z.number().int().positive().default(1),
  }).strict(),
  z.object({
    /** Needed when another class has a choice under the same feature id: picks are saved under it. */
    id: CLASS_FEATURE_ID.optional(),
    kind: z.literal("proficiency"),
    category: z.enum(["skill", "tool", "language", "saving_throw"]),
    count: z.number().int().positive(),
    from: z.union([
      z.enum(["class_skills", "artisan_tools"]),
      z.array(z.string().min(1)).min(1),
    ]).optional(),
    /** Offer this replacement only when the named proficiency already exists. */
    ifProficient: z.string().min(1).optional(),
  }).strict(),
  z.object({
    id: CLASS_FEATURE_ID,
    kind: z.literal("spell"),
    lists: z.array(SpellListIdSchema).min(1),
    count: z.number().int().positive().optional(),
    level: SpellLevelSchema.optional(),
    maxLevel: SpellLevelSchema.optional(),
    school: z.string().min(1).optional(),
    mode: z.enum(["known", "prepared", "spellbook"]),
    replace: z.literal(true).optional(),
    perNewSlotLevel: z.literal(true).optional(),
    freeCast: z.literal(true).optional(),
    /** The class table's number of known spells already includes these picks. */
    includedInKnown: z.literal(true).optional(),
    /** Offer this fallback choice only when the named fixed grant is already known. */
    ifKnown: z.string().min(1).optional(),
  }).strict().refine((choice) => choice.level == null || choice.maxLevel == null, "Use level or maxLevel, not both"),
]);

const CompanionScalingSchema = z.object({
  monsterId: z.string().min(1),
  ability: ABILITY,
  hpBase: z.number().int().nonnegative(),
  hpPerClassLevel: z.number().int().nonnegative(),
  acBase: z.number().int(),
  hpUsesAbility: z.boolean().optional(),
  acUsesAbility: z.boolean().optional(),
  acUpgrade: z.object({ fromLevel: CharacterLevelSchema, bonus: z.number().int() }).strict().optional(),
  savesUseOwnerProficiency: z.boolean().optional(),
  proficientSaves: z.array(ABILITY).optional(),
  skills: z.array(z.object({ name: z.string(), ability: ABILITY, proficiencyMultiplier: z.number().int().positive() }).strict()).optional(),
  passivePerceptionBase: z.number().int().optional(),
  traits: z.record(z.string(), z.string()).optional(),
  attack: z.object({
    id: z.string(), dice: z.string(), flatBonus: z.number().int(), damageType: z.string(), label: z.string(), reach: z.string(),
    /** What the attack does besides its damage, shown after it. */
    extraText: z.string().min(1).optional(),
    usesProficiency: z.boolean().optional(),
  }).strict().optional(),
  healing: z.object({ id: z.string(), dice: z.string(), text: z.string(), usesProficiency: z.boolean().optional() }).strict().optional(),
  reaction: z.object({ id: z.string(), fromLevel: CharacterLevelSchema, dice: z.string(), text: z.string() }).strict().optional(),
}).strict();

export type CompanionScaling = z.infer<typeof CompanionScalingSchema>;

const ClassFeatureSchema = z
  .object({
    id: z.string().min(1).optional(),
    name: z.string().min(1),
    description: z.string(),
    source: z.string().min(1).optional(),
    subclass: SUBCLASS_ID.optional(),
    talent: z.object({
      kind: TALENT_KIND,
      known: z.record(CLASS_LEVEL_KEY, z.number().int().positive()),
      replace: z.literal(true).optional(),
      ability: z.array(ABILITY).min(2).optional(),
    }).strict().optional(),
    choices: z.array(ClassFeatureChoiceSchema).min(1).optional(),
    /** The feature belongs to one option of another feature's "selection" choice (a chosen totem). */
    requiresSelection: z.object({ choiceId: CLASS_FEATURE_ID, option: z.string().min(1) }).strict().optional(),
    noteTemplate: z.object({
      id: z.string().regex(/^nt_[a-z0-9_]+$/u),
      title: z.string().min(1),
      text: z.string().min(1),
    }).strict().optional(),
    effects: z.array(StructuredFeatureEffectSchema).min(1).optional(),
    scalingRolls: z.array(CompactScalingRollSchema).min(1).optional(),
    attacks: z.array(FeatureAttackSchema).min(1).optional(),
    bonusDamage: FeatureBonusDamageSchema.optional(),
    /** One companion, or a list when the player picks between several (Beast Master). */
    companionScaling: z.union([CompanionScalingSchema, z.array(CompanionScalingSchema).min(2)]).optional(),
    choiceGroupId: z.string().regex(/^cc_[a-z0-9_]+$/u).optional(),
    pactBoon: z.enum(["blade", "chain", "tome", "talisman"]).optional(),
    progressionRole: z.enum(["ability_score_improvement", "spellcasting"]).optional(),
    stacking: z.object({ group: z.string().min(1), rank: z.number().int().nonnegative().optional() }).strict().optional(),
    replacesSpellChoices: z.array(z.string().min(1)).min(1).optional(),
    preparedSpellProgression: z.array(PreparedSpellProgressionSchema).min(1).optional(),
    ...resolutionFields,
    /** Pure rules-reference/boilerplate card (e.g. "Starting Rogue", "Multiclass Features") with no
     * content specific to this character -- its facts are granted/shown elsewhere. Suppressed from
     * the player-facing Features list, but still a real feature for every other consumer. */
    hidden: z.literal(true).optional(),
  })
  .strict();

const ClassChoiceSchema = z
  .object({
    id: z.string().regex(/^cc_[a-z0-9_]+$/u),
    replacementKind: z.enum(["fighting_style", "pact_boon"]).optional(),
    name: z.string().min(1),
    options: z.array(z.object({
      id: z.string().regex(/^cco_[a-z0-9_]+$/u),
      name: z.string().min(1),
      features: z.array(z.string().min(1)).min(1),
    }).strict()).min(2),
  })
  .strict();

const ClassResourceSchema = z
  .object({
    name: z.string().min(1),
    /** "unlimited": from this level on the feature no longer runs out (5e Rage at 20). */
    uses: z.union([nonnegInt, z.literal("unlimited")]),
    sharedPool: z.string().min(1).optional(),
    spendCondition: z.string().min(1).optional(),
    recovery: RECOVERY.optional(),
    /** With `recovery: "short_rest"`: a Short Rest gives back one use only, a Long Rest all. */
    restoreAmount: z.literal("one").optional(),
    subclass: SUBCLASS_ID.optional(),
  })
  .strict();

const ClassLevelSchema = z
  .object({
    level: CharacterLevelSchema,
    abilityScoreImprovement: z.literal(true).optional(),
    cantripsKnown: nonnegInt.optional(),
    spellsPrepared: nonnegInt.optional(),
    spellSlots: z.record(z.string(), nonnegInt)
      .refine(isNonEmptyObject, "Empty spellSlots must be omitted")
      .optional(),
    features: z.array(ClassFeatureSchema).min(1).optional(),
    resources: z.array(ClassResourceSchema).min(1).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    checkUniqueIds(data.features ?? [], ctx, "features");
  });

const ClassToolChoiceSchema = z
  .object({
    count: z.number().int().min(1),
    from: z.array(z.string()),
  })
  .strict();

const ClassToolProficiencySchema = z
  .object({
    fixed: z.array(z.string()).min(1).optional(),
    choices: z.array(ClassToolChoiceSchema).min(1).optional(),
    notes: z.array(z.string()).min(1).optional(),
  })
  .strict();

/** Swapping known cantrips: when gaining a class level, or with `on` after every Long Rest (Wizard). */
const CantripReplacementSchema = z.object({
  fromLevel: CharacterLevelSchema,
  count: z.number().int().positive(),
  on: z.literal("long_rest").optional(),
}).strict();

const SubclassSpellcastingProgressionRowSchema = z.object({
  level: CharacterLevelSchema,
  cantrips: nonnegInt.optional(),
  prepared: nonnegInt.optional(),
  /** Spell-slot counts by spell level; trailing zeroes are omitted. */
  slots: z.array(nonnegInt).min(1).max(9).optional(),
}).strict().refine(
  (row) => row.cantrips != null || row.prepared != null || row.slots != null,
  "Empty subclass spellcasting progression rows must be omitted",
);

export const ClassSchema = z
  .object({
    ...compendiumEntryFields,
    descriptions: z.array(z.string().min(1)).min(1),
    hitDie: z.number().int().positive().optional(),
    startingWealth: z.number().min(0).optional(),
    primaryAbility: AbilityRequirementSchema.optional(),
    equipment: EquipmentSchema.optional(),
    multiclass: z.object({
      requirements: z.object({
        ability: AbilityRequirementSchema,
        /** 13 is the standard threshold. */
        minimum: z.number().int().min(1).max(30).optional(),
      }).strict(),
      skills: z.object({ choose: z.number().int().positive(), from: z.array(z.string()).optional() }).strict().optional(),
      armor: z.array(z.string()).min(1).optional(),
      weapons: z.array(z.string()).min(1).optional(),
      tools: ClassToolProficiencySchema.optional(),
      spellcasting: MulticlassSpellcastingSchema.optional(),
      exceptions: z.array(z.string().min(1)).min(1).optional(),
    }).strict().optional(),
    subclasses: z.object({
      level: CharacterLevelSchema,
      options: z.record(SUBCLASS_ID, z.union([
        z.string().min(1),
        z.object({
          name: z.string().min(1),
          spellcasting: z.object({
            ability: ABILITY,
            list: SpellListIdSchema,
            contribution: z.literal("third").optional(),
            cantripReplacement: CantripReplacementSchema.optional(),
            progression: z.array(SubclassSpellcastingProgressionRowSchema).min(1).superRefine((rows, ctx) => {
              const seen = new Set<number>();
              rows.forEach((row, index) => {
                if (seen.has(row.level)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Duplicate progression level ${row.level}`, path: [index, "level"] });
                seen.add(row.level);
              });
            }).optional(),
          }).strict().optional(),
        }).strict(),
      ]))
        .refine(isNonEmptyObject, "Subclass options must not be empty"),
    }).strict().optional(),
    choices: z.array(ClassChoiceSchema).min(1).optional(),
    weaponMasteryOptions: z.array(z.string().min(1)).min(1).optional(),
    spellLists: z.record(SpellListIdSchema, z.string().min(1)).optional(),
    proficiencies: z
      .object({
        savingThrows: z.array(ABILITY),
        skills: z
          .object({
            choose: nonnegInt,
            from: z.array(z.string()),
          })
          .strict(),
        armor: z.array(z.string()),
        weapons: z.array(z.string()),
        tools: ClassToolProficiencySchema
          .refine((v) => (v.fixed?.length ?? 0) + (v.choices?.length ?? 0) + (v.notes?.length ?? 0) > 0, "Empty tools must be omitted")
          .optional(),
      })
      .strict(),
    spellcasting: z
      .object({
        ability: ABILITY.optional(),
        list: SpellListIdSchema.optional(),
        slotRecovery: RECOVERY.optional(),
        cantripReplacement: CantripReplacementSchema.optional(),
        /** Other classes' lists this class may also pick its level 1+ spells from (Bard's Magical Secrets). */
        expandedLists: z.object({ fromLevel: CharacterLevelSchema, lists: z.array(SpellListIdSchema).min(1) }).strict().optional(),
        prepareNewSpells: z.boolean().optional(),
        prepareFromSpellbook: z.literal(true).optional(),
        preparedSpellChanges: RECOVERY.optional(),
        preparedSpellChangeLimit: z.number().int().positive().optional(),
        preparedFormula: z.object({
          classLevelDivisor: z.union([z.literal(1), z.literal(2)]).optional(),
          rounding: z.enum(["down", "up"]).optional(),
          minimum: z.number().int().positive().optional(),
        }).strict().optional(),
      })
      .strict().optional(),
    levels: z.array(ClassLevelSchema),
  })
  .strict()
  .superRefine((data, ctx) => {
    const seen = new Set<number>();
    for (let i = 0; i < data.levels.length; i++) {
      const n = data.levels[i]!.level;
      if (seen.has(n)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate level number ${n}`,
          path: ["levels", i, "level"],
        });
      }
      seen.add(n);
    }
    const subclassIds = new Set(Object.keys(data.subclasses?.options ?? {}));
    const featureIds = new Set<string>();
    const noteTemplateIds = new Set<string>();
    for (const [levelIndex, level] of data.levels.entries()) {
      for (const [featureIndex, feature] of (level.features ?? []).entries()) {
        if (feature.id) {
          if (featureIds.has(feature.id)) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Duplicate class feature id ${feature.id}`, path: ["levels", levelIndex, "features", featureIndex, "id"] });
          }
          featureIds.add(feature.id);
        }
        if (feature.subclass && !subclassIds.has(feature.subclass)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Unknown subclass ${feature.subclass}`, path: ["levels", levelIndex, "features", featureIndex, "subclass"] });
        }
        if (feature.noteTemplate) {
          if (noteTemplateIds.has(feature.noteTemplate.id)) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Duplicate note template id ${feature.noteTemplate.id}`, path: ["levels", levelIndex, "features", featureIndex, "noteTemplate", "id"] });
          }
          noteTemplateIds.add(feature.noteTemplate.id);
        }
      }
      for (const [resourceIndex, resource] of (level.resources ?? []).entries()) {
        if (resource.subclass && !subclassIds.has(resource.subclass)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Unknown subclass ${resource.subclass}`, path: ["levels", levelIndex, "resources", resourceIndex, "subclass"] });
        }
      }
    }
    const choiceIds = new Set<string>();
    for (const [choiceIndex, choice] of (data.choices ?? []).entries()) {
      if (choiceIds.has(choice.id)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Duplicate class choice id ${choice.id}`, path: ["choices", choiceIndex, "id"] });
      choiceIds.add(choice.id);
      const optionIds = new Set<string>();
      for (const [optionIndex, option] of choice.options.entries()) {
        if (optionIds.has(option.id)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Duplicate option id ${option.id}`, path: ["choices", choiceIndex, "options", optionIndex, "id"] });
        optionIds.add(option.id);
        for (const [featureIndex, featureId] of option.features.entries()) {
          if (!featureIds.has(featureId)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Unknown class feature ${featureId}`, path: ["choices", choiceIndex, "options", optionIndex, "features", featureIndex] });
        }
      }
    }
  });
