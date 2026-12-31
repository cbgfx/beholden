import { isDeepStrictEqual } from "node:util";
import type { JsonRecord } from "../../lib/jsonRecord.js";

/** Values the importer leaves out on purpose, because leaving them out means the same thing. */
function isDefault(key: string, value: unknown): boolean {
  if (value == null || value === false || value === "") return true;
  // Older files repeat the file's own format number on every deck and bastion.
  if (key === "schemaVersion") return true;
  if (typeof value === "object" && Object.keys(value).length === 0) return true;
  return (key === "recovery" || key === "slotRecovery" || key === "recharge") && value === "long_rest";
}

/**
 * Lists the fields of a compendium file's own entry that are missing after the importer has read it.
 *
 * Comparing an export with an entry that already went through the importer cannot show this: a field
 * the importer forgets is then missing on both sides. That is how hidden features and note templates
 * went missing unnoticed, so this starts from the raw file.
 */
export function lostFields(raw: unknown, stored: unknown, path = ""): string[] {
  if (Array.isArray(raw)) {
    if (!Array.isArray(stored) || stored.length < raw.length) return [`${path} (entries)`];
    return raw.flatMap((value, index) => {
      // The importer may add entries of its own, so records are matched by what identifies them.
      const id = (value as JsonRecord | null)?.id ?? null;
      const match = id === null ? stored[index] : stored.find((other) => (other as JsonRecord | null)?.id === id);
      return lostFields(value, match, `${path}[${id ?? index}]`);
    });
  }
  if (!raw || typeof raw !== "object") return [];
  const kept = stored && typeof stored === "object" ? stored as JsonRecord : {};
  return Object.entries(raw).flatMap(([key, value]) => {
    const where = path ? `${path}.${key}` : key;
    if (key in kept) return isDeepStrictEqual(value, kept[key]) ? [] : lostFields(value, kept[key], where);
    if (isDefault(key, value)) return [];
    // A class's single description is stored as the first of its descriptions.
    if (key === "description" && Array.isArray(kept.descriptions) && kept.descriptions.includes(value)) return [];
    return [where];
  });
}
