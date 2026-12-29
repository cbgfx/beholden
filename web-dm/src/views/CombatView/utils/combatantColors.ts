import type { EncounterActor } from "@/domain/types/domain";
import { theme } from "@/theme/theme";

export const COMBATANT_COLOR_LABELS = [
  "#26c6da", "#7dc56d", "#ff5d5d", "#f4d35e", "#ff9e4a", "#c77dff", "#ffffff",
];

export function combatantIconColor(combatant: EncounterActor, isDead: boolean) {
  if (combatant.baseType === "world") return theme.colors.accentWarning;
  if (isDead) return theme.colors.muted;
  if (combatant.baseType === "player") return theme.colors.blue;

  const label = combatant.color?.trim().toLowerCase();
  if (label && COMBATANT_COLOR_LABELS.includes(label)) return label;
  return combatant.friendly ? theme.colors.green : theme.colors.red;
}
