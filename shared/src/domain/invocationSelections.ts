type Data = Record<string, any>;

/** Class selections own invocation powers. Proficiency tags are a projection, never a
 * second selection list or evidence of when a power was acquired. */
export function projectInvocationSelections<T extends Data>(data: T): T {
  if (!Array.isArray(data.proficiencies?.invocations)) return data;
  const selections = data.classSpellSelections ?? {};
  const classes: Data[] = Array.isArray(data.classes) ? data.classes : [];
  const owners = classes.filter((entry) => entry && Array.isArray(selections[entry.id]?.chosenInvocations));
  const records: Data[] = Array.isArray(data.progressionSelectionOccurrences) ? data.progressionSelectionOccurrences.filter(Boolean) : [];
  const old: Data[] = data.proficiencies?.invocations ?? [];
  const projected = old.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [entry];
    const candidates = owners.filter((owner) => entry.classEntryId === owner.id || (!entry.classEntryId &&
      ((entry.source && entry.source === owner.className) || (entry.source === "Warlock" && /warlock/i.test(String(owner.classId)))
        || records.some((record) => record.kind === "invocation" && record.classEntryId === owner.id && record.valueId === entry.id))));
    if (candidates.length !== 1) return [entry];
    const owner = candidates[0]!;
    if (!selections[owner.id].chosenInvocations.includes(entry.id)) return [];
    const occurrence = records.find((record) => record.kind === "invocation" && record.classEntryId === owner.id && record.valueId === entry.id);
    return [{ ...entry, classEntryId: owner.id, sourceKey: `class:${owner.id}`, level: occurrence?.classLevel ?? null }];
  });
  const removedNames = new Set(old.filter((entry) => entry?.name && !projected.some((kept) => kept?.id === entry.id)).map((entry) => entry.name));
  return { ...data, proficiencies: { ...data.proficiencies, invocations: projected,
    ...(Array.isArray(data.proficiencies?.spells) ? { spells: data.proficiencies.spells.filter((entry: Data) => !removedNames.has(entry?.source)) } : {}) } };
}
