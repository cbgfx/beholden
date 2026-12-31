import { classTalentsUrl } from "@/services/classTalents";
import React from "react";
import { projectCharacterBuild } from "@beholden/shared/domain/characterBuild";
import { api } from "@/services/api";
import { useCharacterSnapshot } from "./useCharacterSnapshot";
import {
  fetchGrandBackgroundDetail,
  fetchGrandClassDetail,
  fetchGrandSpeciesDetail,
} from "@/services/compendiumApi";
import type {
  ClassRestDetail,
  RaceFeatureDetail,
  BackgroundFeatureDetail,
  FeatFeatureDetail,
  LevelUpFeatDetail,
  InvocationFeatureDetail,
  ClassFeatFeatureDetail,
  CharacterClassDetailSelection,
} from "@/views/character/CharacterViewHelpers";
import { getPrimaryCharacterClassEntry, normalizeCharacterClasses } from "@/views/character/CharacterViewHelpers";

type ClassTalentLookupRow = {
  id: string;
  name: string;
  text?: string | null;
  effects?: unknown[];
};

type FeatLookupRow = {
  id: string;
  feat: FeatFeatureDetail | null;
};

/** The five separate loads a character's worked-out AC, HP maximum and speed depend on. */
type DetailKind = "class" | "species" | "background" | "feats" | "invocations";

/** "It is not in the compendium" is an answer; a dropped connection or a server error is not. */
const isMissing = (error: unknown): boolean => (error as { status?: number } | null)?.status === 404;

export function useCharacterData(id: string | undefined) {
  const { char, setChar, loading, error, setError, fetchChar, reloadChar, refreshChar } = useCharacterSnapshot(id);
  const [classDetail, setClassDetail] = React.useState<ClassRestDetail | null>(null);
  const [classSelections, setClassSelections] = React.useState<CharacterClassDetailSelection[]>([]);
  const [raceDetail, setRaceDetail] = React.useState<RaceFeatureDetail | null>(null);
  const [backgroundDetail, setBackgroundDetail] = React.useState<BackgroundFeatureDetail | null>(null);
  const [bgOriginFeatDetail, setBgOriginFeatDetail] = React.useState<FeatFeatureDetail | null>(null);
  const [raceFeatDetail, setRaceFeatDetail] = React.useState<FeatFeatureDetail | null>(null);
  const [classFeatDetails, setClassFeatDetails] = React.useState<ClassFeatFeatureDetail[]>([]);
  const [levelUpFeatDetails, setLevelUpFeatDetails] = React.useState<LevelUpFeatDetail[]>([]);
  const [extraFeatDetails, setExtraFeatDetails] = React.useState<FeatFeatureDetail[]>([]);
  const [invocationDetails, setInvocationDetails] = React.useState<InvocationFeatureDetail[]>([]);

  const characterData = React.useMemo(() => char?.characterData ? projectCharacterBuild(char.characterData) : undefined, [char?.characterData]);
  const primaryClassEntry = getPrimaryCharacterClassEntry(characterData);
  const classEntries = React.useMemo(() => normalizeCharacterClasses(characterData), [characterData]);

  // What each load last finished for. Everything is ready when each one matches what the character
  // needs now, so a newly picked feat counts as "not ready" from the first render that has it.
  const [loadedFor, setLoadedFor] = React.useState<Partial<Record<DetailKind, string | null>>>({});
  const markLoaded = React.useCallback((kind: DetailKind, key: string | null) => {
    setLoadedFor((previous) => previous[kind] === key ? previous : { ...previous, [kind]: key });
  }, []);
  // The saved picks themselves; the names in the proficiencies are only a copy of them.
  // A feat (Martial Adept) saves its maneuvers by name, so those do come from the proficiencies.
  const talentPicks = React.useMemo(() => [
    ...Object.entries(characterData?.chosenFeatureChoices ?? {}).flatMap(([key, picked]) => {
      const kind = key.endsWith(":metamagic") ? "metamagic" as const : key.endsWith(":maneuvers") ? "maneuver" as const : null;
      return kind ? picked.map((id) => ({ kind, id: id as string | null, name: null as string | null })) : [];
    }),
    ...(characterData?.proficiencies?.maneuvers ?? []).filter((entry) => !entry.id && entry.name)
      .map((entry) => ({ kind: "maneuver" as const, id: null as string | null, name: entry.name as string | null })),
  ], [characterData?.chosenFeatureChoices, characterData?.proficiencies?.maneuvers]);
  const neededFor: Record<DetailKind, string> = {
    class: JSON.stringify([char?.ruleset, classEntries]),
    species: JSON.stringify([char?.ruleset, characterData?.raceId]),
    background: JSON.stringify([char?.ruleset, characterData?.bgId]),
    // Which background feat applies can depend on the background's own details.
    feats: JSON.stringify([
      char?.ruleset, characterData?.chosenRaceFeatId, characterData?.chosenBgOriginFeatId, characterData?.chosenClassFeatIds,
      characterData?.chosenLevelUpFeats, characterData?.extraFeatIds, backgroundDetail?.proficiencies?.feats, backgroundDetail?.proficiencies?.featChoice,
    ]),
    invocations: JSON.stringify([char?.ruleset, characterData?.classSpellSelections, characterData?.proficiencies?.invocations, talentPicks]),
  };
  const detailsReady = Boolean(char)
    && (Object.keys(neededFor) as DetailKind[]).every((kind) => loadedFor[kind] === neededFor[kind]);
  const { class: classKey, species: speciesKey, background: backgroundKey, feats: featsKey, invocations: invocationsKey } = neededFor;

  React.useEffect(() => {
    const loadableEntries = classEntries.filter((entry) => Boolean(entry.classId));
    if (loadableEntries.length === 0 || !char?.ruleset) {
      setClassDetail(null);
      setClassSelections([]);
      markLoaded("class", classKey);
      return;
    }
    const ruleset = char.ruleset;
    let alive = true;
    let failed = false;
    Promise.all(loadableEntries.map(async (entry) => ({
      entry,
      detail: await fetchGrandClassDetail<ClassRestDetail>(entry.classId!, ruleset).catch((error: unknown) => {
        if (!isMissing(error)) failed = true;
        return null;
      }),
    })))
      .then((loaded) => {
        if (!alive) return;
        const selections = loaded.filter(
          (value): value is CharacterClassDetailSelection => Boolean(value.detail),
        );
        setClassSelections(selections);
        setClassDetail(selections[0]?.detail ?? null);
        markLoaded("class", failed ? null : classKey);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [classEntries, char?.ruleset, classKey, markLoaded]);

  React.useEffect(() => {
    const raceId = characterData?.raceId;
    if (!raceId || !char?.ruleset) {
      setRaceDetail(null);
      markLoaded("species", speciesKey);
      return;
    }
    let alive = true;
    fetchGrandSpeciesDetail<RaceFeatureDetail>(raceId, char.ruleset)
      .then((detail) => {
        if (!alive) return;
        setRaceDetail(detail);
        markLoaded("species", speciesKey);
      })
      .catch((error: unknown) => {
        if (!alive) return;
        setRaceDetail(null);
        markLoaded("species", isMissing(error) ? speciesKey : null);
      });
    return () => {
      alive = false;
    };
  }, [characterData?.raceId, char?.ruleset, speciesKey, markLoaded]);

  React.useEffect(() => {
    const bgId = characterData?.bgId;
    if (!bgId || !char?.ruleset) {
      setBackgroundDetail(null);
      markLoaded("background", backgroundKey);
      return;
    }
    let alive = true;
    fetchGrandBackgroundDetail<BackgroundFeatureDetail>(bgId, char.ruleset)
      .then((detail) => {
        if (!alive) return;
        setBackgroundDetail(detail);
        markLoaded("background", backgroundKey);
      })
      .catch((error: unknown) => {
        if (!alive) return;
        setBackgroundDetail(null);
        markLoaded("background", isMissing(error) ? backgroundKey : null);
      });
    return () => {
      alive = false;
    };
  }, [characterData?.bgId, char?.ruleset, backgroundKey, markLoaded]);

  React.useEffect(() => {
    const raceFeatId = typeof characterData?.chosenRaceFeatId === "string" ? characterData.chosenRaceFeatId.trim() : "";
    const chosenBgFeatId = typeof characterData?.chosenBgOriginFeatId === "string" ? characterData.chosenBgOriginFeatId.trim() : "";
    // Self-heal characters saved before fixed (non-choice) background feats were auto-selected —
    // e.g. Criminal → Alert — where chosenBgOriginFeatId was never persisted.
    const fixedBgFeats = backgroundDetail?.proficiencies?.feats ?? [];
    const bgFeatChoice = backgroundDetail?.proficiencies?.featChoice ?? 0;
    const bgFeatId = chosenBgFeatId || (bgFeatChoice <= 0 && fixedBgFeats.length === 1 ? fixedBgFeats[0].id : "");
    const classFeatEntries = Object.entries(characterData?.chosenClassFeatIds ?? {}).filter(
      ([, featId]) => typeof featId === "string" && featId.trim().length > 0,
    );
    const levelUpEntries = Array.isArray(characterData?.chosenLevelUpFeats)
      ? characterData.chosenLevelUpFeats.filter(
          (entry): entry is { level: number; featId: string } =>
            typeof entry?.level === "number"
            && typeof entry?.featId === "string"
            && entry.featId.trim().length > 0,
        )
      : [];

    const extraFeatIdList = Array.isArray(characterData?.extraFeatIds)
      ? characterData.extraFeatIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0).map((id) => id.trim())
      : [];

    const ids = Array.from(
      new Set(
        [
          raceFeatId,
          bgFeatId,
          ...classFeatEntries.map(([, featId]) => featId.trim()),
          ...levelUpEntries.map((entry) => entry.featId.trim()),
          ...extraFeatIdList,
        ].filter(Boolean),
      ),
    );

    if (ids.length === 0 || !char?.ruleset) {
      setRaceFeatDetail(null);
      setBgOriginFeatDetail(null);
      setClassFeatDetails([]);
      setLevelUpFeatDetails([]);
      setExtraFeatDetails([]);
      markLoaded("feats", featsKey);
      return;
    }

    let alive = true;
    api<{ rows: FeatLookupRow[] }>("/api/compendium/feats/lookup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids, ruleset: char.ruleset }),
    })
      .then((payload) => {
        if (!alive) return;
        const featById = new Map<string, FeatFeatureDetail>();
        for (const row of payload.rows ?? []) {
          if (!row?.id || !row.feat) continue;
          featById.set(String(row.id), row.feat);
        }

        setRaceFeatDetail(raceFeatId ? featById.get(raceFeatId) ?? null : null);
        setBgOriginFeatDetail(bgFeatId ? featById.get(bgFeatId) ?? null : null);
        setClassFeatDetails(
          classFeatEntries.flatMap(([featureName, featId]) => {
            const feat = featById.get(featId);
            return feat ? [{ featureName, feat } satisfies ClassFeatFeatureDetail] : [];
          }),
        );
        setLevelUpFeatDetails(
          levelUpEntries.flatMap(({ level, featId }) => {
            const feat = featById.get(featId);
            return feat ? [{ level, featId, feat } satisfies LevelUpFeatDetail] : [];
          }),
        );
        setExtraFeatDetails(
          extraFeatIdList.flatMap((featId) => {
            const feat = featById.get(featId);
            return feat ? [feat] : [];
          }),
        );
        markLoaded("feats", featsKey);
      })
      .catch(() => {
        if (!alive) return;
        setRaceFeatDetail(null);
        setBgOriginFeatDetail(null);
        setClassFeatDetails([]);
        setLevelUpFeatDetails([]);
        setExtraFeatDetails([]);
        markLoaded("feats", null);
      });

    return () => {
      alive = false;
    };
  }, [
    backgroundDetail,
    characterData?.chosenBgOriginFeatId,
    characterData?.chosenClassFeatIds,
    characterData?.chosenLevelUpFeats,
    characterData?.chosenRaceFeatId,
    characterData?.extraFeatIds,
    char?.ruleset,
    featsKey,
    markLoaded,
  ]);

  React.useEffect(() => {
    const chosenInvocationIds = Object.values(characterData?.classSpellSelections ?? {}).flatMap((selection) =>
      Array.isArray(selection?.chosenInvocations) ? selection.chosenInvocations.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0) : []
    );
    const profInvocationEntries = Array.isArray(characterData?.proficiencies?.invocations)
      ? characterData.proficiencies.invocations.filter((entry) => Boolean(entry)) as { id?: string; name?: string }[]
      : [];
    const invocationRefs = [
      ...chosenInvocationIds.map((entry) => ({ kind: "invocation" as const, id: entry, name: null as string | null })),
      ...talentPicks,
      ...profInvocationEntries.map((entry) => ({
        kind: "invocation" as const,
        id: typeof entry.id === "string" && entry.id.trim().length > 0 ? entry.id.trim() : null,
        name: typeof entry.name === "string" && entry.name.trim().length > 0 ? entry.name.trim() : null,
      })),
    ].filter((entry) => entry.id || entry.name);
    if (invocationRefs.length === 0) {
      setInvocationDetails([]);
      markLoaded("invocations", invocationsKey);
      return;
    }
    let alive = true;
    (async () => {
        // Only the kinds this character has: a Wizard asks for nothing, a Battle Master for maneuvers.
        const kinds = [...new Set(invocationRefs.map((ref) => ref.kind))];
        const lookups = new Map(await Promise.all(kinds.map(async (kind) => {
          const talents = await api<ClassTalentLookupRow[]>(classTalentsUrl(kind, char?.ruleset));
          return [kind, {
            byId: new Map(talents.map((talent) => [talent.id, talent])),
            byName: new Map(talents.map((talent) => [talent.name.trim().toLowerCase(), talent])),
          }] as const;
        })));
        return invocationRefs.map((ref) => {
            const { byId, byName } = lookups.get(ref.kind)!;
            const detail = ref.id
              ? byId.get(ref.id) ?? null
              : ref.name
                ? byName.get(ref.name.trim().toLowerCase()) ?? null
                : null;
            if (!detail) return null;
            const text = Array.isArray(detail.text)
              ? detail.text
                  .map((entry: unknown) => String(entry ?? "").trim())
                  .filter(Boolean)
                  .join("\n")
              : String(detail.text ?? "").trim();
            return {
              id: String(detail?.id ?? ref.id ?? ref.name ?? ""),
              name: String(detail?.name ?? ref.name ?? ref.id ?? ""),
              text,
              effects: detail.effects,
              ...(ref.kind === "invocation" ? {} : { talentKind: ref.kind }),
            } satisfies InvocationFeatureDetail;
          });
      })()
      .then((details) => {
        if (!alive) return;
        const deduped = new Map<string, InvocationFeatureDetail>();
        details
          .filter((detail) => detail !== null)
          .filter((detail) => Boolean(detail.text))
          .forEach((detail) => {
            const key = `${detail.id}::${detail.name.toLowerCase()}`;
            if (!deduped.has(key)) deduped.set(key, detail);
          });
        setInvocationDetails(Array.from(deduped.values()));
        markLoaded("invocations", invocationsKey);
      })
      .catch(() => {
        if (!alive) return;
        setInvocationDetails([]);
        markLoaded("invocations", null);
      });
    return () => {
      alive = false;
    };
  }, [char?.ruleset, characterData?.classSpellSelections, characterData?.proficiencies?.invocations, talentPicks, invocationsKey, markLoaded]);

  return {
    char,
    setChar,
    classDetail,
    classSelections,
    raceDetail,
    backgroundDetail,
    bgOriginFeatDetail,
    raceFeatDetail,
    classFeatDetails,
    levelUpFeatDetails,
    extraFeatDetails,
    invocationDetails,
    detailsReady,
    loading,
    error,
    setError,
    fetchChar,
    reloadChar,
    refreshChar,
    characterData,
    primaryClassEntry,
  };
}
