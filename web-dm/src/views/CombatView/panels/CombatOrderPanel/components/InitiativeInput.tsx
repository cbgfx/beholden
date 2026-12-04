import React from "react";
import { theme } from "@/theme/theme";

export function InitiativeInput(props: { value: number | null | undefined; onCommit: (n: number) => void }) {
  const { value, onCommit } = props;
  const [v, setV] = React.useState(() => (value == null ? "" : String(value)));

  React.useEffect(() => {
    setV(value == null ? "" : String(value));
  }, [value]);

  const commit = React.useCallback(() => {
    const trimmed = v.trim();
    if (!trimmed) return;
    const n = Number(trimmed);
    if (!Number.isFinite(n) || Math.trunc(n) === value) return;
    onCommit(Math.trunc(n));
  }, [onCommit, v, value]);

  return (
    <input
      aria-label="Initiative"
      inputMode="numeric"
      data-initiative-input
      value={v}
      onChange={(e) => setV(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        const k = String(e.key || "").toLowerCase();
        const allowHotkey = !e.altKey && !e.ctrlKey && !e.metaKey && (k === "n" || k === "p");
        if (!allowHotkey) e.stopPropagation();
        if (e.key === "Enter" || e.key === "Tab") {
          const current = e.currentTarget;
          const all = Array.from(current.closest("[data-initiative-list]")?.querySelectorAll<HTMLInputElement>("[data-initiative-input]") ?? []);
          const idx = all.indexOf(current);
          const next = e.key === "Enter"
            ? all.slice(idx + 1).find((el) => el.value.trim() === "")
            : all[idx + (e.shiftKey ? -1 : 1)];
          if (next) {
            e.preventDefault();
            next.focus();
            next.select();
          } else if (e.key === "Enter") {
            e.preventDefault();
            current.blur();
          }
        }
      }}
      onBlur={commit}
      placeholder="-"
      style={{
        width: 48,
        padding: "4px 6px",
        borderRadius: 6,
        border: `1px solid ${theme.colors.panelBg}`,
        background: theme.colors.panelBg,
        color: theme.colors.text,
        textAlign: "center",
        fontSize: "var(--fs-pill)",
      }}
    />
  );
}
