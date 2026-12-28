import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import React from "react";
import { useUpdateCheck } from "@beholden/shared/ui/useUpdateCheck";
import { theme } from "@/theme/theme";
import { useStore } from "@/store";
import { TopBar } from "@/layout/TopBar";
import { api } from "@/services/api";
import { AppFooter } from "@beholden/shared/ui/FooterGrid";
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
      {!hasWorkspaceNavigation && <AppFooter translate={translateUi} showSupport={showSupport} isAdmin={!!user?.isAdmin} update={update} />}
    </div></WorkspaceNavigationContext.Provider>
  );
}
