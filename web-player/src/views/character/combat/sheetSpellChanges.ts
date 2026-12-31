import { applyCharacterBuildCommand, buildRecordId, projectCharacterBuild, type CharacterBuild } from "@beholden/shared/domain/characterBuild";

type Data = Record<string, any>;
const key = (entry: Data) => String(entry.id ?? entry.name).trim().toLowerCase();

/** Manual spells are independent sheet grants, not reconstructed class picks. */
export function sheetSpellChanges(data: Data, spells: Data[]): Data {
  if (!data.characterBuild) return { proficiencies: { ...data.proficiencies, spells } };
  let build = data.characterBuild as CharacterBuild;
  const wanted = new Map(spells.map((entry) => [key(entry), entry]));
  const before = new Set((data.proficiencies?.spells ?? []).map(key));
  for (const record of build.records) {
    if (record.kind !== "proficiency" || (record.value as Data).category !== "spells") continue;
    const entry = (record.value as Data).entry, next = wanted.get(key(entry));
    if (!next) {
      const parent = build.records.find((value) => value.id === record.parentId);
      build = applyCharacterBuildCommand(build, { type: "remove-record", id: parent && ["spell","cantrip"].includes(parent.kind) ? parent.id : record.id });
    } else if (entry.prepared !== next.prepared) {
      build = applyCharacterBuildCommand(build, { type:"set-record", record:{...record,value:{...(record.value as Data),entry:{...entry,prepared:next.prepared}}} });
    }
  }
  for (const entry of spells) if (!before.has(key(entry))) build = applyCharacterBuildCommand(build, { type:"set-record",record:{
    id:buildRecordId("sheet-spell",entry.classEntryId,key(entry)),kind:"proficiency",source:{kind:"sheet",ownerId:"sheet"},value:{category:"spells",entry:{...entry,sourceKind:"sheet"}},
  } });
  const view = projectCharacterBuild({ characterBuild: build });
  return { characterBuild:build, proficiencies:view.proficiencies, classSpellSelections:view.classSpellSelections };
}

export interface CantripSwap { classEntryId: string; from: string; to: Data }

/**
 * Trades one class cantrip for another, as a Wizard may after a Long Rest. The new cantrip takes
 * the place of the old pick, so level-up still counts the right number of known cantrips.
 */
export function swapClassCantrip(data: Data, { classEntryId, from, to }: CantripSwap): Data {
  const renamed = (entry: Data) => entry.id === from ? { ...entry, id: to.id, name: to.name } : entry;
  const build = data.characterBuild as CharacterBuild | undefined;
  if (!build) {
    const selection = data.classSpellSelections?.[classEntryId] ?? {};
    return {
      classSpellSelections: { ...data.classSpellSelections, [classEntryId]: {
        ...selection, chosenCantrips: (selection.chosenCantrips ?? []).map((id: string) => id === from ? to.id : id),
      } },
      proficiencies: { ...data.proficiencies, spells: (data.proficiencies?.spells ?? []).map((entry: Data) =>
        !entry.classEntryId || entry.classEntryId === classEntryId ? renamed(entry) : entry) },
    };
  }
  const pick = build.records.find((record) => record.kind === "cantrip" && record.source.ownerId === classEntryId && record.value === from);
  if (!pick) throw new Error("This cantrip is not one of the class's own picks.");
  // Record ids contain the spell, the same way the character editor makes them.
  const id = buildRecordId("cantrip", classEntryId, to.id, 0);
  const next: CharacterBuild = {
    ...build,
    records: build.records.map((record) => {
      if (record.id === pick.id) return { ...record, id, value: to.id };
      if (record.parentId !== pick.id) return record;
      const value = record.value as Data;
      return { ...record, parentId: id, value: value.category === "spells" ? { ...value, entry: renamed(value.entry) } : value };
    }),
    changes: build.changes.map((change) => ({ ...change, afterIds: change.afterIds.map((afterId) => afterId === pick.id ? id : afterId) })),
  };
  const view = projectCharacterBuild({ characterBuild: next });
  return { characterBuild: next, proficiencies: view.proficiencies, classSpellSelections: view.classSpellSelections };
}
