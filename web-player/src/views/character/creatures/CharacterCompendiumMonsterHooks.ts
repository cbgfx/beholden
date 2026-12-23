import { useEffect, useState } from "react";
import { monsterPath } from "@beholden/shared/domain/compendium/monsterPath";
import type { Ruleset } from "@beholden/shared/domain/compendium/useAvailableRulesets";
import { api } from "@/services/api";

/** `edition` is the one to use when the monster exists in both. */
export function useCompendiumMonster(
  monsterId: string | null | undefined,
  edition: Ruleset | null | undefined,
  missingMessage: string,
) {
  const path = monsterId ? monsterPath(monsterId, edition) : null;
  const [monster, setMonster] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!path) {
      setMonster(null);
      setBusy(false);
      setError(null);
      return;
    }
    let alive = true;
    setBusy(true);
    setError(null);
    api<any>(path)
      .then((data) => { if (alive) setMonster(data); })
      .catch((e) => {
        if (alive) {
          setMonster(null);
          setError(e?.message ?? missingMessage);
        }
      })
      .finally(() => { if (alive) setBusy(false); });
    return () => { alive = false; };
  }, [path, missingMessage]);

  return { monster, busy, error };
}
