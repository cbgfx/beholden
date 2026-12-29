// server/src/lib/sheetCreatures.ts
// The creatures a player keeps on their character sheet (Steel Defender, familiar, mount...), as
// the server reads them. They live in the sheet's own data, written by the player app.

export interface SheetCreature {
  id: string;
  monsterId: string;
  monsterRuleset?: "5e" | "5.5e";
  name: string;
  label?: string;
  friendly: boolean;
  hpMax: number;
  hpCurrent: number;
  hpDetails: string | null;
  ac: number;
  acDetails: string | null;
  /** Takes its turn right after its owner (a Steel Defender), rather than rolling its own. */
  actsAfterOwner: boolean;
  /** The attack its owner's numbers decide, by the id of the action it replaces. */
  attack?: { actionId: string; toHit: number; damage: string; damageType: string };
}

const text = (value: unknown): string | null => typeof value === "string" && value.trim() ? value.trim() : null;
const wholeNumber = (value: unknown, fallback: number): number => {
  const number = Number(value);
  return value != null && Number.isFinite(number) ? Math.round(number) : fallback;
};

function readAttack(value: unknown): SheetCreature["attack"] {
  if (!value || typeof value !== "object") return undefined;
  const attack = value as Record<string, unknown>;
  const actionId = text(attack.actionId), damage = text(attack.damage);
  if (!actionId || !damage || !Number.isFinite(Number(attack.toHit))) return undefined;
  return { actionId, toHit: Number(attack.toHit), damage, damageType: text(attack.damageType) ?? "" };
}

/** The usable creatures in a sheet's `creatures` list; anything without an id or a name is skipped. */
export function readSheetCreatures(list: unknown): SheetCreature[] {
  if (!Array.isArray(list)) return [];
  return list.flatMap((entry): SheetCreature[] => {
    if (!entry || typeof entry !== "object") return [];
    const raw = entry as Record<string, unknown>;
    const id = text(raw.id), name = text(raw.name);
    if (!id || !name) return [];
    const hpMax = Math.max(1, wholeNumber(raw.hpMax, 1));
    const label = text(raw.label);
    const attack = readAttack(raw.attack);
    return [{
      id,
      monsterId: text(raw.monsterId) ?? "",
      ...(raw.monsterRuleset === "5e" || raw.monsterRuleset === "5.5e" ? { monsterRuleset: raw.monsterRuleset } : {}),
      name,
      ...(label ? { label } : {}),
      friendly: raw.friendly !== false,
      hpMax,
      hpCurrent: Math.max(0, Math.min(hpMax, wholeNumber(raw.hpCurrent, hpMax))),
      hpDetails: text(raw.hpDetails),
      ac: wholeNumber(raw.ac, 10),
      acDetails: text(raw.acDetails),
      actsAfterOwner: raw.actsAfterOwner === true,
      ...(attack ? { attack } : {}),
    }];
  });
}
