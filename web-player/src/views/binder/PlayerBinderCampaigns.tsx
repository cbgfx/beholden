import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { ReferencedMarkdown as MarkdownRichText } from "@beholden/shared/ui/ReferencedMarkdown";
import { IconCampaign } from "@/icons";
import { C } from "@/lib/theme";
import { SectionTitle } from "@/ui/SectionTitle";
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
        className="player-binder-back"
      >
        {"← "}
        {t("All Campaigns")}
      </button>
      <article className="player-binder-record">
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <span className="player-binder-icon" aria-hidden><IconCampaign size={22} /></span>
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
        <section>
          <SectionTitle color={accent}>{t("Campaign Story")}</SectionTitle>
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
      <h2 style={{ margin: "0 0 10px", fontSize: "var(--fs-title)" }}>{t("Campaigns")}</h2>
      <div className="player-binder-table" style={{ display: "grid", padding: 6 }}>
        {data.campaigns.map((campaign) => (
          <button
            key={campaign.id}
            type="button"
            onClick={() => onOpen(campaign.id)}
            className="character-hover-row"
            style={{
              padding: "8px 10px",
              border: 0,
              background: "transparent",
              color: C.text,
              textAlign: "left",
              cursor: "pointer",
              font: "inherit",
              fontWeight: 750,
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
