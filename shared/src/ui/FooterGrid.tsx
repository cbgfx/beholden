import React from "react";
import { useIsNarrow } from "./useIsNarrow";
import { Link } from "react-router-dom";
import { PALETTE, withAlpha } from "./colors";
import type { useUpdateCheck } from "./useUpdateCheck";
import { useUiTranslation } from "../i18n/useUiTranslation";

/** Shared desktop and mobile footer layout. */
export function FooterGrid(props: {
  left: React.ReactNode;
  centerLeft: React.ReactNode;
  centerRight?: React.ReactNode;
  right?: React.ReactNode;
  borderColor: string;
  background: string;
  color: string;
  mobileSummary?: React.ReactNode;
  mobileVersion?: React.ReactNode;
}) {
  const isNarrow = useIsNarrow("(max-width: 860px)");
  const t = useUiTranslation("sharedUi");
  const [expanded, setExpanded] = React.useState(false);
  const footer = React.useRef<HTMLElement>(null);
  const toggle = React.useRef<HTMLButtonElement>(null);
  const id = React.useId();
  React.useEffect(() => {
    if (!expanded || !isNarrow) return;
    const pointer = (event: PointerEvent) => { if (event.target instanceof Node && !footer.current?.contains(event.target)) setExpanded(false); };
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") { setExpanded(false); toggle.current?.focus(); } };
    document.addEventListener("pointerdown", pointer); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", pointer); document.removeEventListener("keydown", key); };
  }, [expanded, isNarrow]);

  if (isNarrow) return <footer ref={footer} style={{ position: "relative", zIndex: 100, flexShrink: 0, color: props.color, background: props.background, borderTop: `1px solid ${props.borderColor}`, padding: "0 12px env(safe-area-inset-bottom, 0px)", fontSize: "var(--fs-small)" }}>
    <div style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 44 }}>
      <span style={{ flex: 1, minWidth: 0 }}>{props.mobileSummary ?? "Beholden"}</span>
      {props.mobileVersion ? <span style={{ fontSize: "var(--fs-tiny)" }}>{props.mobileVersion}</span> : null}
      <button ref={toggle} type="button" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded((value) => !value)} style={{ minWidth: 44, minHeight: 44, padding: "0 4px", border: 0, background: "transparent", color: "inherit", font: "inherit", cursor: "pointer" }}>{t("More")} <span aria-hidden="true">{expanded ? "▾" : "▴"}</span></button>
    </div>
    <div id={id} hidden={!expanded} role="region" aria-label={t("Footer information")} onClick={(event) => { if ((event.target as HTMLElement).closest("a[href]")) setExpanded(false); }} style={{ position: "absolute", bottom: "100%", left: 0, right: 0, maxHeight: "60dvh", overflowY: "auto", overscrollBehavior: "contain", padding: "14px 16px", display: expanded ? "grid" : "none", gap: 14, background: props.background, borderTop: `1px solid ${props.borderColor}`, boxShadow: "0 -10px 30px rgba(0,0,0,.3)", overflowWrap: "anywhere" }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 16 }}>{props.centerLeft}</div>
      {props.centerRight ? <div>{props.centerRight}</div> : null}
      <div>{props.left}</div><div style={{ fontSize: "var(--fs-tiny)" }}>{props.right}</div>
    </div>
  </footer>;

  return (
    <footer
      style={{
        borderTop: `1px solid ${props.borderColor}`,
        padding: "10px 16px",
        color: props.color,
        fontSize: "var(--fs-small)",
        background: props.background,
        display: "grid",
        gridTemplateColumns: "minmax(0, 1fr) auto minmax(0, 1fr)",
        alignItems: "center",
        gap: 16,
        flexShrink: 0,
      }}
    >
      <div style={{ minWidth: 0, justifySelf: "start" }}>{props.left}</div>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 12, alignItems: "center" }}>{props.centerLeft}{props.centerRight}</div>
      <div style={{ justifySelf: "end", textAlign: "right", fontSize: "var(--fs-small)" }}>{props.right}</div>
    </footer>
  );
}

export function AppFooter({
  translate, showSupport, isAdmin, update,
}: {
  translate: (key: string) => string;
  showSupport: boolean;
  isAdmin: boolean;
  update: ReturnType<typeof useUpdateCheck>;
}) {
  const year = new Date().getFullYear();
  const version = `v${update.currentVersion}`;
  const linkStyle = { color: PALETTE.accentPrimary, textDecoration: "none" };
  return (
    <FooterGrid
      mobileSummary={`© ${year} Beholden`}
      mobileVersion={version}
      borderColor={PALETTE.panelBorder}
      background={PALETTE.chrome}
      color={PALETTE.muted}
      left={<>
        <div>© {year} {translate("Beholden. All rights reserved.")}</div>
        <div>{translate("Icons made by")}{" "}<a href="https://game-icons.net" target="_blank" rel="noreferrer" style={{ color: "inherit" }}>Game-icons.net</a></div>
      </>}
      centerLeft={<>
        <Link to="/about" style={linkStyle}>{translate("About")}</Link>
        <Link to="/faq" style={linkStyle}>{translate("FAQ")}</Link>
        <Link to="/updates" style={linkStyle}>{translate("Future Updates")}</Link>
      </>}
      centerRight={showSupport ? (
        <a
          href="https://www.buymeacoffee.com/beholden"
          target="_blank"
          rel="noreferrer"
          title={translate("Support Beholden")}
          style={{
            ...linkStyle, padding: "5px 8px", borderRadius: "var(--radius-ctrl)",
            border: `1px solid ${withAlpha(PALETTE.colorGold, 0.45)}`,
            background: withAlpha(PALETTE.colorGold, 0.12), fontWeight: 700,
          }}
        >
          {translate("Donate ❤️")}
        </a>
      ) : null}
      right={<>
        {update.updateAvailable && (isAdmin ? (
          <button type="button" onClick={update.startUpdate} disabled={update.updating}
            style={{ ...linkStyle, border: 0, padding: 0, background: "none", cursor: "pointer", fontWeight: 600 }}>
            {update.updating ? translate("Starting update…") : translate("Update Available")}
          </button>
        ) : <span style={linkStyle}>{translate("Update Available")}</span>)}
        {update.message && <div>{update.message}</div>}
        <div>{version}</div>
      </>}
    />
  );
}
