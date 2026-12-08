import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";

import React from "react";
import { Link, useLocation } from "react-router-dom";
import { useStore } from "@/store";
import { useWs, useWsStatus } from "@/services/ws";
import { theme, withAlpha } from "@/theme/theme";
import { useAuth } from "@/contexts/AuthContext";
import { useIsNarrow } from "@/hooks/useIsNarrow";
import { HeaderActionButton } from "@beholden/shared/ui/HeaderActionButton";
import { HeaderActionLink } from "@beholden/shared/ui/HeaderActionLink";
import { StatusDot } from "@beholden/shared/ui/StatusDot";
import { navLinkStyle } from "@beholden/shared/ui/buttonStyles";
import { ToolsBar } from "@/layout/ToolsBar";
import { RulesetTag } from "@/ui/RulesetTag";
import { MobileHeaderMenu, mobileMenuItemStyle } from "@beholden/shared/ui/MobileHeaderMenu";

function useSaveStatus(): "idle" | "saving" | "saved" {
  const [status, setStatus] = React.useState<"idle" | "saving" | "saved">("idle");
  const timerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  useWs(
    React.useCallback((msg) => {
      if (msg.type === "save:pending") {
        if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
        setStatus("saving");
      } else if (msg.type === "save:complete") {
        setStatus("saved");
        timerRef.current = setTimeout(() => setStatus("idle"), 2000);
      }
    }, [])
  );

  return status;
}


function NavLink(props: { to: string; label: string }) {
  const loc = useLocation();
  const active = loc.pathname === props.to || (props.to !== "/" && loc.pathname.startsWith(props.to + "/")) || (props.to === "/" && loc.pathname === "/");
  return (
    <Link
      to={props.to}
      style={navLinkStyle(active, theme.colors.colorGold, theme.colors.muted, { borderRadius: theme.radius.control })}
    >
      {props.label}
    </Link>
  );
}

export function TopBar() {
  const translateUi = useUiTranslation("dmUi");
  const { state } = useStore();
  const { user, logout } = useAuth();
  const connected = useWsStatus();
  const saveStatus = useSaveStatus();
  const isPhone = useIsNarrow("(max-width: 1024px)");
  const location = useLocation();
  const { campaigns, selectedCampaignId } = state;
  const selectedCampaign = campaigns.find((c) => c.id === selectedCampaignId);
  const selectedName = selectedCampaign?.name ?? "";
  const rootLayoutStyle = { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" as const, width: "100%" };

  if (isPhone) {
    const itemStyle = (path: string) => ({ ...mobileMenuItemStyle, background: location.pathname === path ? withAlpha(theme.colors.colorGold, 0.12) : "transparent" });
    return <MobileHeaderMenu text={theme.colors.text} background={theme.colors.bg} border={theme.colors.panelBorder} accent={theme.colors.colorGold}
      brand={<Link to="/" style={{ display: "flex", alignItems: "center", gap: 9, color: theme.colors.text, textDecoration: "none" }}><img src="/beholden_logo.png" alt="" width={32} height={32} /><strong>Beholden</strong><span style={{ color: theme.colors.colorGold, fontWeight: 800 }}>{translateUi("DM")}</span></Link>}
      status={<><StatusDot active={connected} activeColor={theme.colors.green} inactiveColor={theme.colors.red} title={connected ? translateUi("Server connected") : translateUi("Server disconnected")} />{saveStatus !== "idle" ? <span role="status" style={{ fontSize: "var(--fs-tiny)" }}>{saveStatus === "saving" ? translateUi("Saving…") : translateUi("Saved ✓")}</span> : null}</>}>
      {(close) => <>
        <nav style={{ display: "grid", gap: 4 }}>
          <Link to="/" style={itemStyle("/")}>{translateUi("Home")}</Link>
          {selectedCampaignId && selectedName ? <Link to={`/campaign/${selectedCampaignId}`} style={{ ...itemStyle(`/campaign/${selectedCampaignId}`), flexWrap: "wrap" }}><span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{selectedName}</span><RulesetTag ruleset={selectedCampaign?.ruleset ?? "5.5e"} /></Link> : null}
          {selectedCampaign?.binderId ? <Link to={`/binder/${selectedCampaign.binderId}`} style={itemStyle(`/binder/${selectedCampaign.binderId}`)}>{translateUi("Binder")}</Link> : null}
          <Link to="/compendium" style={itemStyle("/compendium")}>{translateUi("Compendium")}</Link>
          {user?.isAdmin ? <Link to="/admin" style={itemStyle("/admin")}>{translateUi("Admin")}</Link> : null}
          {user ? <Link to="/profile" style={itemStyle("/profile")}>{translateUi("Account settings")} · {user.name}</Link> : null}
        </nav>
        <div style={{ borderTop: `1px solid ${theme.colors.panelBorder}`, marginTop: 12, paddingTop: 12 }}><ToolsBar compact onToolOpen={close} /></div>
        {user ? <button type="button" onClick={() => { close(); logout(); }} style={{ ...mobileMenuItemStyle, marginTop: 12, color: theme.colors.muted }}>{translateUi("Sign out")}</button> : null}
      </>}
    </MobileHeaderMenu>;
  }

  return (
    <div style={rootLayoutStyle}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            width: isPhone ? 40 : 40,
            height: isPhone ? 40 : 40,
            borderRadius: 10,
            border: "1px solid rgba(251,191,36,0.42)",
            background: "linear-gradient(180deg, rgba(251,191,36,0.14), rgba(255,255,255,0.02))",
            boxShadow: "0 10px 22px rgba(251,191,36,0.16)",
            flexShrink: 0,
          }}
        >
          <img src="/beholden_logo.png" alt="Beholden" style={{ width: isPhone ? 28 : 28, height: isPhone ? 28 : 28 }} />
        </span>
        {!isPhone && (
          <Link
            to="/"
            style={{
              fontSize: "var(--fs-hero)",
              fontWeight: 900,
              color: theme.colors.text,
              textDecoration: "none",
              textShadow: "0 2px 16px rgba(56,182,255,0.15)",
            }}
            title={translateUi("Home")}
          >
            Beholden
          </Link>
        )}
        <span
          style={{
            padding: "3px 10px",
            borderRadius: theme.radius.control,
            border: `1px solid ${withAlpha(theme.colors.accentPrimary, 0.4)}`,
            background: withAlpha(theme.colors.accentPrimary, 0.1),
            color: theme.colors.accentPrimary,
            fontWeight: 700,
            fontSize: "var(--fs-medium)",
            flexShrink: 0,
          }}
        >
          {translateUi("DM")}
        </span>
      </div>

      <div style={{ flexShrink: 0 }}>
        <ToolsBar />
      </div>

      <div
        style={{
          marginLeft: isPhone ? "auto" : 0,
          justifySelf: isPhone ? undefined : "end",
          display: "flex",
          flexWrap: "wrap",
          flex: "1 1 480px",
          minWidth: 0,
          alignItems: "center",
          justifyContent: "flex-end",
          gap: 10,
          color: theme.colors.muted,
          fontSize: "var(--fs-medium)",
        }}
      >
        <NavLink to="/" label={translateUi("Home")} />
        {selectedCampaignId && selectedName && (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5, minWidth: 0, maxWidth: "100%" }}>
            <NavLink to={`/campaign/${selectedCampaignId}`} label={selectedName} />
            <RulesetTag ruleset={selectedCampaign?.ruleset ?? "5.5e"} />
          </span>
        )}
        {selectedCampaign?.binderId ? <NavLink to={`/binder/${selectedCampaign.binderId}`} label={translateUi("Binder")} /> : null}
        <NavLink to="/compendium" label={translateUi("Compendium")} />
        {user?.isAdmin && <NavLink to="/admin" label={translateUi("Admin")} />}
        {saveStatus !== "idle" && (
          <span style={{
            fontSize: "var(--fs-medium)",
            color: saveStatus === "saved" ? theme.colors.green : theme.colors.muted,
            transition: "color 300ms ease",
          }}>
            {saveStatus === "saving" ? translateUi("Saving…") : translateUi("Saved ✓")}
          </span>
        )}
        {user && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "var(--fs-medium)" }}>
            {!isPhone && (
              <HeaderActionLink to="/profile" color={theme.colors.muted} title={translateUi("Account settings")}>
                {user.name}
              </HeaderActionLink>
            )}
            <HeaderActionButton
              onClick={logout}
              title={isPhone ? translateUi("Sign out ({{value1}})", { value1: user.name }) : undefined}
              color={theme.colors.muted}
              borderColor={theme.colors.panelBorder}
              padding="4px 8px"
              borderRadius={theme.radius.control}
              fontSize="inherit"
            >
              {translateUi("Sign out")}
            </HeaderActionButton>
          </div>
        )}
        <StatusDot
          active={connected}
          activeColor={theme.colors.green}
          inactiveColor={theme.colors.red}
          title={connected ? translateUi("Server connected") : translateUi("Server disconnected")}
        />
      </div>
    </div>
  );
}
