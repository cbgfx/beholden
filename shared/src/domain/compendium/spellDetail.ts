export type CompendiumSpellDetail = {
  id: string;
  ruleset?: "5e" | "5.5e";
  name: string;
  level: number | null;
  school: string | null;
  time: string | null;
  range: string | null;
  components: string | null;
  costlyMaterial?: boolean;
  duration: string | null;
  classes: string | null;
  text: string[];
};

export function spellLevelLabel(level: number | null): string {
  if (level == null) return "Level ?";
  return level === 0 ? "Cantrip" : `Level ${level}`;
}

export function splitSpellComponents(components: string): { value: string; material: string | null } {
  const open = components.indexOf("(");
  if (open < 0 || !components.endsWith(")")) return { value: components, material: null };
  return { value: components.slice(0, open).trim(), material: components.slice(open + 1, -1).trim() };
}

/** Keep the component letters and any material flagged as costly in the compendium. */
export function compactSpellComponents(components: string | null | undefined, costlyMaterial = false): string {
  const { value, material } = splitSpellComponents(components?.trim() ?? "");
  return costlyMaterial && material ? `${value} (${material})` : value;
}
