import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import React from "react";
import { useUpdateCheck } from "@beholden/shared/ui/useUpdateCheck";
import { Link } from "react-router-dom";
import { theme, withAlpha } from "@/theme/theme";
import { useStore } from "@/store";
import { TopBar } from "@/layout/TopBar";
import { api } from "@/services/api";
import { FooterGrid } from "@beholden/shared/ui/FooterGrid";
import { TopBarFrame } from "@beholden/shared/ui/TopBarFrame";
import { useAuth } from "@/contexts/AuthContext";
import { useIsNarrow } from "@beholden/shared/ui/useIsNarrow";
import { WorkspaceNavigationContext } from "./workspace/WorkspaceBottomBar";


export function ShellLayout(props: { children: React.ReactNode }) {
  const translateUi = useUiTranslation("dmUi");
  const isPhone = useIsNarrow("(max-width: 760px)");
  const [navigationTarget, setNavigationTarget] = React.useState<HTMLDivElement | null>(null);
  const [hasWorkspaceNavigation, setWorkspaceNavigation] = React.useState(false);
  const navigationSlot = React.useMemo(() => ({ target: navigationTarget, setActive: setWorkspaceNavigation }), [navigationTarget]);
  const { state } = useStore();
  const { user } = useAuth();

  function parseBool(v: unknown): boolean | undefined {
    if (typeof v === "boolean") return v;
    if (typeof v !== "string") return undefined;
    const s = v.trim().toLowerCase();
    if (["true", "1", "yes", "y", "on"].includes(s)) return true;
    if (["false", "0", "no", "n", "off"].includes(s)) return false;
    return undefined;
  }

  const supportFromMeta = state.meta?.support;
  const supportFromVite = parseBool((import.meta as any).env?.VITE_BEHOLDEN_SUPPORT);
  const showSupport = (supportFromVite ?? supportFromMeta ?? false) === true;

  const update = useUpdateCheck(api, __APP_VERSION__);
  const ips = state.meta?.ips ?? [];
  const lanIps = ips.filter((ip) => ip.startsWith("192.168."));
  const primaryIp = lanIps[0] ?? ips[0] ?? null;
  const otherIps = ips.filter((ip) => ip !== primaryIp);

  return (
    <WorkspaceNavigationContext.Provider value={navigationSlot}><div
      style={{
        background: theme.colors.bg,
        height: isPhone ? "100dvh" : "100vh",
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
      }}
    >
      {/* Header with shared top-bar chrome */}
      <TopBarFrame
        height="auto"
        padding="8px 16px"
        gap={10}
        innerStyle={{ flexWrap: "wrap" }}
      >
        <TopBar />
      </TopBarFrame>

      {/* Scrollable content */}
      <div className="shellLayout" style={{ flex: 1, minHeight: 0, overflow: "auto" }}>
        {props.children}
      </div>

      <div ref={setNavigationTarget} style={{ flexShrink: 0 }} />
      {!hasWorkspaceNavigation && <FooterGrid
        mobileSummary={`© ${new Date().getFullYear()} Beholden`}
        mobileVersion={`v${update.currentVersion}`}
        borderColor={theme.colors.panelBorder}
        background={withAlpha(theme.colors.panelBg, 0.12)}
        color={theme.colors.muted}
        left={
          <>
            <div>© {new Date().getFullYear()} {translateUi("Beholden. All rights reserved.")}</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
              <span>{translateUi("Icons made by")}</span>
              <a target="_blank" rel="noreferrer" href="https://game-icons.net" style={{ color: theme.colors.muted }}>
                https://game-icons.net
              </a>
            </div>
          </>
        }
        centerLeft={
          <>
            <Link to="/about" style={{ color: theme.colors.accentPrimary, textDecoration: "none" }}>{translateUi("About")}</Link>
            <Link to="/faq" style={{ color: theme.colors.accentPrimary, textDecoration: "none" }}>{translateUi("FAQ")}</Link>
            <Link to="/updates" style={{ color: theme.colors.accentPrimary, textDecoration: "none" }}>{translateUi("Future Updates")}</Link>
          </>
        }
        centerRight={showSupport ? (
          <a
            href="https://www.buymeacoffee.com/beholden"
            target="_blank"
            rel="noreferrer"
            title={translateUi("Support Beholden")}
            style={{
              display: "inline-flex",
              alignItems: "center",
              padding: "7px 12px",
              borderRadius: 8,
              border: `1px solid ${withAlpha(theme.colors.colorGold, 0.45)}`,
              background: withAlpha(theme.colors.colorGold, 0.12),
              color: theme.colors.colorGold,
              textDecoration: "none",
              fontWeight: 800,
            }}
          >
            {translateUi("Donate ❤️")}
          </a>
        ) : null}
        right={
          <>
            {update.updateAvailable && (user?.isAdmin ? (
              <button type="button" onClick={update.startUpdate} disabled={update.updating} style={{ border: 0, padding: 0, background: "none", cursor: "pointer", color: theme.colors.accentPrimary, fontWeight: 600 }}>
                {update.updating ? translateUi("Starting update…") : translateUi("Update Available")}
              </button>
            ) : <span style={{ color: theme.colors.accentPrimary, fontWeight: 600 }}>{translateUi("Update Available")}</span>)}
            {update.message && <div>{update.message}</div>}
            {primaryIp && (
              <div style={{ display: "grid", gap: 6, justifyItems: "end" }}>
                <a href={`http://${primaryIp}:${state.meta?.port}`} style={{ color: "inherit" }}><code>DM: http://{primaryIp}:{state.meta?.port}</code></a>
                <a href={`http://${primaryIp}:${state.meta?.port}/player/`} style={{ color: "inherit" }}><code>Player: http://{primaryIp}:{state.meta?.port}/player/</code></a>
                <div style={{ display: "flex", gap: 12, alignItems: "center", justifyContent: "flex-end" }}>
                  {otherIps.length > 0 && (
                    <details>
                      <summary style={{ cursor: "pointer", userSelect: "none" }}>{translateUi("more")}</summary>
                      <div style={{ marginTop: 6, display: "grid", gap: 4, justifyItems: "end" }}>
                        {otherIps.map((ip) => (
                          <code key={ip}>http://{ip}:{state.meta?.port}</code>
                        ))}
                      </div>
                    </details>
                  )}
                  <span>v{update.currentVersion}</span>
                </div>
              </div>
            )}
            {!primaryIp && <div>v{update.currentVersion}</div>}
          </>
        }
      />}
    </div></WorkspaceNavigationContext.Provider>
  );
}
