import { api } from "@/services/api";
import React, { useState } from "react";
import type { LevelUpCharacter, LevelUpFeatDetail } from "./LevelUpTypes";

/** Full details of the feats a DM granted on top of the ones from levels. */
export function useExtraFeatDetails(char: LevelUpCharacter | null): LevelUpFeatDetail[] {
  const [existingExtraFeatDetails, setExistingExtraFeatDetails] = useState<LevelUpFeatDetail[]>([]);
  const existingExtraFeatKey = JSON.stringify(char?.characterData?.extraFeatIds ?? []);
  const extraFeatRuleset = char?.ruleset;
  React.useEffect(() => {
    setExistingExtraFeatDetails([]);
    const ids: string[] = JSON.parse(existingExtraFeatKey);
    if (!ids.length || !extraFeatRuleset) return;
    let active = true;
    api<{ rows: Array<{ id: string; feat: LevelUpFeatDetail | null }> }>("/api/compendium/feats/lookup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids, ruleset: extraFeatRuleset }) })
      .then(result => { if (active) setExistingExtraFeatDetails(result.rows.flatMap(row => row.feat ? [{ ...row.feat, id: row.id }] : [])); })
      .catch(() => { /* Submission retries required definitions before it can save. */ });
    return () => { active = false; };
  }, [existingExtraFeatKey, extraFeatRuleset]);
  return existingExtraFeatDetails;
}
