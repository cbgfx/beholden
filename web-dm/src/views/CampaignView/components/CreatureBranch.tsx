import { theme } from "@/theme/theme";

/**
 * The line that ties a player's creature to its owner's row above. Goes inside the creature's row,
 * which must be positioned. `gap` is the space between the rows, `left` where the line runs.
 */
export function CreatureBranch({ isLast, gap, left = 0 }: { isLast: boolean; gap: number; left?: number }) {
  const line = { position: "absolute", left, background: theme.colors.panelBorder } as const;
  return (
    <>
      {/* Down from the row above; it goes on to the next creature unless this is the last one. */}
      <span aria-hidden style={{ ...line, top: -gap, width: 2, height: `calc(${isLast ? "50%" : "100%"} + ${gap + 1}px)` }} />
      <span aria-hidden style={{ ...line, top: "50%", width: 16, height: 2 }} />
    </>
  );
}
