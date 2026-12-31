import { useCombatUndo } from "./hooks/useCombatUndo";
import { deleteEncounterCombatant } from "@/services/encounterApi";
import { Button } from "@/ui/Button";
import { useEncounterActions } from "@/app/useEncounterActions";
import { DmWorkspace } from "@/layout/workspace/DmWorkspace";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import * as React from "react";
import { useParams } from "react-router-dom";
import { useStore } from "@/store";
import type { EncounterActor } from "@/domain/types/domain";
import type { State } from "@/store/state";
import { theme } from "@/theme/theme";
import { IconButton } from "@/ui/IconButton";

import { CombatantHeader } from "@/views/CombatView/components/CombatantHeader";
import { CombatHudBar } from "@/views/CombatView/components/CombatHudBar";
import { CombatDeltaControls } from "@/views/CombatView/components/CombatDeltaControls";
import { SpellDetailModal } from "@/views/CombatView/components/SpellDetailModal";
import { RewardsModal } from "@/views/CombatView/components/RewardsModal";
import { useEnsureRosterMonsterDetails } from "@/views/CombatRosterView/hooks/useEnsureRosterMonsterDetails";
import { CombatantTypeIcon } from "@/views/CombatView/components/CombatantTypeIcon";
import { TurnControls } from "@/views/CombatView/components/TurnControls";
import { CombatOrderPanel } from "@/views/CombatView/panels/CombatOrderPanel";
import { CombatantDetailsPanel } from "@/views/CombatView/panels/CombatantDetailsPanel/CombatantDetailsPanel";

import { useIsNarrow } from "@/hooks/useIsNarrow";
import { useServerCombatState } from "@/views/CombatView/hooks/useServerCombatState";
import { useMonsterDetailsCache } from "@/views/CombatView/hooks/useMonsterDetailsCache";
import { useSpellModal } from "@/views/CombatView/hooks/useSpellModal";
import { useCombatNavigation } from "@/views/CombatView/hooks/useCombatNavigation";
import { useCombatActions } from "@/views/CombatView/hooks/useCombatActions";
import { useCombatantDetailsCtx } from "@/views/CombatView/hooks/useCombatantDetailsCtx";
import { useEncounterCombatants } from "@/views/CombatView/hooks/useEncounterCombatants";
import { useLoadedEncounter } from "@/views/CombatView/hooks/useLoadedEncounter";
import { useCombatViewModel } from "@/views/CombatView/hooks/useCombatViewModel";
import { useBulkDamageMode } from "@/views/CombatView/hooks/useBulkDamageMode";
import { applyMonsterAttackOverrides } from "@/views/CombatView/utils/monsterOverrides";
import { getSecondsInRound } from "@/views/CombatView/utils/roundTime";
import { useRosterMetrics } from "@/views/CombatRosterView/hooks/useRosterMetrics";

import "./combatView.css";

const MonsterPickerModal = React.lazy(() => import("@/views/CampaignView/monsterPicker/MonsterPickerModal")
  .then((module) => ({ default: module.MonsterPickerModal })));

export function CombatView() {
  const translateUi = useUiTranslation("dmUi");
  const { campaignId, encounterId } = useParams();
  const { state, dispatch } = useStore();

  const openSpellBook = React.useCallback(() => {
    dispatch({ type: "openDrawer", drawer: { type: "spellbook" } });
  }, [dispatch]);

  const openAdventureNotes = React.useCallback(() => {
    dispatch({ type: "openDrawer", drawer: { type: "adventureNotes" } });
  }, [dispatch]);

  const [targetId, setTargetId] = React.useState<string | null>(null);
  const [rewardsOpen, setRewardsOpen] = React.useState(false);
  const [monsterPickerOpen, setMonsterPickerOpen] = React.useState(false);

  const encounter = useLoadedEncounter(encounterId);
  const {
    combatants,
    orderedCombatants,
    canNavigate: hasInitiative,
    target,
    playersById,
    inpcsById,
  } = useCombatViewModel({
    encounterId,
    state: state as State,
    targetId,
  });

  const { refresh } = useEncounterCombatants(encounterId, dispatch);
  const { addMonster } = useEncounterActions(encounterId, refresh);

  const {
    loaded,
    round,
    setRound,
    activeId,
    setActiveId,
    started,
    complete,
    error: combatStateError,
    refresh: retryCombatState,
    persist: persistCombatState,
  } = useServerCombatState(encounterId);

  const restoreCombat = React.useCallback(async () => { await refresh(); await retryCombatState(); }, [refresh, retryCombatState]);
  const undoState = useCombatUndo(encounterId, restoreCombat);
  const [removingId, setRemovingId] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const removeFromCombat = async (id: string) => {
    if (!encounterId || removingId) return;
    setRemovingId(id); setActionError(null);
    try { await deleteEncounterCombatant(encounterId, id); await restoreCombat(); await undoState.refresh(); }
    catch (cause) { setActionError(cause instanceof Error ? cause.message : "Unable to remove combatant."); }
    finally { setRemovingId(null); }
  };

  // Stable callbacks so initiative rows can be memoized without thrashing.
  const handleSelectTarget = React.useCallback(
    (id: string) => setTargetId(id),
    [],
  );

  const [delta, setDelta] = React.useState<string>("");
  const isNarrow = useIsNarrow("(max-width: 1024px)");

  const { active, canNavigate, nextTurn, prevTurn } = useCombatNavigation({
    complete,
    orderedCombatants,
    hasInitiative,
    started,
    loaded,
    round,
    activeId,
    setActiveId,
    setRound,
    persistCombatState,
  });

  const secondsInRound = React.useMemo(() => {
    // Display round time as (Round * 6 - 6): Round 1 => 0s, Round 2 => 6s, etc.
    // Intentionally NOT tied to Prev/Next navigation (active combatant).
    return getSecondsInRound({ started, round });
  }, [started, round]);

  React.useEffect(() => {
    // Keep target valid when combatants change.
    setTargetId((prev) => {
      if (prev && combatants.some((c) => c.id === prev)) return prev;
      return combatants[0]?.id ?? null;
    });
  }, [combatants, setTargetId]);

  const campaignRuleset = state.campaigns.find((campaign) => campaign.id === state.selectedCampaignId)?.ruleset;
  const {
    monsterCache,
    setMonsterCache,
    activeMonster,
    targetMonster,
    ensureMonster,
    resolveMonsterPath,
  } = useMonsterDetailsCache(
    combatants,
    (active as EncounterActor | null) ?? null,
    (target as EncounterActor | null) ?? null,
    inpcsById,
    campaignRuleset,
  );

  useEnsureRosterMonsterDetails({ combatants, inpcs: state.inpcs, monsterDetails: monsterCache, dispatch, ruleset: campaignRuleset });
  const { difficulty, totalXp: totalEncounterXp } = useRosterMetrics({
    combatants,
    inpcs: state.inpcs,
    monsterDetails: monsterCache,
    players: state.players,
    ruleset: campaignRuleset,
  });

  const playerCombatantCount = React.useMemo(
    () => orderedCombatants.filter((c) => c.baseType === "player").length,
    [orderedCombatants],
  );

  const {
    spellLevelCache,
    spellDetail,
    spellError,
    spellLoading,
    openSpellByName,
    closeSpell,
    sortedActiveSpellNames,
    sortedTargetSpellNames,
  } = useSpellModal(activeMonster, targetMonster);

  const {
    applyHpDelta,
    concentrationAlert,
    queueConcentrationChecks, clearConcentrationChecks,
    concentrationBusy, concentrationError, resolveConcentration,
    dismissConcentrationAlert,
    updateCombatant,
    rollInitiativeForMonsters,
    initiativeBusy, initiativeError,
    resetFight,
    endCombat,
    onOpenOverrides,
    onOpenConditions,
    onOpenPolymorph,
  } = useCombatActions({
    campaignId,
    encounterId,
    round,
    orderedCombatants,
    setActiveId,
    setTargetId,
    setRound,
    reloadCombat: restoreCombat,
    inpcsById,
    delta,
    setDelta,
    target: (target as EncounterActor | null) ?? null,
    refresh,
    monsterCache,
    setMonsterCache,
    campaignRuleset,
    dispatch,
  });

  const {
    bulkMode,
    bulkSelectedIds,
    toggleBulkMode: handleToggleBulkMode,
    toggleBulkSelect: handleToggleBulkSelect,
    applyBulkHpDelta,
  } = useBulkDamageMode({ encounterId, delta, setDelta, orderedCombatants, refresh, onConcentrationChecks: queueConcentrationChecks });

  const handleSetInitiative = React.useCallback(
    (id: string, initiative: number) => updateCombatant(id, { initiative }),
    [updateCombatant],
  );

  const handleToggleReaction = React.useCallback(
    (id: string) => {
      const c = orderedCombatants.find((x) => x.id === id);
      if (!c) return;
      void updateCombatant(id, { usedReaction: !c.usedReaction });
    },
    [orderedCombatants, updateCombatant],
  );

  const renderCombatantIcon = React.useCallback(
    (combatant: EncounterActor | null) => (
      <CombatantTypeIcon combatant={combatant ?? undefined} />
    ),
    [],
  );

  const onOpenConditionsFromDelta = React.useCallback(() => {
    if (!active?.id || !target?.id) return;
    const role = target.id === active.id ? "active" : "target";
    onOpenConditions(target.id, role, active.id);
  }, [active?.id, target?.id, onOpenConditions]);

  const handleApplyDamage = React.useCallback(
    (resolvedValue?: string) => {
      if (bulkMode) {
        void applyBulkHpDelta("damage", resolvedValue).catch((cause) => setActionError(cause.message));
        return;
      }
      void applyHpDelta("damage", resolvedValue).catch((cause) => setActionError(cause.message));
    },
    [applyBulkHpDelta, applyHpDelta, bulkMode],
  );

  const handleApplyHeal = React.useCallback((resolvedValue?: string) => {
    if (bulkMode) {
      void applyBulkHpDelta("heal", resolvedValue).catch((cause) => setActionError(cause.message));
      return;
    }
    void applyHpDelta("heal", resolvedValue).catch((cause) => setActionError(cause.message));
  }, [applyBulkHpDelta, applyHpDelta, bulkMode]);

  const activeCtx = useCombatantDetailsCtx({
    isNarrow,
    role: "active",
    combatant: (active as EncounterActor | null) ?? null,
    selectedMonster: applyMonsterAttackOverrides(
      activeMonster ?? null,
      active ?? null,
    ),
    playersById,
    spellNames: sortedActiveSpellNames,
    spellLevels: spellLevelCache,
    roster: orderedCombatants,
    activeForCaster: (active as EncounterActor | null) ?? null,
    currentRound: round,
    updateCombatant,
    onOpenOverrides,
    onOpenConditions,
    onOpenPolymorph,
    openSpellByName,
  });

  const targetCtx = useCombatantDetailsCtx({
    isNarrow,
    role: "target",
    combatant: (target as EncounterActor | null) ?? null,
    selectedMonster: applyMonsterAttackOverrides(
      targetMonster ?? null,
      target ?? null,
    ),
    playersById,
    spellNames: sortedTargetSpellNames,
    spellLevels: spellLevelCache,
    roster: orderedCombatants,
    activeForCaster: (active as EncounterActor | null) ?? null,
    currentRound: round,
    updateCombatant,
    onOpenOverrides,
    onOpenConditions,
    onOpenPolymorph,
    openSpellByName,
    casterIdForTarget: active?.id ?? null,
  });

  // Shown above the fight when ending or resetting it did not go through.
  const [fightError, setFightError] = React.useState<string | null>(null);

  return (
    <div className="dm-combat">
      {(actionError || undoState.error) && <div className="dm-combat-alert" role="alert">{actionError || undoState.error}</div>}
      {fightError && <div className="dm-combat-alert" role="alert">{fightError}</div>}
      {combatStateError && (
        <div className="dm-combat-alert" role="alert">
          {combatStateError}{" "}
          <Button variant="ghost" onClick={() => void retryCombatState()}>
            {translateUi("Retry")}
          </Button>
        </div>
      )}
      {concentrationAlert && (
        <div
          style={{
            marginBottom: 10,
            padding: "10px 14px",
            borderRadius: 10,
            background: "rgba(255, 140, 66, 0.15)",
            border: `1px solid ${theme.colors.accentWarning}`,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
          <span style={{ color: theme.colors.text, fontWeight: 700 }}>
            ⚠️ <strong>{concentrationAlert.name}</strong>{" "}
            {translateUi("is Concentrating — CON Save DC")}{" "}
            <strong>{concentrationAlert.dc}</strong>
          </span>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Button disabled={concentrationBusy} onClick={() => { void resolveConcentration(true); }}>{translateUi("Passed")}</Button>
            <Button disabled={concentrationBusy} variant="danger" onClick={() => { void resolveConcentration(false); }}>{translateUi("Failed")}</Button>
          </div>
          {concentrationError && <div role="alert">{concentrationError}</div>}
          <IconButton
            title={translateUi("Dismiss")}
            onClick={dismissConcentrationAlert}
            variant="ghost"
            size="sm"
          >
            <span
              style={{
                fontWeight: 900,
                fontSize: "var(--fs-title)",
                lineHeight: 1,
              }}
            >
              ×
            </span>
          </IconButton>
        </div>
      )}

      <CombatantHeader
        onUndo={() => { void undoState.undo().then(restored => { if (restored) clearConcentrationChecks(); }); }} undoAvailable={undoState.canUndo} undoBusy={undoState.busy}
        backTo={
          campaignId && encounterId
            ? `/campaign/${campaignId}/roster/${encounterId}`
            : campaignId
              ? `/campaign/${campaignId}`
              : "/"
        }
        backTitle="Back to Roster"
        title={encounter?.name ?? translateUi("Combat")}
        started={started}
        complete={complete}
        needsInitiative={!hasInitiative}
        canRoll={loaded && combatants.length > 0 && !hasInitiative}
        rollLabel={initiativeBusy ? translateUi("Rolling initiative…") : translateUi("Roll Initiative")}
        initiativeBusy={initiativeBusy}
        initiativeError={initiativeError}
        onRollOrReset={rollInitiativeForMonsters}
        onResetFight={() => {
          setFightError(null);
          void resetFight().catch((cause) => setFightError(cause instanceof Error ? cause.message : "Unable to reset the fight. Please try again."));
        }}
        onOpenRewards={encounterId ? () => setRewardsOpen(true) : undefined}
        onOpenSpellBook={openSpellBook}
        onOpenAdventureNotes={openAdventureNotes}
        onEndCombat={() => {
          setFightError(null);
          void endCombat().catch((cause) => setFightError(cause instanceof Error ? cause.message : "Unable to end combat. Please try again."));
        }}
        difficulty={difficulty}
      />

      <DmWorkspace
        workspace="combat"
        allowLayoutEditing={false}
        fixedLayout
        compact={isNarrow}
        header={
          <CombatHudBar
            isNarrow={isNarrow}
            active={active ?? null}
            target={target ?? null}
            playersById={playersById}
            renderCombatantIcon={renderCombatantIcon}
            activeId={active?.id ?? null}
            targetId={target?.id ?? null}
            onOpenConditions={onOpenConditions}
            delta={delta}
            deltaDisabled={
              !bulkMode && (!target || target.baseType === "world")
            }
            onChangeDelta={setDelta}
            onApplyDamage={handleApplyDamage}
            onApplyHeal={handleApplyHeal}
            onOpenConditionsFromDelta={onOpenConditionsFromDelta}
            bulkMode={bulkMode}
            bulkCount={bulkSelectedIds.size}
            onToggleBulkMode={handleToggleBulkMode}
          />
        }
        panels={[
          {
            id: "active",
            title: "Active",
            column: 0,
            content: (
              <CombatantDetailsPanel
                roleTitle="Active"
                role="active"
                combatant={active ?? null}
                ctx={activeCtx}
              />
            ),
          },
          {
            id: "turn-controls",
            title: "Turn Controls",
            column: 1,
            content: (
              <TurnControls
                round={round}
                secondsInRound={
                  typeof secondsInRound === "number" ? secondsInRound : null
                }
                canNavigate={canNavigate}
                onPrev={prevTurn}
                onNext={nextTurn}
              />
            ),
          },
          {
            id: "damage",
            title: "Damage and Healing",
            hidden: !isNarrow,
            column: 1,
            content: isNarrow ? (
              <CombatDeltaControls
                value={delta}
                targetId={target?.id ?? null}
                disabled={!bulkMode && (!target || target.baseType === "world")}
                onChange={setDelta}
                onApplyDamage={handleApplyDamage}
                onApplyHeal={handleApplyHeal}
                onOpenConditions={onOpenConditionsFromDelta}
                bulkMode={bulkMode}
                bulkCount={bulkSelectedIds.size}
                onToggleBulkMode={handleToggleBulkMode}
              />
            ) : null,
          },
          {
            id: "initiative",
            title: "Initiative",
            column: 1,
            content: (
              <CombatOrderPanel
                onRemoveCombatant={(id) => { void removeFromCombat(id); }} removingId={removingId}
                onAddMonsters={encounterId ? () => setMonsterPickerOpen(true) : undefined}
                combatants={orderedCombatants}
                playersById={playersById}
                activeId={activeId}
                targetId={target?.id ?? null}
                onSelectTarget={handleSelectTarget}
                onSetInitiative={handleSetInitiative}
                onToggleReaction={handleToggleReaction}
                bulkMode={bulkMode}
                bulkSelectedIds={bulkSelectedIds}
                onToggleBulkSelect={handleToggleBulkSelect}
              />
            ),
          },
          {
            id: "target",
            title: "Target",
            column: 2,
            content: (
              <CombatantDetailsPanel
                roleTitle="Target"
                role="target"
                combatant={target ?? null}
                ctx={targetCtx}
              />
            ),
          },
        ]}
      />

      {monsterPickerOpen && <React.Suspense fallback={<div role="status">{translateUi("Loading…")}</div>}>
        <MonsterPickerModal isOpen onClose={() => setMonsterPickerOpen(false)} onAddMonster={addMonster} />
      </React.Suspense>}

      <SpellDetailModal
        isOpen={spellLoading || !!spellDetail || !!spellError}
        title={<span>{translateUi("Spell")}</span>}
        isLoading={spellLoading}
        error={spellError}
        spellDetail={spellDetail}
        onClose={closeSpell}
      />

      {rewardsOpen && encounterId && (
        <RewardsModal
          encounterId={encounterId}
          totalXp={totalEncounterXp}
          playerCount={playerCombatantCount}
          orderedCombatants={orderedCombatants}
          monsterCache={monsterCache}
          resolveMonsterPath={resolveMonsterPath}
          ensureMonster={ensureMonster}
          players={state.players}
          onClose={() => setRewardsOpen(false)}
        />
      )}
    </div>
  );
}
