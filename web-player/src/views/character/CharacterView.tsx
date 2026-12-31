import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { useMemo } from "react";
import { addSheetFeat, removeSheetFeat } from "@beholden/shared/domain/featOrigins";
import { useParams } from "react-router-dom";
import { C } from "@/lib/theme";
import { Wrap } from "@/views/character/CharacterViewParts";
import { buildCharacterViewDerivedState } from "@/views/character/CharacterViewDerivedState";
import { useCompendiumMonster } from "@/views/character/creatures/CharacterCompendiumMonsterHooks";
import { normalizeSpellTrackingKey } from "@/views/character/CharacterSheetUtils";
import type { CharacterData } from "@/views/character/CharacterSheetTypes";
import { getPolymorphConditionData } from "@/views/character/CharacterViewHelpers";
import { useCharacterData } from "@/views/character/state/useCharacterData";
import { buildCharacterRuntimeActions } from "@/views/character/combat/CharacterViewCombatActions";
import { buildCharacterHpActions } from "@/views/character/combat/CharacterViewHpActions";
import { useCreatureStatSync } from "@/views/character/creatures/useCreatureStatSync";
import { useCharacterSyncEffects } from "@/views/character/state/useCharacterSyncEffects";
import { useCharacterPolymorphControls } from "@/views/character/creatures/useCharacterPolymorphControls";
import type { CharacterCombatPanelsProps } from "@/views/character/combat/CharacterCombatPanels";
import { useSpellConditions } from "@beholden/shared/domain/compendium/useSpellConditions";
import { api } from "@/services/api";
import { hasIncapacitatingCondition } from "@beholden/shared/domain";
import { getExhaustionD20Penalty } from "@/views/character/combat/CharacterExhaustion";
import { useCharacterLiveUpdates } from "@/views/character/state/useCharacterLiveUpdates";
import { useCharacterViewUiState, useCharacterViewUiSync } from "@/views/character/useCharacterViewUiState";
import { useCharacterViewNotes } from "@/views/character/notes/useCharacterViewNotes";
import { PlayerMentions } from "@/views/binder/PlayerMentions";
import { usePlayerBinder } from "@/views/binder/usePlayerBinder";
import { CharacterViewLayout } from "@/views/character/CharacterViewLayout";

export function CharacterView() {
  const translateUi = useUiTranslation("playerUi");
  const { id } = useParams<{ id: string }>();
  const ui = useCharacterViewUiState();
  const data = useCharacterData(id);
  const {
    char, setChar, classDetail, classSelections, raceDetail, backgroundDetail, bgOriginFeatDetail,
    raceFeatDetail, classFeatDetails, levelUpFeatDetails, extraFeatDetails,
    invocationDetails, detailsReady, loading, error, fetchChar, refreshChar, characterData, primaryClassEntry,
  } = data;
  const handlePortraitSelected = useCharacterViewUiSync({ id, char, characterData, setChar, ui });
  const live = useCharacterLiveUpdates(id, fetchChar, ui.setConcentrationAlert);
  // What the mentions in this sheet's notes may open. Without a Binder there is nothing to read.
  const { data: mentionBinder } = usePlayerBinder(char?.binderIdentity ? char.id : null);
  const polymorphControls = useCharacterPolymorphControls(ui.polymorphDrawerOpen);
  const polymorphCondition = getPolymorphConditionData(char?.conditions);
  const polymorphMonsterState = useCompendiumMonster(
    polymorphCondition?.polymorphMonsterId ?? null,
    polymorphCondition?.polymorphMonsterRuleset ?? char?.ruleset,
    "Failed to load transformed form.",
  );

  const spellConditions = useSpellConditions(api, char?.ruleset);

  const derived = useMemo(() => !loading && !error && char
    ? buildCharacterViewDerivedState({
        char,
        classDetail,
        classSelections,
        raceDetail,
        backgroundDetail,
        bgOriginFeatDetail,
        raceFeatDetail,
        classFeatDetails,
        levelUpFeatDetails,
        extraFeatDetails,
        invocationDetails,
        subclass: primaryClassEntry?.subclass ?? null,
        polymorphCondition,
        polymorphMonsterState,
        spellConditions,
      })
    : null,
    [
      loading, error, char, classDetail, classSelections, raceDetail, backgroundDetail, bgOriginFeatDetail,
      raceFeatDetail, classFeatDetails, levelUpFeatDetails, extraFeatDetails,
      invocationDetails, primaryClassEntry?.subclass, polymorphCondition, polymorphMonsterState, spellConditions,
    ],
  );
  useCharacterSyncEffects({
    char,
    setChar,
    refreshChar,
    // An active condition may set AC (Mage Armor). Until the compendium says which ones do, hold the
    // AC back rather than tell the DM a number that is too low.
    syncedAcValue: derived && (spellConditions || !char?.conditions?.length)
      ? derived.effectiveAc - (derived.overrides?.acBonus ?? 0)
      : null,
    // Feats, species and class features change these numbers and load separately. Until every one of
    // them has arrived nothing is sent, so the DM never sees (or heals to) a half-counted maximum.
    syncedHpMaxValue: derived && detailsReady ? derived.effectiveHpMax - (derived.overrides?.hpMaxBonus ?? 0) : null,
    syncedSpeedValue: derived?.effectiveSpeed ?? null,
  });

  const currentDataForActions = (derived?.currentCharacterData ?? characterData ?? {}) as CharacterData;
  const notes = useCharacterViewNotes({
    char,
    setChar,
    currentCharacterData: currentDataForActions,
    ui,
    reload: fetchChar,
  });
  useCreatureStatSync({ char, derived: detailsReady ? derived : null, save: notes.saveCharacterData });

  if (loading) return <Wrap><p style={{ color: C.muted }}>{translateUi("Loading…")}</p></Wrap>;
  if (error || !char || !derived) {
    return <Wrap><p style={{ color: C.red }}>{error ?? "Character not found."}</p></Wrap>;
  }

  const currentData = derived.currentCharacterData;
  const forcedPreparedSpellKeys = new Set(
    derived.grantedSpellData.spells
      .filter((spell) => spell.mode === "always_prepared")
      .map((spell) => normalizeSpellTrackingKey(spell.spellName))
      .filter((key): key is string => Boolean(key)),
  );
  const runtime = buildCharacterRuntimeActions({
    char,
    setChar,
    classDetail,
    spellSlotState: derived.spellSlotState,
    classSpellcastingStates: derived.classSpellcastingStates,
    raceDetail,
    currentCharacterData: currentData,
    classResourcesWithSpellCasts: derived.classResourcesWithSpellCasts,
    hitDicePools: derived.hitDicePools,
    inventory: derived.inventory,
    inventoryRev: char.inventoryRev,
    spellStateRev: char.spellStateRev,
    effectiveHpMaxWithoutOverrides: derived.effectiveHpMaxWithoutOverrides,
    effectiveHpMax: derived.effectiveHpMax,
    effectiveAc: derived.effectiveAc,
    overrides: derived.overrides,
    polymorphCondition,
    saveCharacterData: notes.saveCharacterData,
    setXpPopupOpen: ui.setXpPopupOpen,
    setDsSaving: ui.setDsSaving,
    setCondSaving: ui.setCondSaving,
    fetchChar,
    setPolymorphApplyingId: ui.setPolymorphApplyingId,
    setPolymorphDrawerOpen: ui.setPolymorphDrawerOpen,
    preparedSpellLimit: derived.preparedSpellLimit,
    usesFlexiblePreparedList: derived.usesFlexiblePreparedList,
    preparedSpells: derived.preparedSpells,
    forcedPreparedSpellKeys,
    normalizeSpellTrackingKey,
    reactionUsed: live.combatStatus?.usedReaction ?? null,
    toggleReaction: live.combatStatus ? live.toggleReaction : null,
  });
  const hpActions = buildCharacterHpActions({
    hpAmount: ui.hpAmount,
    setHpAmount: ui.setHpAmount,
    setLastRoll: ui.setLastRoll,
    flashRef: ui.flashRef,
    hpInputRef: ui.hpInputRef,
    setHpError: ui.setHpError,
    setHpSaving: ui.setHpSaving,
    setConcentrationAlert: ui.setConcentrationAlert,
    char,
    setChar,
  });

  const handleAddFeat = async (feat: { id: string; name: string }, abilityChoices: string[]) => {
    const next = addSheetFeat(currentData, feat.id, abilityChoices, char.level);
    if (next === currentData) return;
    await notes.saveCharacterData({ extraFeatIds: next.extraFeatIds, extraFeatAbilityChoices: next.extraFeatAbilityChoices,
      progressionSelectionOccurrences: next.progressionSelectionOccurrences, ...(next.characterBuild ? { characterBuild: next.characterBuild } : {}) },
      char.updatedAt !== undefined ? { expectedCharacterRevision: char.updatedAt } : {});
  };
  const handleRemoveExtraFeat = async (featId: string) => {
    const next = removeSheetFeat(currentData, featId);
    if (next === currentData) return;
    await notes.saveCharacterData({ extraFeatIds: next.extraFeatIds, extraFeatAbilityChoices: next.extraFeatAbilityChoices,
      progressionSelectionOccurrences: next.progressionSelectionOccurrences, ...(next.characterBuild ? { characterBuild: next.characterBuild } : {}) },
      char.updatedAt !== undefined ? { expectedCharacterRevision: char.updatedAt } : {});
  };

  const exhaustion = currentData.exhaustion ?? 0;
  const combatProps = {
    ruleset: char.ruleset,
    effectiveAc: derived.transformedCombatStats?.effectiveAc ?? derived.effectiveAc,
    speed: derived.transformedCombatStats?.speed ?? derived.effectiveSpeed,
    movementModes: derived.transformedCombatStats?.movementModes ?? derived.movementModes,
    level: char.level,
    initiativeAdvantage: derived.initiativeAdvantage,
    initiativeBonus: (derived.transformedCombatStats?.initiativeBonus ?? derived.initiativeBonus)
      - getExhaustionD20Penalty(char.ruleset, exhaustion),
    strScore: derived.transformedCombatStats?.strScore ?? derived.scores.str,
    dexScore: derived.transformedCombatStats?.dexScore ?? derived.scores.dex,
    chaScore: derived.scores.cha,
    intScore: derived.scores.int,
    wisScore: derived.scores.wis,
    conScore: derived.scores.con,
    pb: derived.transformedCombatStats?.pb ?? derived.pb,
    passivePerc: derived.transformedCombatStats?.passivePerc ?? derived.passivePerc,
    accentColor: derived.accentColor,
    inventory: derived.inventory,
    classFeaturesList: derived.classFeaturesList,
    prof: derived.prof,
    parsedFeatureEffects: derived.parsedFeatureEffects,
    nonProficientArmorPenalty: derived.nonProficientArmorPenalty,
    hasDisadvantage: derived.hasDisadvantage,
    rageDamageBonus: derived.rageDamageBonus,
    unarmedRageDamageBonus: derived.unarmedRageDamageBonus,
    rageActive: derived.rageActive,
    activeConditionKeys: char.conditions?.map((condition) => condition.key),
    exhaustion,
    showActions: !polymorphCondition,
    reactionUsed: live.combatStatus?.usedReaction ?? false,
    onToggleReaction: live.combatStatus ? live.toggleReaction : null,
    incapacitated: hasIncapacitatingCondition(char.conditions),
  } satisfies CharacterCombatPanelsProps;

  return (
    <PlayerMentions binder={mentionBinder}>
    <CharacterViewLayout model={{
      char,
      data,
      derived,
      ui,
      notes,
      runtime,
      hpActions,
      live,
      polymorphControls,
      polymorphCondition,
      polymorphMonsterState,
      combatProps,
      handlePortraitSelected,
      handleAddFeat,
      handleRemoveExtraFeat,
      applyPolymorphSelf: runtime.applyPolymorphSelf,
    }} />
    </PlayerMentions>
  );
}
