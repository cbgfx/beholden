/** Normalize standard creature types without guessing singular forms for homebrew types. */
const TYPES = ["aberration", "beast", "celestial", "construct", "dragon", "elemental", "fiend", "giant", "humanoid", "monstrosity", "ooze", "plant"];
const aliases = Object.fromEntries(TYPES.map(type => [type === "monstrosity" ? "monstrosities" : `${type}s`, type]));
export function monsterTypeKey(value: unknown): string {
  const key = typeof value === "string" ? value.trim().toLowerCase() : "";
  return aliases[key] ?? key;
}
/** The same normalization for legacy rows, without rewriting imported source documents. */
export function monsterTypeSql(column: "type_key"): string {
  return `CASE LOWER(TRIM(${column})) ${Object.entries(aliases).map(([plural, singular]) => `WHEN '${plural}' THEN '${singular}'`).join(" ")} ELSE LOWER(TRIM(${column})) END`;
}
