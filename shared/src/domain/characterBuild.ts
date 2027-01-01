import { BUILD_VIEW_FIELDS } from "./characterBuildFields";
export { BUILD_VIEW_FIELDS } from "./characterBuildFields";
import type { CharacterClassEntry } from "./characterClasses";
import type { HpProgressionEntry } from "./progressionHp";

/** The only persisted character build. View fields are generated and are never
 * merged back into this document on read. IDs and ownership are independent of labels. */
const CHARACTER_BUILD_VERSION = 1 as const;
export type BuildSource = {
  kind: "class" | "species" | "background" | "sheet" | "core";
  ownerId: string;
  featureId?: string;
  classLevel?: number;
  subclassId?: string;
};
export type BuildAcquisition = { classLevel: number; characterLevel: number };
export type BuildRecord = {
  id: string;
  kind: "selection" | "feat" | "invocation" | "spell" | "cantrip" | "proficiency" | "feature" | "advancement" | "configuration" | "hp-effect";
  source: BuildSource;
  /** A dependent grant is active only while its exact parent is active. */
  parentId?: string;
  parentValue?: string;
  acquiredAt?: BuildAcquisition;
  /** Power prerequisite; independent of the class slot that currently holds it. */
  eligibleFrom?: number;
  /** For maneuvers, Metamagic and infusions: how many are known from which class level, and which
   * picks need a level of their own. Reducing the class trims the picks to this. */
  limits?: { known: Record<string, number>; levels?: Record<string, number> };
  label?: string;
  slot?: { field: string; key?: string; mode?: "append" };
  value: unknown;
};
export type BuildChange = {
  id: string;
  classEntryId: string;
  classLevel: number;
  before: BuildRecord[];
  afterIds: string[];
};
export interface CharacterBuild {
  version: typeof CHARACTER_BUILD_VERSION;
  classes: CharacterClassEntry[];
  records: BuildRecord[];
  hpHistory: HpProgressionEntry[];
  changes: BuildChange[];
}



type Data = Record<string, any>;
const isRecord = (value: unknown): value is Data => Boolean(value && typeof value === "object" && !Array.isArray(value));
const has = (value: object, key: string) => Object.prototype.hasOwnProperty.call(value, key);
const strings = (value: unknown): string[] => Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
const selectedValues = (value: unknown): string[] => typeof value === "string" ? [value] : isRecord(value) && typeof value.featId === "string" ? [value.featId] : strings(value);
const keyId = (...parts: unknown[]) => parts.map((part) => encodeURIComponent(String(part ?? ""))).join(":");

export function characterBuildProblem(value: unknown): string | null {
  if (!isRecord(value) || value.version !== CHARACTER_BUILD_VERSION) return "This character needs to be rebuilt in the current character creator.";
  if (!Array.isArray(value.classes) || !Array.isArray(value.records) || !Array.isArray(value.hpHistory) || !Array.isArray(value.changes)) return "Invalid character build document.";
  if (value.records.length > 10_000 || value.changes.length > 10_000 || value.hpHistory.length > 10_000) return "Character build is too large.";
  const classes = new Map<string, number>();
  for (const entry of value.classes) {
    if (!isRecord(entry) || typeof entry.id !== "string" || !entry.id || classes.has(entry.id)
      || !Number.isInteger(entry.level) || entry.level < 1 || entry.level > 20) return "Invalid or duplicate build class.";
    classes.set(entry.id, entry.level);
  }
  if ([...classes.values()].reduce((sum, level) => sum + level, 0) > 20) return "The total class level cannot exceed 20.";
  const records = new Map<string, BuildRecord>();
  const slots = new Set<string>();
  for (const entry of value.records) {
    if (!isRecord(entry) || typeof entry.id !== "string" || !entry.id || records.has(entry.id)
      || !["selection", "feat", "invocation", "spell", "cantrip", "proficiency", "feature", "advancement", "configuration", "hp-effect"].includes(entry.kind)
      || !isRecord(entry.source) || !["class", "species", "background", "sheet", "core"].includes(entry.source.kind)
      || typeof entry.source.ownerId !== "string" || !entry.source.ownerId || !has(entry, "value")) return "Invalid or duplicate build record.";
    if (["invocation", "spell", "cantrip"].includes(entry.kind) && (typeof entry.value !== "string" || !entry.value || entry.source.kind !== "class")) return "Invalid learned class power.";
    if (entry.eligibleFrom != null && (!Number.isInteger(entry.eligibleFrom) || entry.eligibleFrom < 1 || entry.eligibleFrom > 20)) return "Invalid power eligibility level.";
    if (entry.limits != null && (!isRecord(entry.limits) || [entry.limits.known, entry.limits.levels ?? {}].some((table) => !isRecord(table) || Object.values(table).some((count) => !Number.isInteger(count))))) return "Invalid choice limits.";
    if (entry.kind === "selection" && (!Array.isArray(entry.value) || entry.value.some((choice: unknown) => typeof choice !== "string") || !entry.slot)) return "Invalid build selection.";
    if (entry.kind === "feat" && (!isRecord(entry.value) || typeof entry.value.featId !== "string" || !entry.value.featId)) return "Invalid feat grant.";
    if (entry.kind === "feature" && (!isRecord(entry.value) || typeof entry.value.id !== "string" || typeof entry.value.name !== "string")) return "Invalid feature grant.";
    if (entry.kind === "proficiency" && (!isRecord(entry.value) || typeof entry.value.category !== "string" || !isRecord(entry.value.entry)
      || typeof entry.value.entry.name !== "string")) return "Invalid proficiency grant.";
    if (entry.kind === "advancement" && (!isRecord(entry.value) || !["asi", "feat"].includes(entry.value.type) || entry.source.kind !== "class")) return "Invalid level-up choice.";
    if (entry.kind === "hp-effect" && (!isRecord(entry.value) || !Number.isFinite(entry.value.multiplier) || entry.value.multiplier < 0)) return "Invalid HP grant.";
    if (entry.kind === "configuration" && !entry.slot) return "Invalid build configuration.";
    if (entry.source.kind === "class") {
      const level = classes.get(entry.source.ownerId);
      if (level == null || !Number.isInteger(entry.source.classLevel) || entry.source.classLevel < 1 || entry.source.classLevel > level) return "A build choice references an invalid class or granting level.";
      if (entry.acquiredAt && (!Number.isInteger(entry.acquiredAt.classLevel) || entry.acquiredAt.classLevel < entry.source.classLevel || entry.acquiredAt.classLevel > level
        || !Number.isInteger(entry.acquiredAt.characterLevel) || entry.acquiredAt.characterLevel < entry.acquiredAt.classLevel || entry.acquiredAt.characterLevel > 20)) return "Invalid build acquisition history.";
    }
    if (entry.slot) {
      if (!isRecord(entry.slot) || !BUILD_VIEW_FIELDS.has(entry.slot.field) || (entry.slot.key != null && typeof entry.slot.key !== "string")) return "Invalid build choice slot.";
      const slot = keyId(entry.source.ownerId, entry.slot.field, entry.slot.key);
      if (slots.has(slot) && entry.slot.mode !== "append" && !["proficiency", "feature", "invocation", "spell", "cantrip", "feat"].includes(entry.kind)) return "A build choice slot was supplied more than once.";
      slots.add(slot);
    }
    records.set(entry.id, entry as BuildRecord);
  }
  for (const change of value.changes) {
    if (!isRecord(change) || typeof change.id !== "string" || !classes.has(change.classEntryId)
    || !Number.isInteger(change.classLevel) || change.classLevel < 1 || change.classLevel > classes.get(change.classEntryId)!
    || !Array.isArray(change.before) || !Array.isArray(change.afterIds) || change.afterIds.some((id: unknown) => typeof id !== "string")
    || change.before.length > 10_000 || change.before.some((record: unknown) => !isRecord(record) || typeof record.id !== "string" || !isRecord(record.source))) return "Invalid build replacement history.";
    // Snapshots have the same record contract as active choices. Their parent
    // may be another snapshot, so validate their shape independently here.
    const snapshots = change.before.map((record: BuildRecord) => ({ ...record, parentId: undefined, parentValue: undefined, slot: record.slot ? { ...record.slot, mode: undefined } : undefined }));
    if (characterBuildProblem({ ...value, records: snapshots, changes: [] })) return "Invalid build replacement history.";
  }
  for (const entry of records.values()) {
    if (entry.slot?.mode === "append" && (!entry.parentId || records.get(entry.parentId)?.kind !== "invocation")) return "A repeated invocation choice must identify its invocation instance.";
    const visited = new Set([entry.id]);
    let current = entry;
    while (current.parentId) {
      if (visited.has(current.parentId)) return "Build grants contain a dependency cycle.";
      visited.add(current.parentId);
      const parent = records.get(current.parentId);
      if (!parent) return "A build grant references a missing parent choice.";
      if (current.parentValue != null && !selectedValues(parent.value).includes(current.parentValue)) return "A build grant references an inactive parent selection.";
      current = parent;
    }
  }
  return null;
}

/** Remove dependants transitively; never retain a detached power as an unowned grant. */
export function pruneBuildRecords(build: CharacterBuild, records: BuildRecord[]): BuildRecord[] {
  const classes = new Map(build.classes.map((entry) => [entry.id, entry]));
  let active = records.filter((entry) => entry.source.kind !== "class" || (() => {
    const owner = classes.get(entry.source.ownerId);
    return Boolean(owner && (entry.source.classLevel ?? 1) <= owner.level
      && (!entry.acquiredAt || entry.acquiredAt.classLevel <= owner.level) && (entry.eligibleFrom ?? 1) <= owner.level
      && (!entry.source.subclassId || entry.source.subclassId === owner.subclass));
  })());
  while (true) {
    const byId = new Map(active.map((entry) => [entry.id, entry]));
    const next = active.filter((entry) => !entry.parentId || (() => {
      const parent = byId.get(entry.parentId!);
      return Boolean(parent && (entry.parentValue == null || selectedValues(parent.value).includes(entry.parentValue)));
    })());
    if (next.length === active.length) return next;
    active = next;
  }
}

export type CharacterBuildCommand =
  | { type: "set-record"; record: BuildRecord; at?: { classEntryId: string; classLevel: number } }
  | { type: "remove-record"; id: string; at?: { classEntryId: string; classLevel: number } }
  | { type: "set-classes"; classes: CharacterClassEntry[] }
  | { type: "reduce-class"; classEntryId: string };

/** The picks a character keeps at a lower class level: those it may have, up to the number known. */
function trimToLevel(record: BuildRecord, level: number): BuildRecord {
  if (!record.limits || !Array.isArray(record.value)) return record;
  const known = Object.entries(record.limits.known).reduce((most, [from, count]) => Number(from) <= level ? Math.max(most, count) : most, 0);
  const levels = record.limits.levels ?? {};
  return { ...record, value: strings(record.value).filter((id) => (levels[id] ?? 0) <= level).slice(0, known) };
}

/** All entry points use the same transitions and dependency revocation. */
export function applyCharacterBuildCommand(build: CharacterBuild, command: CharacterBuildCommand): CharacterBuild {
  const problem = characterBuildProblem(build);
  if (problem) throw new Error(problem);
  let next: CharacterBuild = { ...build, records: [...build.records], classes: build.classes.map((entry) => ({ ...entry })), changes: [...build.changes] };
  if (command.type === "set-classes") {
    const changedOwners = new Set(build.classes.filter((entry) => command.classes.some((candidate) => candidate.id === entry.id && candidate.classId !== entry.classId)).map((entry) => entry.id));
    next.records = next.records.filter((entry) => entry.source.kind !== "class" || !changedOwners.has(entry.source.ownerId));
    next.changes = next.changes.filter((change) => !changedOwners.has(change.classEntryId) && command.classes.some((entry) => entry.id === change.classEntryId));
    next.classes = command.classes.map((entry) => ({ ...entry }));
  }
  else if (command.type === "reduce-class") {
    const owner = next.classes.find((entry) => entry.id === command.classEntryId);
    if (!owner) throw new Error("The selected class no longer exists.");
    if (next.classes.reduce((sum, entry) => sum + entry.level, 0) <= 1) throw new Error("A character must retain at least one level.");
    const target = owner.level - 1;
    // Undo an edit made at the removed level before removing that level's grants.
    for (const change of [...next.changes].reverse()) if (change.classEntryId === owner.id && change.classLevel > target) {
      const undone = (entry: BuildRecord) => change.afterIds.includes(entry.id) || change.before.some((prior) => prior.id === entry.id);
      // What comes back goes where its replacement stood. The feats of two copies of one invocation are
      // told apart by their order, so adding them at the end could hand the wrong feat to the copy that stays.
      const place = next.records.findIndex(undone);
      const kept = next.records.filter((entry) => !undone(entry));
      next.records = place < 0 ? [...kept, ...change.before] : [...kept.slice(0, place), ...change.before, ...kept.slice(place)];
    }
    next.changes = next.changes.filter((change) => change.classEntryId !== owner.id || change.classLevel <= target);
    next.records = next.records.map((record) => record.source.kind === "class" && record.source.ownerId === owner.id ? trimToLevel(record, target) : record);
    next.classes = target ? next.classes.map((entry) => entry.id === owner.id ? { ...entry, level: target,
      ...(entry.subclassLevel && target < entry.subclassLevel ? {subclass:null,subclassName:null} : {}) } : entry) : next.classes.filter((entry) => entry.id !== owner.id);
  } else {
    const id = command.type === "set-record" ? command.record.id : command.id;
    const before = next.records.filter((entry) => entry.id === id);
    const retained = next.records.filter((entry) => entry.id !== id);
    const proposed = command.type === "set-record" ? [...retained, command.record] : retained;
    const active = pruneBuildRecords(next, proposed);
    if (command.at) next.changes.push({ id: keyId("change", next.changes.length, command.at.classEntryId, command.at.classLevel, id), ...command.at,
      before: [...before, ...next.records.filter((entry) => entry.id !== id && !active.some((kept) => kept.id === entry.id))],
      afterIds: command.type === "set-record" ? [id] : [] });
    next.records = active;
  }
  next.records = pruneBuildRecords(next, next.records);
  const nextProblem = characterBuildProblem(next);
  if (nextProblem) throw new Error(nextProblem);
  return next;
}

/** Commit a complete form command through the same ownership model. A real
 * advancement records replacements; an editor save never invents an acquisition. */
export function reconcileCharacterBuild(previous: CharacterBuild | undefined, candidate: CharacterBuild): CharacterBuild {
  if (!previous) return candidate;
  const sameClass = (owner: string) => {
    const prior = previous.classes.find((entry) => entry.id === owner), current = candidate.classes.find((entry) => entry.id === owner);
    return Boolean(prior && current && (prior.classId ?? prior.className) === (current.classId ?? current.className));
  };
  const advanced = candidate.classes.filter((entry) => (!previous.classes.some((prior) => prior.id === entry.id) || sameClass(entry.id))
    && entry.level === (previous.classes.find((prior) => prior.id === entry.id)?.level ?? 0) + 1);
  const oldLevel = previous.classes.reduce((sum, entry) => sum + entry.level, 0);
  const newLevel = candidate.classes.reduce((sum, entry) => sum + entry.level, 0);
  const advancing = newLevel === oldLevel + 1 && advanced.length === 1 ? advanced[0] : undefined;
  const oldById = new Map(previous.records.filter((entry) => entry.source.kind !== "class" || sameClass(entry.source.ownerId)).map((entry) => [entry.id, entry]));
  let next = { ...candidate, changes: previous.changes.filter((change) => sameClass(change.classEntryId)
    && change.classLevel <= candidate.classes.find((entry) => entry.id === change.classEntryId)!.level), records: candidate.records.map((record) => {
    const prior = oldById.get(record.id);
    if (prior?.acquiredAt) return { ...record, acquiredAt: prior.acquiredAt };
    if (!prior && advancing && record.source.kind === "class" && record.source.ownerId === advancing.id && ["invocation", "spell", "cantrip"].includes(record.kind))
      return { ...record, acquiredAt: { classLevel: advancing.level, characterLevel: newLevel } };
    return record;
  }) };
  if (advancing) {
    const candidateIds = new Set(next.records.map((entry) => entry.id));
    // A grant's ID also holds its place in the list, so one that merely moved is recognised by what it is.
    const grantKey = (record: BuildRecord) => {
      const { category, entry } = record.value as Data;
      return JSON.stringify([category, record.parentId ?? null, entry?.id ?? entry?.name]);
    };
    const candidateGrants = new Set(next.records.filter((entry) => entry.kind === "proficiency").map(grantKey));
    // These categories are always sent complete, so what is missing from them was given up.
    const complete = ["weaponMasteries", "expertise"];
    // So are the spells picked for an invocation (Pact of the Tome): one that is missing was swapped out.
    const invocationsWithPicks = new Set(next.records.filter((entry) => entry.kind === "selection" && entry.slot?.key?.startsWith("invocation:")).map((entry) => entry.parentId));
    const swappedOut = (record: BuildRecord) => (record.value as Data).category === "spells" && Boolean(record.parentId) && invocationsWithPicks.has(record.parentId);
    const activeOwners = new Set(next.classes.map((entry) => entry.id));
    for (const record of previous.records) if (record.kind === "proficiency" && !swappedOut(record) && !complete.includes((record.value as Data).category) && !candidateIds.has(record.id) && !candidateGrants.has(grantKey(record))
      && (record.source.kind !== "class" || activeOwners.has(record.source.ownerId))
      && (!record.parentId || candidateIds.has(record.parentId))) next.records.push(record);
  }
  const descendants = (records: BuildRecord[], id: string): BuildRecord[] => {
    const ids = new Set([id]);
    let changed = true;
    while (changed) { const size = ids.size; for (const record of records) if (record.parentId && ids.has(record.parentId)) ids.add(record.id); changed = size !== ids.size; }
    return records.filter((record) => ids.has(record.id));
  };
  if (advancing) for (const kind of ["invocation", "cantrip", "spell", "mastery"] as const) {
    const matches = (record: BuildRecord) => kind === "mastery" ? record.kind === "proficiency" && (record.value as Data).category === "weaponMasteries" : record.kind === kind;
    const removed = previous.records.filter((record) => matches(record) && record.source.ownerId === advancing.id && !next.records.some((entry) => entry.id === record.id));
    if (removed.length) {
      // Invocation allocation may move retained powers to different capacity slots.
      // Undo the entire allocation, including dependent feats, as one change.
      const beforeRoots = kind === "invocation" ? previous.records.filter((record) => matches(record) && record.source.ownerId === advancing.id) : removed;
      const before = new Map(beforeRoots.flatMap((record) => descendants(previous.records, record.id)).map((record) => [record.id, record]));
      const added = next.records.filter((record) => matches(record) && record.source.ownerId === advancing.id && (kind === "invocation" || !oldById.has(record.id)));
      next.changes.push({ id: buildRecordId(`${kind}-replacement`, advancing.id, advancing.level, next.changes.length), classEntryId: advancing.id, classLevel: advancing.level,
        before: [...before.values()], afterIds: [...new Set(added.flatMap((record) => descendants(next.records, record.id)).map((record) => record.id))] });
    }
  }
  if (advancing) for (const record of next.records) {
    const prior = oldById.get(record.id);
    if (!prior || record.kind !== "selection" || record.source.kind !== "class" || record.source.ownerId !== advancing.id
      || (record.source.classLevel ?? advancing.level) >= advancing.level || JSON.stringify(record.value) === JSON.stringify(prior.value)) continue;
    // The creator files an invocation's spells beside the choice instead of under it. They come back with it.
    const beside = !record.slot?.key?.startsWith("invocation:") ? [] : previous.records.filter((entry) => entry.kind === "proficiency" && entry.parentId === record.parentId
      && Array.isArray(prior.value) && prior.value.includes((entry.value as Data).entry?.id) && !next.records.some((kept) => kept.id === entry.id));
    next.changes.push({ id: buildRecordId("replacement", advancing.id, advancing.level, record.id, next.changes.length), classEntryId: advancing.id, classLevel: advancing.level,
      before: [...descendants(previous.records, record.id), ...beside], afterIds: descendants(next.records, record.id).map((entry) => entry.id) });
  }
  else {
    const rewritten = new Set(next.records.filter((record) => record.kind === "selection" && oldById.has(record.id)
      && JSON.stringify(record.value) !== JSON.stringify(oldById.get(record.id)!.value)).map((record) => record.id));
    next.changes = next.changes.filter((change) => !change.afterIds.some((id) => rewritten.has(id)));
  }
  next = { ...next, records: pruneBuildRecords(next, next.records) };
  const problem = characterBuildProblem(next);
  if (problem) throw new Error(problem);
  return next;
}

/** Remove every build projection before persistence. Inventory and live state remain outside it. */
export function stripCharacterBuildViews<T extends Data>(data: T): T {
  if (!isRecord(data.characterBuild)) return data;
  return Object.fromEntries(Object.entries(data).filter(([key]) => !BUILD_VIEW_FIELDS.has(key))) as T;
}

/** Compatibility for existing form controls and sheet components, generated from the ledger. */
/**
 * Two kinds of choice used to be saved under another name; reading them renames them.
 * - Metamagic and infusions belong to the class but were filed under the subclass of the moment.
 *   Someone who chose before and again after taking a subclass has both; the later one counts.
 * - A Wizard's Savant spells had one prefix from the level-up page and another from the editor.
 */
function currentSlot(slot: NonNullable<BuildRecord["slot"]>, classes: CharacterBuild["classes"]): NonNullable<BuildRecord["slot"]> {
  if (!slot.key) return slot;
  const slug = (value: string | null | undefined) => (value ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const key = slot.key.replace(/^(?:levelupslotgrowth:\d+|creator):(?=slotgrowth:)/, "")
    .replace(/^class:([^:]+):subclass:[^:]+(?=:feature:[^:]+:(?:metamagic|infusions)$)/, (whole, classId: string) => {
      const name = slug(classes.find((entry) => slug(entry.classId) === classId)?.className);
      return name ? `class:${classId}:subclass:${name}` : whole;
    });
  return key === slot.key ? slot : { ...slot, key };
}

export function projectCharacterBuild<T extends Data>(data: T): T & Data {
  if (!isRecord(data.characterBuild)) return data;
  const build = data.characterBuild as CharacterBuild;
  const problem = characterBuildProblem(build);
  if (problem) throw new Error(problem);
  const result: Data = { ...stripCharacterBuildViews(data), classes: build.classes.map((entry) => ({ ...entry, subclass: entry.subclassName || entry.subclass })), progressionSchemaVersion: 4,
    chosenFeatureChoices: {}, chosenFeatOptions: {}, chosenClassFeatIds: {}, chosenClassFeatSources: {}, classFeatureChoiceSources: {},
    chosenLevelUpFeats: [], classSpellSelections: {}, chosenOptionals: [], selectedFeatureNames: [], extraFeatIds: [], extraFeatAbilityChoices: {},
    proficiencies: Object.fromEntries(["skills", "expertise", "saves", "armor", "weapons", "tools", "languages", "spells", "invocations", "maneuvers", "metamagic", "infusions", "plans", "weaponMasteries"].map((key) => [key, []])), acquisitionLevels: {}, progressionSelectionOccurrences: [], progressionReplacementEvents: [], classChoiceReplacementHistory: [],
    hpProgressionHistory: build.hpHistory, progressionHpEffects: [], classFeatChoiceConflicts: {}, classOptionChoiceConflicts: {}, classFeatureChoiceConflicts: [],
    unresolvedClassOptionNames: [], progressionRepairIssues: [] };
  const active = pruneBuildRecords(build, build.records);
  for (const record of active) {
    const owner = record.source.kind === "class" ? record.source.ownerId : null;
    const level = record.source.classLevel ?? null;
    if (record.kind === "feature") {
      const value = record.value as Data;
      result.selectedFeatureNames.push(value.name);
      if (value.optional) result.chosenOptionals.push(value.name);
      continue;
    }
    if (record.kind === "proficiency") {
      const value = record.value as Data;
      if (value.category === "invocations" && record.source.kind === "class") continue;
      if (value.category === "weaponMasteries") {
        result.proficiencies.weaponMasteries.push(value.entry.name);
        if (owner) {
          (result.chosenFeatureChoices[`classmasteries:${owner}`] ??= []).push(value.entry.name);
          if (owner === build.classes[0]?.id) (result.chosenWeaponMasteries ??= []).push(value.entry.name);
        }
        continue;
      }
      const parent = record.parentId ? active.find((entry) => entry.id === record.parentId) : undefined;
      const acquisitionLevel = parent && ["spell", "cantrip", "invocation"].includes(parent.kind) ? parent.acquiredAt?.classLevel ?? null : level;
      (result.proficiencies[value.category] ??= []).push({ ...value.entry, buildParentId: record.parentId, buildSelectionValue: record.parentValue, sourceKey: (parent?.slot && currentSlot(parent.slot, build.classes).key) ?? record.source.featureId ?? record.source.ownerId,
        ...(owner ? { classEntryId: owner, level: acquisitionLevel } : {}) });
      continue;
    }
    if (["invocation", "spell", "cantrip"].includes(record.kind) && owner) {
      const selection = result.classSpellSelections[owner] ??= { chosenCantrips: [], chosenSpells: [], chosenInvocations: [] };
      selection[record.kind === "invocation" ? "chosenInvocations" : record.kind === "cantrip" ? "chosenCantrips" : "chosenSpells"].push(record.value);
      if (record.kind === "invocation") result.progressionSelectionOccurrences.push({ occurrenceId: record.id, kind: "invocation", valueId: record.value,
        sourceKey: `class:${owner}:invocations`, classEntryId: owner, classLevel: record.acquiredAt?.classLevel ?? null,
        characterLevel: record.acquiredAt?.characterLevel ?? null, ...(record.acquiredAt ? { acquisitionSource: "level-up" } : {}) });
      if (record.kind === "invocation") result.proficiencies.invocations.push({ id:record.value,name:record.label ?? record.value,
        source:build.classes.find((entry)=>entry.id===owner)?.className ?? "Class talent",classEntryId:owner,level:record.acquiredAt?.classLevel ?? null,buildParentId:record.id,sourceKey:`class:${owner}` });
      continue;
    }
    if (record.kind === "feat") {
      const value = record.value as Data;
      let ancestor = record.parentId ? active.find((entry) => entry.id === record.parentId) : undefined;
      let invocationOrigin = false;
      while (ancestor) { if (ancestor.kind === "invocation") invocationOrigin = true; ancestor = ancestor.parentId ? active.find((entry) => entry.id === ancestor!.parentId) : undefined; }
      result.extraFeatIds.push(value.featId);
      if (value.abilityChoices?.length) result.extraFeatAbilityChoices[value.featId] = value.abilityChoices;
      result.progressionSelectionOccurrences.push({ occurrenceId: record.id, kind: "extra-feat", valueId: value.featId, sourceKey: record.parentId ?? `sheet:${record.id}`,
        featSource: record.source.kind === "sheet" ? "sheet" : invocationOrigin ? "invocation" : owner ? "class-feature" : "legacy",
        classEntryId: owner, classLevel: level, characterLevel: record.source.kind === "sheet" ? value.addedAtLevel ?? null : record.acquiredAt?.characterLevel ?? null });
      continue;
    }
    if (record.kind === "advancement") { result.chosenLevelUpFeats.push(record.value); continue; }
    if (record.kind === "hp-effect") { result.progressionHpEffects.push({ ...(record.value as Data), ...(record.parentId ? {parentId:record.parentId} : {}), ...(owner ? { classEntryId: owner, classLevel: level } : {}) }); continue; }
    let slot = record.slot && currentSlot(record.slot, build.classes);
    if (!slot) continue;
    // The editor used to save what a class-granted feat asks for under the feature's name; the rest
    // of the app names those picks after the feat.
    if (slot.key?.startsWith("classfeat:")) {
      const parent = active.find((entry) => entry.id === record.parentId);
      const featId = parent?.kind === "feat" ? (parent.value as Data).featId : null;
      // The choice's own id is everything after the last colon.
      if (featId) slot = { ...slot, key: `extra:${featId}:${slot.key.slice(slot.key.lastIndexOf(":") + 1)}` };
    }
    if (slot.key != null) {
      const target = result[slot.field] ??= {};
      target[slot.key] = slot.mode === "append" ? [...(target[slot.key] ?? []), ...(record.value as unknown[])] : record.value;
    }
    else result[slot.field] = record.value;
    if (slot.field === "chosenFeatureChoices") result.classFeatureChoiceSources[slot.key!] = {
      key: slot.key, classEntryId: owner, classLevel: level, sourceLabel: record.source.featureId ?? slot.key,
      category: slot.key?.startsWith("classchoice:") ? "option" : "selection",
      selectionNames: active.filter((entry) => entry.kind === "feature" && entry.parentId === record.id).map((entry) => (entry.value as Data).name),
    };
  }
  // Retain empty class lists: an empty selection is different from a legacy missing field.
  for (const entry of build.classes) result.classSpellSelections[entry.id] ??= { chosenCantrips: [], chosenSpells: [], chosenInvocations: [] };
  result.extraFeatIds = [...new Set(result.extraFeatIds)];
  result.chosenOptionals = [...new Set(result.chosenOptionals)];
  result.selectedFeatureNames = [...new Set(result.selectedFeatureNames)];
  for (const record of active.filter((entry) => entry.kind === "feature" && (entry.value as Data).optional && entry.source.kind === "class")) {
    result.progressionSelectionOccurrences.push({ occurrenceId: record.id, kind: "optional", valueId: (record.value as Data).name, sourceKey: `class:${record.source.ownerId}:optionals`, classEntryId: record.source.ownerId, classLevel: record.source.classLevel, characterLevel: null });
    result.acquisitionLevels[`optional:${(record.value as Data).name}`] = record.source.classLevel;
  }
  return result as T;
}

export function buildRecordId(...parts: unknown[]): string { return keyId(...parts); }
