import { BUILD_VIEW_FIELDS, buildRecordId, characterBuildProblem, projectCharacterBuild, pruneBuildRecords, reconcileCharacterBuild, type BuildRecord, type BuildSource, type CharacterBuild } from "./characterBuild";
import { classOptionGroups } from "./classFeatureChoices";
import { classFeatChoiceDefinitions, classFeatureSubclassMatch } from "./classFeatChoices";

type Data = Record<string, any>;
export type BuildClassDefinition = { owner: string; detail: Data; level: number };
export type BuildDefinitions = { classes: BuildClassDefinition[]; talents?: Data[] };
const list = (value: unknown): any[] => Array.isArray(value) ? value : [];
const object = (value: unknown): Data => value && typeof value === "object" && !Array.isArray(value) ? value as Data : {};
const text = (value: unknown) => typeof value === "string" ? value : "";

/** A form submission is a command DTO, not another persisted representation.
 * This encoder accepts explicit source metadata and canonical choice IDs only.
 * Historical names/ownership inference belongs in the separate beta converter. */
export function characterBuildFromView(data: Data, definitions: BuildDefinitions): CharacterBuild {
  const classes = list(data.classes).map((entry) => ({ ...entry }));
  const records: BuildRecord[] = [];
  const add = (record: BuildRecord) => { if (!records.some((entry) => entry.id === record.id)) records.push(record); return record.id; };
  const primary = classes[0];
  const core: BuildSource = { kind: "core", ownerId: "core" };
  const sheet: BuildSource = { kind: "sheet", ownerId: "sheet" };
  const classSource = (owner: string, level = 1, featureId?: string): BuildSource => ({ kind: "class", ownerId: owner, classLevel: level, ...(featureId ? { featureId } : {}) });
  const species: BuildSource = { kind: "species", ownerId: text(data.raceId) || "species" };
  const background: BuildSource = { kind: "background", ownerId: text(data.bgId) || "background" };
  const configurationFields = new Set(["raceId", "bgId", "abilityMethod", "standardAssign", "pbScores", "rolledScores", "bgAbilityMode", "bgAbilityBonuses", "creationHpMethod", "creationHpRolls"]);
  const sourceForField = (field: string): BuildSource => configurationFields.has(field) ? core : field.startsWith("chosenRace") ? species : field.startsWith("chosenBg") ? background
    : primary ? classSource(primary.id) : core;
  const features = new Map<string, { source: BuildSource; value: Data; parentId?: string; parentValue?: string }>();
  const slots = new Map<string, { id: string; source: BuildSource }>();
  const inactiveSlots = new Set<string>();
  const slotLimits = new Map<string, Data>();
  const slotParents = new Map<string, string>();
  const featureChoices = object(data.chosenFeatureChoices), featOptions = { ...object(data.chosenFeatOptions) };
  const slug = (value: string) => value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const classFeatDefinitions: Array<ReturnType<typeof classFeatChoiceDefinitions>[number]> = [];
  for (const context of definitions.classes) {
    const owner = classes.find((entry) => entry.id === context.owner);
    if (!owner) continue;
    const subclassOptions = object(context.detail.subclasses?.options);
    if (context.detail.subclasses?.level) owner.subclassLevel = Number(context.detail.subclasses.level);
    const selected = text(owner.subclass).trim();
    if (!selected || Number(context.detail.subclasses?.level ?? 0) > owner.level) { owner.subclass = null; delete owner.subclassName; }
    const match = owner.subclass && Object.entries(subclassOptions).find(([id, value]) => id === selected || (typeof value === "string" ? value : text(object(value).name)) === selected);
    if (match) { owner.subclass = match[0]; owner.subclassName = text(match[1]) || text(object(match[1]).name); }
    const groups = classOptionGroups(context.detail, owner.level);
    const featureParents = new Map<string, { parentId: string; parentValue: string }>();
    for (const group of groups) {
      const values = list(featureChoices[group.key]);
      if (values.length > 1) throw new Error(`Choose one ${group.name} for ${context.detail.name}.`);
      const selectedOption = group.options.find((option: Data) => option.id === values[0]);
      if (values.length && !selectedOption) throw new Error(`Invalid ${group.name} choice.`);
      const source = classSource(owner.id, group.level, group.id);
      const id = buildRecordId("selection", owner.id, group.key);
      slots.set(group.key, { id, source });
      add({ id, kind: "selection", source, slot: { field: "chosenFeatureChoices", key: group.key }, value: values });
      if (selectedOption) for (const featureId of selectedOption.features) featureParents.set(featureId, { parentId: id, parentValue: selectedOption.id });
    }
    const groupedFeatures = new Set<string>(list(context.detail.choices).flatMap((group) => list(group.options).flatMap((option) => list(option.features))));
    for (const row of list(context.detail.levels ?? context.detail.autolevels)) {
      if (row.level > owner.level) continue;
      for (const feature of list(row.features)) {
        if (!feature.id) continue;
        const subclassMatch = classFeatureSubclassMatch(context.detail, feature.subclass, owner.subclass);
        if (subclassMatch === false || (feature.subclass && subclassMatch !== true)) continue;
        let parent = featureParents.get(feature.id);
        if (groupedFeatures.has(feature.id) && !parent) continue;
        // A standalone optional feature must have an explicit ID selection.
        if (feature.optional && !feature.subclass && !parent) {
          const key = `feature:${feature.id}`;
          if (!list(featureChoices[key]).includes(feature.id)) { inactiveSlots.add(key); continue; }
          const source = classSource(owner.id, row.level, feature.id), id = buildRecordId("selection", owner.id, key);
          add({ id, kind: "selection", source, slot: { field: "chosenFeatureChoices", key }, value: [feature.id] });
          slots.set(key, { id, source }); parent = { parentId: id, parentValue: feature.id };
        }
        const source = { ...classSource(owner.id, Number(row.level), feature.id), ...(feature.subclass ? { subclassId: owner.subclass } : {}) };
        const value = { id: feature.id, name: feature.name, optional: Boolean(parent || feature.optional && !feature.subclass) };
        const id = buildRecordId("feature", owner.id, feature.id, row.level);
        features.set(`${owner.id}:${feature.id}`, { source, value, ...parent });
        add({ id, kind: "feature", source, value, ...parent });
      }
    }
    for (const row of list(context.detail.levels ?? context.detail.autolevels)) for (const feature of list(row.features)) {
      const featureParent = buildRecordId("feature", owner.id, feature.id, row.level);
      const directKey = `classfeature:${feature.id}`;
      if (records.some((entry) => entry.id === featureParent)) {
        slots.set(directKey, { id: buildRecordId("selection", owner.id, directKey), source: classSource(owner.id, row.level, feature.id) });
        slotParents.set(directKey, featureParent);
      } else inactiveSlots.add(directKey);
      for (const table of list(feature.preparedSpellProgression)) {
        if (!table.choiceGroupKey) continue;
        const key = `classfeature:${feature.id}:prepared-spell-progression:${table.choiceGroupKey}`;
        if (!records.some((entry) => entry.id === featureParent)) { inactiveSlots.add(key); continue; }
        slots.set(key, { id: buildRecordId("selection", owner.id, key), source: classSource(owner.id, row.level, feature.id) });
        slotParents.set(key, featureParent);
      }
      // A Wizard's Savant feature adds a spell whenever a new spell-slot level opens. Each of those
      // belongs to the level that opened it, so levelling down takes it away again.
      if (list(feature.choices).some((choice) => choice.perNewSlotLevel)) for (const key of Object.keys(featOptions)) {
        const [, gained, trigger, , name] = /^slotgrowth:(\d+):(\d+):(\d+):(.+)$/.exec(key) ?? [];
        if (Number(gained) !== row.level || name !== slug(feature.name)) continue;
        if (Number(trigger) > owner.level || !records.some((entry) => entry.id === featureParent)) { inactiveSlots.add(key); continue; }
        slots.set(key, { id: buildRecordId("selection", owner.id, key), source: classSource(owner.id, Number(trigger), feature.id) });
        slotParents.set(key, featureParent);
      }
      for (const [index, choice] of list(feature.choices).entries()) {
        const key = `classfeature:${choice.id ?? `${feature.id}:choice:${index}`}`;
        const parentId = buildRecordId("feature", owner.id, feature.id, row.level);
        if (!records.some((entry) => entry.id === parentId)) {
          inactiveSlots.add(key);
          if (choice.kind === "expertise") for (const requiredLevel of Object.keys(object(choice.known))) inactiveSlots.add(`classexpertise:${requiredLevel}:${feature.name}`);
          continue;
        }
        // Weapon masteries, expertise and feats are saved under keys of their own. They must not claim
        // this one: features are numbered per class, so a Barbarian's Weapon Mastery and a Rogue's
        // Thieves' Cant share it, and the Rogue's extra language went to the Barbarian and was lost.
        if (!["weapon_mastery", "expertise", "feat"].includes(choice.kind)) {
          slots.set(key, { id: buildRecordId("selection", owner.id, key), source: classSource(owner.id, row.level, feature.id) });
          slotParents.set(key, parentId);
        }
        if (choice.kind === "expertise") for (const requiredLevel of Object.keys(object(choice.known))) {
          const expertiseKey = `classexpertise:${requiredLevel}:${feature.name}`;
          if (Number(requiredLevel) > owner.level) { inactiveSlots.add(expertiseKey); continue; }
          slots.set(expertiseKey, { id: buildRecordId("selection", owner.id, expertiseKey), source: classSource(owner.id, Number(requiredLevel), feature.id) });
          slotParents.set(expertiseKey, parentId);
        }
      }
      if (["maneuver", "metamagic", "infusion"].includes(feature.talent?.kind)) {
        // Compendium features name their subclass by ID; the form's keys are made from its name.
        const named = subclassOptions[text(feature.subclass)];
        const subclass = text(named) || text(object(named).name) || text(feature.subclass) || text(context.detail.name);
        const key = `class:${slug(context.detail.id)}:subclass:${slug(subclass) || "class"}:feature:${slug(feature.name)}:${feature.talent.kind === "metamagic" ? "metamagic" : `${feature.talent.kind}s`}`;
        for (const slotKey of [key, `${key}:ability`]) {
          if (!records.some((entry) => entry.id === featureParent)) { inactiveSlots.add(slotKey); continue; }
          slots.set(slotKey, { id: buildRecordId("selection", owner.id, slotKey), source: classSource(owner.id, row.level, feature.id) });
          slotParents.set(slotKey, featureParent);
        }
        slotLimits.set(key, object(feature.talent.known));
      }
    }
    classFeatDefinitions.push(...classFeatChoiceDefinitions(context.detail, owner.id, owner.subclass).filter((entry) => entry.classLevel <= owner.level));
  }
  // One class not having a feature (yet) says nothing about the other class whose feature has the same number.
  for (const key of slots.keys()) inactiveSlots.delete(key);
  for (const definition of classFeatDefinitions.filter((entry) => entry.classEntryId === primary?.id)) {
    const selected = object(data.chosenClassFeatIds)[definition.featureName];
    if (selected) featOptions[definition.key] = [selected];
  }
  const masteryOwners = new Set<string>();
  for (const owner of classes) {
    const detail = definitions.classes.find((entry) => entry.owner === owner.id)?.detail;
    const rows = list(detail?.levels ?? detail?.autolevels);
    const feature = rows.flatMap((row) => list(row.features)).find((entry) => list(entry.choices).some((choice) => choice.kind === "weapon_mastery"));
    const choice = list(feature?.choices).find((entry) => entry.kind === "weapon_mastery");
    if (!choice) continue;
    masteryOwners.add(owner.id);
    const key = `classmasteries:${owner.id}`;
    const selected = list(featureChoices[key] ?? (owner.id === primary?.id ? data.chosenWeaponMasteries : undefined));
    const slots: number[] = [];
    for (const [level,count] of Object.entries(object(choice.known)).map(([level,count]) => [Number(level),Number(count)] as const).sort((a,b) => a[0]-b[0]))
      if (level <= owner.level) while (slots.length < count) slots.push(level);
    const previous = new Map<string, BuildRecord>(list(data.characterBuild?.records).map((record) => [record.id,record]));
    const picks = selected.map((name) => ({ name, id: buildRecordId("mastery",owner.id,name) }));
    picks.sort((a,b) => Number(previous.has(b.id))-Number(previous.has(a.id)));
    for (const pick of picks) {
      const prior = previous.get(pick.id), index = prior ? slots.indexOf(prior.source.classLevel!) : -1;
      const level = slots.splice(index >= 0 ? index : 0,1)[0];
      if (level == null) throw new Error("Weapon masteries exceed the class's available capacity.");
      const row = rows.find((row) => list(row.features).some((entry) => entry.id === feature.id));
      add({ id: pick.id, kind: "proficiency", source: classSource(owner.id,level,feature.id), parentId: buildRecordId("feature",owner.id,feature.id,row!.level), value: { category: "weaponMasteries", entry: { name: pick.name, source: feature.name } } });
    }
  }
  const featParents = new Map<string, string[]>();
  const rememberFeat = (featId: string, parentId: string) => featParents.set(featId, [...(featParents.get(featId) ?? []), parentId]);
  for (const [field, choices] of [["chosenFeatureChoices", featureChoices], ["chosenFeatOptions", featOptions]] as const) {
    for (const [key, values] of Object.entries(choices)) {
      if (key.startsWith("classmasteries:")) continue;
      if (inactiveSlots.has(key) || (key.startsWith("classfeatgrant:") && !classFeatDefinitions.some((entry) => entry.key === key))) continue;
      if (key.startsWith("classchoice:") && !slots.has(key)) continue;
      if (key.startsWith("feature:") && !slots.has(key)) continue;
      if (records.some((entry) => entry.slot?.field === field && entry.slot.key === key)) continue;
      const classFeat = classFeatDefinitions.find((entry) => entry.key === key);
      const tagged = slots.get(key);
      const priorSource = object(data.classFeatureChoiceSources?.[key]);
      const source = classFeat ? classSource(classFeat.classEntryId, classFeat.classLevel, classFeat.featureId)
        : tagged?.source ?? (priorSource.classEntryId ? classSource(priorSource.classEntryId, priorSource.classLevel, key)
          : key.startsWith("race:") || key.startsWith("racetrait:") ? species : key.startsWith("bg:") || key.startsWith("background:") ? background : sheet);
      const id = tagged?.id ?? buildRecordId("selection", source.ownerId, field, key);
      const featureParentId = classFeat ? records.find((entry) => entry.kind === "feature" && entry.source.ownerId === classFeat.classEntryId && (entry.value as Data).id === classFeat.featureId)?.id : slotParents.get(key);
      const known = tagged && slotLimits.get(key);
      const levels = Object.fromEntries(list(values).flatMap((value) => {
        const level = Number(definitions.talents?.find((entry) => entry.id === value)?.prerequisite?.level ?? 0);
        return level > 1 ? [[value, level]] : [];
      }));
      add({ id, kind: "selection", source, slot: { field, key }, value: list(values), ...(featureParentId ? { parentId: featureParentId } : {}),
        ...(known ? { limits: { known, ...(Object.keys(levels).length ? { levels } : {}) } } : {}) });
      slots.set(key, { id, source });
      if (classFeat) for (const [index, featId] of list(values).entries()) {
        const child = buildRecordId("feat", id, featId, index);
        add({ id: child, kind: "feat", source, parentId: id, parentValue: featId, value: { featId } });
        rememberFeat(featId, child);
      }
    }
  }
  for (const [index, entry] of list(data.chosenLevelUpFeats).entries()) {
    if (!entry.classEntryId) throw new Error("A level-up choice must identify its class.");
    const source = classSource(entry.classEntryId, Number(entry.classLevel ?? entry.level), entry.sourceFeatureId ?? "ability-score-improvement");
    const id = buildRecordId("advancement", entry.classEntryId, source.classLevel, index);
    add({ id, kind: "advancement", source, value: entry });
    if (entry.featId) rememberFeat(entry.featId, id);
  }
  const invocationParents = new Map<string, string[]>();
  const splitInvocationChoices = new Set<string>();
  const scopedSelections = object(data.classSpellSelections);
  for (const owner of classes) {
    const selection = object(scopedSelections[owner.id]);
    const detail=definitions.classes.find((context)=>context.owner===owner.id)?.detail;
    const subclassDetail=object(detail?.subclassDetails?.[owner.subclass] ?? detail?.subclasses?.options?.[owner.subclass]);
    const subclassCasting = Boolean(subclassDetail.spellcasting && !detail?.spellcasting && !detail?.spellAbility);
    for (const [field, kind] of [["chosenCantrips", "cantrip"], ["chosenSpells", "spell"], ["chosenInvocations", "invocation"]] as const) {
      for (const [index, value] of list(selection[field]).entries()) {
        const ordinal = list(selection[field]).slice(0, index).filter((entry) => entry === value).length;
        const occurrence = list(data.progressionSelectionOccurrences).filter((entry) => entry.kind === "invocation" && entry.classEntryId === owner.id && entry.valueId === value)[ordinal];
        const talent = definitions.talents?.find((entry) => entry.id === value);
        if (kind === "invocation" && Number(talent?.prerequisite?.level ?? 0) > owner.level) throw new Error(`${talent?.name ?? value} requires class level ${talent!.prerequisite.level}.`);
        const source = kind !== "invocation" && subclassCasting ? { ...classSource(owner.id,owner.subclassLevel ?? 3),subclassId:owner.subclass }
          : classSource(owner.id, kind === "invocation" ? Number(talent?.prerequisite?.level) || 1 : 1);
        const id = kind === "invocation" && occurrence?.occurrenceId ? occurrence.occurrenceId : buildRecordId(kind, owner.id, value, ordinal);
        const acquiredAt = kind === "invocation" && occurrence?.acquisitionSource === "level-up" && occurrence.classLevel != null
          ? { classLevel: occurrence.classLevel, characterLevel: occurrence.characterLevel } : undefined;
        const label = kind === "invocation" ? talent?.name ?? list(data.proficiencies?.invocations).find((entry)=>entry.id===value)?.name : undefined;
        add({ id, kind, source, value, ...(label ? {label} : {}), ...(acquiredAt ? { acquiredAt } : {}) });
        if (kind !== "invocation") continue;
        invocationParents.set(value, [...(invocationParents.get(value) ?? []), id]);
        for (const effect of list(talent?.effects)) {
          if (!effect.choiceId) continue;
          const choiceKey = `invocation:${effect.choiceId}`;
          if (effect.type === "feat_choice") {
            if (!splitInvocationChoices.has(choiceKey)) {
              const existing = slots.get(choiceKey);
              if (existing) { const position = records.findIndex((entry) => entry.id === existing.id); if (position >= 0) records.splice(position, 1); }
              splitInvocationChoices.add(choiceKey);
            }
            const count = Number(effect.count?.value ?? effect.count ?? 1);
            const values = list(featOptions[choiceKey]).slice(ordinal * count, (ordinal + 1) * count);
            const choiceId = buildRecordId("selection", id, choiceKey);
            add({ id: choiceId, kind: "selection", source, parentId: id, slot: { field: "chosenFeatOptions", key: choiceKey, mode: "append" }, value: values });
            slots.set(choiceKey, { id: choiceId, source });
            for (const [copy, featId] of values.entries()) {
              const child = buildRecordId("feat", choiceId, featId, copy);
              add({ id: child, kind: "feat", source, parentId: choiceId, parentValue: featId, value: { featId } });
              rememberFeat(featId, child);
            }
            continue;
          }
          // Eldritch Spear can be taken twice, and both cantrips share one list. The list belongs to
          // the first copy, so giving up the second one does not take the first one's cantrip along.
          const choice = ordinal === 0 ? slots.get(choiceKey) : undefined;
          if (choice) {
            const record = records.find((entry) => entry.id === choice.id)!;
            record.parentId = id; record.source = source;
          }
        }
      }
    }
  }
  // Cantrips occupy capacity slots just like invocations. The slot is a grant
  // fact, not a claim about when a high-level creator learned the spell.
  for (const owner of classes) {
    const detail = definitions.classes.find((entry) => entry.owner === owner.id)?.detail;
    const subclass = object(detail?.subclassDetails?.[owner.subclass] ?? detail?.subclasses?.options?.[owner.subclass]);
    const rows = list(detail?.levels ?? detail?.autolevels);
    const progression = list(subclass.spellcasting?.progression);
    const available: number[] = [];
    for (const row of (progression.length ? progression : rows).slice().sort((a,b) => a.level-b.level)) {
      const count = Number(row.cantripsKnown ?? row.cantrips ?? (progression.length ? undefined : row.slots?.[0]));
      if (row.level <= owner.level && Number.isFinite(count)) while (available.length < count) available.push(Number(row.level));
    }
    if (!available.length) continue;
    const previous = new Map<string, BuildRecord>(list(data.characterBuild?.records).map((record) => [record.id, record]));
    const powers = records.filter((record) => record.kind === "cantrip" && record.source.ownerId === owner.id);
    powers.sort((a,b) => Number(previous.has(b.id)) - Number(previous.has(a.id)));
    for (const record of powers) {
      const prior = previous.get(record.id);
      const priorSlot = prior ? available.indexOf(prior.source.classLevel!) : -1;
      const level = available.splice(priorSlot >= 0 ? priorSlot : 0, 1)[0];
      if (level == null) throw new Error("These cantrips exceed the class's available capacity. Rechoose cantrips for this level.");
      record.source = { ...record.source, classLevel: level };
    }
  }
  // Creator picks occupy the class's actual invocation slots. This is a current
  // allocation, not an invented historical learning date. A later advancement
  // additionally records the real acquisition in reconcileCharacterBuild.
  for (const owner of classes) {
    const definition = definitions.classes.find((entry) => entry.owner === owner.id)?.detail;
    const feature = list(definition?.levels ?? definition?.autolevels).filter((row) => row.level <= owner.level)
      .flatMap((row) => list(row.features)).find((entry) => entry.talent?.kind === "invocation");
    if (!feature) continue;
    const available: number[] = [];
    for (const [level, count] of Object.entries(object(feature.talent.known)).map(([level, count]) => [Number(level), Number(count)] as const).sort((a,b)=>a[0]-b[0]))
      if (level <= owner.level) while (available.length < count) available.push(level);
    const invocations = records.filter((record) => record.kind === "invocation" && record.source.ownerId === owner.id);
    const previous = new Map<string, BuildRecord>(list(data.characterBuild?.records).map((record) => [record.id, record]));
    invocations.sort((a,b) => Number(previous.has(b.id)) - Number(previous.has(a.id)) || (b.source.classLevel ?? 1) - (a.source.classLevel ?? 1));
    for (const record of invocations) {
      const prior = previous.get(record.id);
      let index = prior && (prior.source.classLevel ?? 0) >= (record.source.classLevel ?? 1) ? available.indexOf(prior.source.classLevel!) : -1;
      // Slots can hold replacement invocations with a higher prerequisite.
      // Eligibility belongs to the selected power, not the slot's grant date.
      if (index < 0) index = available.findIndex((level) => level >= (record.source.classLevel ?? 1));
      if (index < 0 && available.length) index = available.length - 1;
      if (index < 0) throw new Error("These invocations do not fit the class's available slots. Rechoose the invocations for this level.");
      record.eligibleFrom = record.source.classLevel ?? 1;
      record.source = { ...record.source, classLevel: available.splice(index, 1)[0]! };
      const children = new Set([record.id]);
      let changed = true;
      while (changed) {
        const before = children.size;
        for (const child of records) if (child.parentId && children.has(child.parentId)) { children.add(child.id); child.source = record.source; }
        changed = before !== children.size;
      }
    }
  }
  for (const record of records.filter((entry) => entry.kind === "invocation")) {
    const prerequisite = definitions.talents?.find((entry) => entry.id === record.value)?.prerequisite;
    if (prerequisite?.talent) {
      const parent = records.find((entry) => entry.kind === "invocation" && entry.source.ownerId === record.source.ownerId && entry.value === prerequisite.talent);
      if (parent) record.parentId = parent.id;
    }
  }
  for (const [field, value] of Object.entries(data)) {
    if (field === "chosenWeaponMasteries" && masteryOwners.has(primary?.id)) continue;
    if (!BUILD_VIEW_FIELDS.has(field) || (!field.startsWith("chosen") && !configurationFields.has(field)) || ["chosenClassFeatIds", "chosenClassFeatSources", "chosenLevelUpFeats", "chosenFeatOptions", "chosenFeatureChoices", "chosenOptionals", "chosenInvocations", "chosenSpells", "chosenCantrips"].includes(field) || value === undefined) continue;
    const id = buildRecordId("configuration", field);
    add({ id, kind: "configuration", source: sourceForField(field), slot: { field }, value });
    if ((field === "chosenRaceFeatId" || field === "chosenBgOriginFeatId") && value) rememberFeat(String(value), id);
  }
  for (const independent of list(data.characterBuild?.records).filter((entry) => entry.kind === "feat" && entry.source.kind === "sheet" && !entry.parentId)) {
    add(independent); rememberFeat(independent.value.featId, independent.id);
  }
  for (const featId of list(data.extraFeatIds)) {
    const independent = list(data.characterBuild?.records).find((entry) => entry.kind === "feat" && entry.source.kind === "sheet" && !entry.parentId && entry.value?.featId === featId);
    if (independent && featParents.has(featId)) { add(independent); rememberFeat(featId, independent.id); continue; }
    if (featParents.has(featId)) continue;
    if (list(data.characterBuild?.records).some((entry) => entry.kind === "feat" && entry.source.kind === "class" && entry.value?.featId === featId)) continue;
    const origin = list(data.progressionSelectionOccurrences).find((entry) => entry.kind === "extra-feat" && entry.valueId === featId);
    // A projected class grant is not a second manual addition. If its parent is
    // no longer selected it is revoked; the offline converter reports any loss.
    if (origin?.classEntryId) continue;
    const id = buildRecordId("feat", "sheet", featId);
    add({ id, kind: "feat", source: sheet, value: { featId, abilityChoices: list(data.extraFeatAbilityChoices?.[featId]), ...(origin?.characterLevel != null ? { addedAtLevel: origin.characterLevel } : {}) } });
    rememberFeat(featId, id);
  }
  for (const record of records.filter((entry) => entry.kind === "selection" && !entry.parentId && entry.slot?.field === "chosenFeatOptions")) {
    const key = record.slot!.key!;
    const extra = /^extra:([^:]+):/.exec(key);
    const advancement = /^levelupfeat:(\d+):([^:]+):/.exec(key);
    const classFeat = classFeatDefinitions.find((entry) => key.startsWith(`classfeat:${entry.featureName}:`));
    const featId = extra?.[1] ?? advancement?.[2] ?? (classFeat ? list(featOptions[classFeat.key])[0] : key.startsWith("race:") ? data.chosenRaceFeatId : key.startsWith("bg:") ? data.chosenBgOriginFeatId : null);
    const candidates = featId ? (featParents.get(featId) ?? []).map((id) => records.find((entry) => entry.id === id)!) : [];
    const parent = advancement ? candidates.find((entry) => entry.kind === "advancement" && Number((entry.value as Data).characterLevel ?? (entry.value as Data).level) === Number(advancement[1]))
      : candidates.length === 1 ? candidates[0] : undefined;
    if (parent) { record.parentId = parent.id; record.source = parent.source; }
  }
  for (const [category, rawEntries] of Object.entries(object(data.proficiencies))) {
    if (category === "weaponMasteries" && masteryOwners.size) continue;
    const entries = category === "invocations" ? list(rawEntries).filter((entry)=>!entry.classEntryId && !entry.buildParentId) : rawEntries;
    if (!Array.isArray(entries)) continue;
    if (entries.some((entry) => typeof entry === "string")) {
      add({ id: buildRecordId("configuration", "proficiencies", category), kind: "configuration", source: primary ? classSource(primary.id) : core, slot: { field: "proficiencies", key: category }, value: entries });
      continue;
    }
    for (const [index, raw] of entries.entries()) {
      if (!raw || typeof raw !== "object") throw new Error("Invalid proficiency grant.");
      const entry = { ...raw };
      const owner = classes.find((value) => value.id === entry.classEntryId);
      // Level-up used to save expertise without its choice; it is found by the feature and the skill.
      const expertiseKey = category !== "expertise" || slots.has(text(entry.sourceKey)) ? undefined : [...slots.keys()].find((key) =>
        key.startsWith("classexpertise:") && key.endsWith(`:${entry.source}`) && list(featOptions[key]).includes(entry.name));
      const slot = slots.get(expertiseKey ?? text(entry.sourceKey));
      const feature = owner && entry.featureId ? records.find((value) => value.kind === "feature" && value.source.ownerId === owner.id && (value.value as Data).id === entry.featureId) : undefined;
      const featCandidates = entry.featId ? (featParents.get(entry.featId) ?? []).map((id) => records.find((record) => record.id === id)!)
        .filter((record) => (!owner || record.source.ownerId === owner.id) && (!entry.sourceKind || record.source.kind === entry.sourceKind)) : [];
      const featParent = featCandidates.length === 1 ? featCandidates[0]!.id : undefined;
      const invocationId = entry.invocationId ?? (category === "invocations" ? entry.id : null);
      const invocationParent = invocationId && invocationParents.get(invocationId)?.length === 1 ? invocationParents.get(invocationId)![0] : undefined;
      if (entry.invocationId && !invocationParent) continue;
      if (category === "invocations" && owner && !invocationParent) continue;
      const selectionParent = slot && records.find((record) => record.id === slot.id);
      const learnedParent = category === "spells" && owner && entry.id && entry.sourceKind !== "sheet"
        ? records.find((record) => ["spell", "cantrip"].includes(record.kind) && record.source.ownerId === owner.id && record.value === entry.id)
        : undefined;
      const parentId = entry.buildParentId ?? invocationParent ?? selectionParent?.id ?? featParent ?? feature?.id ?? learnedParent?.id ?? slotParents.get(text(entry.sourceKey));
      const parent = parentId ? records.find((value) => value.id === parentId) : undefined;
      if (parentId && !parent) {
        if (list(data.characterBuild?.records).some((record) => record.id === parentId)) continue;
        throw new Error("A proficiency references a missing build choice.");
      }
      const source = parent?.source ?? (entry.sourceKind === "sheet" ? sheet : owner ? classSource(owner.id, 1) : entry.sourceKind === "species" ? species : entry.sourceKind === "background" ? background : entry.sourceKind === "core" ? core : sheet);
      const id = buildRecordId("grant", category, source.ownerId, parentId, entry.id ?? entry.name, index);
      const parentValue = parent?.kind === "selection" ? entry.buildSelectionValue ?? [entry.id, entry.name].find((value) => list(parent.value).includes(value))
        : parent && entry.featId && (parent.value === entry.featId || (parent.value as Data)?.featId === entry.featId) ? entry.featId : undefined;
      if (entry.sourceKind !== "sheet") delete entry.classEntryId;
      delete entry.level; delete entry.sourceKey; delete entry.buildParentId; delete entry.buildSelectionValue;
      add({ id, kind: "proficiency", source, ...(parentId ? { parentId } : {}), ...(parentValue ? { parentValue } : {}), value: { category, entry } });
    }
  }
  const previous = object(data.characterBuild);
  for (const record of records) {
    const origin = record.source.kind === "species" ? "raceId" : record.source.kind === "background" ? "bgId" : null;
    if (origin && data[origin] && !record.parentId) { record.parentId = buildRecordId("configuration", origin); record.parentValue = data[origin]; }
  }
  for (const [index, effect] of list(data.progressionHpEffects).entries()) {
    const candidates = records.filter((entry) => ["advancement", "feat", "configuration"].includes(entry.kind)
      && (effect.featId && ((entry.value as Data)?.featId === effect.featId || entry.value === effect.featId)
        || entry.kind === "advancement" && ((entry.value as Data).sourceFeatureId === effect.sourceKey || (entry.value as Data).featId === effect.sourceKey)));
    const parent = candidates.find((entry) => entry.id === effect.parentId) ?? candidates.find((entry) => entry.source.kind === "sheet") ?? candidates.find((entry) =>
      effect.classEntryId == null || entry.source.ownerId === effect.classEntryId
    ) ?? (candidates.length === 1 ? candidates[0] : undefined);
    if (!parent && list(previous.records).some((record) => record.kind === "hp-effect" && record.parentId && record.value?.sourceKey === effect.sourceKey)) continue;
    const source = parent?.source ?? (effect.classEntryId ? classSource(effect.classEntryId, effect.classLevel ?? 1) : sheet);
    add({ id: buildRecordId("hp-effect", effect.sourceKey, index), kind: "hp-effect", source, ...(parent ? { parentId: parent.id } : {}), value: { sourceKey: effect.sourceKey, multiplier: effect.multiplier, ...(effect.flat != null ? { flat:effect.flat } : {}), ...(effect.featId ? { featId: effect.featId } : {}) } });
  }
  const build: CharacterBuild = { version: 1, classes, records, hpHistory: list(data.hpProgressionHistory ?? previous.hpHistory), changes: list(previous.changes) };
  build.records = pruneBuildRecords(build, records);
  const problem = characterBuildProblem(build);
  if (problem) throw new Error(problem);
  return build;
}

/** Used by creation, editing, Level Up and sheet commands. */
export function withCharacterBuild<T extends Data>(data: T, definitions: BuildDefinitions): T & Data {
  return projectCharacterBuild({ ...data, characterBuild: reconcileCharacterBuild(data.characterBuild, characterBuildFromView(data, definitions)) });
}
