import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { theme } from "@/theme/theme";
import { IconButton } from "@/ui/IconButton";
import { IconINPC, IconMonster, IconPencil, IconPlayer, IconTrash, IconWorldAction } from "@/icons";
import { resolveAssetUrl } from "@/services/api";

import { CreatureBranch } from "@/views/CampaignView/components/CreatureBranch";
import type { CombatantVM } from "@/views/CampaignView/panels/EncounterRosterPanel/utils";
import { formatCombatantMeta } from "@/views/CampaignView/panels/EncounterRosterPanel/utils";

export function EncounterRosterList(props: {
  combatants: CombatantVM[];
  onEditCombatant: (combatantId: string) => void;
  onRemoveCombatant: (combatantId: string) => void;
}) {
  const translateUi = useUiTranslation("dmUi");
  return (
    <div style={{ display: "grid", gap: 2 }}>
      {props.combatants.map((c, index) => {
        const isPlayer = c.baseType === "player";
        const isINpc = c.baseType === "inpc";
        const isWorld = c.baseType === "world";

        const iconColor = isWorld
          ? theme.colors.accentWarning
          : isPlayer
          ? theme.colors.blue
          : c.friendly
            ? theme.colors.green
            : theme.colors.red;

        const icon = isWorld ? <IconWorldAction /> : isPlayer ? <IconPlayer /> : isINpc ? <IconINPC /> : <IconMonster />;
        const meta = formatCombatantMeta(c);
        const imageUrl = resolveAssetUrl(c.imageUrl);

        return (
          <div
            key={c.id}
            className="dm-interactive-row"
            style={{
              display: "grid",
              gridTemplateColumns: "1fr auto",
              gap: 6,
              fontSize: "var(--fs-medium)",
              alignItems: "center",
              padding: "5px 6px",
              ...(c.isChild ? { position: "relative", marginLeft: 40 } : {}),
            }}
          >
            {c.isChild ? <CreatureBranch isLast={!props.combatants[index + 1]?.isChild} gap={2} left={-19} /> : null}
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 750 }}>
                <span style={{
                  color: iconColor, display: "inline-flex", alignItems: "center",
                  width: 20, height: 20, borderRadius: 4, overflow: "hidden", flexShrink: 0,
                }}>
                  {imageUrl
                    ? <img src={imageUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                    : icon
                  }
                </span>
                <span>{c.label}</span>
              </div>
              {meta ? (
                <div style={{ color: theme.colors.muted, fontSize: "var(--fs-small)" }}>{meta}</div>
              ) : null}
            </div>

            <div className="rosterRowActions" style={{ display: "flex", gap: 4, justifyContent: "flex-end" }}>
              <IconButton title={translateUi("Edit")} variant="ghost" onClick={() => props.onEditCombatant(c.id)}>
                <IconPencil size={14} />
              </IconButton>
              <IconButton title={translateUi("Remove")} variant="ghost" onClick={() => props.onRemoveCombatant(c.id)}>
                <IconTrash />
              </IconButton>
            </div>
          </div>
        );
      })}
      {!props.combatants.length ? <div style={{ color: theme.colors.muted }}>{translateUi("No combatants yet.")}</div> : null}
    </div>
  );
}
