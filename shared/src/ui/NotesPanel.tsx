import React from "react";
import { SectionTitle } from "./SectionTitle";
import { Panel } from "./Panel";

export function NotesPanel(props: {
  title: React.ReactNode;
  color: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  storageKey: string;
  defaultOpen?: boolean;
  style?: React.CSSProperties;
  bodyStyle?: React.CSSProperties;
  borderColor?: string;
}) {
  return (
    <Panel
      storageKey={props.storageKey}
      defaultOpen={props.defaultOpen ?? true}
      borderColor={props.borderColor}
      background="var(--dm-panel-background, var(--panel-bg))"
      padding="14px 16px"
      style={props.style}
      bodyStyle={props.bodyStyle}
      title={
        <SectionTitle color={props.color} actions={props.actions} style={{ flex: 1, minWidth: 0, marginBottom: 0 }}>
          {props.title}
        </SectionTitle>
      }
      titleColor={props.color}
    >
      {props.children}
    </Panel>
  );
}
