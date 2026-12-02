import { normalizeChoiceKey } from "./CharacterCreatorClassCoreUtils";

export interface GrantedSkill { name: string; source: string }

/** One place where the player picks skills. */
export interface SkillPick {
  id: string;
  source: string;
  /** The creator step where the pick can be changed. */
  step: number;
  selected: string[];
  options: string[];
}

export interface SkillOverlap {
  pickId: string;
  skill: string;
  grantedBy: string;
  step: number;
}

/**
 * Finds picked skills the character already has from somewhere else, so the player can be asked to
 * choose a replacement instead of losing the pick.
 *
 * Skills that are always granted win over picks, and earlier picks win over later ones, so list the
 * picks with the most alternatives last. A pick with nothing left to replace it with is not
 * reported, because the player could never fix it.
 */
export function findSkillOverlaps(granted: GrantedSkill[], picks: SkillPick[]): SkillOverlap[] {
  const owners = new Map<string, string>();
  for (const { name, source } of granted) {
    const key = normalizeChoiceKey(name);
    if (!owners.has(key)) owners.set(key, source);
  }
  const owned = new Set([...owners.keys(), ...picks.flatMap((pick) => pick.selected.map(normalizeChoiceKey))]);
  return picks.flatMap((pick) => {
    let replacements = new Set(pick.options.map(normalizeChoiceKey).filter((key) => !owned.has(key))).size;
    return pick.selected.flatMap((skill) => {
      const key = normalizeChoiceKey(skill);
      const grantedBy = owners.get(key);
      if (grantedBy === undefined) {
        owners.set(key, pick.source);
        return [];
      }
      if (replacements === 0) return [];
      replacements -= 1;
      return [{ pickId: pick.id, skill, grantedBy, step: pick.step }];
    });
  });
}

export function skillOverlapMessage({ skill, grantedBy }: SkillOverlap): string {
  return `${skill} is already granted by ${grantedBy}. Choose a replacement.`;
}
