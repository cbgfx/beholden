const SKILLS = ["Acrobatics", "Animal Handling", "Arcana", "Athletics", "Deception", "History", "Insight", "Intimidation", "Investigation", "Medicine", "Nature", "Perception", "Performance", "Persuasion", "Religion", "Sleight of Hand", "Stealth", "Survival"];
const key = (value: string) => value.toLowerCase().replace(/[^a-z]/g, "");
/** Ask for a replacement only when an unused option actually exists. */
export function overlappingFeatSkill(choice: { type?: string; count?: number; options?: unknown[] | null; anyOf?: string[] }, selected: string[], otherSkills: string[]): string | null {
  if (choice.type !== "proficiency") return null;
  const owned = new Set(otherSkills.map(key));
  const options = choice.options?.length ? choice.options.map(String) : choice.anyOf?.includes("skill") ? SKILLS : [];
  const alternatives = options.filter((option) => !owned.has(key(option)));
  if (alternatives.length < (choice.count ?? 1)) return null;
  return selected.find((value) => owned.has(key(value))) ?? null;
}
