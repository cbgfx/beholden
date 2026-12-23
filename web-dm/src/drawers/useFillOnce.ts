import React from "react";

/**
 * Fills a drawer's boxes from the entry it was opened on - once.
 *
 * The lists these drawers read from are refreshed whenever anything in the campaign or fight
 * changes. Filling the boxes again each time wiped whatever the DM had typed so far, so after the
 * first fill the boxes belong to the DM until the drawer is opened again.
 *
 * `opened` is the drawer state itself: every opening is a new object. `entry` may arrive later than
 * the drawer; nothing is filled until it does.
 */
export function useFillOnce<T>(opened: object, entry: T | null | undefined, fill: (entry: T) => void): void {
  const filledFrom = React.useRef<object | null>(null);
  React.useEffect(() => {
    if (entry == null || filledFrom.current === opened) return;
    filledFrom.current = opened;
    fill(entry);
  });
}

/**
 * The boxes the DM actually changed. Saving only those leaves alone whatever changed elsewhere
 * while the drawer was open, such as damage taken in the fight.
 */
export function changedFields<T extends object>(loaded: T | null, current: T): Partial<T> {
  if (!loaded) return {};
  return Object.fromEntries(
    Object.entries(current).filter(([key, value]) => loaded[key as keyof T] !== value),
  ) as Partial<T>;
}
