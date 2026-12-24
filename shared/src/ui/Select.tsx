import React from "react";
import ReactDOM from "react-dom";
import { useTranslation } from "../i18n/react";

type OptionLike = { value: string; label: React.ReactNode; disabled?: boolean };

type SharedSelectTheme = {
  radius: string | number;
  panelBorder: string;
  inputBg: string;
  bg: string;
  text: string;
  textDark: string;
  accentHighlight: string;
  withAlpha: (color: string, alpha: number) => string;
};

const MENU_MAX_HEIGHT = 280;
const MENU_GAP = 6;

function toOptionList(children: React.ReactNode): OptionLike[] {
  const out: OptionLike[] = [];
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return;
    if (child.type === "option") {
      const optionProps = child.props as { value?: unknown; children?: React.ReactNode; disabled?: unknown };
      const value = String(optionProps.value ?? "");
      const label = optionProps.children;
      const disabled = Boolean(optionProps.disabled ?? false);
      out.push({ value, label, disabled });
    }
  });
  return out;
}

export function Select(
  props: React.SelectHTMLAttributes<HTMLSelectElement> & {
    theme: SharedSelectTheme;
    /** Extra styling for the visible control, e.g. a role or rank colour. `style` only sizes it. */
    triggerStyle?: React.CSSProperties;
  },
) {
  const { t } = useTranslation("shared");
  const { children, value, defaultValue, onChange, disabled, style, triggerStyle, theme, autoFocus, onBlur, onFocus, onMouseDown, ...rest } = props;

  const options = React.useMemo(() => toOptionList(children), [children]);

  const isControlled = value != null;
  const [internalValue, setInternalValue] = React.useState<string>(() => {
    if (isControlled) return String(value);
    if (defaultValue != null) return String(defaultValue);
    return options[0]?.value ?? "";
  });

  React.useEffect(() => {
    if (isControlled) setInternalValue(String(value));
  }, [isControlled, value]);

  const currentValue = isControlled ? String(value) : internalValue;
  const selected = options.find((o) => o.value === currentValue) ?? null;

  const [open, setOpen] = React.useState(false);
  // The option highlighted by the mouse or the arrow keys.
  const [activeValue, setActiveValue] = React.useState<string | null>(null);
  const menuId = React.useId();
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const menuRef = React.useRef<HTMLDivElement | null>(null);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const [menuPos, setMenuPos] = React.useState({ top: 0, left: 0, width: 0, maxHeight: MENU_MAX_HEIGHT });

  const computeMenuPos = React.useCallback(() => {
    const el = rootRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    // Like a native dropdown, open upward when the list doesn't fit below and there's more room above.
    const contentHeight = (menuRef.current?.firstElementChild?.scrollHeight ?? 0) + 2;
    const wanted = Math.min(contentHeight, MENU_MAX_HEIGHT);
    const below = window.innerHeight - rect.bottom - MENU_GAP * 2;
    const above = rect.top - MENU_GAP * 2;
    const openUp = wanted > below && above > below;
    const maxHeight = Math.max(80, Math.min(MENU_MAX_HEIGHT, openUp ? above : below));
    const top = openUp ? rect.top - MENU_GAP - Math.min(contentHeight, maxHeight) : rect.bottom + MENU_GAP;
    setMenuPos({ top, left: rect.left, width: rect.width, maxHeight });
  }, []);

  // Before paint, so the menu never flashes in the wrong place.
  React.useLayoutEffect(() => {
    if (!open) return;
    computeMenuPos();
    window.addEventListener("scroll", computeMenuPos, true);
    window.addEventListener("resize", computeMenuPos);
    return () => {
      window.removeEventListener("scroll", computeMenuPos, true);
      window.removeEventListener("resize", computeMenuPos);
    };
  }, [open, computeMenuPos]);

  React.useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node | null;
      if (!t) return;
      if (rootRef.current?.contains(t)) return;
      if (menuRef.current?.contains(t)) return;
      setOpen(false);
    };
    window.addEventListener("mousedown", onDown, true);
    return () => window.removeEventListener("mousedown", onDown, true);
  }, [open]);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Close only the menu. Caught first (capture), or the drawer or modal around it would close too
      // and lose whatever was typed in it.
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);

  // Keep the highlighted option visible while moving through a long list.
  React.useEffect(() => {
    if (!open || activeValue == null) return;
    menuRef.current?.querySelector('[data-active="true"]')?.scrollIntoView?.({ block: "nearest" });
  }, [open, activeValue]);

  const commitValue = React.useCallback((next: string) => {
    if (!isControlled) setInternalValue(next);
    if (onChange) {
      const evt = { target: { value: next } } as unknown as React.ChangeEvent<HTMLSelectElement>;
      onChange(evt);
    }
  }, [isControlled, onChange]);

  const openMenu = () => {
    setActiveValue(currentValue);
    setOpen(true);
  };

  const choose = (next: string) => {
    setOpen(false);
    // Like a native dropdown, picking the current option again is not a change.
    if (next !== currentValue) commitValue(next);
  };

  const onTriggerKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (e.key === "Tab") {
      setOpen(false);
      return;
    }
    if (!["Enter", " ", "ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    // Handled here: don't scroll the page or set off the screen's own shortcuts.
    e.preventDefault();
    e.stopPropagation();
    if (!open) {
      openMenu();
      return;
    }
    const enabled = options.filter((o) => !o.disabled);
    const index = enabled.findIndex((o) => o.value === (activeValue ?? currentValue));
    if (e.key === "Enter" || e.key === " ") {
      if (activeValue != null && index >= 0) choose(activeValue);
      else setOpen(false);
      return;
    }
    const target = e.key === "Home" ? 0
      : e.key === "End" ? enabled.length - 1
        : Math.max(0, Math.min(enabled.length - 1, index + (e.key === "ArrowDown" ? 1 : -1)));
    setActiveValue(enabled[target]?.value ?? null);
  };

  const width = style?.width;
  const minWidth = style?.minWidth;
  const maxWidth = style?.maxWidth;

  const visibleStyle: React.CSSProperties = {
    width,
    minWidth,
    maxWidth,
    // Lets a caller keep a touch-sized target, or match a neighbouring button's height.
    minHeight: style?.minHeight,
    padding: "6px 10px",
    borderRadius: theme.radius,
    border: `1px solid ${theme.panelBorder}`,
    background: theme.inputBg,
    color: theme.text,
    fontWeight: 600,
    cursor: disabled ? "not-allowed" : "pointer",
    opacity: disabled ? 0.55 : 1,
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    userSelect: "none",
    // No inline box-shadow: the keyboard focus ring in base.css uses it.
    outline: "none",
    ...triggerStyle,
  };

  const menuStyle: React.CSSProperties = {
    position: "fixed",
    top: menuPos.top,
    left: menuPos.left,
    width: menuPos.width,
    background: theme.bg,
    border: `1px solid ${theme.panelBorder}`,
    borderRadius: theme.radius,
    overflow: "hidden",
    boxShadow: "0 10px 30px rgba(0,0,0,0.6)",
    zIndex: 999999,
    maxHeight: menuPos.maxHeight,
  };

  const activeIndex = options.findIndex((o) => o.value === activeValue);
  const menu = open ? (
    <div
      ref={menuRef}
      id={menuId}
      role="listbox"
      style={menuStyle}
      // Using the menu (its scrollbar included) must not take focus from the control: some pickers
      // close themselves on blur.
      onMouseDown={(e) => e.preventDefault()}
    >
      <div style={{ maxHeight: menuPos.maxHeight - 2, overflowY: "auto" }}>
        {options.map((o, index) => {
          const isSel = o.value === currentValue;
          const isDis = Boolean(o.disabled);
          const isActive = activeValue === o.value;
          return (
            <button
              key={o.value}
              id={`${menuId}-${index}`}
              type="button"
              role="option"
              // Focus stays on the control; the arrow keys move the highlight instead.
              tabIndex={-1}
              data-active={isActive}
              aria-selected={isSel}
              disabled={isDis}
              onMouseEnter={() => setActiveValue(o.value)}
              onClick={() => {
                if (!isDis) choose(o.value);
              }}
              style={{
                width: "100%",
                textAlign: "left",
                padding: "10px 12px",
                border: "none",
                background: isSel
                  ? theme.accentHighlight
                  : isActive
                    ? theme.withAlpha(theme.accentHighlight, 0.12)
                    : theme.bg,
                color: isSel ? theme.textDark : theme.text,
                fontWeight: isSel ? 900 : 700,
                cursor: isDis ? "not-allowed" : "pointer",
                opacity: isDis ? 0.45 : 1,
              }}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  ) : null;

  return (
    <div ref={rootRef} style={{ position: "relative", display: "inline-block", flex: style?.flex, width, minWidth, maxWidth }}>
      <select
        {...rest}
        // Holds the form value and id. A <label> still focuses it, so pass that on to the visible control.
        aria-hidden
        tabIndex={-1}
        onFocus={() => triggerRef.current?.focus()}
        value={currentValue}
        disabled={disabled}
        onChange={(e) => commitValue(e.target.value)}
        style={{ position: "absolute", opacity: 0, pointerEvents: "none", height: 0, width: 0 }}
      >
        {children}
      </select>
      <button
        ref={triggerRef}
        className="bh-select-trigger"
        type="button"
        role="combobox"
        aria-label={rest["aria-label"]}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-activedescendant={open && activeIndex >= 0 ? `${menuId}-${activeIndex}` : undefined}
        disabled={disabled}
        // Focus belongs to the visible control, so these go here and not on the hidden select.
        autoFocus={autoFocus}
        onFocus={(e) => onFocus?.(e as unknown as React.FocusEvent<HTMLSelectElement>)}
        onBlur={(e) => onBlur?.(e as unknown as React.FocusEvent<HTMLSelectElement>)}
        // Safari doesn't focus a clicked button; without this the click would blur it instead.
        onMouseDown={(e) => {
          onMouseDown?.(e as unknown as React.MouseEvent<HTMLSelectElement>);
          e.preventDefault();
          e.currentTarget.focus();
        }}
        onClick={() => {
          if (disabled) return;
          if (open) setOpen(false);
          else openMenu();
        }}
        onKeyDown={onTriggerKeyDown}
        style={visibleStyle}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {selected?.label ?? t("select.placeholder")}
        </span>
        <span style={{ opacity: 0.75, fontWeight: 900 }}>▾</span>
      </button>

      {open ? ReactDOM.createPortal(menu, document.body) : null}
    </div>
  );
}
