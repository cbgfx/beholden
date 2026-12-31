import type {
  StartingEquipmentOption,
  StructuredStartingEquipmentEntry,
  StructuredStartingEquipmentOption,
} from "./CharacterCreatorClassCoreUtils";

/** One line of an equipment list. The bundles of a pick are separated by " / ". */
function describeEntry(entry: StructuredStartingEquipmentEntry): string {
  if (entry.kind === "currency") return `${entry.amount} ${entry.denomination}`;
  if (entry.kind === "packageChoice") return entry.packages.map((bundle) => describeEntries(bundle.entries)).join(" / ");
  return `${entry.quantity > 1 ? `${entry.quantity}× ` : ""}${entry.sourceLabel ?? (entry.kind === "item" ? entry.name ?? entry.itemId : entry.choiceKey)}`;
}

export function describeEntries(entries: StructuredStartingEquipmentEntry[]): string {
  return entries.map(describeEntry).join(", ");
}

/** The entries that apply once the picked bundles are filled in. A bundle not picked yet adds nothing. */
export function chosenEquipmentEntries(
  entries: StructuredStartingEquipmentEntry[],
  chosen: Record<string, string[]>,
): Array<Exclude<StructuredStartingEquipmentEntry, { kind: "packageChoice" }>> {
  return entries.flatMap((entry) => entry.kind === "packageChoice"
    ? entry.packages.find((bundle) => bundle.id === chosen[entry.choiceKey]?.[0])?.entries ?? []
    : [entry]);
}

/** Canonical equipment is already structured; descriptions are display-only. */
export function parseStartingEquipmentOptions(
  structuredOptions?: StructuredStartingEquipmentOption[],
): StartingEquipmentOption[] {
  return (structuredOptions ?? []).map((option) => {
    const entries = option.entries.map(describeEntry);
    return { id: option.id, entries, text: entries.join(", "), structuredEntries: option.entries };
  });
}
