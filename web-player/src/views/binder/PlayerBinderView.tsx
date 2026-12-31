import { useState, type CSSProperties } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { useIsNarrow } from "@beholden/shared/ui/useIsNarrow";
import { IconBinder, IconCampaign, IconPlayers } from "@/icons";
import { GameIcon } from "@/icons/GameIcon";
import { C } from "@/lib/theme";
import { Button } from "@/ui/Button";
import { PlayerBinderCampaignDetail, PlayerBinderCampaignList } from "./PlayerBinderCampaigns";
import { PlayerBinderMortalDetail, PlayerBinderMortalList } from "./PlayerBinderMortals";
import { PlayerBinderPublicRecordDetail, PlayerBinderPublicRecordList } from "./PlayerBinderPublicRecords";
import { PlayerMentions } from "./PlayerMentions";
import { useMortalList } from "./useMortalList";
import { usePlayerBinder } from "./usePlayerBinder";
import "./playerBinder.css";

export function PlayerBinderView() {
  const t = useUiTranslation("playerUi");
  const { id = "" } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const phone = useIsNarrow("(max-width: 760px)");
  const compact = useIsNarrow("(max-width: 1100px)");
  const [navOpen, setNavOpen] = useState(false);
  const { data, error } = usePlayerBinder(id);
  const list = useMortalList(id, data);
  // `section`/`selectedId` live in the URL, not plain useState -- drilling
  // into a mortal/campaign/deity/place is a real navigation (pushes a
  // history entry), so the browser's own Back button steps out of a record
  // to its list before leaving the Binder entirely, instead of skipping
  // straight past the list to whatever page opened the Binder.
  const [searchParams, setSearchParams] = useSearchParams();
  const section = (searchParams.get("section") as "mortals" | "campaigns" | "deities" | "places" | null) ?? "mortals";
  const selectedId = searchParams.get("recordId");
  const setSection = (next: "mortals" | "campaigns" | "deities" | "places") => {
    setNavOpen(false);
    setSearchParams((prev) => {
      const updated = new URLSearchParams(prev);
      for (const key of ["mentionTarget", "mentionField", "mentionOccurrence"]) updated.delete(key);
      updated.set("section", next);
      updated.delete("recordId");
      return updated;
    });
  };
  const setSelectedId = (next: string | null) => {
    setSearchParams((prev) => {
      const updated = new URLSearchParams(prev);
      for (const key of ["mentionTarget", "mentionField", "mentionOccurrence"]) updated.delete(key);
      if (next) updated.set("recordId", next); else updated.delete("recordId");
      return updated;
    });
  };
  const backToList = () => setSelectedId(null);
  const selected = data?.mortals.find((mortal) => mortal.id === selectedId) ?? null;
  const selectedPublicRecord = (section === "deities" ? data?.deities : data?.places)?.find((record) => record.id === selectedId) ?? null;
  const selectedCampaign = data?.campaigns.find((campaign) => campaign.id === selectedId) ?? null;
  const accent = data?.binder.color ?? C.accentHl;

  if (error) return <main style={{ padding: 30, color: C.text }}>{error}</main>;
  if (!data) return <main style={{ padding: 30, color: C.muted }}>{t("Loading Binder…")}</main>;

  const navGroups: Array<{ label: string | null; items: Array<{ key: typeof section; label: string; count: number; icon: React.ReactNode; color: string }> }> = [
    { label: null, items: [{ key: "campaigns", label: t("Campaigns"), count: data.campaigns.length, icon: <IconCampaign size={20}/>, color: "#3b82f6" }] },
    { label: t("People"), items: [
      { key: "mortals", label: t("Mortals"), count: data.mortals.length, icon: <IconPlayers size={20}/>, color: "#ef5350" },
      { key: "deities", label: t("Deities"), count: data.deities.length, icon: <GameIcon icon="game-icons:greek-temple" size={20}/>, color: "#a78bfa" },
    ] },
    { label: t("Places"), items: [{ key: "places", label: t("Places"), count: data.places.length, icon: <GameIcon icon="game-icons:village" size={20}/>, color: "#22c55e" }] },
  ];

  return (
    <PlayerMentions binder={data}>
    <main className="player-binder" style={{ "--binder-accent": accent } as CSSProperties}>
      <header className="player-binder-header">
        <span className="player-binder-icon" aria-hidden><IconBinder size={22} /></span>
        <h1>{data.binder.name}</h1>
        <Button variant="ghost" onClick={() => navigate(`/characters/${id}`)} style={{ marginLeft: "auto" }}>
          {"← "}
          {t("Character Sheet")}
        </Button>
      </header>
      {phone ? <Button variant="ghost" aria-expanded={navOpen} style={{ minHeight: 44, flexShrink: 0 }} onClick={() => setNavOpen((open) => !open)}>{t("Binder sections")}</Button> : null}
      <div style={{ flex: 1, minHeight: 0, display: "grid", gap: 10, gridTemplateColumns: phone ? "minmax(0,1fr)" : "214px minmax(0,1fr)", gridTemplateRows: phone && navOpen ? "minmax(0, 40%) minmax(0, 1fr)" : undefined, overflow: "hidden" }}>
        <aside className="player-binder-sections" hidden={phone && !navOpen} style={{ display: phone && !navOpen ? "none" : undefined }}>
          <nav className="player-binder-nav" aria-label={t("Binder sections")}>
            {navGroups.map((group) => (
              <div className="player-binder-nav-group" key={group.label ?? "campaigns"}>
                {group.label ? <div className="player-binder-nav-label">{group.label}</div> : null}
                {group.items.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    className="player-binder-nav-link"
                    aria-current={section === item.key ? "page" : undefined}
                    onClick={() => setSection(item.key)}
                    style={{ "--binder-nav-accent": item.color } as CSSProperties}
                  >
                    <span className="player-binder-nav-icon" aria-hidden>{item.icon}</span>
                    <span>{item.label}</span>
                    <span className="player-binder-nav-count">{item.count}</span>
                  </button>
                ))}
              </div>
            ))}
          </nav>
        </aside>
        <section style={{ minWidth: 0, minHeight: 0, overflowY: "auto", overflowX: "hidden", overscrollBehavior: "contain", paddingBottom: 40, ...(compact ? { overflowWrap: "anywhere" } : {}) }}>
          {section === "campaigns" ? (
            selectedCampaign
              ? <PlayerBinderCampaignDetail campaign={selectedCampaign} data={data} accent={accent} onBack={backToList} />
              : <PlayerBinderCampaignList data={data} onOpen={setSelectedId} />
          ) : section === "deities" || section === "places" ? (
            selectedPublicRecord
              ? <PlayerBinderPublicRecordDetail record={selectedPublicRecord} section={section} characterId={id} data={data} accent={accent} compact={compact} onBack={backToList} />
              : <PlayerBinderPublicRecordList section={section} data={data} accent={accent} compact={compact} query={list.query} setQuery={list.setQuery} onOpen={setSelectedId} />
          ) : selected ? (
            <PlayerBinderMortalDetail mortal={selected} characterId={id} data={data} accent={accent} phone={phone} compact={compact} onBack={backToList} onEditCharacter={() => navigate(`/characters/${id}/edit`)} />
          ) : (
            <PlayerBinderMortalList list={list} data={data} accent={accent} compact={compact} onOpen={setSelectedId} />
          )}
        </section>
      </div>
    </main>
    </PlayerMentions>
  );
}
