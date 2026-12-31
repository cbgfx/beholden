import type { BinderReferenceType } from "@/services/binderReferenceApi";

/**
 * Races, positions and domains only ever show as a label on a mortal or deity, so players see them
 * whenever they can see that record. Everything else can be made private on its own.
 */
export function hasOwnVisibility(type: BinderReferenceType): boolean {
  return type !== "races" && type !== "positions" && type !== "domains";
}
