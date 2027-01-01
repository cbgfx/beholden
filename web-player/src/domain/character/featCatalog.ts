// Reading helpers for the feat catalog served by GET /api/compendium/feats.

type CatalogFeat = { id: string; category?: string | null; aliasOf?: string | null };

/**
 * Does this catalog feat belong to the wanted category?
 *
 * The catalog API reports readable labels ("Origin", "Fighting Style") while class and species data
 * use the compendium's single-letter codes, so both spellings are accepted here. Every picker goes
 * through this one function; comparing against just one spelling silently empties the list.
 */
export function featCategoryMatches(actual: string | null | undefined, wanted: unknown): boolean {
  const normalized = String(actual ?? "").trim().toLowerCase();
  if (wanted === "origin") return normalized === "origin" || normalized === "o";
  if (wanted === "general") return normalized === "general" || normalized === "g" || normalized === "";
  if (wanted === "fighting_style") return normalized === "fighting style" || normalized === "f";
  if (wanted === "epic_boon") return normalized === "epic boon" || normalized === "e";
  return true;
}

/**
 * The feats a picker should offer.
 *
 * The compendium can mark a record as `aliasOf` another feat when both describe the same thing
 * ("Origin: Alert" and "Alert"). Only the main record is offered, but an alias somebody already
 * chose stays visible so an existing character still shows its selection.
 */
export function selectableFeats<T extends CatalogFeat>(
  feats: readonly T[],
  selectedIds: ReadonlyArray<string | null | undefined> = [],
): T[] {
  return feats.filter((feat) => !feat.aliasOf || selectedIds.includes(feat.id));
}

/**
 * Leaves out feats the character already has from somewhere else, unless the feat may be taken
 * again, and feats that can't be combined with one of those (a second dragonmark). The server refuses
 * both, so offering them would only fail when saving. A feat that is selected in this same picker
 * stays, so it can still be seen and switched off.
 */
export function withoutTakenFeats<T extends CatalogFeat & { repeatable?: boolean; noneOfFeats?: string[] }>(
  feats: readonly T[],
  takenElsewhere: ReadonlyArray<string | null | undefined>,
  selectedHere: ReadonlyArray<string | null | undefined> = [],
): T[] {
  return feats.filter((feat) => selectedHere.includes(feat.id)
    || ((feat.repeatable || !takenElsewhere.includes(feat.id))
      && !feat.noneOfFeats?.some((id) => takenElsewhere.includes(id))));
}

/** Leaves out feats that belong to another class, such as the Paladin's Blessed Warrior for a Fighter. */
export function featsForClass<T extends CatalogFeat & { requiredClass?: string | null }>(
  feats: readonly T[],
  className: string | null | undefined,
  selectedIds: ReadonlyArray<string | null | undefined> = [],
): T[] {
  const name = String(className ?? "").trim().toLowerCase();
  return feats.filter((feat) => !feat.requiredClass || feat.requiredClass.trim().toLowerCase() === name || selectedIds.includes(feat.id));
}
