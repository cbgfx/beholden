import { classTalentsUrl } from "@/services/classTalents";
import { classGrantsInvocations } from "@/views/character-creator/utils/CharacterCreatorClassCoreUtils";
import { projectBuildClassForm } from "@beholden/shared/domain/characterBuildForms";
import type { ProgressionRequirement } from "@beholden/shared/domain/progressionRequirements";
import { fetchLevelUpSpellOptions } from "@/views/level-up/fetchLevelUpSpellOptions";
import React from "react";
import { api } from "@/services/api";
import { fetchGrandBackgroundDetail, fetchGrandClassDetail, fetchGrandSpeciesDetail } from "@/services/compendiumApi";
import { fetchSpellsByName, mergeSpellsById } from "@/services/spellLookup";
import type { BgDetail, ClassDetail, RaceDetail, SpellSummary } from "@/views/character-creator/utils/CharacterCreatorTypes";
import type { FormState } from "@/views/character-creator/utils/CharacterCreatorFormUtils";
import { getExpandedSpellListNames, getLeveledSpellAccess, getSpellcastingClassName } from "@/views/character-creator/utils/CharacterCreatorUtils";

export function useCreatorSelectedCompendium(args: {
  form: FormState;
  setForm: React.Dispatch<React.SetStateAction<FormState>>;
  isEditing: boolean;
}) {
  const { form, setForm, isEditing } = args;
  const [classDetail, setClassDetail] = React.useState<ClassDetail | null>(null);
  const [raceDetail, setRaceDetail] = React.useState<RaceDetail | null>(null);
  const [bgDetail, setBgDetail] = React.useState<BgDetail | null>(null);
  const [classCantrips, setClassCantrips] = React.useState<SpellSummary[]>([]);
  const [classSpells, setClassSpells] = React.useState<SpellSummary[]>([]);
  const [classInvocations, setClassInvocations] = React.useState<SpellSummary[]>([]);
  const [retryKey, setRetryKey] = React.useState(0);
  const [loads, setLoads] = React.useState<Record<string, { key: string; state: "loading" | "failed" | "complete" }>>({});
  const mark = React.useCallback((id: string, key: string, state: "loading" | "failed" | "complete") =>
    setLoads((previous) => ({ ...previous, [id]: { key, state } })), []);
  const classKey = JSON.stringify([form.ruleset, form.classId, form.classes, retryKey]);
  const raceKey = JSON.stringify([form.ruleset, form.raceId, retryKey]);
  const bgKey = JSON.stringify([form.ruleset, form.bgId, retryKey]);
  const spellsKey = JSON.stringify([classKey, form.level, form.subclass]);
  const loadRequirements: ProgressionRequirement[] = [
    { id: "class", key: classKey, selected: form.classId, label: "class", step: 2 },
    { id: "species", key: raceKey, selected: form.raceId, label: "species", step: 3 },
    { id: "background", key: bgKey, selected: form.bgId, label: "background", step: 4 },
    { id: "class-options", key: spellsKey, selected: form.classId, label: "class spell and invocation options", step: 8 },
  ].map(({ id, key, selected, label, step }) => {
    const state = !selected ? "incomplete" : loads[id]?.key === key ? loads[id].state : "loading";
    return { id: "load:" + id, state, step, message: !selected ? "Choose your " + label + "."
      : state === "failed" ? "Could not load " + label + ". Retry loading options."
      : state === "complete" ? "Loaded " + label + "." : "Loading " + label + "..." };
  });
  const classReady = loads.class?.key === classKey && loads.class.state === "complete";
  const classSpellOptionsLoaded = loads["class-options"]?.key === spellsKey && loads["class-options"].state === "complete";
  const retryOptions = () => setRetryKey((key) => key + 1);
  // Whose languages `chosenRaceLanguages` holds. Before a species is picked they are the core-rules
  // ones; when editing, the saved character's are kept until its species changes.
  const loadedSpecies = React.useRef<{ key: string; coreLanguages: boolean } | null>(isEditing ? null : { key: "", coreLanguages: true });

  React.useEffect(() => {
    if (!form.classId) {
      setClassDetail(null);
      return;
    }
    setClassDetail(null);
    if (!form.ruleset) return;
    let cancelled = false;
    mark("class", classKey, "loading");
    const ruleset = form.ruleset;
    Promise.all([
      fetchGrandClassDetail<ClassDetail>(form.classId, ruleset),
      Promise.all((form.classes ?? []).filter((entry) => entry.id !== form.classEntryId && entry.classId).map(async (entry) => ({
        detail: await fetchGrandClassDetail<ClassDetail>(entry.classId!, ruleset), owner: entry.id, level: entry.level,
      }))),
    ]).then(([detail, otherClasses]) => { if (!cancelled) {
        if (otherClasses.some((entry) => !entry.detail)) throw new Error("Could not load all character classes");
        setClassDetail(detail);
        if (detail) setForm((previous) => {
          const owner = previous.classEntryId ?? `class_${previous.classId}`;
          const contexts = [{ detail, owner, level: previous.level }, ...otherClasses.filter((entry) => entry.detail).map((entry) => ({ ...entry, detail: entry.detail! }))];
          return projectBuildClassForm({ ...previous, classOptionContexts: contexts }, detail, owner, previous.level) as FormState;
        });
        mark("class", classKey, "complete");
      } })
      .catch(() => { if (!cancelled) mark("class", classKey, "failed"); });
    return () => { cancelled = true; };
  }, [form.classId, form.classEntryId, form.classes, form.ruleset, classKey, mark, setForm]);

  React.useEffect(() => {
    if (!classDetail || !classReady) {
      setClassCantrips([]); setClassSpells([]); setClassInvocations([]);
      return;
    }
    let cancelled = false;
    const spellcastingName = getSpellcastingClassName(classDetail, form.level, form.subclass) ?? classDetail.name;
    const accessId = Object.entries(classDetail.spellLists ?? {}).find(([, label]) => label === spellcastingName)?.[0];
    const name = encodeURIComponent(accessId ?? spellcastingName);
    const ruleset = form.ruleset ?? "5.5e";
    const rulesetParam = `&ruleset=${encodeURIComponent(ruleset)}`;
    mark("class-options", spellsKey, "loading");
    Promise.all([
      fetchLevelUpSpellOptions<SpellSummary>(`classes=${name}&level=0&includeText=1&lite=1&excludeSpecial=1${rulesetParam}`),
      Promise.all([
        fetchLevelUpSpellOptions<SpellSummary>(`classes=${encodeURIComponent(getLeveledSpellAccess(classDetail, form.level, form.subclass))}&minLevel=1&maxLevel=9&includeText=1&lite=1&excludeSpecial=1${rulesetParam}`),
        fetchSpellsByName(getExpandedSpellListNames(classDetail, form.level, form.subclass), ruleset),
      ]).then(([base, expanded]) => mergeSpellsById(base, expanded)),
      classGrantsInvocations(classDetail)
        ? api<SpellSummary[]>(classTalentsUrl("invocation", ruleset))
        : Promise.resolve([] as SpellSummary[]),
    ]).then(([cantrips, spells, invocations]) => {
      if (cancelled) return;
      setClassCantrips(cantrips); setClassSpells(spells); setClassInvocations(invocations);
      mark("class-options", spellsKey, "complete");
    }).catch(() => { if (!cancelled) mark("class-options", spellsKey, "failed"); });
    return () => { cancelled = true; };
  }, [classDetail, classReady, form.level, form.ruleset, form.subclass, spellsKey, mark]);

  React.useEffect(() => {
    if (!form.raceId) { setRaceDetail(null); return; }
    setRaceDetail(null);
    if (!form.ruleset) return;
    let cancelled = false;
    mark("species", raceKey, "loading");
    fetchGrandSpeciesDetail<RaceDetail>(form.raceId, form.ruleset)
      .then((detail) => {
        if (cancelled) return;
        // Core-rules languages don't depend on species, so they survive a change between two species
        // that both use them. Otherwise the languages belonged to the old species.
        const choices = detail?.parsedChoices;
        const loaded = { key: JSON.stringify([form.ruleset, form.raceId]), coreLanguages: choices?.languageChoice == null && choices?.coreLanguageChoice != null };
        // Some species only have fixed languages (most 5e ones). Nothing on screen could remove older
        // picks, so they are cleared, also when an existing character is opened for editing.
        const offersNoLanguages = detail != null && choices?.languageChoice == null && choices?.coreLanguageChoice == null;
        const previous = loadedSpecies.current;
        loadedSpecies.current = loaded;
        if (offersNoLanguages || (previous && previous.key !== loaded.key && !(previous.coreLanguages && loaded.coreLanguages))) {
          setForm((current) => current.chosenRaceLanguages.length === 0 ? current : { ...current, chosenRaceLanguages: [] });
        }
        setRaceDetail(detail); mark("species", raceKey, "complete");
      })
      .catch(() => { if (!cancelled) mark("species", raceKey, "failed"); });
    return () => { cancelled = true; };
  }, [form.raceId, form.ruleset, setForm, raceKey, mark]);

  React.useEffect(() => {
    if (!form.bgId) { setBgDetail(null); return; }
    setBgDetail(null);
    if (!form.ruleset) return;
    let cancelled = false;
    mark("background", bgKey, "loading");
    fetchGrandBackgroundDetail<BgDetail>(form.bgId, form.ruleset)
      .then((detail) => { if (!cancelled) { setBgDetail(detail); mark("background", bgKey, "complete"); } })
      .catch(() => { if (!cancelled) mark("background", bgKey, "failed"); });
    return () => { cancelled = true; };
  }, [form.bgId, form.ruleset, bgKey, mark]);

  return { retryKey, loadRequirements, classSpellOptionsLoaded, retryOptions, classDetail, setClassDetail, raceDetail, setRaceDetail, bgDetail, setBgDetail, classCantrips, classSpells, classInvocations };
}
