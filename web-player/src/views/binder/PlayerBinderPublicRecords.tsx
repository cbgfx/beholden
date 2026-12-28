import { useMemo } from "react";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { LocationMap } from "@beholden/shared/ui/LocationMap";
import { ReferencedMarkdown as MarkdownRichText } from "@beholden/shared/ui/ReferencedMarkdown";
import { C } from "@/lib/theme";
import { PlayerBinderBacklinks } from "./PlayerBinderBacklinks";
import { PublicPlaceIcon, versionedPortraitUrl } from "./PlayerBinderParts";
import type { PlayerBinder, PublicRecord } from "./playerBinderTypes";

type PublicSection = "deities" | "places";

/** One deity or place. */
export function PlayerBinderPublicRecordDetail({ record: selectedPublicRecord, section, characterId, data, accent, compact, onBack }: {
  record: PublicRecord; section: PublicSection; characterId: string; data: PlayerBinder; accent: string; compact: boolean; onBack: () => void;
}) {
  const t = useUiTranslation("playerUi");
  return (
    <>
      <h2 style={{ margin: "0 0 18px", fontSize: "var(--fs-hero)" }}>
        {section === "deities" ? t("Deities") : t("Places")}
      </h2>
      <button
        type="button"
        onClick={onBack}
        style={{ border: 0, padding: 0, marginBottom: 18, background: "transparent", color: C.muted, cursor: "pointer", font: "inherit" }}
      >
        {"← "}
        {section === "deities" ? t("All Deities") : t("All Places")}
      </button>
      <article style={{ border: `1px solid ${accent}55`, borderRadius: "var(--radius-panel)", background: C.panelBg, overflow: "hidden" }}>
        <div style={{ height: 4, background: accent }} />
        <div style={{ padding: 24, display: "grid", gap: 26, maxWidth: 1240 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 18, ...(compact ? { flexWrap: "wrap" } : {}) }}>
            {selectedPublicRecord.type === "deity" ? (
              <div
                style={{
                  width: 84,
                  height: 84,
                  border: `1px dashed ${accent}55`,
                  borderRadius: "var(--radius-ctrl)",
                  overflow: "hidden",
                  background: `${accent}12`,
                  flex: "0 0 auto",
                }}
              >
                {selectedPublicRecord.imageUrl ? (
                  <img
                    src={versionedPortraitUrl(selectedPublicRecord.imageUrl, selectedPublicRecord.imageUpdatedAt)}
                    alt={`${selectedPublicRecord.name} portrait`}
                    style={{ width: "100%", height: "100%", objectFit: "cover" }}
                  />
                ) : null}
              </div>
            ) : (
              <span style={{ width: 54, height: 54, display: "grid", placeItems: "center", color: accent }}>
                <PublicPlaceIcon record={selectedPublicRecord} size={34} />
              </span>
            )}
            <h2 style={{ margin: 0, fontSize: "calc(var(--fs-hero) * .9)" }}>{selectedPublicRecord.name}</h2>
          </div>
          {selectedPublicRecord.type === "deity" ? (
            <section>
              <div style={{ color: C.muted, fontSize: "var(--fs-small)", fontWeight: 750, textTransform: "uppercase", letterSpacing: ".06em" }}>
                {t("Rank")}
              </div>
              <div
                style={{
                  marginTop: 9,
                  width: "min(280px,100%)",
                  padding: "10px 12px",
                  border: `1px solid ${C.panelBorder}`,
                  borderRadius: "var(--radius-ctrl)",
                  background: "rgba(0,0,0,.18)",
                  color:
                    selectedPublicRecord.rank === "Greater God"
                      ? "#3b82f6"
                      : selectedPublicRecord.rank === "Lesser God"
                        ? "#e5484d"
                        : selectedPublicRecord.rank === "Overpower"
                          ? "#30a46c"
                          : C.muted,
                  fontWeight: 800,
                }}
              >
                {selectedPublicRecord.rank ?? t("Not specified")}
              </div>
            </section>
          ) : null}
          {selectedPublicRecord.type === "location" && selectedPublicRecord.mapUpdatedAt ? <LocationMap
            key={selectedPublicRecord.id}
            name={selectedPublicRecord.name}
            endpoint={`/api/binders/${data.binder.id}/locations/${selectedPublicRecord.id}/map`}
            updatedAt={selectedPublicRecord.mapUpdatedAt}
          /> : null}
          <section>
            <div
              style={{
                color: C.muted,
                fontSize: "var(--fs-small)",
                fontWeight: 750,
                textTransform: "uppercase",
                letterSpacing: ".06em",
                marginBottom: 12,
              }}
            >
              {t("Description")}
            </div>
            <div style={{ minHeight: 72, padding: "8px 9px", color: selectedPublicRecord.description ? C.text : C.muted, lineHeight: 1.55 }}>
              {selectedPublicRecord.description ? (
                <MarkdownRichText sourceField="description" text={selectedPublicRecord.description} binderId={data.binder.id} />
              ) : (
                t("No description yet.")
              )}
            </div>
          </section>
          {selectedPublicRecord.type === "deity" ? (
            <section>
              <div style={{ color: C.muted, fontSize: "var(--fs-small)", fontWeight: 750, textTransform: "uppercase", letterSpacing: ".06em" }}>
                {t("Domains")}
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 9 }}>
                {selectedPublicRecord.domains?.length ? (
                  selectedPublicRecord.domains.map((domain) => (
                    <span
                      key={domain}
                      style={{
                        padding: "5px 11px",
                        borderRadius: 999,
                        border: `1px solid ${accent}4d`,
                        background: `${accent}24`,
                        fontSize: "var(--fs-small)",
                      }}
                    >
                      {domain}
                    </span>
                  ))
                ) : (
                  <span style={{ color: C.muted }}>{t("Not specified")}</span>
                )}
              </div>
            </section>
          ) : selectedPublicRecord.parentName ? (
            <section>
              <div style={{ color: C.muted, fontSize: "var(--fs-small)", fontWeight: 750, textTransform: "uppercase", letterSpacing: ".06em" }}>
                {t("Parent")}
              </div>
              <div style={{ marginTop: 7 }}>{selectedPublicRecord.parentName}</div>
            </section>
          ) : null}
          <PlayerBinderBacklinks characterId={characterId} binderId={data.binder.id} targetId={selectedPublicRecord.id} mortals={data.mortals} campaigns={data.campaigns} records={[...data.deities, ...data.places]} />
        </div>
      </article>
    </>
  );
}

export function PlayerBinderPublicRecordList({ section, data, accent, compact, query, setQuery, onOpen }: {
  section: PublicSection; data: PlayerBinder; accent: string; compact: boolean;
  query: string; setQuery: (query: string) => void; onOpen: (id: string) => void;
}) {
  const t = useUiTranslation("playerUi");
  const filteredPublicRecords = useMemo(() => {
    const records = section === "deities" ? data.deities : data.places;
    const needle = query.trim().toLowerCase();
    return records.filter((record) => !needle || record.name.toLowerCase().includes(needle)
      || record.rank?.toLowerCase().includes(needle)
      || record.parentName?.toLowerCase().includes(needle)
      || record.domains?.some((domain) => domain.toLowerCase().includes(needle)));
  }, [data.deities, data.places, query, section]);
  return (
    <>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 14, marginBottom: 14, ...(compact ? { flexWrap: "wrap" } : {}) }}>
        <h2 style={{ margin: 0 }}>{section === "deities" ? t("Deities") : t("Places")}</h2>
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={
            section === "deities" ? t("Search deities…") : t("Search places…")
          }
          style={{
            width: compact ? "100%" : 360,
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
      <div style={{ border: `1px solid ${C.panelBorder}`, borderRadius: "var(--radius-panel)", overflow: "hidden" }}>
        {!compact && <div
          style={{
            display: "grid",
            gridTemplateColumns: section === "deities" ? "minmax(220px,1fr) minmax(300px,2fr) 150px" : "minmax(240px,1.2fr) 150px minmax(220px,1fr)",
            gap: 12,
            padding: "12px 15px",
            background: `${accent}14`,
            borderBottom: "1px solid rgba(255,255,255,.09)",
            fontWeight: 750,
          }}
        >
          <span style={{ color: accent }}>{t("Name")} ▲</span>
          <span>{section === "deities" ? t("Domains") : t("Type")}</span>
          <span>{section === "deities" ? t("Rank") : t("Parent")}</span>
        </div>}
        {filteredPublicRecords.map((record) => (
          <button
            key={record.id}
            type="button"
            onClick={() => onOpen(record.id)}
            style={{
              width: "100%",
              display: "grid",
              gridTemplateColumns:
                compact ? "minmax(0,1fr)" : section === "deities" ? "minmax(220px,1fr) minmax(300px,2fr) 150px" : "minmax(240px,1.2fr) 150px minmax(220px,1fr)",
              gap: 12,
              alignItems: "center",
              padding: "13px 15px",
              border: 0,
              borderBottom: "1px solid rgba(255,255,255,.08)",
              background: "transparent",
              color: C.text,
              textAlign: "left",
              cursor: "pointer",
              font: "inherit",
            }}
          >
            <span style={{ minWidth: 0, display: "flex", alignItems: "center", gap: 10, fontWeight: 750 }}>
              {record.imageUrl ? (
                <img
                  src={versionedPortraitUrl(record.imageUrl, record.imageUpdatedAt)}
                  alt=""
                  style={{ width: 38, height: 38, borderRadius: 6, objectFit: "cover", flex: "0 0 auto" }}
                />
              ) : record.type === "deity" ? (
                <span style={{ width: 38, height: 38, borderRadius: 6, background: `${accent}1f`, flex: "0 0 auto" }} />
              ) : (
                <span style={{ width: 38, height: 38, display: "grid", placeItems: "center", color: accent, flex: "0 0 auto" }}>
                  <PublicPlaceIcon record={record} />
                </span>
              )}
              <span style={compact ? { overflowWrap: "anywhere", minWidth: 0 } : { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{record.name}</span>
            </span>
            <span style={{ color: C.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {section === "deities"
                ? record.domains?.join(", ") || t("Not specified")
                : record.type === "poi"
                  ? t("Point of Interest")
                  : record.type[0]!.toUpperCase() + record.type.slice(1)}
            </span>
            <span
              style={{
                color:
                  section === "deities" && record.rank === "Greater God"
                    ? "#3b82f6"
                    : section === "deities" && record.rank === "Lesser God"
                      ? "#e5484d"
                      : section === "deities" && record.rank === "Overpower"
                        ? "#30a46c"
                        : C.muted,
                fontWeight: section === "deities" ? 800 : 500,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {section === "deities" ? (record.rank ?? t("Not specified")) : (record.parentName ?? t("Not specified"))}
            </span>
          </button>
        ))}
        {!filteredPublicRecords.length ? (
          <div style={{ padding: 48, textAlign: "center", color: C.muted }}>
            {section === "deities" ? t("No deities match your search.") : t("No places match your search.")}
          </div>
        ) : null}
      </div>
    </>
  );
}
