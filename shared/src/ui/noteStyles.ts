import type React from "react";

/** Shared visual treatment for expandable note-like rows in both applications. */
export function noteSurfaceStyle(expanded: boolean, accentColor: string): React.CSSProperties {
  return {
    padding: expanded ? "7px 8px 9px" : "3px 6px",
    borderRadius: 6,
    background: expanded
      ? `color-mix(in srgb, ${accentColor} 6%, transparent)`
      : "transparent",
    border: `1px solid ${expanded ? `color-mix(in srgb, ${accentColor} 30%, transparent)` : "transparent"}`,
    boxShadow: "none",
  };
}

export function noteBodyStyle(textColor: string, mutedColor: string): React.CSSProperties {
  return {
    marginTop: 8,
    color: `color-mix(in srgb, ${textColor} 78%, ${mutedColor})`,
    fontSize: "var(--fs-small)",
    lineHeight: 1.62,
    maxWidth: "76ch",
  };
}
