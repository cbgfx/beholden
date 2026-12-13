import React from "react";
import type { SharedAbilityKey } from "../actors";

type ApiFn = <T>(path: string, init?: RequestInit) => Promise<T>;

/**
 * A condition that a spell puts on a creature (Hexed, Marked, Mage Armor...), as described by the
 * spell's own compendium entry. The apps hold no list of these; they read whatever is installed.
 */
export type SpellCondition = {
  key: string;
  name: string;
  /** The caster maintains it with Concentration, so the condition has to know who cast it. */
  needsCaster: boolean;
  /** Several casters can each put their own copy on the same creature. */
  repeatablePerCaster: boolean;
  /** The caster picks an ability when applying it. */
  selectAbility: boolean;
  /** Base Armor Class while the creature wears no armor: `base` plus that ability's modifier. */
  unarmoredAc: { base: number; ability: SharedAbilityKey } | null;
};

/**
 * Loads the spell conditions installed in the compendium. Entries for the given ruleset win over
 * another ruleset's version of the same condition.
 *
 * Returns null until they have loaded, and stays null if loading fails, so a caller can tell
 * "not known yet" apart from "there are none".
 */
export function useSpellConditions(api: ApiFn, ruleset: "5e" | "5.5e" | null | undefined): SpellCondition[] | null {
  const [conditions, setConditions] = React.useState<SpellCondition[] | null>(null);

  React.useEffect(() => {
    let alive = true;
    const query = ruleset ? `?ruleset=${encodeURIComponent(ruleset)}` : "";
    api<SpellCondition[]>(`/api/compendium/spell-conditions${query}`)
      .then((rows) => { if (alive) setConditions(Array.isArray(rows) ? rows : null); })
      .catch(() => { if (alive) setConditions(null); });
    return () => { alive = false; };
  }, [api, ruleset]);

  return conditions;
}
