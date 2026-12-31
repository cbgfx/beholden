import { classOptionGroups } from "./classFeatureChoices";
import { classFeatChoiceDefinitions } from "./classFeatChoices";
type Data = Record<string, any>;

/**
 * What a class-granted feat asks for (Blessed Warrior's cantrips) is saved as "extra:<feat id>:…",
 * the name the level-up page and the server use. The editor's controls call the same picks
 * "classfeat:<feature name>:…", so they are renamed on the way in and on the way out.
 */
function renameChoices(options: Data, from: string, to: string): void {
  for (const key of Object.keys(options)) if (key.startsWith(from)) {
    const target = to + key.slice(from.length);
    if (!(target in options)) options[target] = options[key];
    delete options[key];
  }
}

/** The current editor controls use names as button values. Resolve those buttons
 * within their explicitly selected class; never infer ownership of saved names. */
export function encodeBuildClassForm<T extends Data>(data: T, detail: Data, owner: string, level: number, subclass?: string): T & Data {
  const featureChoices = { ...data.chosenFeatureChoices }, featOptions = { ...data.chosenFeatOptions };
  for (const group of classOptionGroups(detail, level)) {
    const selected = group.options.filter((option: Data) => option.names.every((name: string) => (data.chosenOptionals ?? []).includes(name)));
    if (selected.length > 1) throw new Error(`Choose one ${group.name} for ${detail.name}.`);
    featureChoices[group.key] = selected.map((option: Data) => option.id);
  }
  const grouped = new Set((detail.choices ?? []).flatMap((group: Data) => (group.options ?? []).flatMap((option: Data) => option.features ?? [])));
  for (const row of detail.levels ?? detail.autolevels ?? []) for (const feature of row.features ?? []) {
    if (!feature.optional || feature.subclass || grouped.has(feature.id)) continue;
    featureChoices[`feature:${feature.id}`] = row.level <= level && (data.chosenOptionals ?? []).includes(feature.name) ? [feature.id] : [];
  }
  const definitions = classFeatChoiceDefinitions(detail, owner, subclass).filter((entry) => entry.classLevel <= level);
  for (const key of Object.keys(featOptions)) if (key.startsWith(`classfeatgrant:${owner}:`) && !definitions.some((entry) => entry.key === key)) delete featOptions[key];
  for (const definition of definitions) {
    const selected = data.chosenClassFeatIds?.[definition.featureName];
    if (typeof selected === "string" && selected) {
      featOptions[definition.key] = [selected];
      // The editor's own pick is the newest one.
      for (const key of Object.keys(featOptions)) if (key.startsWith(`extra:${selected}:`)) delete featOptions[key];
      renameChoices(featOptions, `classfeat:${definition.featureName}:`, `extra:${selected}:`);
    }
  }
  return { ...data, chosenFeatureChoices: featureChoices, chosenFeatOptions: featOptions };
}

/** A mechanical form projection. All values come from ID-based selections. */
export function projectBuildClassForm<T extends Data>(form: T, detail: Data, owner: string, level: number): T & Data {
  const groups = classOptionGroups(detail, level);
  const names = new Set<string>(groups.flatMap((group) => group.options.flatMap((option: Data) => option.names)));
  const selected = groups.flatMap((group) => group.options.filter((option: Data) => (form.chosenFeatureChoices?.[group.key] ?? []).includes(option.id)).flatMap((option: Data) => option.names));
  const feats: Record<string,string> = {};
  const featOptions = { ...form.chosenFeatOptions };
  for (const definition of classFeatChoiceDefinitions(detail, owner, form.subclass).filter((entry) => entry.classLevel <= level)) {
    const values = form.chosenFeatOptions?.[definition.key];
    if (Array.isArray(values) && values.length === 1) {
      feats[definition.featureName] = values[0];
      renameChoices(featOptions, `extra:${values[0]}:`, `classfeat:${definition.featureName}:`);
    }
  }
  return { ...form, chosenOptionals: [...new Set([...(form.chosenOptionals ?? []).filter((name: string) => !names.has(name)), ...selected])],
    chosenFeatOptions: featOptions, chosenClassFeatIds: feats, classFeatConflicts: {}, classOptionChoiceConflicts: {} };
}
