import * as z from "zod/mini";
import { stripCharacterBuildViews } from "./characterBuild";

export const CHARACTER_EXPORT_FORMAT = "beholden.character" as const;
export const CHARACTER_EXPORT_VERSION = 2 as const;

export const CharacterExportPortraitSchema = z.strictObject({
  mimeType: z.enum(["image/png", "image/jpeg", "image/webp", "image/gif"]),
  base64: z.string().check(
    z.minLength(4),
    z.maxLength(14_000_000),
    z.regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/),
  ),
});
export type CharacterExportPortrait = z.infer<typeof CharacterExportPortraitSchema>;

const AbilityKeySchema = z.enum(["str", "dex", "con", "int", "wis", "cha"]);
const AbilityScoreSchema = z.nullable(z.int().check(z.minimum(1), z.maximum(30)));
const AbilityBonusSchema = z.optional(z.int().check(z.minimum(-30), z.maximum(30)));

const CharacterExportConditionSchema = z.looseObject({
  key: z.string().check(z.trim(), z.minLength(1), z.maxLength(64)),
  casterId: z.optional(z.nullable(z.string().check(z.trim(), z.minLength(1), z.maxLength(160)))),
  hexAbility: z.optional(AbilityKeySchema),
  concentrationId: z.optional(z.nullable(z.string().check(z.trim(), z.minLength(1), z.maxLength(160)))),
  expiresAtRound: z.optional(z.nullable(z.int().check(z.minimum(1), z.maximum(100_000)))),
});

const CharacterExportOverridesSchema = z.strictObject({
  tempHp: z.int(),
  acBonus: z.int(),
  hpMaxBonus: z.int(),
  inspiration: z.optional(z.boolean()),
  abilityScores: z.optional(z.strictObject({
    str: AbilityBonusSchema,
    dex: AbilityBonusSchema,
    con: AbilityBonusSchema,
    int: AbilityBonusSchema,
    wis: AbilityBonusSchema,
    cha: AbilityBonusSchema,
  })),
  permanent: z.optional(z.strictObject({
    acBonus: z.optional(z.boolean()),
    hpMaxBonus: z.optional(z.boolean()),
    abilityScores: z.optional(z.boolean()),
  })),
});

/** Portable character state. Account, campaign, revision, timestamp, and image URLs are excluded. Portrait bytes are optional export metadata. */
const CharacterExportV2CharacterSchema = z.object({
  name: z.string().check(z.trim(), z.minLength(1)),
  playerName: z.optional(z.string()),
  ruleset: z.enum(["5e", "5.5e"]),
  className: z.string(),
  species: z.string(),
  level: z.int().check(z.minimum(1), z.maximum(20)),
  hpMax: z.int().check(z.nonnegative()),
  hpCurrent: z.int().check(z.nonnegative()),
  ac: z.int(),
  speed: z.int().check(z.nonnegative()),
  strScore: AbilityScoreSchema,
  dexScore: AbilityScoreSchema,
  conScore: AbilityScoreSchema,
  intScore: AbilityScoreSchema,
  wisScore: AbilityScoreSchema,
  chaScore: AbilityScoreSchema,
  color: z.nullable(z.string()),
  derivedHpMax: z.optional(z.nullable(z.int().check(z.positive()))),
  derivedSpeed: z.optional(z.nullable(z.int().check(z.nonnegative()))),
  characterData: z.nullable(z.record(z.string(), z.unknown())),
  isActive: z._default(z.boolean(), true),
  conditions: z.optional(z.array(CharacterExportConditionSchema).check(z.maxLength(100))),
  overrides: z.optional(CharacterExportOverridesSchema),
  deathSaves: z.optional(z.strictObject({
    success: z.int().check(z.minimum(0), z.maximum(3)),
    fail: z.int().check(z.minimum(0), z.maximum(3)),
  })),
  sharedNotes: z.optional(z.string().check(z.maxLength(200_000))),
});

export const CharacterExportV2Schema = z.strictObject({
  format: z.literal(CHARACTER_EXPORT_FORMAT),
  version: z.literal(CHARACTER_EXPORT_VERSION),
  exportedAt: z.iso.datetime(),
  character: CharacterExportV2CharacterSchema,
  portrait: z.optional(CharacterExportPortraitSchema),
});

export type CharacterExportV2 = z.infer<typeof CharacterExportV2Schema>;

export function buildCharacterExportV2(character: unknown, exportedAt = new Date().toISOString()): CharacterExportV2 {
  if (character && typeof character === "object" && (character as Record<string, any>).characterData?.characterBuild) {
    character = { ...character, characterData: stripCharacterBuildViews((character as Record<string, any>).characterData) };
  }
  return CharacterExportV2Schema.parse({
    format: CHARACTER_EXPORT_FORMAT,
    version: CHARACTER_EXPORT_VERSION,
    exportedAt,
    character,
  });
}
