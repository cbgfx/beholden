import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { ReferencedMarkdown as MarkdownRichText } from "@beholden/shared/ui/ReferencedMarkdown";
import { IconCampaign } from "@/icons";
import { C } from "@/lib/theme";
import type { BinderCampaign, PlayerBinder } from "./playerBinderTypes";

/** One campaign and its story. */
export function PlayerBinderCampaignDetail({ campaign: selectedCampaign, data, accent, onBack }: {
  campaign: BinderCampaign; data: PlayerBinder; accent: string; onBack: () => void;
}) {
  const t = useUiTranslation("playerUi");
  return (
    <>
      <button
        type="button"
        onClick={onBack}
        style={{ border: 0, padding: 0, marginBottom: 18, background: "transparent", color: C.muted, cursor: "pointer", font: "inherit" }}
      >
        {"← "}
        {t("All Campaigns")}
      </button>
      <article style={{ maxWidth: 1180, padding: "6px 4px 60px" }}>
        <div style={{ display: "flex", gap: 13, alignItems: "center", marginBottom: 28 }}>
          <IconCampaign size={38} />
          <div>
            <div style={{ color: C.muted, fontSize: "var(--fs-small)", textTransform: "uppercase", fontWeight: 750 }}>
              {t("Campaign")}
            </div>
            <div style={{ color: accent, marginTop: 3 }}>
              {selectedCampaign.currentDate
                ? t("Current date: {{date}}", { date: selectedCampaign.currentDate })
                : t("Current Date")}
            </div>
          </div>
        </div>
        <section style={{ paddingTop: 20, borderTop: `1px solid ${accent}2e` }}>
          <h2>{t("Campaign Story")}</h2>
          <div style={{ lineHeight: 1.65, color: selectedCampaign.story ? C.text : C.muted }}>
            {selectedCampaign.story ? (
              <MarkdownRichText sourceField="campaign_story" text={selectedCampaign.story} binderId={data.binder.id} />
            ) : (
              t("No campaign story yet.")
            )}
          </div>
        </section>
      </article>
    </>
  );
}

export function PlayerBinderCampaignList({ data, onOpen }: { data: PlayerBinder; onOpen: (id: string) => void }) {
  const t = useUiTranslation("playerUi");
  return (
    <>
      <h2 style={{ marginTop: 0 }}>{t("Campaigns")}</h2>
      <div style={{ display: "grid", gap: 8 }}>
        {data.campaigns.map((campaign) => (
          <button
            key={campaign.id}
            type="button"
            onClick={() => onOpen(campaign.id)}
            style={{
              padding: "14px 16px",
              border: `1px solid ${C.panelBorder}`,
              borderRadius: "var(--radius-ctrl)",
              background: "rgba(255,255,255,.025)",
              color: C.text,
              textAlign: "left",
              cursor: "pointer",
              font: "inherit",
              fontWeight: 800,
            }}
          >
            {campaign.name}
            <span style={{ display: "block", marginTop: 4, color: C.muted, fontSize: "var(--fs-small)", fontWeight: 500 }}>
              {campaign.currentDate ? t("Current date: {{date}}", { date: campaign.currentDate }) : t("Current Date")}
            </span>
          </button>
        ))}
      </div>
    </>
  );
}
