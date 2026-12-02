/** Fold the old generated key into the compendium's explicit choice id without losing a saved pick. */
export function foldClassFeatureChoiceKeys(
  selections: Record<string, string[]>,
  levels: Array<{ features?: Array<{ id?: string; choices?: unknown[] }> }> = [],
): Record<string, string[]> {
  let next = selections;
  for (const level of levels) for (const feature of level.features ?? []) {
    (feature.choices ?? []).forEach((raw, index) => {
      const choice = raw as { id?: unknown } | null;
      if (!feature.id || typeof choice?.id !== "string") return;
      const oldKey = `classfeature:${feature.id}:choice:${index}`;
      const key = `classfeature:${choice.id}`;
      if (oldKey === key || !Array.isArray(next[oldKey])) return;
      // Conflicting evidence stays visible for an explicit choice instead of overwriting it.
      if (next[key] && JSON.stringify(next[key]) !== JSON.stringify(next[oldKey])) return;
      next = { ...next, [key]: next[oldKey] };
      delete next[oldKey];
    });
  }
  return next;
}
