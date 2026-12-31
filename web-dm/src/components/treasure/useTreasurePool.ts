import React from "react";
import { api, jsonInit } from "@/services/api";
import {
  fetchAdventureTreasureList,
  fetchCampaignTreasureList,
  fetchEncounterTreasureList,
} from "@/services/collectionApi";
import type { TreasureEntry } from "@/domain/types/domain";
import { useStore } from "@/store";
import { useWs } from "@/services/ws";
import type { AddItemPayload } from "@/views/CampaignView/components/ItemPickerModal";

export type TreasureScope =
  | { level: "campaign" }
  | { level: "adventure"; adventureId: string }
  | { level: "encounter"; encounterId: string };

/**
 * Shared add/award/refresh logic for a campaign, adventure, or encounter treasure pool. Used by
 * the standalone TreasurePanel (encounter builder, adventure/campaign main page) as well as the
 * combat Rewards modal's "Monster carried Loot" section, so all of them stay in sync against the
 * same server flow.
 */
export function useTreasurePool(scope: TreasureScope) {
  const { state, dispatch } = useStore();

  // Callers commonly pass a fresh scope object literal on every render (e.g.
  // `useTreasurePool({ level: "encounter", encounterId })` inline). Depending on `scope` itself
  // in the callbacks below would make every one of them (and the refresh effect) re-run on every
  // render, not just when the scope actually changes. Derive a stable primitive key instead.
  const scopeKey = scope.level === "encounter" ? `encounter:${scope.encounterId}`
    : scope.level === "adventure" ? `adventure:${scope.adventureId}`
    : "campaign";

  const treasure = scope.level === "encounter" ? state.encounterTreasure
    : scope.level === "adventure" ? state.adventureTreasure
    : state.campaignTreasure;

  const scopeIdentity = JSON.stringify([scopeKey, state.selectedCampaignId]);
  const scopeRef = React.useRef({ identity: scopeIdentity });
  if (scopeRef.current.identity !== scopeIdentity) scopeRef.current = { identity: scopeIdentity };
  const owner = scopeRef.current;
  const active = React.useRef(true);
  const pendingRead = React.useRef<AbortController | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const isCurrent = React.useCallback(() => active.current && scopeRef.current === owner, [owner]);
  React.useEffect(() => {
    active.current = true;
    return () => { active.current = false; pendingRead.current?.abort(); };
  }, []);

  const refreshTreasure = React.useCallback(async (saved = false) => {
    if (!isCurrent()) return;
    pendingRead.current?.abort();
    const controller = new AbortController();
    pendingRead.current = controller;
    const current = () => isCurrent() && !controller.signal.aborted;
    setError(null);
    try {
      if (scope.level === "encounter") {
        const rows = await fetchEncounterTreasureList(scope.encounterId, controller.signal) as TreasureEntry[];
        if (current()) dispatch({ type: "setEncounterTreasure", treasure: rows });
        return;
      }
      if (!state.selectedCampaignId) return;
      // Publish both lists together; a failed adventure read must not leave a half-refreshed pool.
      const [campaign, adventure] = await Promise.all([
        fetchCampaignTreasureList(state.selectedCampaignId, controller.signal),
        scope.level === "adventure" ? fetchAdventureTreasureList(scope.adventureId, controller.signal) : Promise.resolve([]),
      ]);
      if (!current()) return;
      dispatch({ type: "setCampaignTreasure", treasure: campaign as TreasureEntry[] });
      dispatch({ type: "setAdventureTreasure", treasure: adventure as TreasureEntry[] });
    } catch (cause) {
      if (current()) setError(`${saved ? "Change saved, but treasure could not be refreshed. " : ""}${cause instanceof Error ? cause.message : "Could not load treasure."}`);
    } finally {
      if (pendingRead.current === controller) pendingRead.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- scopeKey represents the scope value
  }, [dispatch, scopeKey, state.selectedCampaignId, isCurrent]);

  React.useEffect(() => {
    void refreshTreasure();
    return () => pendingRead.current?.abort();
  }, [refreshTreasure]);

  // Whatever was added or awarded while the connection was down was never announced here.
  useWs((message) => { if (message.type === "ws:reconnected") void refreshTreasure(); });

  const mutate = React.useCallback(async (send: () => Promise<unknown>) => {
    if (!isCurrent()) return false;
    setError(null);
    try {
      await send();
    } catch (cause) {
      if (isCurrent()) setError(cause instanceof Error ? cause.message : "Could not save treasure.");
      return false;
    }
    if (isCurrent()) await refreshTreasure(true);
    return true;
  }, [isCurrent, refreshTreasure]);

  const addItem = React.useCallback(async (payload: AddItemPayload) => {
    const endpoint = scope.level === "encounter"
      ? `/api/encounters/${scope.encounterId}/treasure`
      : scope.level === "adventure"
        ? `/api/adventures/${scope.adventureId}/treasure`
        : state.selectedCampaignId
          ? `/api/campaigns/${state.selectedCampaignId}/treasure`
          : null;
    if (!endpoint) return;

    await mutate(() => api(endpoint, jsonInit("POST", { source: "compendium", itemId: payload.itemId, qty: payload.qty })));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- scopeKey intentionally stands in for `scope`
  }, [scopeKey, state.selectedCampaignId, mutate]);

  const remove = React.useCallback(async (id: string) => {
    await mutate(() => api(`/api/treasure/${id}`, { method: "DELETE" }));
  }, [mutate]);

  const updateQty = React.useCallback(async (id: string, qty: number) => {
    await mutate(() => api(`/api/treasure/${id}/qty`, jsonInit("PATCH", { qty })));
  }, [mutate]);

  const awarding = React.useRef(false);
  const [awardTreasure, setAwardTreasure] = React.useState<TreasureEntry | null>(null);
  const [awardBusy, setAwardBusy] = React.useState(false);
  const [awardError, setAwardError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setAwardTreasure(null);
    setAwardBusy(false);
    setAwardError(null);
  }, [owner]);

  const award = React.useCallback(async (playerId: string, quantity: number) => {
    if (!awardTreasure || awarding.current || !isCurrent()) return;
    awarding.current = true;
    setAwardBusy(true);
    setAwardError(null);
    try {
      await api(`/api/treasure/${awardTreasure.id}/award`, jsonInit("POST", { playerId, quantity }));
      if (isCurrent()) { setAwardTreasure(null); await refreshTreasure(true); }
    } catch (error) {
      if (isCurrent()) setAwardError(error instanceof Error ? error.message : "Could not award treasure.");
    } finally {
      awarding.current = false;
      if (isCurrent()) setAwardBusy(false);
    }
  }, [awardTreasure, refreshTreasure, isCurrent]);

  return {
    treasure,
    error,
    refreshTreasure,
    addItem,
    remove,
    updateQty,
    award,
    awardTreasure,
    setAwardTreasure,
    awardBusy,
    awardError,
    setAwardError,
  };
}
