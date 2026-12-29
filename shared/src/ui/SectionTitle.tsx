import React from "react";

export function SectionTitle({
  children,
  color,
  actions,
  actionsClassName,
  summary,
  wrap = false,
  collapsed,
  onToggle,
  marginBottom,
  fontSize = "var(--fs-tiny)",
  fontWeight = 700,
  style,
}: {
  children: React.ReactNode;
  color: string;
  actions?: React.ReactNode;
  actionsClassName?: string;
  summary?: React.ReactNode;
  wrap?: boolean;
  collapsed?: boolean;
  onToggle?: () => void;
  marginBottom?: number;
  fontSize?: string | number;
  fontWeight?: number;
  style?: React.CSSProperties;
}) {
  const lineColor = `color-mix(in srgb, ${color} 30%, transparent)`;

  return (
    <div
      onClick={onToggle}
      style={{
        display: "flex",
        alignItems: "center",
        flexWrap: wrap ? "wrap" : "nowrap",
        minHeight: wrap ? 44 : undefined,
        minWidth: 0,
        gap: 8,
        fontSize,
        fontWeight,
        letterSpacing: "0.1em",
        textTransform: "uppercase",
        color,
        marginBottom: marginBottom ?? (collapsed ? 0 : 10),
        cursor: onToggle ? "pointer" : undefined,
        userSelect: onToggle ? "none" : undefined,
        ...style,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 6, whiteSpace: wrap ? "normal" : "nowrap", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", flexShrink: 1 }}>
        {children}
      </div>
      {summary && (
        <span style={{
          minWidth: 0, maxWidth: "58%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
          color: "var(--muted)", fontSize: "var(--fs-small)", fontWeight: 600, letterSpacing: "normal", textTransform: "none",
        }}>
          {summary}
        </span>
      )}
      <div aria-hidden style={{ flex: "1 1 12px", minWidth: 0, height: 1, background: lineColor }} />
      {actions ? (
        <div
          className={actionsClassName}
          style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 5, flex: "0 0 auto", minWidth: 0, maxWidth: wrap ? "100%" : undefined, flexWrap: "wrap" }}
          onClick={(e) => e.stopPropagation()}
        >
          {actions}
        </div>
      ) : null}
      {collapsed !== undefined ? (
        <span
          style={{
            color,
            fontSize: "var(--fs-tiny)",
            lineHeight: 1,
            transform: collapsed ? "rotate(-90deg)" : "rotate(0deg)",
            transition: "transform 120ms ease",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            width: 10,
            flexShrink: 0,
          }}
        >
          ▼
        </span>
      ) : null}
    </div>
  );
}
