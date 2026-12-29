import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { useState, type CSSProperties } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  IconBinder,
  IconCampaign,
  IconChest,
  IconEncounter,
  IconPlayers,
  IconPlayer,
  IconShield,
  IconSpells,
} from "@/icons";
import { IconGreekTemple, IconOrganigram, IconVillage, IconDna1 } from "@/views/BinderView/binderIcons";
import { theme, withAlpha } from "@/theme/theme";
import { useIsNarrow } from "@/hooks/useIsNarrow";
import type { Campaign } from "@/domain/types/domain";
import type { BinderSummary } from "@/services/binderApi";
import type { BinderReferenceType } from "@/services/binderReferenceApi";
import { ReferenceWorkspace } from "@/views/BinderView/ReferenceWorkspace";
import { MortalWorkspace } from "@/views/BinderView/MortalWorkspace";
import { BinderPlayersWorkspace } from "@/views/BinderView/BinderPlayersWorkspace";
import { BinderCampaignWorkspace } from "@/views/BinderView/BinderCampaignWorkspace";
import { BinderLoreWorkspace } from "@/views/BinderView/BinderLoreWorkspace";
import { BinderMembersPanel } from "@/views/BinderView/BinderMembersPanel";
import { BinderGlobalSearch } from "@/views/BinderView/BinderGlobalSearch";
import { BinderDashboardView } from "@/views/BinderView/BinderDashboard";
import { BinderHealthWorkspace } from "@/views/BinderView/BinderHealthWorkspace";
import { PlacesWorkspace } from "@/views/BinderView/PlacesWorkspace";
import "./binderView.css";

type NavItem = {
  id: string;
  label: string;
  icon: React.ReactNode;
  color: string;
  columns: string[];
};

const NAV_GROUPS: Array<{ label: string; items: NavItem[] }> = [
  {
    label: "",
    items: [
      { id: "campaigns", label: "Campaigns", icon: <IconCampaign size={20} />, color: "#3b82f6", columns: ["Name", "Active", "Players"] },
    ],
  },
  {
    label: "People",
    items: [
      { id: "players", label: "Players", icon: <IconPlayer size={20} />, color: "#f97316", columns: ["Character", "Player", "Campaign", "Sheet", "Binder Mortal"] },
      { id: "mortals", label: "Mortals", icon: <IconPlayers size={20} />, color: "#ef5350", columns: ["Name", "Position", "Organization", "Location", "Species", "Status", "Gender", "Age"] },
      { id: "deities", label: "Deities", icon: <IconGreekTemple size={20} />, color: "#a78bfa", columns: ["Name", "Domains", "Organizations", "Visibility"] },
    ],
  },
  {
    label: "Places",
    items: [
      { id: "places", label: "Places", icon: <IconVillage size={20} />, color: "#22c55e", columns: ["Name", "Type", "Parent", "Related"] },
    ],
  },
  {
    label: "",
    items: [
      { id: "items", label: "Items", icon: <IconChest size={20} />, color: "#f59e0b", columns: ["Name", "Holder", "Location", "Visibility"] },
      { id: "events", label: "Events", icon: <IconEncounter size={20} />, color: "#f43f5e", columns: ["Title", "Date", "Related records", "Campaigns", "Visibility"] },
    ],
  },
  {
    label: "Reference",
    items: [
      { id: "races", label: "Races", icon: <IconDna1 size={20} />, color: "#fb923c", columns: ["Name", "Description", "Mortals"] },
      { id: "positions", label: "Positions", icon: <IconShield size={20} />, color: "#fbbf24", columns: ["Name", "Organizations", "Members"] },
      { id: "organizations", label: "Organizations", icon: <IconOrganigram size={20} />, color: "#60a5fa", columns: ["Name", "Members", "Headquarters", "Visibility"] },
      { id: "domains", label: "Domains", icon: <IconSpells size={20} />, color: "#c084fc", columns: ["Name", "Deities", "Description"] },
    ],
  },
  {
    label: "Maintenance",
    items: [{ id: "health", label: "Binder Health", icon: <IconShield size={20} />, color: "#22c55e", columns: [] }],
  },
];

const ALL_ITEMS = NAV_GROUPS.flatMap((group) => group.items);

function EmptyTable({ item, accent }: { item: NavItem; accent: string }) {
  const translateUi = useUiTranslation("dmUi");
  return (
    <div className="dm-binder-table">
      <div
        style={{
          display: "grid",
          gridTemplateColumns: `repeat(${item.columns.length}, minmax(130px, 1fr))`,
          minWidth: 680,
          padding: "11px 14px",
          background: withAlpha(accent, 0.08),
          borderBottom: `1px solid ${theme.colors.panelBorder}`,
        }}
      >
        {item.columns.map((column) => (
          <div key={translateUi(column)} style={{ color: theme.colors.text, fontSize: "var(--fs-subtitle)", fontWeight: 750 }}>{translateUi(column)}</div>
        ))}
      </div>
      <div style={{ padding: "48px 20px", color: theme.colors.muted, textAlign: "center", fontSize: "var(--fs-medium)" }}>
        {translateUi("No")} {translateUi(item.label)} {translateUi("yet. Typed records are the next implementation slice.")}
      </div>
    </div>
  );
}

function CampaignTable({ binderId, campaigns, accent }: { binderId: string; campaigns: Campaign[]; accent: string }) {
  const translateUi = useUiTranslation("dmUi");
  const compact = useIsNarrow("(max-width: 1200px)");
  const columns = "minmax(280px, 1.5fr) minmax(180px, 1fr) minmax(130px, 0.7fr) minmax(220px, 1.15fr)";
  const sortedCampaigns = [...campaigns].sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div className="dm-binder-table">
      {!compact && <div style={{ display: "grid", gridTemplateColumns: columns, gap: 18, padding: "12px 15px", background: withAlpha(accent, 0.08), borderBottom: `1px solid ${theme.colors.panelBorder}` }}>
        {["Name", "Active", "Players", "Open Campaign"].map((column) => (
          <div key={translateUi(column)} style={{ color: theme.colors.text, fontSize: "var(--fs-subtitle)", fontWeight: 750 }}>{translateUi(column)}</div>
        ))}
      </div>}
      {sortedCampaigns.length ? sortedCampaigns.map((campaign) => compact ? <Link key={campaign.id} to={`/binder/${binderId}/campaigns/${campaign.id}`} style={{ display: "grid", minHeight: 44, gap: 5, padding: "12px 14px", color: theme.colors.text, textDecoration: "none", borderBottom: `1px solid ${theme.colors.panelBorder}`, overflowWrap: "anywhere" }}>
        <strong>{campaign.name}</strong>
        <span style={{ color: campaign.isActive ? theme.colors.green : theme.colors.muted }}>{campaign.isActive ? translateUi("Active") : translateUi("Inactive")} · {translateUi("Players")}: {campaign.playerCount ?? 0}</span>
      </Link> : (
        <Link
          key={campaign.id}
          to={`/binder/${binderId}/campaigns/${campaign.id}`}
          style={{
            display: "grid",
            gridTemplateColumns: columns,
            gap: 18,
            padding: "12px 14px",
            color: theme.colors.text,
            textDecoration: "none",
            borderBottom: `1px solid ${theme.colors.panelBorder}`,
          }}
        >
          <span style={{ fontWeight: 700 }}>{campaign.name}</span>
          <span>
            <span style={{ display: "inline-flex", padding: "2px 7px", borderRadius: 999, color: campaign.isActive ? theme.colors.green : theme.colors.muted, background: withAlpha(campaign.isActive ? theme.colors.green : theme.colors.muted, 0.16), fontSize: "var(--fs-small)", lineHeight: 1.3, fontWeight: 750 }}>
              {campaign.isActive ? translateUi("Active") : translateUi("Inactive")}
            </span>
          </span>
          <span style={{ color: theme.colors.muted }}>{campaign.playerCount ?? 0}</span>
          <span style={{ color: accent, fontWeight: 750, whiteSpace: "nowrap" }}>{translateUi("Open Campaign →")}</span>
        </Link>
      )) : (
        <div style={{ padding: "48px 20px", color: theme.colors.muted, textAlign: "center" }}>
          {translateUi("No campaigns are assigned to this Binder.")}
        </div>
      )}
    </div>
  );
}

const REFERENCE_TYPES = new Set<BinderReferenceType>([
  "races", "positions", "domains", "organizations", "deities",
  "continents", "countries", "locations", "points-of-interest",
]);

export function BinderView({ binder, campaigns, canEdit, canManage, onRecordsChanged }: { binder: BinderSummary; campaigns: Campaign[]; canEdit: boolean; canManage: boolean; onRecordsChanged: () => Promise<void> }) {
  const translateUi = useUiTranslation("dmUi");
  const location = useLocation();
  const routeSection = location.pathname.split("/")[3] ?? "overview";
  const routeRecordId = location.pathname.split("/")[4];
  const routedPlaceType = REFERENCE_TYPES.has(routeSection as BinderReferenceType) && ["continents", "countries", "locations", "points-of-interest"].includes(routeSection)
    ? routeSection as BinderReferenceType
    : null;
  const activeItem = routedPlaceType ? ALL_ITEMS.find((item) => item.id === "places") : ALL_ITEMS.find((item) => item.id === routeSection);
  const selectedCampaign = routeSection === "campaigns" && routeRecordId
    ? campaigns.find((campaign) => campaign.id === routeRecordId)
    : undefined;
  const title = selectedCampaign?.name ?? (activeItem ? translateUi(activeItem.label) : binder.name);
  const accent = binder.color || theme.colors.accentHighlight;
  // On phones the section sidebar would eat most of the screen, so it collapses into a menu
  // button above the content and opens on demand.
  const isNarrow = useIsNarrow("(max-width: 760px)");
  const [navOpen, setNavOpen] = useState(false);
  const showNav = !isNarrow || navOpen;
  const sectionAccent = activeItem?.color ?? accent;

  return (
    <div className="dm-binder" style={{ "--binder-accent": accent, "--campaign-accent": sectionAccent } as CSSProperties}>
      <div className="dm-binder-layout">
        {isNarrow && (
          <button
            type="button"
            className="dm-binder-toggle"
            aria-expanded={navOpen}
            aria-controls={showNav ? "binder-navigation" : undefined}
            onClick={() => setNavOpen((open) => !open)}
          >
            <span className="dm-binder-brand-icon"><IconBinder size={22} /></span>
            <span className="dm-binder-toggle-title">
              {binder.name}{activeItem ? ` · ${translateUi(activeItem.label)}` : ""}
            </span>
            <span aria-hidden className="dm-binder-toggle-arrow">{navOpen ? "▲" : "▼"}</span>
          </button>
        )}
        {showNav && (
          <aside className="dm-binder-sidebar" id="binder-navigation"
            onClick={isNarrow ? (event) => { if ((event.target as HTMLElement).closest("a")) setNavOpen(false); } : undefined}
          >
            <Link className="dm-binder-brand" to={`/binder/${binder.id}`} aria-current={!activeItem ? "page" : undefined}>
              <span className="dm-binder-brand-icon"><IconBinder size={22} /></span>
              <span className="dm-binder-toggle-title">{binder.name}</span>
            </Link>
            <nav className="dm-binder-nav" aria-label={binder.name}>
              {NAV_GROUPS.map((group, index) => (
                <div className="dm-binder-nav-group" key={index}>
                  {group.label && <div className="dm-binder-nav-label">{translateUi(group.label)}</div>}
                  {group.items.map((item) => (
                    <Link
                      className="dm-binder-nav-link"
                      key={item.id}
                      to={`/binder/${binder.id}/${item.id}`}
                      aria-current={activeItem?.id === item.id ? "page" : undefined}
                      style={{ "--binder-nav-accent": item.color } as CSSProperties}
                    >
                      <span className="dm-binder-nav-icon" aria-hidden>{item.icon}</span>
                      {translateUi(item.label)}
                    </Link>
                  ))}
                </div>
              ))}
            </nav>
          </aside>
        )}

        <main className="dm-binder-main">
          <header className="dm-binder-header">
            <div className="dm-binder-heading">
              <span className="dm-binder-section-icon" aria-hidden>{activeItem?.icon ?? <IconBinder size={22} />}</span>
              <div className="dm-binder-heading-copy">
                <h1>{title}</h1>
                {!activeItem && <div className="dm-binder-date">
                  {binder.currentDate.text ? translateUi("Setting date: {{value1}}", { value1: binder.currentDate.text }) : translateUi("No setting date set")}
                </div>}
              </div>
            </div>
            <BinderGlobalSearch binderId={binder.id} />
          </header>

          {!activeItem ? (
            <>
              {binder.description ? <div style={{ color: theme.colors.muted, lineHeight: 1.5 }}>{binder.description}</div> : null}
              <BinderDashboardView binderId={binder.id} accent={accent} canEdit={canEdit} />
              {canManage ? <BinderMembersPanel binderId={binder.id} /> : null}
            </>
          ) : activeItem.id === "campaigns" ? (
            selectedCampaign
              ? <BinderCampaignWorkspace binderId={binder.id} campaign={selectedCampaign} binderCurrentDate={binder.currentDate.text} accent={activeItem.color} />
              : <CampaignTable binderId={binder.id} campaigns={campaigns} accent={sectionAccent} />
          ) : activeItem.id === "mortals" ? (
            <MortalWorkspace key={binder.id} binderId={binder.id} binderCurrentDate={binder.currentDate.sort} recordId={routeRecordId} accent={activeItem.color} canEdit={canEdit} onRecordsChanged={onRecordsChanged} />
          ) : activeItem.id === "players" ? (
            <BinderPlayersWorkspace key={binder.id} binderId={binder.id} binderCurrentDate={binder.currentDate.sort} accent={activeItem.color} />
          ) : activeItem.id === "health" ? (
            <BinderHealthWorkspace binderId={binder.id} accent={activeItem.color} />
          ) : activeItem.id === "places" && !routedPlaceType ? (
            <PlacesWorkspace key={binder.id} binderId={binder.id} accent={activeItem.color} canEdit={canEdit} onRecordsChanged={onRecordsChanged} />
          ) : activeItem.id === "places" && routedPlaceType ? (
            <ReferenceWorkspace key={`${binder.id}:${routedPlaceType}`} binderId={binder.id} type={routedPlaceType} recordId={routeRecordId} accent={activeItem.color} canEdit={canEdit} onRecordsChanged={onRecordsChanged} />
          ) : REFERENCE_TYPES.has(activeItem.id as BinderReferenceType) ? (
            <ReferenceWorkspace
              key={`${binder.id}:${activeItem.id}`}
              binderId={binder.id}
              type={activeItem.id as BinderReferenceType}
              recordId={routeRecordId}
              accent={activeItem.color}
              canEdit={canEdit}
              onRecordsChanged={onRecordsChanged}
            />
          ) : activeItem.id === "items" || activeItem.id === "events" ? (
            <BinderLoreWorkspace
              binderId={binder.id}
              type={activeItem.id}
              recordId={routeRecordId}
              accent={activeItem.color}
              canEdit={canEdit}
              campaigns={campaigns.map((campaign) => ({ id: campaign.id, name: campaign.name }))}
              onRecordsChanged={onRecordsChanged}
            />
          ) : (
            <div style={{ overflowX: "auto" }}>
              <EmptyTable item={activeItem} accent={accent} />
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
