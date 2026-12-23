import type React from "react";
import { patchMyCharacter } from "@/views/character/state/characterApi";
import { hasDiceTerm } from "@beholden/shared/domain/dice";
import { parseCharacterHpDelta } from "@/views/character/combat/CharacterHpDelta";
import type { ConditionInstance } from "@/views/character/CharacterSheetTypes";
import type { Character, SheetOverrides } from "@/views/character/CharacterViewHelpers";

type HpChangeResult = {
  hpCurrent: number;
  overrides: SheetOverrides;
  conditions: ConditionInstance[];
  deathSaves: { success: number; fail: number };
  concentrationSpell: string | null;
  updatedAt: number;
  spellStateRev: string;
  concentrationDc: number | null;
};

export function buildCharacterHpActions(args: {
  hpAmount: string;
  setHpAmount: React.Dispatch<React.SetStateAction<string>>;
  setLastRoll: React.Dispatch<React.SetStateAction<number | null>>;
  flashRef: React.MutableRefObject<number | null>;
  hpInputRef: React.RefObject<HTMLInputElement | null>;
  setHpError: React.Dispatch<React.SetStateAction<string | null>>;
  setHpSaving: React.Dispatch<React.SetStateAction<boolean>>;
  setConcentrationAlert: React.Dispatch<React.SetStateAction<{ dc: number } | null>>;
  char: Character;
  setChar: React.Dispatch<React.SetStateAction<Character | null>>;
}) {
  const {
    hpAmount,
    setHpAmount,
    setLastRoll,
    flashRef,
    hpInputRef,
    setHpError,
    setHpSaving,
    setConcentrationAlert,
    char,
    setChar,
  } = args;

  const rollAndFlash = (defaultKind: "damage" | "heal"): number => {
    const delta = parseCharacterHpDelta(hpAmount, defaultKind);
    const result = delta.amount;
    if (hasDiceTerm(hpAmount)) {
      setHpAmount(`${delta.sign}${result}`);
      setLastRoll(result);
      if (flashRef.current) window.clearTimeout(flashRef.current);
      flashRef.current = window.setTimeout(() => setLastRoll(null), 1600);
      hpInputRef.current?.focus();
    }
    return result;
  };

  const applyHp = async (kind: "damage" | "heal", resolvedAmt?: number) => {
    if (char.isDead) { setHpError("This character is dead. Ask the DM to use Revive."); return; }
    const delta = parseCharacterHpDelta(hpAmount, kind);
    const amt = resolvedAmt ?? delta.amount;
    const resolvedKind = delta.kind;
    if (amt <= 0) {
      setHpError("Enter a number > 0  (e.g. 8, 2d6+3, +5)");
      return;
    }
    setHpError(null);
    setHpSaving(true);
    try {
      // Only the change is sent. The server knows the HP, temporary HP and form the character has
      // right now, which this screen may not, and settles all of it in one write.
      const updated = await patchMyCharacter<HpChangeResult>(char.id, "hp", { kind: resolvedKind, amount: amt });
      setChar((prev) => prev?.id === char.id ? {
        ...prev,
        hpCurrent: updated.hpCurrent,
        overrides: updated.overrides,
        conditions: updated.conditions,
        deathSaves: updated.deathSaves,
        updatedAt: Math.max(prev.updatedAt ?? 0, updated.updatedAt ?? 0),
        spellStateRev: updated.spellStateRev ?? prev.spellStateRev,
        characterData: prev.characterData ? { ...prev.characterData, concentrationSpell: updated.concentrationSpell } : prev.characterData,
      } : prev);
      setHpAmount("");
      setLastRoll(null);
      if (resolvedKind === "damage") {
        setConcentrationAlert((alert) => updated.concentrationDc !== null
          ? { dc: updated.concentrationDc }
          : updated.conditions.some((condition) => condition.key === "concentration") ? alert : null);
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      setHpError(`Failed: ${message}`);
      console.error("HP update failed:", error);
    } finally {
      setHpSaving(false);
    }
  };

  const handleApplyHp = (explicit: "damage" | "heal") => {
    const { kind } = parseCharacterHpDelta(hpAmount, explicit);
    if (hasDiceTerm(hpAmount)) {
      const rolled = rollAndFlash(explicit);
      setTimeout(() => {
        void applyHp(kind, rolled);
      }, 0);
    } else {
      void applyHp(kind);
    }
  };

  return {
    applyHp,
    handleApplyHp,
  };
}
