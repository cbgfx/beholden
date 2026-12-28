import { PALETTE } from "./colors";

/** Workspace overrides also work in Player, where the shared palette is the fallback. */
export const LAYOUT_COLORS = {
  text: `var(--dm-text, ${PALETTE.text})`,
  muted: `var(--dm-muted, ${PALETTE.muted})`,
  bg: PALETTE.chrome,
  panelBorder: PALETTE.panelBorder,
  red: PALETTE.red,
};
