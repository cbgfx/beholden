import React from "react";
import { Panel as SharedPanel } from "@beholden/shared/ui/Panel";
import { dmSharedPanelTheme } from "@/ui/sharedUiTheme";
import { SectionTitle } from "@/ui/SectionTitle";

export function Panel(props: {
  title: React.ReactNode;
  titleColor?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  style?: React.CSSProperties;
  bodyStyle?: React.CSSProperties;
  storageKey?: string;
}) {
  const titleColor = `var(--dm-panel-accent, ${props.titleColor ?? "var(--campaign-accent, #a78bfa)"})`;
  return (
    <SharedPanel
      title={
        <SectionTitle
          color={titleColor}
          actions={props.actions && <div className="dm-panel-actions">{props.actions}</div>}
          style={{ flex: 1, minWidth: 0, marginBottom: 0 }}
        >
          {props.title}
        </SectionTitle>
      }
      style={props.style}
      bodyStyle={props.bodyStyle}
      storageKey={props.storageKey}
      titleColor={titleColor}
      {...dmSharedPanelTheme}
      padding={`var(--workspace-panel-padding, ${dmSharedPanelTheme.padding})`}
      borderColor={`var(--workspace-panel-border, ${dmSharedPanelTheme.borderColor})`}
    >
      {props.children}
    </SharedPanel>
  );
}
