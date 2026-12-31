import { C } from "@/lib/theme";
import React from "react";
import { BrowserRouter, Routes, Route, Navigate, useLocation, useParams } from "react-router-dom";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { WsProvider, useWsScope } from "@/services/ws";
import { LoginView } from "@/views/auth/LoginView";
import { MentionSettingsContext, type MentionSettings } from "@beholden/shared/ui/mentionSettings";
import { AppShell } from "./AppShell";
import { useUiTranslation } from "@beholden/shared/i18n";

const PlayerHomeView = React.lazy(() => import("@/views/home/PlayerHomeView").then(m => ({ default: m.PlayerHomeView })));
const CompendiumView = React.lazy(() => import("@/views/CompendiumView/CompendiumView").then(m => ({ default: m.CompendiumView })));
const CharacterCreatorView = React.lazy(() => import("@/views/character-creator/CharacterCreatorView").then(m => ({ default: m.CharacterCreatorView })));
const CharacterView = React.lazy(() => import("@/views/character/CharacterView").then(m => ({ default: m.CharacterView })));
const PlayerBinderView = React.lazy(() => import("@/views/binder/PlayerBinderView").then(m => ({ default: m.PlayerBinderView })));
const LevelUpView = React.lazy(() => import("@/views/level-up/LevelUpView").then(m => ({ default: m.LevelUpView })));
const ProfileView = React.lazy(() => import("@/views/profile/ProfileView").then(m => ({ default: m.ProfileView })));
const CampaignPartyView = React.lazy(() => import("@/views/campaign/CampaignPartyView").then(m => ({ default: m.CampaignPartyView })));
const PartyMemberView = React.lazy(() => import("@/views/campaign/PartyMemberView").then(m => ({ default: m.PartyMemberView })));
const BastionView = React.lazy(() => import("@/views/campaign/BastionView").then(m => ({ default: m.BastionView })));
const AboutView = React.lazy(() => import("@/views/Info/AboutView").then(m => ({ default: m.AboutView })));
const FaqView = React.lazy(() => import("@/views/Info/FaqView").then(m => ({ default: m.FaqView })));
const UpdatesView = React.lazy(() => import("@/views/Info/UpdatesView").then(m => ({ default: m.UpdatesView })));

function KeyedCharacterView() {
  const { id } = useParams<{ id: string }>();
  return <CharacterView key={id} />;
}

function WsScopeBridge() {
  const location = useLocation();
  const campaignMatch = location.pathname.match(/^\/campaigns\/([^/]+)/);
  useWsScope({
    campaignId: campaignMatch ? decodeURIComponent(campaignMatch[1]) : null,
    adventureId: null,
    encounterId: null,
  });
  return null;
}

function RouteLoading() {
  const t = useUiTranslation("playerUi");
  return (
    <div
      style={{
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        color: C.muted,
        fontFamily: "system-ui, Segoe UI, Arial",
      }}
    >
      {t("Loading...")}
    </div>
  );
}

/** Outside a character of the player's own there is no Binder to read from, so mentions are plain text.
 *  The sheet and the Binder page set their own, see `PlayerMentions`. */
const PLAIN_MENTIONS: MentionSettings = { reader: { canOpen: () => false, open: () => {} } };

function RoutedViews() {
  const location = useLocation();
  return (
    <div key={location.pathname} style={{ height: "100%", minHeight: 0 }}>
      <React.Suspense fallback={<RouteLoading />}>
        <Routes location={location}>
          <Route path="/" element={<PlayerHomeView />} />
          <Route path="/compendium" element={<CompendiumView />} />
          <Route path="/characters/new" element={<CharacterCreatorView />} />
          <Route path="/characters/:id" element={<KeyedCharacterView />} />
          <Route path="/characters/:id/binder" element={<PlayerBinderView />} />
          <Route path="/characters/:id/edit" element={<CharacterCreatorView />} />
          <Route path="/characters/:id/levelup" element={<LevelUpView />} />
          <Route path="/profile" element={<ProfileView />} />
          <Route path="/campaigns/:id" element={<CampaignPartyView />} />
          <Route path="/campaigns/:id/members/:playerId" element={<PartyMemberView />} />
          <Route path="/campaigns/:id/bastions/:bastionId" element={<BastionView />} />
          <Route path="/about" element={<AboutView />} />
          <Route path="/faq" element={<FaqView />} />
          <Route path="/updates" element={<UpdatesView />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </React.Suspense>
    </div>
  );
}

function AuthGate() {
  const t = useUiTranslation("playerUi");
  const { user, isLoading } = useAuth();

  React.useEffect(() => {
    document.documentElement.style.setProperty("--text-scale", String(user?.textScale ?? 1));
  }, [user?.textScale]);

  if (isLoading) {
    return (
      <div
        style={{
          minHeight: "100vh",
          background: "var(--bg)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: C.muted,
          fontFamily: "system-ui, Segoe UI, Arial",
        }}
      >
        {t("Loading...")}
      </div>
    );
  }

  if (!user) return <LoginView />;

  return (
    <WsProvider>
      <WsScopeBridge />
      <MentionSettingsContext.Provider value={PLAIN_MENTIONS}>
        <AppShell>
          <RoutedViews />
        </AppShell>
      </MentionSettingsContext.Provider>
    </WsProvider>
  );
}

// The build lives under /player/, but a dedicated player domain (BEHOLDEN_PLAYER_HOSTS) serves
// it at "/". Only use the /player basename when the browser address actually starts with it.
const BUILD_BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
const ROUTER_BASENAME = window.location.pathname.startsWith(BUILD_BASE) ? import.meta.env.BASE_URL : "/";

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter
        basename={ROUTER_BASENAME}
      >
        <AuthGate />
      </BrowserRouter>
    </AuthProvider>
  );
}
