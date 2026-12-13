// web-dm/src/drawers/drawers/useConditionsDrawerState.ts
// Condition business rules (caster association, ability claiming, expiry cycling) and the
// debounced-commit state machine behind CombatantConditionsDrawer. No rendering here.
import React from "react";
import type { EncounterActorDto } from "@beholden/shared/api";
import type { SharedAbilityKey, SharedConditionInstance } from "@beholden/shared/domain";
import { putEncounterCombatant } from "@/services/encounterApi";
import { api } from "@/services/api";
import { useSpellConditions } from "@beholden/shared/domain/compendium/useSpellConditions";
import { useStore, type DrawerState } from "@/store";
import { CONDITION_DEFS } from "@/domain/conditions";

export type ConditionsDrawerState = Exclude<Extract<DrawerState, { type: "combatantConditions" }>, null>;

export type ConditionInstance = SharedConditionInstance & { expiresAtRound?: number | null };

export const CONDITION_ABILITIES: Array<{ key: SharedAbilityKey; label: string }> = [
  { key: "str", label: "Strength (Str)" },
  { key: "dex", label: "Dexterity (Dex)" },
  { key: "con", label: "Constitution (Con)" },
  { key: "int", label: "Intelligence (Int)" },
  { key: "wis", label: "Wisdom (Wis)" },
  { key: "cha", label: "Charisma (Cha)" },
];

/** Cycle the expiry round: null → cr+1 → cr+2 → cr+3 → cr+4 → null */
export function cycleExpiry(current: number | null | undefined, cr: number): number | null {
  if (current == null) return cr + 1;
  const remaining = current - cr;
  if (remaining <= 0) return cr + 1;   // was expired — reset to +1
  if (remaining >= 4) return null;      // at max — clear
  return cr + remaining + 1;
}

export function useConditionsDrawerState(
  drawer: ConditionsDrawerState,
  refreshEncounter: (eid: string | null) => Promise<void>,
) {
  const { state } = useStore();
  // Hexed, Marked, Mage Armor and the like are defined by their spells in the compendium.
  const campaignRuleset = state.campaigns.find((campaign) => campaign.id === state.selectedCampaignId)?.ruleset;
  const spellConditions = useSpellConditions(api, campaignRuleset);
  const spellConditionByKey = React.useMemo(
    () => new Map((spellConditions ?? []).map((condition) => [condition.key, condition])),
    [spellConditions],
  );
  // A condition the compendium doesn't describe (still loading, or its pack was removed) keeps the
  // caster it was saved with.
  const needsCaster = React.useCallback(
    (condition: ConditionInstance) => spellConditionByKey.get(condition.key)?.needsCaster ?? Boolean(condition.casterId),
    [spellConditionByKey],
  );
  const [conds, setConds] = React.useState<ConditionInstance[]>([]);
  const debounceRef = React.useRef<number | null>(null);
  const skipNextCommitRef = React.useRef<boolean>(true);
  // Refs to latest values — used in the unmount flush below (initialized after commit is declared).
  const condsRef = React.useRef<ConditionInstance[]>(conds);
  const commitRef = React.useRef<(c: ConditionInstance[]) => Promise<void>>(async () => { /* populated below */ });

  const currentRound = drawer.currentRound ?? 0;

  const combatant = React.useMemo(
    () => state.combatants.find((x) => x.id === drawer.combatantId),
    [drawer.combatantId, state.combatants]
  );

  React.useEffect(() => {
    if (!combatant) { setConds([]); return; }
    const raw = Array.isArray(combatant.conditions) ? combatant.conditions : [];
    // One creature can't have the same ability picked twice for the same condition.
    const claimedAbilities = new Set<string>();
    skipNextCommitRef.current = true;
    setConds(raw.map((x) => {
      const key = String(x.key ?? "");
      const requestedHexAbility = x.hexAbility;
      const validHexAbility = CONDITION_ABILITIES.some((ability) => ability.key === requestedHexAbility)
        ? requestedHexAbility as SharedAbilityKey
        : undefined;
      const claim = `${key}:${validHexAbility}`;
      const hexAbility = validHexAbility && !claimedAbilities.has(claim) ? validHexAbility : undefined;
      if (hexAbility) claimedAbilities.add(claim);

      return {
        ...x,
        key,
        casterId: x.casterId ?? null,
        expiresAtRound: x.expiresAtRound != null ? Number(x.expiresAtRound) : null,
        hexAbility,
      };
    }));
  }, [combatant]);

  const commit = React.useCallback(
    async (nextConds: ConditionInstance[]) => {
      const d = drawer;
      const next = nextConds.map((c) => ({
        ...c,
        key: c.key,
        casterId: c.casterId ?? null,
        expiresAtRound: c.expiresAtRound ?? null,
      }));
      try {
        const casterIds = [...new Set(
          next
            .filter((condition) => needsCaster(condition) && condition.casterId)
            .map((condition) => condition.casterId as string),
        )];
        for (const casterId of casterIds) {
          const caster = state.combatants.find((combatant) => combatant.id === casterId);
          if (!caster || caster.conditions?.some((condition) => condition.key === "concentration")) continue;
          const casterConditions = [...(caster.conditions ?? []), { key: "concentration" }];
          const updatedCaster = await putEncounterCombatant<EncounterActorDto>(
            d.encounterId,
            casterId,
            { conditions: casterConditions },
          );
          const concentrationId = updatedCaster.live.conditions
            .find((condition) => condition.key === "concentration")?.concentrationId ?? null;
          for (const condition of next) {
            if (condition.casterId === casterId && needsCaster(condition)) {
              condition.concentrationId = concentrationId;
            }
          }
        }
        await putEncounterCombatant(d.encounterId, d.combatantId, {
          conditions: next,
          previousConditions: combatant?.conditions ?? [],
        });
        await refreshEncounter(d.encounterId);
      } catch {
        // A newer DM/player edit wins. Refresh instead of silently overwriting or leaving stale UI.
        await refreshEncounter(d.encounterId);
      }
    },
    [combatant?.conditions, drawer, needsCaster, refreshEncounter, state.combatants]
  );

  // Keep latest-value refs in sync (needed for the unmount flush).
  React.useEffect(() => { condsRef.current = conds; });
  React.useEffect(() => { commitRef.current = commit; }, [commit]);

  // Debounced auto-save on any condition change.
  React.useEffect(() => {
    if (skipNextCommitRef.current) { skipNextCommitRef.current = false; return; }
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      debounceRef.current = null;
      void commitRef.current(condsRef.current);
    }, 250);
    return () => { if (debounceRef.current) window.clearTimeout(debounceRef.current); };
  }, [conds]);

  // Flush any pending debounced save when the drawer unmounts (e.g. user presses "End" mid-edit).
  React.useEffect(() => {
    return () => {
      if (debounceRef.current) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
        void commitRef.current(condsRef.current);
      }
    };
  }, []); // intentionally empty — runs only on unmount

  const conditionDefs = React.useMemo(
    () => [...CONDITION_DEFS, ...(spellConditions ?? []).map(({ key, name }) => ({ key, name }))],
    [spellConditions],
  );
  const allowedKeys = React.useMemo(() => {
    if (drawer.role === "active") return new Set<string>(["concentration", "invisible"]);
    const s = new Set(conditionDefs.map((c) => c.key));
    s.delete("concentration");
    return s;
  }, [conditionDefs, drawer.role]);

  const toggle = React.useCallback((key: string) => {
    setConds((prev) => {
      const idx = prev.findIndex((c) => c.key === key);
      if (idx >= 0) { const next = [...prev]; next.splice(idx, 1); return next; }
      return [...prev, { key }];
    });
  }, []);

  // If the chosen caster currently has an active "concentration" condition, tie this dependent
  // condition to that specific session (rather than just the caster) so ending a LATER, unrelated
  // concentration of theirs doesn't also sweep this one away. Best-effort: if the caster isn't
  // concentrating (or has no id yet), the condition falls back to caster-only ownership.
  const concentrationIdFor = React.useCallback((casterId: string | null): string | null => {
    if (!casterId) return null;
    const caster = state.combatants.find((x) => x.id === casterId);
    const concentration = caster?.conditions?.find((c) => c.key === "concentration");
    return (concentration?.concentrationId as string | undefined) ?? null;
  }, [state.combatants]);

  const addCasterCondition = React.useCallback((key: string) => {
    const defaultCaster = drawer.activeIdForCaster ?? null;
    setConds((prev) => [...prev, { key, casterId: defaultCaster, concentrationId: concentrationIdFor(defaultCaster) }]);
  }, [drawer.activeIdForCaster, concentrationIdFor]);

  const setCasterForIndex = React.useCallback((idx: number, casterId: string | null) => {
    setConds((prev) => {
      const next = [...prev];
      next[idx] = { ...next[idx], casterId, concentrationId: concentrationIdFor(casterId) };
      return next;
    });
  }, [concentrationIdFor]);

  const setHexAbilityForIndex = React.useCallback((idx: number, hexAbility: SharedAbilityKey | null) => {
    setConds((prev) => {
      const next = [...prev];
      const condition = { ...next[idx] };
      if (hexAbility) condition.hexAbility = hexAbility;
      else delete condition.hexAbility;
      next[idx] = condition;
      return next;
    });
  }, []);

  const setExpiryForIndex = React.useCallback((idx: number, expiresAtRound: number | null) => {
    setConds((prev) => { const next = [...prev]; next[idx] = { ...next[idx], expiresAtRound }; return next; });
  }, []);

  const removeAt = React.useCallback((idx: number) => {
    setConds((prev) => { const next = [...prev]; next.splice(idx, 1); return next; });
  }, []);

  const selectedKeys = new Set(conds.map((c) => c.key));
  // Concentration and whatever depends on it are grouped apart from ordinary conditions.
  const isConcentrationLinked = (key: string) =>
    key === "concentration" || spellConditionByKey.get(key)?.needsCaster === true;
  const visibleDefs = conditionDefs
    .filter((c) => allowedKeys.has(c.key))
    .sort((a, b) => a.name.localeCompare(b.name));
  const conditionGroups = [
    visibleDefs.filter((condition) => !isConcentrationLinked(condition.key)),
    visibleDefs.filter((condition) => isConcentrationLinked(condition.key)),
  ].filter((group) => group.length > 0);

  return {
    combatants: state.combatants,
    conds,
    currentRound,
    selectedKeys,
    conditionDefs,
    spellConditionByKey,
    needsCaster,
    conditionGroups,
    toggle,
    addCasterCondition,
    setCasterForIndex,
    setHexAbilityForIndex,
    setExpiryForIndex,
    removeAt,
  };
}
