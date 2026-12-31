import * as React from "react";
import type { Encounter } from "@/domain/types/domain";
import { fetchEncounter } from "@/services/encounterApi";
import { useStore } from "@/store";

/**
 * The encounter a page is about. The store only holds the encounters of the adventure that is open,
 * so a page opened from a bookmark or after a reload has to read its own.
 */
export function useLoadedEncounter(encounterId: string | undefined): Encounter | null {
  const { state, dispatch } = useStore();
  const [loaded, setLoaded] = React.useState<Encounter | null>(null);

  React.useEffect(() => {
    if (!encounterId) return;
    const controller = new AbortController();
    void fetchEncounter(encounterId, controller.signal)
      .then((encounter) => {
        if (controller.signal.aborted) return;
        setLoaded(encounter);
        dispatch({ type: "upsertEncounter", encounter });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) console.error("Failed to load encounter", error);
      });
    return () => controller.abort();
  }, [dispatch, encounterId]);

  // `loaded` may still be the encounter that was open before this one.
  return state.encounters.find((encounter) => encounter.id === encounterId)
    ?? (loaded?.id === encounterId ? loaded : null);
}
