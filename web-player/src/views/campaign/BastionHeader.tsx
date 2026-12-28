import { C, withAlpha } from "@/lib/theme";
import { IconBastions } from "@beholden/shared/icons";
import { HeaderActionLink } from "@beholden/shared/ui";
import type { PlayerBastion as Bastion } from "@beholden/shared/api/bastions";
import { useUiTranslation } from "@beholden/shared/i18n";

export function BastionHeader({
  bastion,
  campaignId,
  playerSpecialUsed,
  ownSpecialSlots,
  hirelingsTotal,
  defendersTotal,
  saving,
  saveMessage,
}: {
  bastion: Bastion;
  campaignId: string | undefined;
  playerSpecialUsed: number;
  ownSpecialSlots: number;
  hirelingsTotal: number;
  defendersTotal: number;
  saving: boolean;
  saveMessage: { text: string; ok: boolean } | null;
}) {
  const t = useUiTranslation("playerUi");
  return (
    <>
      <HeaderActionLink to={campaignId ? `/campaigns/${campaignId}` : "/"} color={C.muted} padding="0 0 20px" borderRadius={0} fontSize="var(--fs-small)">
        {"<- "}{t("Back to Campaign")}
      </HeaderActionLink>

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          gap: 16,
          marginBottom: 20,
          padding: "14px 16px 18px",
          borderRadius: "var(--radius-panel)",
          border: `1px solid ${C.panelBorder}`,
          background: C.panelBg,
        }}
      >
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 8 }}>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: 40,
                height: 40,
                borderRadius: "var(--radius-ctrl)",
                border: `1px solid ${C.panelBorder}`,
                background: withAlpha(C.colorGold, 0.1),
                color: C.colorGold,
                flexShrink: 0,
              }}
            >
              <IconBastions size={22} />
            </span>
            <h1 style={{ margin: 0, fontSize: "var(--fs-hero)", fontWeight: 900, overflowWrap: "anywhere" }}>{bastion.name}</h1>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
            <span style={{ fontSize: "var(--fs-small)", color: C.muted }}>{t("Level {{level}}", { level: bastion.level })}</span>
            <span style={{ fontSize: "var(--fs-small)", color: C.muted }}>|</span>
            <span style={{ fontSize: "var(--fs-small)", color: C.muted }}>{t("Slots {{used}}/{{total}}", { used: playerSpecialUsed, total: ownSpecialSlots })}</span>
            <span style={{ fontSize: "var(--fs-small)", color: C.muted }}>|</span>
            <span style={{ fontSize: "var(--fs-small)", color: C.muted }}>{t("Hirelings {{count}}", { count: hirelingsTotal })}</span>
            <span style={{ fontSize: "var(--fs-small)", color: C.muted }}>|</span>
            <span style={{ fontSize: "var(--fs-small)", color: C.muted }}>
              {t("Defenders {{total}} ({{armed}} armed / {{unarmed}} unarmed)", { total: defendersTotal, armed: bastion.defendersArmed ?? 0, unarmed: bastion.defendersUnarmed ?? 0 })}
            </span>
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexShrink: 0 }}>
          {saving && <span style={{ fontSize: "var(--fs-tiny)", color: C.muted, opacity: 0.6 }}>{t("Saving...")}</span>}
          {!saving && saveMessage && (
            <span style={{ fontSize: "var(--fs-tiny)", color: saveMessage.ok ? C.muted : C.colorPinkRed }}>
              {saveMessage.text}
            </span>
          )}
        </div>
      </div>
    </>
  );
}
