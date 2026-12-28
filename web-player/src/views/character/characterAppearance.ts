import type { CSSProperties } from "react";
import { PALETTE } from "@beholden/shared/ui/colors";
import type { CharacterAppearance, CharacterBackgroundPattern } from "./CharacterSheetTypes";

const DEFAULT_BACKGROUND_COLOR = PALETTE.bg;
export const DEFAULT_PANEL_BACKGROUND_COLOR = PALETTE.panelBg;
export const DEFAULT_TEXT_COLOR = PALETTE.text;

// Saving any part of a sheet's theme stores all of it, so sheets saved before the palette changed
// carry these old defaults. Nobody picked them: they are read as "not chosen" and follow the palette.
const FORMER_DEFAULTS = { backgroundColor: "#0d1525", panelBackgroundColor: "#1a2231", textColor: "#e8edf5" };

const BACKGROUND_PATTERN_OPTIONS: Array<{ id: CharacterBackgroundPattern; label: string }> = [
  { id: "none", label: "None" }, { id: "runes", label: "Runes" },
  { id: "grid", label: "Grid" }, { id: "stars", label: "Stars" }, { id: "grain", label: "Grain" },
];

function isHexColor(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
}

function chosenColor(value: CharacterAppearance | null | undefined, key: keyof typeof FORMER_DEFAULTS, fallback: string): string {
  const color = value?.[key];
  return isHexColor(color) && color.toLowerCase() !== FORMER_DEFAULTS[key] ? color : fallback;
}

export function normalizeAppearance(value: CharacterAppearance | null | undefined): Required<CharacterAppearance> {
  return {
    backgroundColor: chosenColor(value, "backgroundColor", DEFAULT_BACKGROUND_COLOR),
    panelBackgroundColor: chosenColor(value, "panelBackgroundColor", DEFAULT_PANEL_BACKGROUND_COLOR),
    textColor: chosenColor(value, "textColor", DEFAULT_TEXT_COLOR),
    backgroundPattern: BACKGROUND_PATTERN_OPTIONS.some((option) => option.id === value?.backgroundPattern) ? value!.backgroundPattern! : "none",
    backgroundIntensity: Math.max(0, Math.min(100, Math.round(Number(value?.backgroundIntensity) || 0))),
  };
}

export function appearanceCssVariables(appearance: CharacterAppearance | null | undefined): CSSProperties {
  const normalized = normalizeAppearance(appearance);
  return {
    "--character-panel-bg": normalized.panelBackgroundColor,
    "--character-panel-border": PALETTE.panelBorder,
    "--character-panel-radius": "var(--radius-panel)",
    "--character-panel-shadow": "none",
    "--character-text-color": normalized.textColor,
  } as CSSProperties;
}

export function backgroundPatternImage(pattern: CharacterBackgroundPattern, color: string, intensity: number): string | undefined {
  const alpha = Math.max(0, Math.min(0.22, intensity / 455));
  if (!alpha || pattern === "none") return undefined;
  if (pattern === "grid") return `linear-gradient(${color}${Math.round(alpha * 255).toString(16).padStart(2, "0")} 1px, transparent 1px), linear-gradient(90deg, ${color}${Math.round(alpha * 255).toString(16).padStart(2, "0")} 1px, transparent 1px)`;
  if (pattern === "stars") return `radial-gradient(circle at 20% 30%, ${color} 0 1px, transparent 1.5px), radial-gradient(circle at 75% 65%, ${color} 0 1px, transparent 1.5px)`;
  if (pattern === "runes") return `repeating-radial-gradient(circle at 50% 20%, transparent 0 28px, color-mix(in srgb, ${color} ${Math.round(alpha * 100)}%, transparent) 29px 30px, transparent 31px 58px)`;
  return `repeating-linear-gradient(115deg, color-mix(in srgb, ${color} ${Math.round(alpha * 70)}%, transparent) 0 1px, transparent 1px 5px)`;
}
