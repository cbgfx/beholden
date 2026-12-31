/**
 * Where to read every invocation, maneuver or metamagic option of one edition.
 *
 * The edition is always part of it: both editions have talents with the same ids, and an address
 * without it returns whichever comes first. The limit is the highest the server allows, so an
 * imported book cannot push a talent off the end of the list.
 */
export const classTalentsUrl = (kind: string, ruleset: string | null | undefined): string =>
  `/api/class-talents/search?kind=${encodeURIComponent(kind)}&limit=1000&includeText=1&ruleset=${encodeURIComponent(ruleset ?? "5.5e")}`;
