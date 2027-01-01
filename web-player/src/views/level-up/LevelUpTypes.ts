import type { ParsedFeatChoiceLike, ParsedFeatDetailLike } from "@/views/character-creator/utils/FeatChoiceTypes";
import type { PreparedSpellProgressionTable } from "@/types/preparedSpellProgression";
import type { CharacterClassEntry } from "@/views/character/CharacterSheetTypes";

interface AutoLevel {
  level: number;
  scoreImprovement: boolean;
  slots: number[] | null;
  features: { id?: string; pactBoon?: "blade" | "chain" | "tome" | "talisman"; progressionRole?: "ability_score_improvement" | "spellcasting"; name: string; text: string; optional: boolean; subclass?: string | null; requiresSelection?: { choiceId: string; option: string } | null; effects?: unknown[]; replacesSpellChoices?: string[]; noteTemplate?: { id: string; title: string; text: string } | null; choices?: import("@/views/character-creator/utils/CharacterCreatorClassCoreUtils").CreatorFeatureLike["choices"]; talent?: import("@/views/character-creator/utils/CharacterCreatorClassCoreUtils").CreatorFeatureLike["talent"]; preparedSpellProgression?: PreparedSpellProgressionTable[]; hidden?: boolean }[];
  counters: { name: string; value: number | "unlimited"; reset: string }[];
}

export interface LevelUpClassDetail {
  weaponMasteryOptions?: string[];
  id: string;
  name: string;
  hd: number | null;
  spellLists?: Record<string, string>;
  proficiencies?: { weapons?: string[] };
  choices?: Array<{ id: string; name: string; replacementKind?: "fighting_style" | "pact_boon"; options: Array<{ id: string; name: string; features: string[] }> }>;
  autolevels: AutoLevel[];
  multiclass?: {
    requirements: { ability: import("@/domain/character/multiclassEligibility").MulticlassAbilityRequirement; minimum?: number };
    skills?: { choose: number; from?: string[] };
    armor?: string[];
    weapons?: string[];
    tools?: { fixed?: string[]; choices?: Array<{ count: number; from: string[] }>; notes?: string[] };
    spellcasting?: { progression: "full" | "half" | "third" | "pact"; rounding?: "down" | "up" };
  };
  spellAbility?: string | null;
  slotsReset?: string | null;
  cantripReplacement?: { fromLevel: number; count: number; on?: "long_rest" };
  expandedLists?: { fromLevel: number; lists: string[] };
  prepareNewSpells?: boolean;
  preparedSpellFormula?: { classLevelDivisor?: 1 | 2; rounding?: "down" | "up"; minimum?: number } | null;
  subclassDetails?: Record<string, string | { name: string; spellcasting?: { ability: string; list: string; cantripReplacement?: { fromLevel: number; count: number; on?: "long_rest" }; progression?: Array<{ level: number; cantrips?: number; prepared?: number; slots?: number[] }> } }>;
}

export interface LevelUpSpellSummary {
  id: string;
  name: string;
  level?: number | null;
  text?: string | null;
  check?: string | null;
  rolls?: Array<{ effect?: string | string[] | null }>;
  prerequisite?: import("@/views/character/CharacterSheetUtils").ClassTalentPrerequisite | null;
  /** Which talent list it is from (invocation, infusion, ...); absent for spells. */
  kind?: string | null;
  repeatable?: boolean;
}

export interface LevelUpFeatSummary {
  minimumLevel?: number | null;
  id: string;
  name: string;
  category?: string | null;
  repeatable?: boolean;
  noneOfFeats?: string[];
}


export type LevelUpFeatDetail = ParsedFeatDetailLike<ParsedFeatChoiceLike> & { id: string };

export interface LevelUpCharacter {
  id: string;
  name: string;
  ruleset: "5e" | "5.5e";
  className: string;
  level: number;
  hpMax: number;
  hpCurrent: number;
  updatedAt?: number;
  strScore: number | null;
  dexScore: number | null;
  conScore: number | null;
  intScore: number | null;
  wisScore: number | null;
  chaScore: number | null;
  characterData: {
    classes?: CharacterClassEntry[];
    xp?: number;
    chosenLevelUpFeats?: Array<{ level: number; featId?: string | null; type?: "asi" | "feat"; abilityBonuses?: Record<string, number> }>;
    chosenCantrips?: string[];
    chosenSpells?: string[];
    chosenInvocations?: string[];
    classSpellSelections?: Record<string, { chosenCantrips?: string[]; chosenSpells?: string[]; chosenInvocations?: string[] }>;
    chosenFeatOptions?: Record<string, string[]>;
    chosenFeatureChoices?: Record<string, string[]>;
    chosenOptionals?: string[];
    extraFeatIds?: string[];
    acquisitionLevels?: Record<string, number | null>;
    proficiencies?: {
      spells?: Array<{ id?: string; name: string; source: string; level?: number | null }>;
      invocations?: Array<{ id?: string; name: string; source: string; level?: number | null }>;
      skills?: Array<{ name: string; source: string }>;
      expertise?: Array<{ name: string; source: string }>;
      [k: string]: unknown;
    };
    [k: string]: unknown;
  } | null;
}

export type AsiMode = "asi" | "feat" | null;
export type HpChoice = "roll" | "average" | "manual" | null;

export interface LevelUpSpellListChoiceEntry {
  key: string;
  title: string;
  count: number;
  options: string[];
  sourceLabel?: string | null;
  note?: string | null;
}

export interface LevelUpResolvedSpellChoiceEntry {
  key: string;
  title: string;
  sourceLabel?: string | null;
  count: number;
  level: number | null;
  maxLevel?: number | null;
  note?: string | null;
  linkedTo?: string | null;
  listNames: string[];
  schools?: string[];
  includeCantrips?: boolean;
  ritualOnly?: boolean;
  damageOnly?: boolean;
  attackOnly?: boolean;
  allowedSpellIds?: string[];
  grantsSpell?: boolean;
}

export type { InvocationFeatChoiceEntry } from "@/domain/character/invocationFeatChoices";
