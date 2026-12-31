import type { ClassSpellSelection } from "@/domain/character/classSpellSelections";
import type { ProgressionReplacementEvent, ProgressionSelectionOccurrence } from "@beholden/shared/domain/progressionOwnership";
import type { LevelUpFeatSelection } from "@/views/character-creator/utils/CharacterCreatorTypes";
import type { ProficiencyMap } from "@/views/character/CharacterSheetTypes";

/** What an edited character already had when the editor opened, for comparing and preserving. */
export interface CreatorEditSummary {
  className: string;
  species: string;
  hitDie: number | null;
  hpCurrent: number | null;
  hpMax: number | null;
  hpProgressionHistory: unknown[];
  progressionRepairIssues: Array<{ code: string; message: string }>;
  hpBuildKey: string;
  characterRevision: number | null;
  existingClassSpellSelections: Record<string, ClassSpellSelection>;
  extraFeatIds: string[];
  invocationFeatIds: string[];
  existingSpells: Array<{ id?: string; name?: string; level?: number | null; classEntryId?: string | null; prepared?: boolean }>;
  existingInvocations: Array<{ id?: string; level?: number | null }>;
  existingAcquisitionLevels: Record<string, number | null>;
  preservedLevelUpFeats: LevelUpFeatSelection[];
  preservedLevelUpFeatOptions: Record<string, string[]>;
  /** Every class entry the character had, including any beyond the primary one this editor
   * exposes (FormState only tracks a single classId/level -- there's no UI for a second class
   * here). Submission needs this to put untouched classes back rather than silently dropping
   * them when it rebuilds characterData.classes from the form. */
  existingClasses: Array<{ id?: string; classId?: string | null; className?: string | null; level?: number; subclass?: string | null }>;
  existingSelectedFeatureNames: string[];
  existingProficiencies: Partial<ProficiencyMap>;
  progressionSelectionOccurrences: ProgressionSelectionOccurrence[];
  progressionReplacementEvents: ProgressionReplacementEvent[];
  progressionHpEffects: Array<{ sourceKey: string; multiplier: number; classEntryId?: string; classLevel?: number }>;
  /** The saved species and background, to tell whether the player changed either one. */
  original: { raceId: string; bgId: string };
  /** True for characters saved before background picks were stored. */
  backgroundChoicesUnsaved: boolean;
}
