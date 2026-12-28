import { C, withAlpha } from "@/lib/theme";

export const playerSharedButtonTheme = {
  radius: "var(--radius-ctrl)",
  text: C.text,
  textDark: C.textDark,
  panelBorder: C.panelBorder,
  accentPrimary: C.accent,
  red: C.red,
  green: C.green,
  bloody: "#ff8c42",
};

export const playerSharedSelectTheme = {
  radius: "var(--radius-ctrl)",
  panelBorder: C.panelBorder,
  inputBg: "rgba(0,0,0,0.30)",
  bg: C.bg,
  text: C.text,
  textDark: C.textDark,
  accentHighlight: C.accentHl,
  withAlpha,
};

export const playerSharedPanelTheme = {
  titleColor: C.text,
  borderColor: C.panelBorder,
  background: C.panelBg,
  radius: "var(--radius-panel)",
  padding: "12px 14px",
  titleFontSize: "var(--fs-tiny)",
  titleFontWeight: 700,
} as const;
