import React from "react";

export function HealthBar(props: {
  current: number;
  max: number;
  temp?: number;
  trackColor: string;
  fillColor: string;
  tempColor?: string;
  ariaLabel?: string;
  style?: React.CSSProperties;
  transition?: string;
}) {
  const {
    current,
    max,
    temp = 0,
    trackColor,
    fillColor,
    tempColor,
    ariaLabel,
    style,
    transition = "width 150ms ease",
  } = props;

  const safeMax = Math.max(1, Number(max) || 1);
  const safeCurrent = Math.max(0, Number(current) || 0);
  const safeTemp = Math.max(0, Number(temp) || 0);
  const pct = Math.max(0, Math.min(1, safeCurrent / safeMax));
  const tempPct = Math.max(0, Math.min(1 - pct, safeTemp / safeMax));

  return (
    <div
      role={ariaLabel ? "meter" : undefined}
      aria-label={ariaLabel}
      aria-valuemin={ariaLabel ? 0 : undefined}
      aria-valuemax={ariaLabel ? safeMax : undefined}
      aria-valuenow={ariaLabel ? Math.min(safeCurrent, safeMax) : undefined}
      style={{
        position: "relative",
        height: 4,
        background: trackColor,
        overflow: "hidden",
        ...style,
      }}
    >
      <div
        style={{
          position: "absolute",
          inset: 0,
          width: `${pct * 100}%`,
          background: fillColor,
          transition,
        }}
      />
      {safeTemp > 0 && tempColor ? (
        <div
          style={{
            position: "absolute",
            top: 0,
            bottom: 0,
            left: `${pct * 100}%`,
            width: `${tempPct * 100}%`,
            background: tempColor,
            opacity: 0.8,
          }}
        />
      ) : null}
    </div>
  );
}
