import { useCallback, useEffect, useState } from "react";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { useDebouncedSingleflight } from "@beholden/shared/ui/useDebouncedSingleflight";
import { api } from "@/services/api";
import { useWs } from "@/services/ws";
import type { PlayerBinder } from "./playerBinderTypes";

/** The Binder a character can see; null reads nothing. It is read again when someone in it dies or comes back. */
export function usePlayerBinder(characterId: string | null) {
  const t = useUiTranslation("playerUi");
  // Kept with the character it belongs to, so a slow answer for the previous one is never shown.
  const [loaded, setLoaded] = useState<{ id: string; data: PlayerBinder } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!characterId) return;
    const data = await api<PlayerBinder>(`/api/me/characters/${characterId}/binder`);
    setLoaded({ id: characterId, data });
  }, [characterId]);

  useEffect(() => {
    let current = true;
    setError(null);
    load().catch(() => { if (current) setError(t("This character is not attached to a Binder.")); });
    return () => { current = false; };
  }, [load, t]);

  // A failed reload leaves the Binder on screen and is retried.
  const reload = useDebouncedSingleflight(load);
  useWs((message) => {
    if (message.type === "players:delta" && (message.payload as { lifeStatusChanged?: boolean } | undefined)?.lifeStatusChanged) reload(0);
  });

  return { data: loaded?.id === characterId ? loaded.data : null, error };
}
