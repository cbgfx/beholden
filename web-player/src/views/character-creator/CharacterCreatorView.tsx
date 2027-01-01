import { CreatorNavigation } from "./shared/CharacterCreatorParts";
import { incompleteSteps } from "./utils/creatorStepProblems";
import { requirementBlocks, retainPendingRequirements, type ProgressionRequirement } from "@beholden/shared/domain/progressionRequirements";
import { requirementNotification } from "./creatorRequirements";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import React from "react";
import { getInvocationFeatChoices } from "@/domain/character/invocationFeatChoices";
import { useInvocationGrantedFeatChoices } from "@/views/shared/useInvocationGrantedFeatChoices";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { C } from "@/lib/theme";
import { Button } from "@/ui/Button";
import { useAuth } from "@/contexts/AuthContext";
import { classifyFeatSelection, getClassFeatureTable, tableValueAtLevel } from "@/views/character-creator/utils/CharacterCreatorUtils";
import { getGrowthChoiceSelectedAbility } from "@/views/character-creator/utils/GrowthChoiceUtils";
import type { ParsedFeatDetailLike as BackgroundFeat } from "@/views/character-creator/utils/FeatChoiceTypes";
import type { LevelUpFeatDetail } from "@/views/character-creator/utils/CharacterCreatorTypes";
import { StepHeader } from "@/views/character-creator/shared/CharacterCreatorParts";
import { CharacterCreatorSideSummary } from "@/views/character-creator/shared/CharacterCreatorSideSummary";
import { getStep5ChoiceState } from "@/views/character-creator/utils/CharacterCreatorStep5Utils";
import {
  deriveRaceAbilityBonuses,
  getClassFeatChoiceLabel,
  getClassFeatOptionLabel,
  initForm,
  resolvedScores,
  withPreservedAbilityBonuses,
  type FormState,
  type Step,
} from "@/views/character-creator/utils/CharacterCreatorFormUtils";
import { renderCharacterCreatorStep, type CharacterCreatorStepRenderContext } from "@/views/character-creator/CharacterCreatorStepViews";
import { useCreatorCompendiumCatalogs } from "@/views/character-creator/useCreatorCompendiumCatalogs";
import { useCreatorEditHydration } from "@/views/character-creator/useCreatorEditHydration";
import { useCharacterCreatorDerivedState } from "@/views/character-creator/useCharacterCreatorDerivedState";
import { useCharacterCreatorSanitizers } from "@/views/character-creator/useCharacterCreatorSanitizers";
import { useFeatListedSpells, withFeatListedSpells } from "@/views/shared/useFeatListedSpells";
import { useCharacterCreatorFeatDetails } from "@/views/character-creator/useCharacterCreatorFeatDetails";
import { useCharacterCreatorSubmit } from "@/views/character-creator/useCharacterCreatorSubmit";
import { useCreatorSelectedCompendium } from "@/views/character-creator/useCreatorSelectedCompendium";
import { ClassOptionOwnership } from "./ClassOptionOwnership";
import { collectCreatorRequirements } from "./collectCreatorRequirements";
import { useCreatorFormDefaults } from "./useCreatorFormDefaults";
import { useCreatorLevelLimits } from "./useCreatorLevelLimits";
import type { CreatorEditSummary } from "./creatorEditSummary";

// ---------------------------------------------------------------------------
// Main view
// ---------------------------------------------------------------------------

function displayNameFromCompendiumId(value: string | null | undefined): string {
  const normalized = String(value ?? "")
    .replace(/^c_/, "")
    .replace(/^race_/, "")
    .replace(/^bg_/, "")
    .replace(/^background_/, "")
    .replace(/_/g, " ")
    .trim();
  return normalized.replace(/\b\w/g, (letter) => letter.toUpperCase());
}


export function CharacterCreatorView(props: { requirementBadgeFor?: string } = {}) {
  const translateUi = useUiTranslation("playerUi");
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { id: routeEditId } = useParams<{ id: string }>();
  const editId = props.requirementBadgeFor ?? routeEditId;
  const isEditing = Boolean(editId);

  const [step, setStep] = React.useState<Step>(isEditing ? 2 : 1);
  const [form, setForm] = React.useState<FormState>(() => initForm(user, searchParams));
  const [editLoading, setEditLoading] = React.useState(isEditing);
  const [error, setError] = React.useState<string | null>(null);

  // A submission error describes the form state at the moment it was thrown; once the user
  // changes anything, that description is stale (e.g. "choose 2 weapon masteries" after they
  // just did) and must not linger until the next submit attempt re-evaluates it.
  React.useEffect(() => {
    setError(null);
  }, [form]);

  // Compendium data
  const [raceFeatDetail, setRaceFeatDetail] = React.useState<BackgroundFeat | null>(null);
  const [bgOriginFeatDetail, setBgOriginFeatDetail] = React.useState<BackgroundFeat | null>(null);
  const [featDetailCache, setFeatDetailCache] = React.useState<Record<string, BackgroundFeat>>({});
  const [levelUpFeatDetails, setLevelUpFeatDetails] = React.useState<LevelUpFeatDetail[]>([]);
  const [classFeatDetails, setClassFeatDetails] = React.useState<Record<string, BackgroundFeat>>({});
  const [raceFeatSearch, setRaceFeatSearch] = React.useState("");
  const [bgOriginFeatSearch, setBgOriginFeatSearch] = React.useState("");
  const { classDetail, raceDetail, bgDetail, classCantrips, classSpells: ownClassSpells, classInvocations, loadRequirements, classSpellOptionsLoaded: ownClassSpellOptionsLoaded, retryOptions: retrySelectedOptions, retryKey } = useCreatorSelectedCompendium({ form, setForm, isEditing });

  // Track initially-assigned campaigns so we can diff on save in edit mode
  const initialCampaignIdsRef = React.useRef<string[]>([]);

  // Portrait selection (not part of form schema — uploaded separately after save)
  const [portraitFile, setPortraitFile] = React.useState<File | null>(null);
  const [portraitPreview, setPortraitPreview] = React.useState<string | null>(null);
  const portraitInputRef = React.useRef<HTMLInputElement>(null);
  const [editSummaryFallback, setEditSummaryFallback] = React.useState<CreatorEditSummary | null>(null);

  // Search states for long lists (hoisted to avoid Rules-of-Hooks violations in inner fns)
  const [classSearch, setClassSearch] = React.useState("");
  const [raceSearch, setRaceSearch] = React.useState("");
  const [bgSearch, setBgSearch] = React.useState("");
  const catalogs = useCreatorCompendiumCatalogs(form.ruleset ?? undefined, !props.requirementBadgeFor);
  const classes = catalogs.classes;
  const races = catalogs.races;
  const bgs = catalogs.bgs;
  const featSummaries = catalogs.featSummaries;
  const campaigns = catalogs.campaigns;
  const retryCatalogs = catalogs.retryCatalogs;
  const retryOptions = () => {
    retryCatalogs();
    retrySelectedOptions();
  };
  const resolvedRaceFeatDetail = form.chosenRaceFeatId
    ? (raceFeatDetail?.id === form.chosenRaceFeatId ? raceFeatDetail : featDetailCache[form.chosenRaceFeatId] ?? null)
    : null;
  const resolvedBgOriginFeatDetail = form.chosenBgOriginFeatId
    ? (bgOriginFeatDetail?.id === form.chosenBgOriginFeatId ? bgOriginFeatDetail : featDetailCache[form.chosenBgOriginFeatId] ?? null)
    : null;
  const {
    selectedClassSummary,
    selectedClassFeatureProficiencyChoices,
    selectedFeatGrantedAbilityBonuses,
    selectedFeatAbilityBonuses,
    selectedFeatAbilityMaximums,
    selectedFeatAbilityProgression,
    step5SkillList,
    step5NumSkills,
    step5BgLangChoice,
    step5CoreLanguageChoice,
    step5ClassFeatChoices,
    step5ClassLanguages,
    step5ClassExpertiseChoices,
    step5ClassToolProficiency,
    step5WeaponMasteryChoice,
    step5WeaponOptions,
    step5ChoiceState,
    skillOverlaps,
    step6SpellListChoices,
    step6ResolvedSpellChoices,
    selectedFeatSpellcastingAbilityChoices,
    growthChoiceDefinitions,
    featSpellChoiceOptions,
    featSpellChoiceLoadState,
    growthChoiceLoadState,
    growthOptionEntriesByKey,
    items,
    preparedSpellProgressionChoiceDefinitions,
    levelUpFeatLevels,
    availableLevelUpFeats,
    levelUpFeatConflict,
    eligibleInvocationIds,
  } = useCharacterCreatorDerivedState({
    retryKey,
    classes,
    featSummaries,
    form,
    classDetail,
    raceDetail,
    bgDetail,
    resolvedRaceFeatDetail,
    resolvedBgOriginFeatDetail,
    classFeatDetails,
    levelUpFeatDetails,
    classCantrips,
    classInvocations,
  });
  const invocationFeatChoices = React.useMemo(
    () => getInvocationFeatChoices(classInvocations, form.chosenInvocations, featSummaries, [
      form.chosenRaceFeatId, form.chosenBgOriginFeatId, ...Object.values(form.chosenClassFeatIds),
      ...form.chosenLevelUpFeats.map((entry) => entry.featId),
    ], form.chosenFeatOptions),
    [classInvocations, featSummaries, form.chosenInvocations, form.chosenRaceFeatId, form.chosenBgOriginFeatId,
      form.chosenClassFeatIds, form.chosenLevelUpFeats, form.chosenFeatOptions],
  );
  const invocationGrantedFeatChoices = useInvocationGrantedFeatChoices({
    ruleset: form.ruleset ?? "5.5e",
    choices: invocationFeatChoices,
    selectedOptions: form.chosenFeatOptions,
    level: form.level,
  });
  const featListedSpells = useFeatListedSpells({
    classSpells: ownClassSpells,
    feats: [resolvedRaceFeatDetail, resolvedBgOriginFeatDetail, ...Object.values(classFeatDetails),
      ...levelUpFeatDetails.map((entry) => entry.feat), ...invocationGrantedFeatChoices.details],
    featIds: editSummaryFallback?.extraFeatIds ?? [],
    ruleset: form.ruleset,
    retryKey,
  });
  const allFeatSpellChoiceOptions = React.useMemo(
    () => withFeatListedSpells({ ...featSpellChoiceOptions, ...invocationGrantedFeatChoices.spellOptions }, step6ResolvedSpellChoices,
      { classDetail, listedSpells: featListedSpells.listedSpells, loaded: featListedSpells.loaded }),
    [featSpellChoiceOptions, invocationGrantedFeatChoices.spellOptions, step6ResolvedSpellChoices, classDetail, featListedSpells.listedSpells, featListedSpells.loaded],
  );
  const effectiveClassName = selectedClassSummary?.name ?? editSummaryFallback?.className ?? displayNameFromCompendiumId(form.classId);
  const effectiveRaceName = raceDetail?.name ?? races.find((r) => r.id === form.raceId)?.name ?? editSummaryFallback?.species ?? displayNameFromCompendiumId(form.raceId);
  const effectiveHitDie =
    classDetail?.hd ??
    selectedClassSummary?.hd ??
    editSummaryFallback?.hitDie ??
    8;

  // Load compendium lists on mount

  const editHydration = useCreatorEditHydration({
    editId,
    setForm,
    setEditLoading,
    initialCampaignIdsRef,
    onHydrated: setEditSummaryFallback,
  });



  // Load class detail when selected
  React.useEffect(() => { setClassFeatDetails({}); }, [form.classId]);

  // Load spell lists once classDetail is known
  // Load race detail when selected — also reset race choices
  React.useEffect(() => { setRaceFeatDetail(null); }, [form.raceId]);

  const featLoad = useCharacterCreatorFeatDetails({
    retryKey,
    ruleset: form.ruleset,
    chosenRaceFeatId: form.chosenRaceFeatId,
    chosenBgOriginFeatId: form.chosenBgOriginFeatId,
    chosenClassFeatIds: form.chosenClassFeatIds,
    chosenLevelUpFeats: form.chosenLevelUpFeats,
    setRaceFeatDetail,
    setBgOriginFeatDetail,
    setClassFeatDetails,
    setLevelUpFeatDetails,
    setFeatDetailCache,
  });

  const classSpells = featListedSpells.classSpells;
  const classSpellOptionsLoaded = ownClassSpellOptionsLoaded && !featLoad.loading && featListedSpells.loaded;

  useCharacterCreatorSanitizers({
    setForm,
    canSanitizeLevelUpFeats: !editLoading && Boolean(classDetail),
    levelUpFeatLevels,
    step6SpellListChoices,
    step6ResolvedSpellChoices,
    featSpellChoiceOptions: allFeatSpellChoiceOptions,
    growthChoiceDefinitions,
    growthOptionEntriesByKey,
    preparedSpellProgressionChoiceDefinitions,
    classInvocations,
    eligibleInvocationIds,
  });

  // Load bg detail when selected
  React.useEffect(() => { setBgOriginFeatDetail(null); }, [form.bgId]);

  // The two rulesets can share a feat id but not its rules, so never reuse details across them.
  React.useEffect(() => {
    setFeatDetailCache({});
    setRaceFeatDetail(null);
    setBgOriginFeatDetail(null);
    setClassFeatDetails({});
    setLevelUpFeatDetails([]);
  }, [form.ruleset]);

  useCreatorFormDefaults({
    form, setForm, isEditing, editLoading, editSummaryFallback, classDetail, bgDetail, classes, races, bgs,
    featSummaries, loadStates: catalogs.loadStates, selectedClassFeatureProficiencyChoices,
  });

  const creatorResolvedScores = React.useMemo(() => {
    const raceAbilityBonuses = deriveRaceAbilityBonuses(
      raceDetail,
      raceDetail?.parsedChoices?.abilityScoreChoice,
      form,
    );
    return resolvedScores(form, withPreservedAbilityBonuses(selectedFeatAbilityBonuses, editSummaryFallback?.preservedLevelUpFeats), raceAbilityBonuses, selectedFeatAbilityMaximums, selectedFeatAbilityProgression);
  }, [form, raceDetail, selectedFeatAbilityBonuses, selectedFeatAbilityMaximums, selectedFeatAbilityProgression, editSummaryFallback?.preservedLevelUpFeats]);

  const [hpReviewedBuild, setHpReviewedBuild] = React.useState<string | null>(null);
  const hpBuildKey = JSON.stringify([form.classId, form.level, creatorResolvedScores.con ?? 10]);
  const hpReviewRequired = Boolean(isEditing && editSummaryFallback && editSummaryFallback.hpBuildKey !== hpBuildKey);
  const hpReview = { required: hpReviewRequired, reviewed: hpReviewedBuild === hpBuildKey, onReview: (reviewed: boolean) => setHpReviewedBuild(reviewed ? hpBuildKey : null) };
  useCreatorLevelLimits({
    form, setForm, isEditing, editSummaryFallback, creatorResolvedScores, effectiveHitDie, classDetail,
    raceDetail, classCantrips, classSpells, classSpellOptionsLoaded, races,
  });

  function set<K extends keyof FormState>(key: K, val: FormState[K]) {
    setForm((f) => ({ ...f, [key]: val }));
  }

  const invocTable = classDetail ? getClassFeatureTable(classDetail, "Invocation", form.level, form.subclass) : [];
  const invocCount = invocTable.length > 0 ? tableValueAtLevel(invocTable, form.level) : 0;
  const currentRequirements = collectCreatorRequirements({
    form, isEditing, editSummaryFallback, creatorResolvedScores, invocCount, hpReviewRequired,
    hpReviewed: hpReview.reviewed, invocationFeatChoices, featSummaries,
    invocationGrantedFeatChoicesValid: invocationGrantedFeatChoices.valid, allFeatSpellChoiceOptions,
    featDetailCache, featLoad, classDetail, raceDetail, bgDetail, loadRequirements,
    classSpellOptionsLoaded, loadStates: catalogs.loadStates,
    selectedClassFeatureProficiencyChoices, selectedFeatGrantedAbilityBonuses, selectedFeatAbilityMaximums,
    selectedFeatAbilityProgression, step5SkillList, step5NumSkills, step5ChoiceState, skillOverlaps,
    step6SpellListChoices, step6ResolvedSpellChoices, selectedFeatSpellcastingAbilityChoices,
    growthChoiceDefinitions, featSpellChoiceLoadState, growthChoiceLoadState, growthOptionEntriesByKey,
    preparedSpellProgressionChoiceDefinitions, levelUpFeatLevels, levelUpFeatConflict,
    eligibleInvocationIds,
  });
  const previousRequirements = React.useRef<ProgressionRequirement[]>([]);
  const requirements = retainPendingRequirements(previousRequirements.current, currentRequirements);
  React.useEffect(() => { previousRequirements.current = requirements; }, [requirements]);
  const blockedRequirements = requirements.filter(requirementBlocks);

  const { busy, handleSubmit } = useCharacterCreatorSubmit({
    requirements,
    form,
    classDetail,
    selectedClassSummary,
    raceDetail,
    bgDetail,
    featDetailCache,
    resolvedRaceFeatDetail,
    resolvedBgOriginFeatDetail,
    classFeatDetails,
    levelUpFeatDetails,
    featSpellChoiceOptions: allFeatSpellChoiceOptions,
    growthOptionEntriesByKey,
    classCantrips,
    classSpells,
    classInvocations,
    isEditing,
    fallbackClassName: effectiveClassName || null,
    fallbackHitDie: effectiveHitDie,
    fallbackSpecies: effectiveRaceName || null,
    existingHpCurrent: editSummaryFallback?.hpCurrent ?? null,
    existingHpMax: editSummaryFallback?.hpMax ?? null,
    existingHpProgressionHistory: editSummaryFallback?.hpProgressionHistory,
    existingCharacterRevision: editSummaryFallback?.characterRevision ?? null,
    existingClassSpellSelections: editSummaryFallback?.existingClassSpellSelections,
    existingExtraFeatIds: editSummaryFallback?.extraFeatIds ?? [],
    existingInvocationFeatIds: editSummaryFallback?.invocationFeatIds ?? [],
    existingSpells: editSummaryFallback?.existingSpells ?? [],
    existingInvocations: editSummaryFallback?.existingInvocations ?? [],
    existingAcquisitionLevels: editSummaryFallback?.existingAcquisitionLevels ?? {},
    preservedLevelUpFeats: editSummaryFallback?.preservedLevelUpFeats ?? [],
    preservedLevelUpFeatOptions: editSummaryFallback?.preservedLevelUpFeatOptions ?? {},
    existingClasses: editSummaryFallback?.existingClasses ?? [],
    existingSelectedFeatureNames: editSummaryFallback?.existingSelectedFeatureNames ?? [],
    existingProficiencies: editSummaryFallback?.existingProficiencies ?? {},
    existingProgressionSelectionOccurrences: editSummaryFallback?.progressionSelectionOccurrences ?? [],
    existingProgressionReplacementEvents: editSummaryFallback?.progressionReplacementEvents ?? [],
    existingProgressionHpEffects: editSummaryFallback?.progressionHpEffects ?? [],
    editId,
    portraitFile,
    initialCampaignIdsRef,
    classifyFeatSelection,
    navigate,
    setError,
  });

  const handleSubmitWithChecks = React.useCallback(async () => {
    const blocker = requirements.find(requirementBlocks);
    if (blocker) { setError(blocker.message); setStep((blocker.step ?? 8) as Step); return; }
    await handleSubmit();
  }, [requirements, handleSubmit]);

  // ── Step renderers ──────────────────────────────────────────────────────────

  function renderStep(): { main: React.ReactNode; side: React.ReactNode } {
    return renderCharacterCreatorStep({
    hpReview,
    t: translateUi,
      step,
      form,
      setForm,
      setStep,
      setField: set,
      setLevel: (value) => setForm((current) => ({ ...current, level: Math.max(isEditing ? Number(editSummaryFallback?.existingClasses[0]?.level) || 1 : 1, value) })),
      minimumClassLevel: isEditing ? Number(editSummaryFallback?.existingClasses[0]?.level) || 1 : 1,
      onReduceClassLevel: isEditing && editId ? () => navigate(`/characters/${editId}/levelup`) : undefined,
      handleSubmit: handleSubmitWithChecks,
      sideSummary,
      classDetail,
      effectiveHitDie,
      classes,
      classSearch,
      setClassSearch,
      races,
      raceSearch,
      setRaceSearch,
      raceDetail,
      featSummaries,
      raceFeatSearch,
      setRaceFeatSearch,
      raceFeatDetail: resolvedRaceFeatDetail,
      bgs,
      bgSearch,
      setBgSearch,
      bgDetail,
      bgOriginFeatSearch,
      setBgOriginFeatSearch,
      bgOriginFeatDetail: resolvedBgOriginFeatDetail,
      levelUpFeatDetails,
      classFeatDetails,
      classCantrips,
      classSpells,
      classInvocations,
      invocationFeatChoices,
      invocationGrantedFeatChoices,
      featSpellChoiceOptions: allFeatSpellChoiceOptions,
      growthOptionEntriesByKey,
      items,
      campaigns,
      error,
      busy,
      isEditing,
      getStep5ChoiceState,
      step5SkillList,
      step5NumSkills,
      step5BgLangChoice,
      step5CoreLanguageChoice,
      step5ClassFeatChoices,
      step5ClassLanguages,
      skillOverlaps,
      step5ClassExpertiseChoices,
      step5ClassToolProficiency,
      step5WeaponMasteryChoice,
      step5WeaponOptions,
      step5ChoiceState,
      step6SpellListChoices,
      step6ResolvedSpellChoices,
      selectedFeatSpellcastingAbilityChoices,
      selectedClassFeatureProficiencyChoices: selectedClassFeatureProficiencyChoices as CharacterCreatorStepRenderContext["selectedClassFeatureProficiencyChoices"],
      selectedFeatGrantedAbilityBonuses,
      selectedFeatAbilityBonuses,
    selectedFeatAbilityMaximums,
    selectedFeatAbilityProgression,
      levelUpFeatLevels,
      availableLevelUpFeats,
      levelUpFeatConflict,
      getClassFeatChoiceLabel,
      getClassFeatOptionLabel,
      eligibleInvocationIds,
      growthChoiceDefinitions,
      preparedSpellProgressionChoiceDefinitions,
      getGrowthChoiceSelectedAbility,
      portraitInputRef,
      portraitPreview,
      setPortraitFile,
      setPortraitPreview,
    });
  }

  const sideSummary = (
    <CharacterCreatorSideSummary
      form={form}
      classDetail={classDetail}
      raceDetail={raceDetail}
      bgDetail={bgDetail}
      featAbilityBonuses={selectedFeatAbilityBonuses}
      featAbilityMaximums={selectedFeatAbilityMaximums}
      featAbilityProgression={selectedFeatAbilityProgression}
      fallbackClassName={classDetail ? undefined : effectiveClassName}
      fallbackClassHd={classDetail ? undefined : effectiveHitDie}
      fallbackRaceName={raceDetail ? undefined : effectiveRaceName}
      fallbackRaceSpeed={raceDetail ? undefined : races.find((r) => r.id === form.raceId)?.speed}
      fallbackBgName={bgDetail ? undefined : bgs.find((b) => b.id === form.bgId)?.name}
    />
  );

  // Step 10: Campaigns

  // ── Render ──────────────────────────────────────────────────────────────────

  if (props.requirementBadgeFor) {
    const incomplete = requirementNotification(requirements, editLoading || !editSummaryFallback);
    return incomplete.length > 0 ? <span
      role="status"
      aria-label={`${incomplete.length} incomplete requirements`}
      title={incomplete.map((entry) => entry.message).join("\n")}
      style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0, verticalAlign: "middle", marginLeft: 7, minWidth: 18, height: 18, boxSizing: "border-box", padding: "0 5px", borderRadius: 6, border: `1px solid ${C.colorGold}55`, background: `${C.colorGold}18`, color: C.colorGold, fontSize: "var(--fs-tiny)", lineHeight: 1, fontVariantNumeric: "tabular-nums", fontWeight: 750 }}
    >{incomplete.length}</span> : null;
  }

  if (editLoading) {
    return (
      <div style={{ height: "100%", overflowY: "auto", background: C.bg, color: C.text }}>
        <div style={{ maxWidth: 720, margin: "0 auto", padding: "32px 24px", color: C.muted }}>{translateUi("Loading…")}</div>
      </div>
    );
  }

  if (isEditing && editHydration.error) return <div className="character-creator-page">
    <h1>{translateUi("Edit Character")}</h1>
    <p role="alert">{editHydration.error}</p>
    <Button onClick={editHydration.retry}>Retry loading character</Button>
    <Button onClick={() => navigate(`/characters/${editId}`)}>Back to sheet</Button>
  </div>;

  if (isEditing && !form.characterBuild) return <div className="character-creator-page">
    <h1>Rebuild beta character</h1>
    <p role="alert">This character uses the old save format. Keep its export as a reference, then rebuild it in the current creator or use the offline export converter.</p>
    <Button onClick={() => navigate("/characters/new")}>Create character</Button>
    <Button onClick={() => navigate(`/characters/${editId}`)}>Back to sheet</Button>
  </div>;
  const { main, side } = renderStep();

  return (
    <div style={{ height: "100%", overflowY: "auto", background: C.bg, color: C.text }}>
      <div className="character-creator-page">
        <h1 style={{ fontWeight: 900, fontSize: "var(--fs-hero)", margin: "0 0 4px" }}>
          {isEditing ? translateUi("Edit Character") : translateUi("Create Character")}
        </h1>
        <p style={{ margin: "0 0 14px", color: C.muted, fontSize: "var(--fs-subtitle)" }}>
          {isEditing ? translateUi("Update your character details below.") : translateUi("Build your character step by step.")}
        </p>

        {blockedRequirements.length > 0 && <details open style={{ marginBottom: 10, padding: "9px 12px", borderRadius: "var(--radius-panel)", background: C.panelBg, color: C.text, fontSize: "var(--fs-subtitle)" }}>
          <summary>{blockedRequirements.length > 0 ? `${blockedRequirements.length} ${blockedRequirements.length === 1 ? "requirement" : "requirements"} remaining` : "Build requirements complete"}</summary>
          <ul style={{ margin: "6px 0 0", paddingLeft: 18, columns: "260px" }}>
            {blockedRequirements.map((entry) => (
              <li key={entry.id}>
                <button type="button" onClick={() => setStep((entry.step ?? 8) as Step)}
                  style={{ background: "none", border: 0, color: requirementBlocks(entry) ? C.accentHl : C.muted, cursor: "pointer", textAlign: "left", padding: "4px 0" }}>
                  {entry.message}
                </button>
              </li>
            ))}
          </ul>
          {blockedRequirements.some((entry) => entry.state === "failed" && !entry.id.startsWith("migration:")) && (
            <Button type="button" variant="ghost" onClick={retryOptions}>{translateUi("Retry loading options")}</Button>
          )}
        </details>}
        <StepHeader
          current={step}
          onStepClick={(s) => setStep(s as Step)}
          isEditing={isEditing}
          incomplete={incompleteSteps(requirements)}
          action={isEditing ? (
            <Button type="button" variant="primary" onClick={() => { void handleSubmitWithChecks(); }} disabled={busy}>
              {busy ? translateUi("Saving…") : translateUi("Save Changes")}
            </Button>
          ) : undefined}
        />
        {isEditing && error ? (
          <div role="alert" style={{ color: C.red, margin: "0 0 14px", fontWeight: 650 }}>{error}</div>
        ) : null}
        <div className="character-creator-layout">
          <main className="character-creator-main" tabIndex={-1}><ClassOptionOwnership form={form} setForm={setForm} /><CreatorNavigation value={{ step, isEditing, setStep }}>{main}</CreatorNavigation></main>
          <aside className="character-creator-summary">{side}</aside>
        </div>
      </div>
    </div>
  );
}
