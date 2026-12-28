import { describe, expect, it } from "vitest";
import { PALETTE } from "@beholden/shared/ui/colors";
import { appearanceCssVariables, backgroundPatternImage, normalizeAppearance } from "./characterAppearance";

describe("character appearance", () => {
  it("normalizes missing and out-of-range stored values", () => {
    expect(normalizeAppearance(undefined)).toMatchObject({
      backgroundColor: PALETTE.bg,
      panelBackgroundColor: PALETTE.panelBg,
      textColor: PALETTE.text,
      backgroundPattern: "none",
      backgroundIntensity: 0,
    });
    expect(normalizeAppearance({ backgroundColor: "#112233", backgroundPattern: "stars", backgroundIntensity: 140 })).toMatchObject({
      backgroundColor: "#112233",
      backgroundPattern: "stars",
      backgroundIntensity: 100,
    });
  });

  it("falls back on malformed color values instead of storing invalid CSS", () => {
    expect(normalizeAppearance({ backgroundColor: "not-a-color", textColor: "red" })).toMatchObject({
      backgroundColor: PALETTE.bg,
      textColor: PALETTE.text,
    });
  });

  it("reads the defaults of the former palette as not chosen, and keeps chosen colours", () => {
    expect(normalizeAppearance({ backgroundColor: "#0D1525", panelBackgroundColor: "#1a2231", textColor: "#ffeeaa" })).toMatchObject({
      backgroundColor: PALETTE.bg,
      panelBackgroundColor: PALETTE.panelBg,
      textColor: "#ffeeaa",
    });
  });

  it("builds panel variables and only renders visible patterns", () => {
    expect((appearanceCssVariables({ panelBackgroundColor: "#223344" }) as Record<string, unknown>)["--character-panel-bg"]).toBe("#223344");
    expect(backgroundPatternImage("none", "#fff", 100)).toBeUndefined();
    expect(backgroundPatternImage("grid", "#abcdef", 50)).toContain("linear-gradient");
  });
});
