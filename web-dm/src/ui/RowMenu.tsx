import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import React from "react";
import { createPortal } from "react-dom";
import { theme, withAlpha } from "@/theme/theme";
import { IconButton } from "@/ui/IconButton";

export type RowMenuItem = {
  label: string;
  icon?: React.ReactNode;
  danger?: boolean;
  onClick: () => void;
};

export function RowMenu(props: { items: RowMenuItem[] }) {
  const translateUi = useUiTranslation("dmUi");
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef<HTMLDivElement>(null);

  const menuRef = React.useRef<HTMLDivElement>(null);

  // The campaign panel clips its children. Anchor the portal to the trigger in viewport coordinates.
  React.useLayoutEffect(() => {
    const trigger = ref.current;
    const menu = menuRef.current;
    if (!open || !trigger || !menu) return;
    const position = () => {
      const rect = trigger.getBoundingClientRect();
      const gap = 4;
      const edge = 8;
      const below = window.innerHeight - rect.bottom - gap - edge;
      const above = rect.top - gap - edge;
      const up = menu.scrollHeight + 2 > below && above > below;
      menu.style.maxHeight = `${Math.max(0, up ? above : below)}px`;
      menu.style.top = `${up ? rect.top - gap - menu.offsetHeight : rect.bottom + gap}px`;
      menu.style.left = `${Math.max(edge, Math.min(rect.right, window.innerWidth - edge) - menu.offsetWidth)}px`;
    };
    position();
    menu.querySelector("button")?.focus({ preventScroll: true });
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!trigger.contains(target) && !menu.contains(target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setOpen(false);
      trigger.querySelector("button")?.focus({ preventScroll: true });
    };
    window.addEventListener("scroll", position, true);
    window.addEventListener("resize", position);
    window.addEventListener("pointerdown", outside, true);
    window.addEventListener("keydown", escape, true);
    return () => {
      window.removeEventListener("scroll", position, true);
      window.removeEventListener("resize", position);
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("keydown", escape, true);
    };
  }, [open]);

  return (
    <div ref={ref} style={{ position: "relative" }}>
      <IconButton title={translateUi("More actions")} onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }} variant="ghost">
        <span style={{ fontWeight: 900, letterSpacing: 1, lineHeight: 1 }}>···</span>
      </IconButton>

      {open && createPortal(
        <div
          ref={menuRef}
          style={{
            position: "fixed",
            zIndex: 999999,
            boxSizing: "border-box",
            width: "max-content",
            minWidth: "min(140px, 100vw - 16px)",
            maxWidth: "calc(100vw - 16px)",
            borderRadius: 10,
            border: `1px solid ${theme.colors.panelBorder}`,
            background: theme.colors.modalBg,
            boxShadow: `0 8px 24px ${withAlpha(theme.colors.shadowColor, 0.5)}`,
            overflowY: "auto",
            overflowWrap: "anywhere",
          }}
        >
          {props.items.map((item, i) => (
            <button
              key={i}
              type="button"
              onClick={(e) => { e.stopPropagation(); setOpen(false); item.onClick(); }}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                width: "100%",
                padding: "9px 14px",
                border: "none",
                background: "transparent",
                color: item.danger ? theme.colors.red : theme.colors.text,
                fontSize: "var(--fs-medium)",
                fontWeight: 700,
                cursor: "pointer",
                textAlign: "left",
                borderTop: i > 0 ? `1px solid ${theme.colors.panelBorder}` : "none",
              }}
              onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.background = withAlpha(theme.colors.panelBorder, 0.3); }}
              onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.background = "transparent"; }}
            >
              {item.icon ? <span style={{ opacity: 0.8 }}>{item.icon}</span> : null}
              {item.label}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}
