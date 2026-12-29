import React from "react";
import { Panel as SharedPanel } from "@beholden/shared/ui/Panel";
import { dmSharedPanelTheme } from "@/ui/sharedUiTheme";

export function Panel(props: {
  title: React.ReactNode;
  titleColor?: string;
  actions?: React.ReactNode;
  children?: React.ReactNode;
  style?: React.CSSProperties;
  bodyStyle?: React.CSSProperties;
  storageKey?: string;
}) {
  const titleColor = `var(--dm-panel-accent, ${props.titleColor ?? "var(--campaign-accent, #a78bfa)"})`;
  return (
    <SharedPanel
      title={props.title}
      actions={props.actions}
      actionsClassName="dm-panel-actions"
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
