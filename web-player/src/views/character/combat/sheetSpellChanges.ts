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
