import type React from "react";
import { C, withAlpha } from "@/lib/theme";

/** One step of a guided flow (character creator, level up). `done` marks a step with nothing left to choose. */
export function StepTab({ active, done = false, style, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { active: boolean; done?: boolean }) {
  return (
    <button
      type="button"
      aria-current={active ? "step" : undefined}
      {...rest}
      style={{
        padding: "6px 10px",
        border: 0,
        borderRadius: "var(--radius-ctrl)",
        background: active ? withAlpha(C.accentHl, 0.18) : "transparent",
        color: active ? C.text : done ? C.accentHl : C.muted,
        font: "inherit",
        fontSize: "var(--fs-subtitle)",
        fontWeight: 650,
        cursor: active ? "default" : "pointer",
        ...style,
      }}
    />
  );
}
