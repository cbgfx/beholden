import React from "react";
import { PALETTE } from "./colors";
import { SectionTitle } from "./SectionTitle";

export function Panel(props: {
  title?: React.ReactNode;
  actions?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
  actionsClassName?: string;
  summary?: React.ReactNode;
  wrapHeader?: boolean;
  style?: React.CSSProperties;
  bodyStyle?: React.CSSProperties;
  storageKey?: string;
  defaultOpen?: boolean;
  titleColor?: string;
  borderColor?: string;
  background?: string;
  radius?: React.CSSProperties["borderRadius"];
  padding?: string | number;
}) {
  const {
    title,
    actions,
    children,
    className,
    actionsClassName,
    summary,
    wrapHeader,
    style,
    bodyStyle,
    storageKey,
    defaultOpen = true,
    titleColor = PALETTE.text,
    // Panels are told apart by their background, not by an outline.
    borderColor = "transparent",
    background = PALETTE.panelBg,
    radius = "var(--radius-panel)",
    padding = "9px 12px",
  } = props;

  const [open, setOpen] = React.useState(() => {
    if (!storageKey) return defaultOpen;
    try {
      const v = localStorage.getItem(`panel:${storageKey}`);
      if (v !== null) return v !== "0";
    } catch {}
    return defaultOpen;
  });

  const isCollapsible = Boolean(storageKey);
  const hasHeader = Boolean(title) || Boolean(actions) || isCollapsible;

  const toggle = React.useCallback(() => {
    if (!isCollapsible || !storageKey) return;
    setOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(`panel:${storageKey}`, next ? "1" : "0");
      } catch {}
      return next;
    });
  }, [isCollapsible, storageKey]);

  return (
    <div
      className={className}
      style={{
        border: `1px solid ${borderColor}`,
        borderRadius: radius,
        padding,
        background,
        ...style,
      }}
    >
      {hasHeader && (
        <SectionTitle
          color={titleColor}
          actions={actions}
          actionsClassName={actionsClassName}
          collapsed={isCollapsible ? !open : undefined}
          onToggle={isCollapsible ? toggle : undefined}
          summary={!open ? summary : undefined}
          wrap={wrapHeader}
          marginBottom={0}
        >
          {title}
        </SectionTitle>
      )}
      {open && children != null ? <div style={{ marginTop: hasHeader ? 8 : 0, ...bodyStyle }}>{children}</div> : null}
    </div>
  );
}
