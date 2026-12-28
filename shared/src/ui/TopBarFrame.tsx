import * as React from "react";
import { PALETTE } from "./colors";

type TopBarFrameProps = {
  children: React.ReactNode;
  height?: number | string;
  padding?: string;
  gap?: number;
  borderColor?: string;
  outerStyle?: React.CSSProperties;
  innerStyle?: React.CSSProperties;
};

export function TopBarFrame({
  children,
  height = 72,
  padding = "0 20px",
  gap = 24,
  borderColor = PALETTE.panelBorder,
  outerStyle,
  innerStyle,
}: TopBarFrameProps) {
  return (
    <header
      style={{
        background: PALETTE.chrome,
        borderBottom: `1px solid ${borderColor}`,
        flexShrink: 0,
        ...outerStyle,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap,
          padding,
          height,
          ...innerStyle,
        }}
      >
        {children}
      </div>
    </header>
  );
}
