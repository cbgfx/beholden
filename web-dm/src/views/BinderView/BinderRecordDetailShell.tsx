import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
// web-dm/src/views/BinderView/BinderRecordDetailShell.tsx
// Shared detail-view scaffold for a single Binder record: back link, accent-striped article,
// header row (leading portrait/icon, name, visibility/edit/delete actions), and a body slot for
// whatever fields the record type needs. Used by ReferenceWorkspace and MortalWorkspace, which
// differ in real ways (Reference supports inline name editing, Mortal doesn't; action-button size
// and body spacing differ) — those differences are exposed as props rather than papered over.
import type { ReactNode } from "react";
import { IconPencil, IconTrash } from "@/icons";
import { Input } from "@/ui/Input";
import { Button } from "@/ui/Button";
import { theme, withAlpha } from "@/theme/theme";
import { VisibilityIcon } from "./VisibilityIcon";

type DetailName =
  | { editable: false; value: string }
  | {
      editable: true;
      value: string;
      ariaLabel: string;
      disabled?: boolean;
      onChange: (value: string) => void;
      onCommit: () => void;
      onCancel: () => void;
    };

export function BinderRecordDetailShell(props: {
  onBack: () => void;
  backLabel: string;
  accent: string;
  leading?: ReactNode;
  leadingAlign?: "start" | "center";
  name: DetailName;
  canEdit: boolean;
  recordLabel: string;
  visibilityPublic?: boolean;
  /** Left out for records without a visibility of their own (races, positions, domains). */
  onVisibilityChange?: () => void;
  visibilityBusy?: boolean;
  onEdit?: () => void;
  onDelete: () => void;
  actionButtonSize?: { width: number; height: number };
  bodyPadding?: number;
  bodyGap?: number;
  bodyMaxWidth?: number;
  children: ReactNode;
}) {
  const translateUi = useUiTranslation("dmUi");
  const name = props.name;
  const size = props.actionButtonSize ?? { width: 38, height: 36 };
  const actionButtonStyle = {
    width: size.width,
    height: size.height,
    padding: 0,
    borderRadius: theme.radius.control,
    display: "grid",
    placeItems: "center",
    cursor: "pointer",
  } as const;

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <button
        type="button"
        onClick={props.onBack}
        style={{ width: "fit-content", border: 0, background: "transparent", color: theme.colors.muted, cursor: "pointer", padding: 0, fontSize: "var(--fs-medium)" }}
      >
        {translateUi("← All")} {props.backLabel}
      </button>
      <article className="dm-binder-record" style={{ "--binder-record-accent": props.accent } as React.CSSProperties}>
        <div className="dm-binder-record-body" style={{ padding: props.bodyPadding, gap: props.bodyGap ?? 16, maxWidth: props.bodyMaxWidth }}>
          {/* Wraps so on a phone the action buttons drop below the portrait and name instead of squeezing them. */}
          <div style={{ display: "flex", justifyContent: "space-between", gap: 16, alignItems: "start", flexWrap: "wrap" }}>
            <div style={{ display: "flex", gap: 16, alignItems: props.leadingAlign ?? "start", flex: "1 1 auto", minWidth: 0 }}>
              {props.leading}
              {name.editable ? (
                <Input
                  aria-label={name.ariaLabel}
                  value={name.value}
                  disabled={name.disabled}
                  onChange={(event) => name.onChange(event.target.value)}
                  onBlur={() => name.onCommit()}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.currentTarget.blur();
                    if (event.key === "Escape") {
                      name.onCancel();
                      event.currentTarget.blur();
                    }
                  }}
                  style={{ width: "min(720px, 100%)", padding: "3px 7px", borderColor: "transparent", background: "transparent", fontSize: "var(--fs-title)", fontWeight: 850 }}
                />
              ) : (
                <h2 style={{ margin: 0, fontSize: "var(--fs-title)" }}>{name.value}</h2>
              )}
            </div>
            {props.canEdit ? (
              <div style={{ display: "flex", gap: 8 }}>
                {props.onVisibilityChange ? <Button
                  type="button"
                  variant="ghost"
                  aria-label={props.visibilityPublic ? translateUi("Make {{value1}} private", { value1: props.recordLabel }) : translateUi("Make {{value1}} public", { value1: props.recordLabel })}
                  title={props.visibilityPublic ? translateUi("Public — click to make private") : translateUi("Private — click to make public")}
                  disabled={props.visibilityBusy}
                  onClick={props.onVisibilityChange}
                  style={{ ...actionButtonStyle, border: `1px solid ${props.visibilityPublic ? withAlpha(props.accent, 0.65) : theme.colors.panelBorder}`, background: props.visibilityPublic ? withAlpha(props.accent, 0.16) : "transparent", color: props.visibilityPublic ? props.accent : theme.colors.muted, cursor: props.visibilityBusy ? "default" : "pointer" }}
                >
                  <VisibilityIcon visible={Boolean(props.visibilityPublic)} size={19} />
                </Button> : null}
                {props.onEdit ? <Button type="button" variant="ghost" aria-label={translateUi("Edit {{value1}}", { value1: props.recordLabel })} title={translateUi("Edit")} onClick={props.onEdit} style={{ ...actionButtonStyle, color: theme.colors.text }}>
                  <IconPencil size={17} />
                </Button> : null}
                <Button type="button" variant="danger" aria-label={translateUi("Delete {{value1}}", { value1: props.recordLabel })} title={translateUi("Delete")} onClick={props.onDelete} style={actionButtonStyle}>
                  <IconTrash size={17} />
                </Button>
              </div>
            ) : null}
          </div>
          {props.children}
        </div>
      </article>
    </div>
  );
}
