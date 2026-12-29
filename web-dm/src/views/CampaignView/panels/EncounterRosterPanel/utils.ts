import type { EncounterActor } from "@/domain/types/domain";

export type CombatantVM = {
  id: string;
  label: string;
  baseType: "player" | "monster" | "inpc" | "world";
  friendly?: boolean; // only meaningful for monsters
  hpMax?: number;
  hpCurrent?: number;
  xp?: number;
  imageUrl?: string | null;
  /** A player's own creature, listed under its owner. */
  isChild?: boolean;
};

/** Puts each player's own creatures right under that player, whatever order they were added in. */
function creaturesUnderOwners(combatants: EncounterActor[]): Array<{ combatant: EncounterActor; isChild: boolean }> {
  const owners = new Set(combatants.filter((c) => c.baseType === "player").map((c) => c.baseId));
  const isChild = (c: EncounterActor) => Boolean(c.companion && owners.has(c.companion.playerId));
  return combatants.filter((c) => !isChild(c)).flatMap((c) => [
    { combatant: c, isChild: false },
    ...(c.baseType === "player"
      ? combatants.filter((creature) => creature.companion?.playerId === c.baseId).map((creature) => ({ combatant: creature, isChild: true }))
      : []),
  ]);
}

// Map raw combatants -> VM used by the EncounterRosterPanel
export function mapCombatantsToVM(
  combatants: EncounterActor[],
  xpByCombatantId?: Record<string, number>,
  playersById?: Record<string, { imageUrl?: string | null }>
): CombatantVM[] {
  return creaturesUnderOwners(combatants).map(({ combatant: c, isChild }) => {
    // API payloads use baseType: "player" | "monster" | "inpc"
    const baseType: CombatantVM["baseType"] = c.baseType;

    const id = String(c.id);

    return {
      id,
      label: c.label || c.name || "Combatant",
      baseType,
      ...(isChild ? { isChild } : {}),
      friendly: Boolean(c.friendly),
      hpMax: typeof c.hpMax === "number" ? c.hpMax : undefined,
      hpCurrent: typeof c.hpCurrent === "number" ? c.hpCurrent : undefined,
      xp: xpByCombatantId ? xpByCombatantId[id] : undefined,
      imageUrl: baseType === "player" ? (playersById?.[c.baseId]?.imageUrl ?? null) : null,
    };
  });
}

export function formatCombatantMeta(c: CombatantVM): string {
  if (c.baseType === "world") return "World Action";
  const isPlayer = c.baseType === "player";
  const hpPart = c.hpCurrent != null && c.hpMax != null ? `HP ${c.hpCurrent}/${c.hpMax}` : "";
  const xpPart =
    !isPlayer && c.xp != null && Number.isFinite(c.xp)
      ? `${Math.round(c.xp).toLocaleString()} XP`
      : "";

  return [hpPart, xpPart].filter(Boolean).join(" • ");
}
