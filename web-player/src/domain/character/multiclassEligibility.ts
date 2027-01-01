import type { AbilKey } from "@/views/character/CharacterSheetTypes";

export type MulticlassAbilityRequirement = AbilKey | { any: AbilKey[] } | { all: AbilKey[] };

export function multiclassRequirementMet(
  requirement: MulticlassAbilityRequirement | null | undefined,
  minimum: number | null | undefined,
  scores: Partial<Record<AbilKey, number | null>>,
): boolean {
  if (!requirement) return true;
  const threshold = minimum ?? 13;
  const meets = (ability: AbilKey) => (scores[ability] ?? 0) >= threshold;
  if (typeof requirement === "string") return meets(requirement);
  if ("all" in requirement) return requirement.all.every(meets);
  return requirement.any.some(meets);
}

export function describeMulticlassRequirement(requirement: MulticlassAbilityRequirement, minimum = 13): string {
  const label = (ability: AbilKey) => ability.toUpperCase();
  if (typeof requirement === "string") return `${label(requirement)} ${minimum}`;
  if ("all" in requirement) return `${requirement.all.map(label).join(" and ")} ${minimum}`;
  return `${requirement.any.map(label).join(" or ")} ${minimum}`;
}

/**
 * The skills to choose from when adding a class. A Bard may take any skill, which the class data
 * says by naming none. A skill the character already has would be a wasted pick and is left out.
 */
export function multiclassSkillOptions(from: string[] | null | undefined, allSkills: string[], owned: string[]): string[] {
  const key = (name: string) => name.trim().toLowerCase();
  const ownedKeys = new Set(owned.map(key));
  return (from?.length ? from : allSkills).filter((name) => !ownedKeys.has(key(name)));
}
