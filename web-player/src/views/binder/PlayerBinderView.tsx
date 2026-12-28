import { useState } from "react";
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
import { useMortalList } from "./useMortalList";
import { usePlayerBinder } from "./usePlayerBinder";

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
  const accent = data?.binder.color ?? "#38b6ff";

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
    <main style={{ height: "100%", minHeight: 0, display: "flex", flexDirection: "column", overflow: "hidden", color: C.text }}>
      <header style={{ flex: "0 0 auto", padding: phone ? "12px" : "20px 30px", borderBottom: `1px solid ${accent}55`, display: "flex", alignItems: "center", gap: 14, ...(phone ? { flexWrap: "wrap", overflowWrap: "anywhere" } : {}) }}>
        <IconBinder size={38} />
        <div>
          <h1 style={{ margin: 0, fontSize: "var(--fs-hero)" }}>{data.binder.name}</h1>
          <div style={{ color: C.muted }}>{t("Binder")}</div>
        </div>
        <Button variant="ghost" onClick={() => navigate(`/characters/${id}`)} style={{ marginLeft: "auto" }}>
          {"← "}
          {t("Character Sheet")}
        </Button>
      </header>
      {phone ? <Button variant="ghost" aria-expanded={navOpen} style={{ minHeight: 44, flexShrink: 0 }} onClick={() => setNavOpen((open) => !open)}>{t("Binder sections")}</Button> : null}
      <div style={{ flex: 1, minHeight: 0, display: "grid", gridTemplateColumns: phone ? "minmax(0,1fr)" : "260px minmax(0,1fr)", gridTemplateRows: phone && navOpen ? "minmax(0, 40%) minmax(0, 1fr)" : undefined, overflow: "hidden" }}>
        <aside hidden={phone && !navOpen} style={{ display: phone && !navOpen ? "none" : undefined, minHeight: 0, overflowY: "auto", padding: 14, borderRight: `1px solid ${C.panelBorder}` }}>
          <nav
            aria-label={t("Binder sections")}
            style={{ display: "grid", gap: 14, padding: 14, border: `1px solid ${C.panelBorder}`, borderRadius: "var(--radius-panel)", background: "rgba(255,255,255,.018)" }}
          >
            {navGroups.map((group, groupIndex) => (
              <div key={group.label ?? "campaigns"} style={{ display: "grid", gap: 4 }}>
                {group.label ? (
                  <div
                    style={{
                      margin: groupIndex ? "4px 10px 3px" : "0 10px 3px",
                      color: C.muted,
                      fontSize: "var(--fs-tiny)",
                      fontWeight: 850,
                      letterSpacing: ".12em",
                      textTransform: "uppercase",
                    }}
                  >
                    {group.label}
                  </div>
                ) : null}
                {group.items.map((item) => {
                  const active = section === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setSection(item.key)}
                      style={{
                        width: "100%",
                        padding: "9px 10px",
                        borderRadius: "var(--radius-ctrl)",
                        border: "1px solid transparent",
                        boxShadow: active ? `inset 3px 0 ${accent}` : "none",
                        background: active ? `${accent}18` : "transparent",
                        color: active ? C.text : C.muted,
                        display: "flex",
                        alignItems: "center",
                        gap: 9,
                        cursor: "pointer",
                        font: "inherit",
                        fontWeight: active ? 800 : 650,
                        textAlign: "left",
                      }}
                    >
                      <span style={{ color: item.color, display: "grid", placeItems: "center", flex: "0 0 auto" }}>{item.icon}</span>
                      <span>{item.label}</span>
                      <span style={{ marginLeft: "auto", color: active ? accent : C.muted, fontSize: "var(--fs-small)", fontVariantNumeric: "tabular-nums" }}>
                        {item.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>
        </aside>
        <section style={{ minWidth: 0, minHeight: 0, overflowY: "auto", overflowX: "hidden", overscrollBehavior: "contain", padding: phone ? "12px 10px 40px" : "24px clamp(18px,3vw,38px) 60px", ...(compact ? { overflowWrap: "anywhere" } : {}) }}>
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
  );
}
