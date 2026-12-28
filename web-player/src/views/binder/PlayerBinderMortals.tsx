import { useState } from "react";
import { settingAge } from "@beholden/shared/domain/settingDate";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { BINDER_MORTAL_COLUMNS as MORTAL_COLUMNS, BinderDataTableHeader, BinderDataTableRow, BinderDataTableThumbnail, ImageLightbox, SearchableMultiFilter } from "@beholden/shared/ui";
import { BinderCompactCard } from "@beholden/shared/ui/BinderCompactCard";
import { BinderFilterChips } from "@beholden/shared/ui/BinderFilterChips";
import { ReferencedMarkdown as MarkdownRichText } from "@beholden/shared/ui/ReferencedMarkdown";
import { IconGender, IconShield } from "@/icons";
import { GameIcon } from "@/icons/GameIcon";
import { C } from "@/lib/theme";
import { resolveAssetUrl } from "@/services/api";
import { Button } from "@/ui/Button";
import { CharacterRequirementsBadge } from "@/ui/CharacterRequirementsBadge";
import { PlayerBinderBacklinks } from "./PlayerBinderBacklinks";
import { portraitSrc, StatusPill } from "./PlayerBinderParts";
import { emptyFilters, type Mortal, type MortalFilters, type MortalSortKey, type PlayerBinder } from "./playerBinderTypes";
import type { MortalListState } from "./useMortalList";

/** One mortal: portrait, facts and biography. */
export function PlayerBinderMortalDetail({ mortal: selected, characterId, data, accent, phone, compact, onBack, onEditCharacter }: {
  mortal: Mortal; characterId: string; data: PlayerBinder; accent: string; phone: boolean; compact: boolean;
  onBack: () => void; onEditCharacter: () => void;
}) {
  const t = useUiTranslation("playerUi");
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  return (
    <>
      <button
        type="button"
        onClick={onBack}
        style={{ border: 0, padding: 0, marginBottom: 18, background: "transparent", color: C.muted, cursor: "pointer", font: "inherit" }}
      >
        {"← "}
        {t("All Mortals")}
      </button>
      <article style={{ border: `1px solid ${accent}55`, borderRadius: "var(--radius-panel)", background: C.panelBg, overflow: "hidden" }}>
        <div style={{ height: 4, background: accent }} />
        <div style={{ padding: 20, display: "grid", gap: 16, maxWidth: 1240 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16, ...(compact ? { flexWrap: "wrap" } : {}) }}>
            <button
              type="button"
              disabled={!portraitSrc(selected)}
              onClick={() => setLightboxSrc(portraitSrc(selected))}
              title={portraitSrc(selected) ? t("View full portrait") : undefined}
              style={{
                width: 84,
                height: 84,
                padding: 0,
                border: `1px solid ${accent}4d`,
                borderRadius: "var(--radius-ctrl)",
                overflow: "hidden",
                background: `${accent}1a`,
                display: "grid",
                placeItems: "center",
                color: C.muted,
                flex: "0 0 auto",
                cursor: portraitSrc(selected) ? "zoom-in" : "default",
              }}
            >
              {portraitSrc(selected) ? (
                <img
                  src={portraitSrc(selected)!}
                  alt={t("{{name}} portrait", { name: selected.name })}
                  style={{ width: "100%", height: "100%", objectFit: "cover" }}
                />
              ) : (
                <span style={{ fontSize: "var(--fs-small)", opacity: 0.72 }}>{t("Portrait")}</span>
              )}
            </button>
            <h2 style={{ margin: 0, fontSize: "calc(var(--fs-hero) * .9)" }}>{selected.name}</h2>
            {selected.id === data.linkedMortalId ? <Button onClick={onEditCharacter}>{t("Edit Character")}<CharacterRequirementsBadge characterId={characterId} /></Button> : null}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: compact ? "repeat(auto-fit, minmax(min(100%, 280px), 1fr))" : "repeat(auto-fit, minmax(280px, 1fr))", columnGap: 30, rowGap: 0 }}>
            {[
              [
                t("Position"),
                selected.position,
                selected.positionIcon ? <GameIcon icon={selected.positionIcon} size={16} /> : <IconShield size={16} />,
              ],
              [
                t("Org"),
                selected.organization ? (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    {selected.organizationIcon ? <GameIcon icon={selected.organizationIcon} size={14} /> : null}
                    {selected.organization}
                  </span>
                ) : null,
                <GameIcon icon="game-icons:organigram" />,
              ],
              [t("Location"), selected.location, <GameIcon icon="game-icons:village" />],
              [t("Ancestry"), selected.species, <GameIcon icon="game-icons:dna1" />],
              [t("Age"), settingAge(selected, data.binder.currentDateSort), <GameIcon icon="game-icons:cake-slice" />],
              [t("Gender"), selected.gender, <IconGender size={16} />],
              [t("Status"), selected.lifeStatus, <GameIcon icon="game-icons:half-dead" />],
            ].map(([label, value, icon]) => (
              <div
                key={String(label)}
                style={{
                  minHeight: 42,
                  padding: "8px 2px",
                  borderBottom: `1px solid ${accent}24`,
                  display: "grid",
                  gridTemplateColumns: phone ? "minmax(0, 1fr)" : "105px minmax(0, 1fr)",
                  alignItems: "center",
                  gap: 10,
                }}
              >
                <strong style={{ color: C.muted, fontSize: "var(--fs-small)", display: "inline-flex", alignItems: "center", gap: 6 }}>
                  {icon}
                  {label}
                </strong>
                <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>
                  {label === t("Status") ? (
                    <StatusPill status={value ? String(value) : null} />
                  ) : label === t("Gender") && value ? (
                    <span
                      style={{
                        display: "inline-flex",
                        padding: "2px 7px",
                        borderRadius: 999,
                        color: value === "female" ? "#f9a8d4" : "#7dd3fc",
                        background: value === "female" ? "rgba(249,168,212,.16)" : "rgba(125,211,252,.16)",
                        fontWeight: 750,
                      }}
                    >
                      {String(value)[0]!.toUpperCase() + String(value).slice(1)}
                    </span>
                  ) : (
                    value || t("Not specified")
                  )}
                </span>
              </div>
            ))}
          </div>
          {selected.description || selected.backstory ? (
            <section style={{ marginTop: 24 }}>
              <h3>{t(selected.mortalType === "player_character" ? "Biography" : "Notes")}</h3>
              <div style={{ lineHeight: 1.65 }}>
                <MarkdownRichText sourceField="description" text={selected.description || selected.backstory || ""} binderId={data.binder.id} />
              </div>
            </section>
          ) : null}
<PlayerBinderBacklinks characterId={characterId} binderId={data.binder.id} targetId={selected.id} mortals={data.mortals} campaigns={data.campaigns} records={[...data.deities, ...data.places]} />
        </div>
      </article>
      <ImageLightbox src={lightboxSrc} alt={t("{{name}} portrait", { name: selected.name })} onClose={() => setLightboxSrc(null)} />
    </>
  );
}

/** The list of mortals, with its search, filters and sortable columns. */
export function PlayerBinderMortalList({ list, data, accent, compact, onOpen }: {
  list: MortalListState; data: PlayerBinder; accent: string; compact: boolean; onOpen: (id: string) => void;
}) {
  const t = useUiTranslation("playerUi");
  const { query, setQuery, filters, setFilters, filterOptions, sortKey, sortDir, toggleSort, sorted } = list;
  const [filtersOpen, setFiltersOpen] = useState(false);
  // Column/filter labels for mortal fields are looked up by key so the same
  // translated word is reused everywhere that field name is displayed
  // (table header, filter chip, filter dropdown).
  const fieldLabel = (key: keyof MortalFilters | "age"): string => {
    const labels: Record<keyof MortalFilters | "age", string> = {
      position: t("Position"),
      organization: t("Organization"),
      location: t("Location"),
      species: t("Species"),
      age: t("Age"),
      gender: t("Gender"),
      status: t("Status"),
    };
    return labels[key];
  };
  return (
    <>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 14, marginBottom: 12, ...(compact ? { flexWrap: "wrap" } : {}) }}>
        <h2 style={{ margin: 0, fontSize: "var(--fs-title)" }}>{t("Mortals")}</h2>
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("Search mortals…")}
          style={{
            width: compact ? "100%" : 300,
            maxWidth: compact ? "100%" : "45%",
            padding: "9px 12px",
            borderRadius: "var(--radius-ctrl)",
            border: `1px solid ${C.panelBorder}`,
            background: "rgba(0,0,0,.18)",
            color: C.text,
            font: "inherit",
          }}
        />
      </div>
      {compact ? <Button variant="ghost" aria-expanded={filtersOpen} style={{ minHeight: 44, marginBottom: 8 }} onClick={() => setFiltersOpen((open) => !open)}>{t("Filters")}</Button> : null}
      <div hidden={compact && !filtersOpen} style={{ display: compact && !filtersOpen ? "none" : "flex", gap: 7, flexWrap: "wrap", marginBottom: 14 }}>
        {(Object.keys(emptyFilters()) as Array<keyof MortalFilters>).map((key) => (
          <SearchableMultiFilter
            key={key}
            label={fieldLabel(key)}
            width={key === "organization" ? 175 : 150}
            selected={filters[key]}
            options={filterOptions[key].map((value) => ({ value, label: value[0]!.toUpperCase() + value.slice(1) }))}
            onAdd={(value) => setFilters((current) => ({ ...current, [key]: [...current[key], value] }))}
            theme={{ radius: 7, panelBorder: C.panelBorder, inputBg: C.bg, text: C.text, muted: C.muted }}
          />
        ))}
        {Object.values(filters).some((values) => values.length) ? (
          <button
            type="button"
            onClick={() => setFilters(emptyFilters())}
            style={{ border: 0, background: "transparent", color: accent, cursor: "pointer", font: "inherit", fontWeight: 750 }}
          >
            {t("Clear")}
          </button>
        ) : null}
      </div>
      <BinderFilterChips filters={filters} accent={accent} theme={C}
label={(key) => fieldLabel(key)}
style={{ marginBottom: 14 }}
removeLabel={(label, value) => t("Remove {{value1}} {{value2}} filter", { value1: label, value2: value })}
onRemove={(key, value) => setFilters((current) => ({ ...current, [key]: current[key].filter((item) => item !== value) }))} />
      <div style={{ border: `1px solid ${C.panelBorder}`, borderRadius: "var(--radius-panel)", overflowX: "auto", minWidth: 0, maxWidth: "100%" }}>
        <div style={{ minWidth: compact ? 0 : 1160 }}>
          {!compact && <BinderDataTableHeader
            gridTemplateColumns={MORTAL_COLUMNS}
            accent={accent}
            theme={{ text: C.text, muted: C.muted, border: C.panelBorder }}
            sortKey={sortKey}
            sortDir={sortDir}
            onSort={(key) => toggleSort(key as MortalSortKey)}
            columns={[
              ...(
                [
                  ["name", t("Name"), null],
                  ["position", fieldLabel("position"), <IconShield size={14} />],
                  ["organization", fieldLabel("organization"), <GameIcon icon="game-icons:organigram" size={14} />],
                  ["location", fieldLabel("location"), <GameIcon icon="game-icons:village" size={14} />],
                  ["species", fieldLabel("species"), <GameIcon icon="game-icons:dna1" size={14} />],
                  ["age", fieldLabel("age"), <GameIcon icon="game-icons:cake-slice" size={14} />],
                  ["gender", fieldLabel("gender"), <IconGender size={14} />],
                  ["status", fieldLabel("status"), <GameIcon icon="game-icons:half-dead" size={14} />],
                ] as Array<[MortalSortKey, string, React.ReactNode]>
              ).map(([key, label, icon]) => ({ key, label, icon, sortable: true })),
              { key: "visibility", label: "" },
            ]}
          />}
          {sorted.map((mortal) => {
            if (compact) return <BinderCompactCard key={mortal.id} theme={{ ...C, panelBorder: "rgba(255,255,255,.08)" }}
              title={mortal.name + (mortal.id === data.linkedMortalId ? ` ${t("(You)")}` : "")}
              onOpen={() => onOpen(mortal.id)}
              icon={<BinderDataTableThumbnail imageUrl={mortal.imageUrl} resolveUrl={(url) => resolveAssetUrl(url) ?? url} imageUpdatedAt={mortal.imageUpdatedAt} accent={accent} />}
              badge={<StatusPill status={mortal.lifeStatus} />}>
              {[mortal.position, mortal.organization, mortal.location, mortal.species].filter(Boolean).join(" · ")}
            </BinderCompactCard>;
            const genderColor = mortal.gender === "female" ? "#f9a8d4" : mortal.gender === "male" ? "#7dd3fc" : null;
            const cell = { color: C.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;
            return (
              <BinderDataTableRow
                key={mortal.id}
                onClick={() => onOpen(mortal.id)}
                gridTemplateColumns={MORTAL_COLUMNS}
                theme={{ text: C.text, muted: C.muted, border: C.panelBorder }}
              >
                <span style={{ ...cell, color: C.text, display: "flex", alignItems: "center", gap: 9, fontWeight: 750 }}>
                  <BinderDataTableThumbnail imageUrl={mortal.imageUrl} resolveUrl={(url) => resolveAssetUrl(url) ?? url} imageUpdatedAt={mortal.imageUpdatedAt} accent={accent} />
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{mortal.name}</span>
                  {mortal.id === data.linkedMortalId ? <small style={{ color: accent }}>{t("(You)")}</small> : null}
                </span>
                <span style={{ ...cell, display: "flex", gap: 6, alignItems: "center" }}>
                  {mortal.positionIcon ? <GameIcon icon={mortal.positionIcon} size={14} /> : <IconShield size={14} />}{" "}
                  {mortal.position || t("Not specified")}
                </span>
                <span style={{ ...cell, display: "flex", gap: 6, alignItems: "center" }}>
                  {mortal.organizationIcon ? (
                    <GameIcon icon={mortal.organizationIcon} size={14} />
                  ) : (
                    <GameIcon icon="game-icons:organigram" size={14} />
                  )}{" "}
                  {mortal.organization || t("Not specified")}
                </span>
                <span style={{ ...cell, display: "flex", gap: 6, alignItems: "center" }}>
                  <GameIcon icon="game-icons:village" size={14} />
                  {mortal.location || t("Not specified")}
                </span>
                <span style={cell}>{mortal.species || t("Not specified")}</span>
                <span style={cell}>{settingAge(mortal, data.binder.currentDateSort) ?? t("Not specified")}</span>
                <span>
                  {genderColor ? (
                    <span
                      style={{
                        display: "inline-flex",
                        padding: "2px 7px",
                        borderRadius: 999,
                        color: genderColor,
                        background: `${genderColor}29`,
                        fontSize: "var(--fs-small)",
                        fontWeight: 750,
                      }}
                    >
                      {mortal.gender === "female" ? t("Female") : t("Male")}
                    </span>
                  ) : (
                    <span style={{ color: "#ff5c65" }}>{t("Needs gender")}</span>
                  )}
                </span>
                <StatusPill status={mortal.lifeStatus} />
                <span />
              </BinderDataTableRow>
            );
          })}
          {!sorted.length ? <div style={{ padding: 48, textAlign: "center", color: C.muted }}>{t("No Mortals match the current filters.")}</div> : null}
        </div>
      </div>
    </>
  );
}
