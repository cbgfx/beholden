import { useEffect, useRef } from "react";
import type { Character } from "@/views/character/CharacterViewHelpers";
import type { CharacterData } from "@/views/character/CharacterSheetTypes";
import { creatureForCombat, creatureOwnerStats } from "./CharacterCreatureStats";

/**
 * Saves the numbers a companion gets from its owner (a Steel Defender's hit points, AC and attack),
 * which only the open sheet can work out. The DM's encounters read the saved ones, so they are right
 * with the player offline.
 *
 * `derived` stays null until everything that feeds those numbers has loaded: saving a half-counted
 * maximum could leave the creature at 0 hit points.
 */
export function useCreatureStatSync({ char, derived, save }: {
  char: Character | null;
  derived: Parameters<typeof creatureOwnerStats>[0] | null;
  save: (data: CharacterData, opts?: { expectedCharacterRevision?: number }) => Promise<unknown>;
}) {
  const triedRef = useRef<string | null>(null);
  useEffect(() => {
    const creatures = char?.characterData?.creatures;
    if (!char || !derived || !creatures?.length) return;
    const owner = creatureOwnerStats(derived);
    const next = creatures.map((creature) => creatureForCombat(creature, owner));
    const wanted = JSON.stringify(next);
    if (wanted === JSON.stringify(creatures)) return;
    // Once for each version of the sheet, so a refused save is not repeated on every render.
    const attempt = `${char.id}:${char.updatedAt}:${wanted}`;
    if (triedRef.current === attempt) return;
    triedRef.current = attempt;
    // The revision makes the server refuse this when a fight changed the creature in the meantime;
    // the sheet then reloads and works it out again.
    save({ creatures: next }, char.updatedAt === undefined ? undefined : { expectedCharacterRevision: char.updatedAt }).catch(() => {});
  }, [char, derived, save]);
}
