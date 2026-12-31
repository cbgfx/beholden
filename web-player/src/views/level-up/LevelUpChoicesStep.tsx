import { Select } from "@/ui/Select";
import { readClassSpellSelection } from "@/domain/character/classSpellSelections";
import { levelUpConstitutionHp } from "@beholden/shared/domain/progressionHp";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { C } from "@/lib/theme";
import { normalizeSpellTrackingKey } from "@/views/character/CharacterSheetUtils";
import {
  AsiAbilityGrid,
  ChoiceBtn,
  ExclusiveChoiceReplacementSection,
  ExpertiseReplacementSection,
  ExpertiseSelectionSection,
  FeatSelectionSection,
  LevelUpHpSection,
  Section,
} from "@/views/level-up/LevelUpParts";
import { LevelUpChoicesSection, LevelUpSubclassSection } from "@/views/level-up/LevelUpSections";
import type { LevelUpCharacter, LevelUpWorkflow } from "./useLevelUpWorkflow";

/** Step 2: hit points, ability scores or a feat, and every choice the level grants. */
export function LevelUpChoicesStep({ char, model }: { char: LevelUpCharacter; model: LevelUpWorkflow }) {
  const translateUi = useUiTranslation("playerUi");
  const accentColor = C.accentHl;
  const {
    nextLevel, targetClassKey, subclass, setSubclass, setChosenCantrips, setChosenSpells,
    setChosenInvocations, chosenExpertise, setChosenExpertise, chosenFeatureChoices, setChosenFeatureChoices,
    chosenFeatId, setChosenFeatId, classCantrips, classSpells, classInvocations, invocationReplacementIndex,
    setInvocationReplacementIndex, cantripReplacementIndex, setCantripReplacementIndex, hpChoice, canReplaceSpell, spellReplacementId, setSpellReplacementId,
    physicalDieResult, setPhysicalDieResult, manualHp, setManualHp, asiMode, setAsiMode, asiStats,
    chosenFeatDetail, featSearch, setFeatSearch, chosenFeatOptions, setChosenFeatOptions, hd, conMod,
    hpAverage, usesFlexiblePreparedSpellsModel, classChoiceGroups, isAsiLevel, subclassOptions,
    showSubclassChoice, subclassOverview, selectedSubclassFeatures, cantripCount, invocCount, prepCount,
    maxSpellLevel, spellcaster, expertiseChoices, expertiseSkills, expertiseReplacementChoices,
    fightingStyleReplacementChoice, pactBoonReplacementChoice, proficientSkills, existingExpertise,
    featChoiceEntries, featSpellListChoices, featResolvedSpellChoices, classFeatureResolvedSpellChoices,
    cantripReplacementCount, classFeatureProficiencyChoices, classFeatureSkillKeys, classFeatureToolKeys,
    classFeatureLanguageKeys, classFeatureSaveKeys, preparedSpellProgressionGrantedKeys,
    invocationResolvedSpellChoices, invocationFeatChoices, allowedInvocationIds, featSpellChoiceOptions,
    classFeatureSpellChoiceOptions, invocationSpellChoiceOptions, growthOptionEntriesByKey, hpGain,
    featAbilityBonuses, featAbilityMaximums, featHpBonus, baseScores, featChoiceOptionsByKey,
    cantripChoiceCount, spellChoiceCount, invocationChoiceCount,
    displayedChosenCantrips, displayedChosenSpells, displayedChosenInvocations, lockedCantripIds,
    lockedSpellIds, lockedInvocationIds, lockedInvocationSelectionIds, maneuverChoiceEntries,
    planChoiceEntries, progressionTableChoiceEntries, globallyChosenSpellChoiceIds,
    globallyChosenSpellChoiceNames, invocationGrantedFeatChoices, allExtraSelectionsValid,
    filteredFeatSummaries, featPrereqsMet, featRepeatableValid, availableCantripChoices,
    availableSpellChoices, availableInvocationChoices, toggleAsiPoint, clearAsi, toggleSelection,
    toggleMultiChoice, resetHpToAverage, rollHp, chooseHpManual,
  } = model;

  return (
    <>
      <LevelUpHpSection
        nextLevel={nextLevel}
        hd={hd}
        conMod={conMod}
        hpChoice={hpChoice}
        hpAverage={hpAverage}
        physicalDieResult={physicalDieResult}
        manualHp={manualHp}
        constitutionHpAdjustment={levelUpConstitutionHp({ constitution: char.conScore ?? 10, nextLevel, mode: asiMode, asi: asiStats, feat: featAbilityBonuses, featMaximum: featAbilityMaximums.con }).adjustment}
        hpGain={hpGain}
        featHpBonus={featHpBonus}
        hpMax={char.hpMax}
        accentColor={accentColor}
        onChooseAverage={resetHpToAverage}
        onChooseRoll={rollHp}
        onChooseManual={chooseHpManual}
        onManualChange={setManualHp}
        onPhysicalDieChange={(value) => {
          const die = value === "" ? null : Number(value);
          const valid = die != null && Number.isInteger(die) && die >= 1 && die <= hd ? die : null;
          setPhysicalDieResult(valid);
          if (valid != null) setManualHp(String(Math.max(1, valid + conMod)));
        }}
      />

      {/* ── ASI ── */}
      {isAsiLevel && (
        <Section title={translateUi("Ability Score Improvement")} accent={accentColor}>
          <div style={{ fontSize: "var(--fs-small)", color: C.muted, marginBottom: 12 }}>
            {translateUi("+2 to one ability score, +1 to two different scores, or take a feat.")}
          </div>

          {/* Mode selection */}
          <div style={{ display: "flex", gap: 8, marginBottom: 14, flexWrap: "wrap" }}>
            {(["asi", "feat"] as const).map((m) => (
              <ChoiceBtn
                key={m}
                active={asiMode === m}
                onClick={() => { clearAsi(); setAsiMode(m); }}
              >
                {m === "asi" ? translateUi("Improve Abilities") : translateUi("Take a Feat")}
              </ChoiceBtn>
            ))}
          </div>

          {asiMode && asiMode !== "feat" && (
            <AsiAbilityGrid
              baseScores={baseScores}
              asiStats={asiStats}
              accentColor={accentColor}
              onToggle={(key) => toggleAsiPoint(key, asiMode)}
            />
          )}

          {asiMode === "feat" && (
            <FeatSelectionSection
              accentColor={accentColor}
              featSearch={featSearch}
              onFeatSearchChange={setFeatSearch}
              chosenFeatId={chosenFeatId}
              filteredFeatSummaries={filteredFeatSummaries}
              onChooseFeat={(featId) => {
                setChosenFeatId(featId);
                setChosenFeatOptions((previous) => Object.fromEntries(Object.entries(previous).filter(([key]) => !key.startsWith(`levelupfeat:${nextLevel}:${chosenFeatId}:`))));
              }}
              chosenFeatDetail={chosenFeatDetail}
              featPrereqsMet={featPrereqsMet}
              featRepeatableValid={featRepeatableValid}
              featChoiceEntries={featChoiceEntries}
              featChoiceOptionsByKey={featChoiceOptionsByKey}
              featSpellChoiceOptions={featSpellChoiceOptions}
              chosenFeatOptions={chosenFeatOptions}
              nextLevel={nextLevel}
              onToggleFeatOption={(choiceKey, option, count) =>
                toggleMultiChoice(choiceKey, option, count, setChosenFeatOptions)
              }
            />
          )}
        </Section>
      )}

      {expertiseChoices.length > 0 && (
        <Section title={translateUi("Expertise at Level {{value1}}", { value1: nextLevel })} accent={accentColor}>
          <ExpertiseSelectionSection
            accentColor={accentColor}
            expertiseChoices={expertiseChoices}
            chosenExpertise={chosenExpertise}
            proficientSkills={expertiseSkills}
            existingExpertise={existingExpertise}
            onToggleExpertise={(choiceKey, skill, count) =>
              toggleMultiChoice(choiceKey, skill, count, setChosenExpertise)
            }
          />
        </Section>
      )}

      {expertiseReplacementChoices.length > 0 && (
        <Section title={translateUi("Expertise Replacement at Level {{value1}} (optional)", { value1: nextLevel })} accent={accentColor}>
          <ExpertiseReplacementSection
            accentColor={accentColor}
            replacementChoices={expertiseReplacementChoices}
            chosenExpertise={chosenExpertise}
            proficientSkills={proficientSkills}
            existingExpertise={existingExpertise}
            onToggleExpertise={(choiceKey, skill, count) =>
              toggleMultiChoice(choiceKey, skill, count, setChosenExpertise)
            }
          />
        </Section>
      )}

      {(fightingStyleReplacementChoice || pactBoonReplacementChoice) && <details style={{ marginBottom: 20 }}>
        <summary style={{ cursor: "pointer", marginBottom: 12 }}>{translateUi("Optional replacements")}</summary>
      {fightingStyleReplacementChoice && fightingStyleReplacementChoice.options.length > 0 && (
        <Section title={translateUi("Fighting Style at Level {{value1}}", { value1: nextLevel })} accent={accentColor}>
          <ExclusiveChoiceReplacementSection
            accentColor={accentColor}
            title={translateUi("Optionally replace your Fighting Style")}
            choice={fightingStyleReplacementChoice}
            chosenFeatureChoices={chosenFeatureChoices}
            onSelect={(choiceKey, optionId) => setChosenFeatureChoices((prev) => ({ ...prev, [choiceKey]: [optionId] }))}
          />
        </Section>
      )}

      {pactBoonReplacementChoice && pactBoonReplacementChoice.options.length > 0 && (
        <Section title={translateUi("Pact Boon at Level {{value1}}", { value1: nextLevel })} accent={accentColor}>
          <ExclusiveChoiceReplacementSection
            accentColor={accentColor}
            title={translateUi("Optionally replace your Pact Boon")}
            choice={pactBoonReplacementChoice}
            chosenFeatureChoices={chosenFeatureChoices}
            onSelect={(choiceKey, optionId) => setChosenFeatureChoices((prev) => ({ ...prev, [choiceKey]: [optionId] }))}
          />
        </Section>
      )}

      </details>}

      <LevelUpSubclassSection
        show={showSubclassChoice}
        nextLevel={nextLevel}
        accentColor={accentColor}
        subclass={subclass}
        subclassOptions={subclassOptions}
        subclassOverview={subclassOverview}
        selectedSubclassFeatures={selectedSubclassFeatures}
        onSelectSubclass={setSubclass}
      />

      {(readClassSpellSelection(char.characterData, targetClassKey).chosenInvocations ?? []).length > 0 && <div style={{ marginBottom: 16 }}>
        <label style={{ display: "flex", flexDirection: "column", gap: 8 }}>Replace an invocation (optional)
          <Select style={{ minHeight: 44, width: "100%", maxWidth: 480 }} aria-label="Replace an invocation (optional)" value={invocationReplacementIndex ?? ""} onChange={(event) => {
            const index = event.target.value === "" ? null : Number(event.target.value);
            setInvocationReplacementIndex(index);
            const saved = readClassSpellSelection(char.characterData, targetClassKey).chosenInvocations ?? [];
            setChosenInvocations(saved.filter((_, position) => position !== index));
          }}>
            <option value="">Keep existing invocations</option>
            {(readClassSpellSelection(char.characterData, targetClassKey).chosenInvocations ?? []).map((value, index) => <option key={index} value={index}>{classInvocations.find((entry) => entry.id === value)?.name ?? value}</option>)}
          </Select>
        </label>
      </div>}
      {cantripReplacementCount > 0 && <label style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 20 }}>
        {translateUi("Replace a cantrip (optional)")}
        <Select aria-label={translateUi("Replace a cantrip (optional)")} style={{ minHeight: 44, width: "100%", maxWidth: 480 }} value={cantripReplacementIndex ?? ""} onChange={(event) => {
          const index = event.target.value === "" ? null : Number(event.target.value);
          setCantripReplacementIndex(index);
          const saved = readClassSpellSelection(char.characterData, targetClassKey).chosenCantrips ?? [];
          setChosenCantrips(saved.filter((_, position) => position !== index));
        }}>
          <option value="">{translateUi("Keep existing cantrips")}</option>
          {(readClassSpellSelection(char.characterData, targetClassKey).chosenCantrips ?? []).map((value, index) => <option key={index} value={index}>{classCantrips.find(entry => entry.id === value)?.name ?? value}</option>)}
        </Select>
      </label>}
      {canReplaceSpell && (readClassSpellSelection(char.characterData, targetClassKey).chosenSpells ?? []).length > 0 && <label style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 20 }}>
        {translateUi("Replace a spell (optional)")}
        <Select aria-label={translateUi("Replace a spell (optional)")} style={{ minHeight: 44, width: "100%", maxWidth: 480 }} value={spellReplacementId ?? ""} onChange={(event) => {
          const replaced = event.target.value || null;
          setSpellReplacementId(replaced);
          setChosenSpells((readClassSpellSelection(char.characterData, targetClassKey).chosenSpells ?? []).filter((id) => id !== replaced));
        }}>
          <option value="">{translateUi("Keep existing spells")}</option>
          {(readClassSpellSelection(char.characterData, targetClassKey).chosenSpells ?? []).map((id) => <option key={id} value={id}>{classSpells.find((entry) => entry.id === id)?.name ?? id}</option>)}
        </Select>
      </label>}
      <LevelUpChoicesSection
        show={classChoiceGroups.length > 0 || cantripCount > 0 || prepCount > 0 || invocCount > 0 || featSpellListChoices.length > 0 || featResolvedSpellChoices.length > 0 || classFeatureResolvedSpellChoices.length > 0 || classFeatureProficiencyChoices.length > 0 || invocationResolvedSpellChoices.length > 0 || invocationFeatChoices.length > 0 || maneuverChoiceEntries.length > 0 || planChoiceEntries.length > 0 || progressionTableChoiceEntries.length > 0}
        nextLevel={nextLevel}
        accentColor={accentColor}
        progressionTableChoiceEntries={progressionTableChoiceEntries}
        classChoiceGroups={classChoiceGroups}
        classFeatureProficiencyChoices={classFeatureProficiencyChoices}
        chosenFeatureChoices={chosenFeatureChoices}
        existingSkillKeys={classFeatureSkillKeys}
        existingToolKeys={classFeatureToolKeys}
        existingLanguageKeys={classFeatureLanguageKeys}
        existingSaveKeys={classFeatureSaveKeys}
        cantripChoiceCount={cantripChoiceCount}
        availableCantripChoices={availableCantripChoices}
        displayedChosenCantrips={displayedChosenCantrips}
        globallyChosenSpellChoiceIds={globallyChosenSpellChoiceIds}
        globallyChosenSpellChoiceNames={globallyChosenSpellChoiceNames}
        lockedCantripIds={lockedCantripIds}
        classCantrips={classCantrips}
        preparedSpellProgressionGrantedKeys={preparedSpellProgressionGrantedKeys}
        spellcaster={spellcaster}
        spellChoiceCount={spellChoiceCount}
        usesFlexiblePreparedSpellsModel={usesFlexiblePreparedSpellsModel}
        prepCount={prepCount}
        maxSpellLevel={maxSpellLevel}
        availableSpellChoices={availableSpellChoices}
        displayedChosenSpells={displayedChosenSpells}
        lockedSpellIds={lockedSpellIds}
        classSpells={classSpells}
        invocCount={invocCount}
        invocationChoiceCount={invocationChoiceCount}
        availableInvocationChoices={availableInvocationChoices}
        displayedChosenInvocations={displayedChosenInvocations}
        lockedInvocationIds={lockedInvocationIds}
        lockedInvocationSelectionIds={lockedInvocationSelectionIds}
        allowedInvocationIds={allowedInvocationIds}
        maneuverChoiceEntries={maneuverChoiceEntries}
        planChoiceEntries={planChoiceEntries}
        growthOptionEntriesByKey={growthOptionEntriesByKey}
        featSpellListChoices={featSpellListChoices}
        featResolvedSpellChoices={featResolvedSpellChoices}
        classFeatureResolvedSpellChoices={classFeatureResolvedSpellChoices}
        invocationResolvedSpellChoices={invocationResolvedSpellChoices}
        invocationFeatChoices={invocationFeatChoices}
        invocationGrantedFeatChoices={invocationGrantedFeatChoices}
        featSpellChoiceOptions={featSpellChoiceOptions}
        classFeatureSpellChoiceOptions={classFeatureSpellChoiceOptions}
        invocationSpellChoiceOptions={invocationSpellChoiceOptions}
        chosenFeatOptions={chosenFeatOptions}
        normalizeSpellTrackingKey={normalizeSpellTrackingKey}
        toggleSelection={toggleSelection}
        setChosenCantrips={setChosenCantrips}
        setChosenSpells={setChosenSpells}
        setChosenInvocations={setChosenInvocations}
        setChosenFeatureChoices={setChosenFeatureChoices}
        setChosenFeatOptions={setChosenFeatOptions}
        extraFeatSpellSelectionsValid={allExtraSelectionsValid}
      />
    </>
  );
}
