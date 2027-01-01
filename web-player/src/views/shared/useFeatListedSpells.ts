import React from "react";
import { api } from "@/services/api";
import { fetchSpellsByName, mergeSpellsById, type SpellLookupMatch } from "@/services/spellLookup";
import type { SharedResolvedSpellChoiceEntry } from "@/views/character-creator/utils/SpellChoiceUtils";

type FeatLike = { parsed?: { grants?: object | null } | null } | null | undefined;

/**
 * Spells a feat adds to the lists of the classes its owner has ("Spells of the Mark" of a
 * dragonmark). Like a Warlock patron's expanded list they can be learned or prepared there, but
 * nobody gets them for free. The spell level a class can reach still limits them.
 */
export function getFeatListedSpellNames(feats: FeatLike[]): string[] {
  const names = feats.flatMap((feat) => ((feat?.parsed?.grants as { effects?: unknown[] } | null | undefined)?.effects ?? []).flatMap((raw) => {
    const effect = raw as { type?: unknown; mode?: unknown; spellName?: unknown };
    return effect.type === "spell_grant" && effect.mode === "expanded_list" && typeof effect.spellName === "string" ? [effect.spellName] : [];
  }));
  return [...new Set(names)];
}

/**
 * Adds those spells to a class's spells. `feats` are details the page already has; `featIds` are
 * feats it only knows by id. `loaded` stays false until everything is there, so that a saved pick
 * from a feat's list is not mistaken for one the class can't have.
 */
export function useFeatListedSpells<T extends { id: string }>(args: {
  classSpells: T[];
  feats: FeatLike[];
  featIds: string[];
  ruleset: "5e" | "5.5e" | null | undefined;
  retryKey?: number;
}): { classSpells: T[]; listedSpells: SpellLookupMatch[]; loaded: boolean } {
  const { classSpells, ruleset } = args;
  const key = JSON.stringify([ruleset, [...new Set(args.featIds.filter(Boolean))].sort(), getFeatListedSpellNames(args.feats), args.retryKey]);
  const [result, setResult] = React.useState<{ key: string; spells: SpellLookupMatch[] }>({ key: "", spells: [] });
  React.useEffect(() => {
    const [, ids, names] = JSON.parse(key) as [unknown, string[], string[]];
    if (!ruleset) return;
    let active = true;
    const details = ids.length === 0 ? Promise.resolve([]) : api<{ rows: Array<{ feat: FeatLike }> }>("/api/compendium/feats/lookup", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids, ruleset }),
    }).then((payload) => (payload.rows ?? []).map((row) => row.feat));
    details
      .then((feats) => fetchSpellsByName([...new Set([...names, ...getFeatListedSpellNames(feats)])], ruleset))
      .then((spells) => { if (active) setResult({ key, spells }); })
      .catch(() => { /* Stays not loaded, so no saved spell is dropped. Retrying loads it again. */ });
    return () => { active = false; };
  }, [key, ruleset]);
  // The rows of both lookups describe a spell the same way; the class list only adds optional fields.
  const merged = React.useMemo(() => mergeSpellsById(classSpells, result.spells as unknown as T[]), [classSpells, result.spells]);
  return { classSpells: merged, listedSpells: result.spells, loaded: result.key === key };
}

/**
 * The same spells for choices that a class feature makes from the class's own list, such as the
 * spells a Wizard writes in the spellbook. While the feats are still loading those choices have no
 * options at all, which every page reads as "not loaded yet" and so keeps what was picked.
 */
export function withFeatListedSpells<T extends { id: string; name: string }>(
  options: Record<string, T[]>,
  choices: Array<Pick<SharedResolvedSpellChoiceEntry, "key" | "level" | "maxLevel" | "listNames" | "schools" | "talentKind" | "ritualOnly">>,
  args: { classDetail: { name: string; spellLists?: Record<string, string> | null } | null; listedSpells: SpellLookupMatch[]; loaded: boolean },
): Record<string, T[]> {
  if (args.loaded && args.listedSpells.length === 0) return options;
  const ownLists = new Set([args.classDetail?.name, ...Object.entries(args.classDetail?.spellLists ?? {}).flat()]
    .flatMap((name) => name ? [name.toLowerCase()] : []));
  const next = { ...options };
  for (const choice of choices) {
    const fromOwnList = /^(classfeature|slotgrowth):/.test(choice.key) && !choice.talentKind && !choice.ritualOnly && choice.level !== 0
      && choice.listNames.some((name) => ownLists.has(name.toLowerCase()));
    const current = options[choice.key];
    if (!fromOwnList || !current) continue;
    if (!args.loaded) { delete next[choice.key]; continue; }
    const schools = choice.schools?.map((school) => school.toLowerCase());
    const fitting = args.listedSpells.filter((spell) => {
      const level = Number(spell.level ?? 0);
      if (choice.level != null ? level !== choice.level : choice.maxLevel != null && level > choice.maxLevel) return false;
      return !schools?.length || schools.includes(String(spell.school ?? "").toLowerCase());
    });
    next[choice.key] = mergeSpellsById(current, fitting as unknown as T[]).sort((a, b) => a.name.localeCompare(b.name));
  }
  return next;
}
