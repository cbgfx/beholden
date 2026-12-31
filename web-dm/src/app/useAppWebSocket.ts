import { useEffect, useRef } from "react";
import { useWs } from "@/services/ws";
import { api, apiCoalesced } from "@/services/api";
import { fetchCampaignCharacter, fetchCampaignCharacters, fetchEncounterActor } from "@/services/actorApi";
import { encounterPath } from "@/services/encounterApi";
import { useDebouncedTaskQueue } from "@beholden/shared/ui/useDebouncedTaskQueue";
import { flattenEncounterActorDto, flattenNoteDto, flattenTreasureDto, type EncounterActorDto, type NoteDto, type TreasureDto } from "@beholden/shared/api";
import {
  fetchAdventureNotesList,
  fetchAdventureTreasureList,
  fetchNoteById,
  fetchBoardColumns,
  fetchCampaignNotesList,
  fetchCampaignTreasureList,
  fetchEncounterTreasureList,
  fetchTreasureById,
} from "@/services/collectionApi";
import type { Adventure, CampaignCharacter, Encounter, EncounterActor, INpc, Note, TreasureEntry } from "@/domain/types/domain";
import type { Action } from "@/store/actions";
import type React from "react";

type Dispatch = React.Dispatch<Action>;

type Deps = {
  selectedCampaignId: string | null;
  selectedAdventureId: string | null;
  selectedEncounterId: string | null;
  /** The encounter actually being viewed on the roster/combat routes (from the URL, not the
   * EncountersPanel selection state) — used only to gate encounter-scoped treasure deltas. */
  viewedEncounterId: string | null;
  dispatch: Dispatch;
  refreshAll: () => Promise<void>;
  refreshCampaign: (campaignId: string) => Promise<void>;
  refreshAdventure: (adventureId: string | null) => Promise<void>;
  refreshEncounter: (encounterId: string | null) => Promise<void>;
};

export function useAppWebSocket({
  selectedCampaignId,
  selectedAdventureId,
  selectedEncounterId,
  viewedEncounterId,
  dispatch: rawDispatch,
  refreshAll,
  refreshCampaign,
  refreshAdventure,
  refreshEncounter,
}: Deps) {
  const enqueueTask = useDebouncedTaskQueue();
  const scopeKey = JSON.stringify([selectedCampaignId, selectedAdventureId, selectedEncounterId, viewedEncounterId]);
  const scope = useRef({ key: scopeKey, generation: 0 });
  if (scope.current.key !== scopeKey) scope.current = { key: scopeKey, generation: scope.current.generation + 1 };
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; scope.current.generation++; }; }, []);

  useWs((msg) => {
    const generation = scope.current.generation;
    const isCurrent = () => active.current && generation === scope.current.generation;
    const dispatch: Dispatch = (action) => { if (isCurrent()) rawDispatch(action); };
    const enqueue: typeof enqueueTask = (key, run, delay) => enqueueTask(key, () => {
      if (isCurrent()) return run();
    }, delay);
    // Mount already performs the first load. Only a real reconnect needs to reconcile data that
    // may have changed while the socket was away; refreshing on the initial `hello` caused a
    // duplicate whole-page replacement and visible flicker.
    if (msg.type === "ws:reconnected") {
      enqueue("refresh:all", async () => {
        await Promise.all([
          refreshAll(),
          selectedCampaignId ? refreshCampaign(selectedCampaignId) : Promise.resolve(),
          selectedAdventureId ? refreshAdventure(selectedAdventureId) : Promise.resolve(),
          (selectedEncounterId || viewedEncounterId)
            ? refreshEncounter(viewedEncounterId ?? selectedEncounterId)
            : Promise.resolve(),
        ]);
      }, 250);
      return;
    }
    if (msg.type === "hello") return;
    if (msg.type === "campaigns:changed" || msg.type === "user:changed") {
      enqueue("refresh:all", async () => { await refreshAll(); }, 250);
      return;
    }

    const p = msg.payload;
    const campaignId = (p && typeof p === "object") ? (p as { campaignId?: unknown }).campaignId : undefined;
    const encounterId = (p && typeof p === "object") ? (p as { encounterId?: unknown }).encounterId : undefined;

    if (msg.type === "adventures:delta" && typeof campaignId === "string" && campaignId === selectedCampaignId) {
      const payload = (p && typeof p === "object") ? (p as {
        action?: "upsert" | "delete" | "refresh";
        adventureId?: string;
      }) : {};
      if (payload.action === "delete" && payload.adventureId) {
        dispatch({ type: "removeAdventure", adventureId: payload.adventureId });
        return;
      }
      if (payload.action === "upsert" && payload.adventureId) {
        enqueue(`delta:adventure:${payload.adventureId}`, async () => {
          const adventure = await api<Adventure>(`/api/adventures/${payload.adventureId}`);
          dispatch({ type: "upsertAdventure", adventure });
        }, 80);
        return;
      }
      enqueue(`refresh:adventures:${selectedCampaignId}`, async () => {
        const adventures = await apiCoalesced<Adventure[]>(`/api/campaigns/${selectedCampaignId}/adventures`);
        dispatch({ type: "setAdventures", adventures });
      });
      return;
    }
    if (msg.type === "players:delta" && typeof campaignId === "string" && campaignId === selectedCampaignId) {
      const payload = (p && typeof p === "object") ? (p as {
        action?: "upsert" | "delete" | "refresh";
        playerId?: string;
      }) : {};
      if (payload.action === "delete" && payload.playerId) {
        dispatch({ type: "removePlayer", playerId: payload.playerId });
        return;
      }
      if (payload.action === "upsert" && payload.playerId) {
        enqueue(`delta:player:${payload.playerId}`, async () => {
          const player = await fetchCampaignCharacter(selectedCampaignId, payload.playerId!);
          dispatch({ type: "upsertPlayer", player: player as CampaignCharacter });
          const activeEncounterId = viewedEncounterId ?? selectedEncounterId;
          if (activeEncounterId) await refreshEncounter(activeEncounterId);
        }, 80);
        return;
      }
      enqueue(`refresh:players:${selectedCampaignId}`, async () => {
        const players = await fetchCampaignCharacters(selectedCampaignId);
        dispatch({ type: "setPlayers", players: players as CampaignCharacter[] });
      });
      return;
    }
    if (msg.type === "inpcs:delta" && typeof campaignId === "string" && campaignId === selectedCampaignId) {
      const payload = (p && typeof p === "object") ? (p as {
        action?: "upsert" | "delete" | "refresh";
        inpcId?: string;
      }) : {};
      if (payload.action === "delete" && payload.inpcId) {
        dispatch({ type: "removeINpc", inpcId: payload.inpcId });
        return;
      }
      if (payload.action === "upsert" && payload.inpcId) {
        enqueue(`delta:inpc:${payload.inpcId}`, async () => {
          const inpc = await api<INpc>(`/api/campaigns/${selectedCampaignId}/inpcs/${payload.inpcId}`);
          dispatch({ type: "upsertINpc", inpc });
        }, 80);
        return;
      }
      enqueue(`refresh:inpcs:${selectedCampaignId}`, async () => {
        const inpcs = await apiCoalesced<INpc[]>(`/api/campaigns/${selectedCampaignId}/inpcs`);
        dispatch({ type: "setINpcs", inpcs });
      });
      return;
    }
    if (msg.type === "encounters:delta" && typeof campaignId === "string" && campaignId === selectedCampaignId) {
      const payload = (p && typeof p === "object") ? (p as {
        action?: "upsert" | "delete" | "refresh";
        encounterId?: string;
        adventureId?: string;
      }) : {};
      if (typeof payload.adventureId !== "string" || payload.adventureId !== selectedAdventureId) return;
      if (payload.action === "delete" && payload.encounterId) {
        dispatch({ type: "removeEncounter", encounterId: payload.encounterId });
        return;
      }
      if (payload.action === "upsert" && payload.encounterId) {
        enqueue(`delta:encounter:${payload.encounterId}`, async () => {
          const encounter = await api<Encounter>(encounterPath(payload.encounterId!));
          dispatch({ type: "upsertEncounter", encounter });
        }, 80);
        return;
      }
      enqueue(`refresh:encounters:${selectedAdventureId}`, async () => {
        const encounters = await apiCoalesced<Encounter[]>(`/api/adventures/${selectedAdventureId}/encounters`);
        dispatch({ type: "setEncounters", encounters });
      });
      return;
    }
    if (msg.type === "notes:delta" && typeof campaignId === "string" && campaignId === selectedCampaignId) {
      const payload = (p && typeof p === "object") ? (p as {
        action?: "upsert" | "delete" | "refresh";
        noteId?: string;
        adventureId?: string | null;
        note?: NoteDto;
      }) : {};
      if (payload.action === "delete" && payload.noteId) {
        if (payload.adventureId) {
          if (payload.adventureId === selectedAdventureId) {
            dispatch({ type: "removeAdventureNote", noteId: payload.noteId });
          }
        } else {
          dispatch({ type: "removeCampaignNote", noteId: payload.noteId });
        }
        return;
      }
      if (payload.action === "upsert" && payload.noteId) {
        if (payload.note && typeof payload.note === "object") {
          const flat = flattenNoteDto(payload.note as NoteDto);
          if (payload.adventureId) {
            if (payload.adventureId === selectedAdventureId) {
              dispatch({ type: "upsertAdventureNote", note: flat as Note });
            }
          } else {
            dispatch({ type: "upsertCampaignNote", note: flat as Note });
          }
          return;
        }
        enqueue(`delta:note:${payload.noteId}`, async () => {
          const note = await fetchNoteById(payload.noteId!);
          if (payload.adventureId) {
            if (payload.adventureId === selectedAdventureId) {
              dispatch({ type: "upsertAdventureNote", note: note as Note });
            }
          } else {
            dispatch({ type: "upsertCampaignNote", note: note as Note });
          }
        }, 80);
        return;
      }
      if (payload.adventureId === null) {
        enqueue(`refresh:campaign-notes:${selectedCampaignId}`, async () => {
          // Changes to the plot board's columns are announced this way too.
          const [notes, columns] = await Promise.all([fetchCampaignNotesList(selectedCampaignId), fetchBoardColumns(selectedCampaignId)]);
          dispatch({ type: "setBoardColumns", columns });
          dispatch({ type: "setCampaignNotes", notes: notes as Note[] });
        });
      } else if (typeof payload.adventureId === "string" && payload.adventureId === selectedAdventureId) {
        enqueue(`refresh:adventure-notes:${selectedAdventureId}`, async () => {
          const notes = await fetchAdventureNotesList(selectedAdventureId);
          dispatch({ type: "setAdventureNotes", notes });
        });
      }
      return;
    }
    if (msg.type === "treasure:delta" && typeof campaignId === "string" && campaignId === selectedCampaignId) {
      const payload = (p && typeof p === "object") ? (p as {
        action?: "upsert" | "delete" | "refresh";
        treasureId?: string;
        adventureId?: string | null;
        encounterId?: string | null;
        treasure?: TreasureDto;
      }) : {};

      // Encounter and adventure checks are independent (not else-if): an encounter-scoped row
      // carries both ids (the encounter's adventure is denormalized onto it), so a single delta
      // can update both the encounter builder/fight screen's list AND the main adventure page's
      // rollup list at once, if both happen to be the "selected" scope right now.
      const matchesEncounter = Boolean(payload.encounterId) && payload.encounterId === viewedEncounterId;
      const matchesAdventure = Boolean(payload.adventureId) && payload.adventureId === selectedAdventureId;
      const isCampaignScope = !payload.adventureId && !payload.encounterId;

      if (payload.action === "delete" && payload.treasureId) {
        if (matchesEncounter) dispatch({ type: "removeEncounterTreasure", treasureId: payload.treasureId });
        if (matchesAdventure) dispatch({ type: "removeAdventureTreasure", treasureId: payload.treasureId });
        if (isCampaignScope) dispatch({ type: "removeCampaignTreasure", treasureId: payload.treasureId });
        return;
      }
      if (payload.action === "upsert" && payload.treasureId) {
        const applyEntry = (entry: TreasureEntry) => {
          if (matchesEncounter) dispatch({ type: "upsertEncounterTreasure", entry });
          if (matchesAdventure) dispatch({ type: "upsertAdventureTreasure", entry });
          if (isCampaignScope) dispatch({ type: "upsertCampaignTreasure", entry });
        };
        if (payload.treasure && typeof payload.treasure === "object") {
          applyEntry(flattenTreasureDto(payload.treasure as TreasureDto) as TreasureEntry);
          return;
        }
        enqueue(`delta:treasure:${payload.treasureId}`, async () => {
          const entry = await fetchTreasureById(payload.treasureId!);
          applyEntry(entry as TreasureEntry);
        }, 80);
        return;
      }
      if (matchesEncounter) {
        enqueue(`refresh:encounter-treasure:${viewedEncounterId}`, async () => {
          const treasure = await fetchEncounterTreasureList(viewedEncounterId!);
          dispatch({ type: "setEncounterTreasure", treasure: treasure as TreasureEntry[] });
        });
      }
      if (matchesAdventure) {
        enqueue(`refresh:adventure-treasure:${selectedAdventureId}`, async () => {
          const treasure = await fetchAdventureTreasureList(selectedAdventureId!);
          dispatch({ type: "setAdventureTreasure", treasure: treasure as TreasureEntry[] });
        });
      }
      if (isCampaignScope) {
        enqueue(`refresh:campaign-treasure:${selectedCampaignId}`, async () => {
          const treasure = await fetchCampaignTreasureList(selectedCampaignId);
          dispatch({ type: "setCampaignTreasure", treasure: treasure as TreasureEntry[] });
        });
      }
      return;
    }
    if (
      msg.type === "encounter:combatantsDelta"
      && typeof encounterId === "string"
      && encounterId === (viewedEncounterId ?? selectedEncounterId)
    ) {
      const payload = (p && typeof p === "object") ? (p as {
        action?: "upsert" | "delete" | "refresh";
        combatantId?: string;
        combatant?: EncounterActorDto;
      }) : {};
      if (payload.action === "delete" && payload.combatantId) {
        dispatch({ type: "removeCombatant", combatantId: payload.combatantId });
        return;
      }
      if (payload.action === "upsert" && payload.combatantId) {
        if (payload.combatant && typeof payload.combatant === "object") {
          dispatch({
            type: "upsertCombatant",
            combatant: flattenEncounterActorDto(payload.combatant) as EncounterActor,
          });
          return;
        }
        enqueue(`delta:combatant:${payload.combatantId}`, async () => {
          const combatant = await fetchEncounterActor(encounterId, payload.combatantId!);
          dispatch({ type: "upsertCombatant", combatant: combatant as EncounterActor });
        }, 80);
        return;
      }
      enqueue(`refresh:encounter:${encounterId}`, async () => {
        await refreshEncounter(encounterId);
      }, 100);
      return;
    }
  });
}
