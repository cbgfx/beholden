import { PALETTE } from "./colors";
import type React from "react";

export function navLinkStyle(
  isActive: boolean,
  accentColor: string,
  mutedColor: string,
  opts?: { borderRadius?: number }
): React.CSSProperties {
  return {
    padding: "5px 12px",
    borderRadius: opts?.borderRadius ?? "var(--radius-ctrl)",
    textDecoration: "none",
    fontSize: "var(--fs-medium)",
    fontWeight: isActive ? 700 : 500,
    color: isActive ? accentColor : mutedColor,
    background: isActive ? `${accentColor}18` : "transparent",
  };
}


export function accentButtonStyle(
  accentColor: string,
  opts?: {
    textColor?: string;
    borderColor?: string;
    padding?: string;
    fontSize?: string;
    borderRadius?: number | string;
  }
): React.CSSProperties {
  return {
    background: `${accentColor}22`,
    border: `1px solid ${opts?.borderColor ?? `${accentColor}55`}`,
    borderRadius: opts?.borderRadius ?? "var(--radius-ctrl)",
    color: opts?.textColor ?? accentColor,
    cursor: "pointer",
    padding: opts?.padding ?? "8px 16px",
    fontSize: opts?.fontSize ?? "var(--fs-subtitle)",
    fontWeight: 700,
  };
}

export function ghostButtonStyle(
  opts?: {
    textColor?: string;
    borderColor?: string;
    padding?: string;
    fontSize?: string;
    borderRadius?: number | string;
    background?: string;
  }
): React.CSSProperties {
  return {
    background: opts?.background ?? "transparent",
    border: `1px solid ${opts?.borderColor ?? PALETTE.panelBorder}`,
    borderRadius: opts?.borderRadius ?? "var(--radius-ctrl)",
    color: opts?.textColor ?? PALETTE.muted,
    cursor: "pointer",
    padding: opts?.padding ?? "8px 16px",
    fontSize: opts?.fontSize ?? "var(--fs-subtitle)",
  };
}
