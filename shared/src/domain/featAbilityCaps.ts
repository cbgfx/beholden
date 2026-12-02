/** Epic Boons have a 30 cap for their fixed increases as well as their ability choices. */
export function fixedFeatAbilityMaximums(parsed: { category?: string | null; grants?: { abilityIncreases?: Record<string, number> } } | null | undefined): Record<string, number> {
  if (!/^(?:E|Epic Boon)$/i.test(parsed?.category ?? "")) return {};
  return Object.fromEntries(Object.keys(parsed?.grants?.abilityIncreases ?? {}).map((ability) => [ability.toLowerCase().slice(0, 3), 30]));
}
