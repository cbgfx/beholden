import React from "react";
import { useTranslation } from "../i18n/react";

export type ChecklistRow = { line: number; checked: boolean; text: string; content: React.ReactNode };

const ACCENT = "var(--campaign-accent, var(--accent))";

/** The round mark for "done", the same one a prepared spell has on the character sheet: an outline
 * while open, filled once done. Without `onToggle`, a click is left for whatever contains it. */
export function DoneCircle(props: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onToggle?: (checked: boolean) => void;
}) {
  const { checked, onToggle } = props;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={props.label}
      disabled={props.disabled}
      onClick={onToggle ? (event) => {
        event.stopPropagation();
        onToggle(!checked);
      } : undefined}
      style={{
        flexShrink: 0,
        width: 20,
        height: 20,
        padding: 0,
        borderRadius: "50%",
        border: `2px solid ${checked ? ACCENT : "rgba(255,255,255,0.25)"}`,
        background: checked ? ACCENT : "transparent",
        cursor: props.disabled ? "inherit" : "pointer",
      }}
    />
  );
}

/** One item, marked with a DoneCircle. Clicking anywhere on the row changes it, except on a link. */
export function ChecklistToggle(props: {
  label: string;
  checked: boolean;
  /** Leave out to show the item without letting it be changed. */
  onToggle?: (checked: boolean) => void;
  children: React.ReactNode;
}) {
  const { checked, onToggle } = props;
  return (
    <div
      onClick={onToggle ? (event) => {
        if (!(event.target as Element).closest("a")) onToggle(!checked);
      } : undefined}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        flex: 1,
        minWidth: 0,
        padding: "2px 0",
        cursor: onToggle ? "pointer" : "default",
      }}
    >
      {/* The circle is the real control, for keyboards and screen readers. Its click reaches the row. */}
      <DoneCircle label={props.label} checked={checked} disabled={!onToggle} />
      <span style={{ minWidth: 0, overflowWrap: "anywhere", ...(checked ? { textDecoration: "line-through", opacity: 0.6 } : {}) }}>
        {props.children}
      </span>
    </div>
  );
}

/** The count, progress bar and "hide checked" switch above a checklist, in notes and in the editor. */
export function ChecklistProgress(props: {
  items: Array<{ checked: boolean }>;
  hideChecked: boolean;
  onHideCheckedChange: (hide: boolean) => void;
}) {
  const { t } = useTranslation("shared");
  const total = props.items.length;
  const done = props.items.filter((item) => item.checked).length;
  const percent = total ? Math.round((done / total) * 100) : 0;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
      <span style={{ fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{done}/{total}</span>
      <div
        role="progressbar"
        aria-label={t("checklist.progress")}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        style={{ flex: 1, height: 6, borderRadius: 3, overflow: "hidden", background: "rgba(255,255,255,0.12)" }}
      >
        <div style={{ width: `${percent}%`, height: "100%", background: ACCENT }} />
      </div>
      {done > 0 ? (
        <button
          type="button"
          onClick={() => props.onHideCheckedChange(!props.hideChecked)}
          style={{ border: 0, padding: "2px 4px", background: "transparent", color: "inherit", cursor: "pointer", font: "inherit", textDecoration: "underline" }}
        >
          {props.hideChecked ? t("checklist.showChecked") : t("checklist.hideChecked")}
        </button>
      ) : null}
    </div>
  );
}

/** The checklist under a displayed note. Without `onToggle` the boxes are shown but cannot be changed. */
export function Checklist(props: {
  items: ChecklistRow[];
  onToggle?: (line: number, checked: boolean) => void;
}) {
  const [hideChecked, setHideChecked] = React.useState(false);
  const { onToggle } = props;
  const visible = hideChecked ? props.items.filter((item) => !item.checked) : props.items;

  return (
    <div style={{ margin: "10px 0 4px" }}>
      <ChecklistProgress items={props.items} hideChecked={hideChecked} onHideCheckedChange={setHideChecked} />
      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 4 }}>
        {visible.map((item) => (
          <li key={item.line}>
            <ChecklistToggle
              label={item.text}
              checked={item.checked}
              onToggle={onToggle ? (checked) => onToggle(item.line, checked) : undefined}
            >
              {item.content}
            </ChecklistToggle>
          </li>
        ))}
      </ul>
    </div>
  );
}
