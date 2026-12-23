import { reconcileCreatorHp } from "@beholden/shared/domain/progressionHp";
import React from "react";
import {
  abilityMod,
  calcHpMax,
  getCantripCount,
  getClassFeatureTable,
  getMaxSlotLevel,
  getPreparedSpellCount,
  usesFlexiblePreparedSpells,
  getSubclassLevel,
  tableValueAtLevel,
} from "@/views/character-creator/utils/CharacterCreatorUtils";
import { trimAcquiredIdsForLevel } from "@/domain/character/spellAcquisition";
import { deriveCreatorSheetFacts } from "@/views/character-creator/utils/CharacterCreatorDerivedStats";
import { parseAppliedClassFeatureEffects, parseAppliedSpeciesTraitEffects } from "@/views/character-creator/utils/CharacterCreatorClassFeatureUtils";
import { getOptionalGroups, resolvedScores, type FormState } from "@/views/character-creator/utils/CharacterCreatorFormUtils";
import type { useCreatorCompendiumCatalogs } from "@/views/character-creator/useCreatorCompendiumCatalogs";
import type { useCreatorSelectedCompendium } from "@/views/character-creator/useCreatorSelectedCompendium";
import type { CreatorEditSummary } from "@/views/character-creator/creatorEditSummary";

type Args = Pick<ReturnType<typeof useCreatorSelectedCompendium>,
  "classDetail" | "raceDetail" | "classCantrips" | "classSpells" | "classSpellOptionsLoaded"
> & Pick<ReturnType<typeof useCreatorCompendiumCatalogs>,
  "races"
> & {
  form: FormState;
  setForm: React.Dispatch<React.SetStateAction<FormState>>;
  isEditing: boolean;
  editSummaryFallback: CreatorEditSummary | null;
  creatorResolvedScores: ReturnType<typeof resolvedScores>;
  effectiveHitDie: number;
};

/** Keeps HP, AC and speed worked out, and drops picks the character's level no longer allows. */
export function useCreatorLevelLimits({
  form, setForm, isEditing, editSummaryFallback, creatorResolvedScores, effectiveHitDie, classDetail,
  raceDetail, classCantrips, classSpells, classSpellOptionsLoaded, races,
}: Args) {
  const previousComputedHp = React.useRef<string | null>(null);

  // Auto-calculate HP, AC, speed when class/race/scores change
  React.useEffect(() => {
    const hd = effectiveHitDie;
    const scores = creatorResolvedScores;
    const conMod = abilityMod(scores.con ?? 10);
    const physicalRolls = Array.from({ length: Math.max(0, form.level - 1) }, (_, index) => Number(form.creationHpRolls[String(index + 2)]));
    const physicalRollsComplete = physicalRolls.every((roll) => Number.isInteger(roll) && roll >= 1 && roll <= hd);
    const hp = form.creationHpMethod === "physical" && physicalRollsComplete
      ? Math.max(1, hd + conMod) + physicalRolls.reduce((sum, roll) => sum + Math.max(1, roll + conMod), 0)
      : calcHpMax(hd, form.level, conMod);
    const baseSpeed = raceDetail?.speed ?? races.find((race) => race.id === form.raceId)?.speed ?? 30;
    const classFeatureEffects = parseAppliedClassFeatureEffects(classDetail, form.level, form.subclass, form.chosenOptionals, form.chosenFeatureChoices);
    const speciesTraitEffects = parseAppliedSpeciesTraitEffects(raceDetail);
    const { ac, speed } = deriveCreatorSheetFacts({
      baseSpeed,
      level: form.level,
      scores,
      classFeatureEffects,
      speciesTraitEffects,
    });
    const hpStr = String(hp);
    const lastHp = previousComputedHp.current;
    previousComputedHp.current = hpStr;
    const acStr = String(ac);
    const speedStr = String(speed);
    setForm((f) => {
      const nextHp = !isEditing && f.creationHpMethod === "manual"
        ? f.hpMax
        : !isEditing && f.creationHpMethod === "physical" && !physicalRollsComplete
          ? f.hpMax
          : reconcileCreatorHp(f.hpMax, hpStr, lastHp, isEditing);
      return f.hpMax === nextHp && f.ac === acStr && f.speed === speedStr ? f : { ...f, hpMax: nextHp, ac: acStr, speed: speedStr };
    });
  }, [isEditing, effectiveHitDie, classDetail, raceDetail, races, form, creatorResolvedScores, setForm]);

  // Trim cantrips/spells that no longer fit once the level field (creation or edit-time) drops --
  // unlike invocations and level-up feats, nothing else caps these against the *current* count/max
  // spell level, so a lowered level otherwise leaves the character over-provisioned.
  React.useEffect(() => {
    if (!classDetail || !classSpellOptionsLoaded) return;
    const cantripCount = getCantripCount(classDetail, form.level, form.subclass);
    const scores = creatorResolvedScores;
    const spellAbility = String(classDetail.spellAbility ?? "").toLowerCase();
    const prepCount = getPreparedSpellCount(classDetail, form.level, form.subclass, scores[spellAbility as keyof typeof scores]);
    const maxSpellLevel = getMaxSlotLevel(classDetail, form.level, form.subclass);
    const usesSpellbook = classDetail.autolevels.some((autolevel) =>
      (autolevel.level ?? 0) <= form.level && autolevel.features.some((feature) =>
        (feature.choices ?? []).some((choice) => choice.kind === "spell" && choice.mode === "spellbook"),
      ),
    );
    const classCantripIds = new Set(classCantrips.map((spell) => spell.id));
    const classSpellById = new Map(classSpells.map((spell) => [spell.id, spell]));
    // When there's more to trim than fits, drop the most-recently-acquired first instead of
    // whatever happens to be last in the array -- uses the *original* loaded character's tags
    // (editSummaryFallback, set once at hydration, not live-updated), so this reflects real
    // acquisition history rather than incidental array order. Anything not in that history (added
    // this editing session) sorts as form.level, i.e. "just learned" -- trimmed first if over cap.
    const existingSpellLevelById = new Map((editSummaryFallback?.existingSpells ?? []).map((entry) => [entry.id, entry.level ?? form.level]));
    const levelOf = (id: string) => existingSpellLevelById.get(id) ?? form.level;
    setForm((f) => {
      // Only drop entries for not-currently-available ids once classCantrips/classSpells have
      // actually loaded -- both start empty while their async fetch is in flight (kicked off by
      // a separate effect keyed on the same classDetail change), so filtering against them before
      // they resolve would misread "not loaded yet" as "not available" and wipe every real
      // cantrip/spell the character already has. Count-based trimming below doesn't have this
      // problem since it doesn't depend on the lists having loaded.
      const filteredCantrips = classCantrips.length > 0
        ? f.chosenCantrips.filter((id) => classCantripIds.has(id))
        : f.chosenCantrips;
      const nextCantrips = filteredCantrips.length > cantripCount
        ? [...filteredCantrips].sort((a, b) => levelOf(a) - levelOf(b)).slice(0, cantripCount)
        : filteredCantrips;
      const filteredSpells = classSpells.length > 0
        ? f.chosenSpells.filter((id) => {
            const spell = classSpellById.get(id);
            const level = Number(spell?.level ?? 0);
            return Boolean(spell) && level > 0 && level <= maxSpellLevel;
          })
        : f.chosenSpells;
      // A spellbook is accumulated knowledge, not the currently prepared list. Down-leveling may
      // remove spells learned above the target level, but must never truncate the remaining book
      // to the prepared-spell allowance.
      const nextSpells = usesFlexiblePreparedSpells(classDetail)
        ? f.chosenSpells
        : trimAcquiredIdsForLevel(filteredSpells, levelOf, form.level, usesSpellbook ? null : prepCount);
      const sameArray = (a: string[], b: string[]) => a.length === b.length && a.every((id, index) => id === b[index]);
      if (sameArray(nextCantrips, f.chosenCantrips) && sameArray(nextSpells, f.chosenSpells)) return f;
      return { ...f, chosenCantrips: nextCantrips, chosenSpells: nextSpells };
    });
  }, [classDetail, classSpellOptionsLoaded, classCantrips, classSpells, form, creatorResolvedScores, editSummaryFallback, setForm]);

  // Trim invocations down to the current level's count when it exceeds the allowance -- the
  // eligibility sanitizer (useCharacterCreatorSanitizers.ts) only drops entries that no longer
  // individually qualify, it doesn't cap by count, so a level-down could otherwise leave more
  // invocations selected than the new level allows even though each one still qualifies. Same
  // level-aware drop-most-recent-first logic as the cantrip/spell trim above.
  React.useEffect(() => {
    if (!classDetail) return;
    const invocTableForTrim = getClassFeatureTable(classDetail, "Invocation", form.level, form.subclass);
    const invocCountForTrim = invocTableForTrim.length > 0 ? tableValueAtLevel(invocTableForTrim, form.level) : 0;
    const existingInvocationLevelById = new Map((editSummaryFallback?.existingInvocations ?? []).map((entry) => [entry.id, entry.level ?? form.level]));
    const invocationLevelOf = (id: string) => existingInvocationLevelById.get(id) ?? form.level;
    setForm((f) => {
      if (f.chosenInvocations.length <= invocCountForTrim) return f;
      const nextInvocations = [...f.chosenInvocations].sort((a, b) => invocationLevelOf(a) - invocationLevelOf(b)).slice(0, invocCountForTrim);
      return { ...f, chosenInvocations: nextInvocations };
    });
  }, [classDetail, form, editSummaryFallback, setForm]);

  // Clear subclass / optional-group picks (Pact Boon, Fighting Style, etc.) once level drops below
  // the level that grants them -- mirrors the invocation-eligibility sanitizer above, so a
  // level-down can't leave subclass features active past what the level actually qualifies for.
  React.useEffect(() => {
    if (!classDetail) return;
    const subclassLevel = getSubclassLevel(classDetail);
    const needsSubclassClear = Boolean(form.subclass) && subclassLevel != null && form.level < subclassLevel;
    const validOptionalNames = new Set(
      getOptionalGroups(classDetail, form.level).flatMap((group) => group.features.flatMap((feature) => feature.selectionNames))
    );
    setForm((f) => {
      const nextSubclass = needsSubclassClear ? "" : f.subclass;
      const nextOptionals = f.chosenOptionals.filter((name) => validOptionalNames.has(name));
      if (nextSubclass === f.subclass && nextOptionals.length === f.chosenOptionals.length) return f;
      return { ...f, subclass: nextSubclass, chosenOptionals: nextOptionals };
    });
  }, [classDetail, form.level, form.subclass, setForm]);
}
