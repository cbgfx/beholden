import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import type { PlayerCreatureDto } from "@beholden/shared/api";
import { IconHeart, IconMonster, IconPlus, IconShield } from "@/icons";
import { theme, withAlpha } from "@/theme/theme";
import { CreatureBranch } from "@/views/CampaignView/components/CreatureBranch";
import { IconButton } from "@/ui/IconButton";

/** A creature from a player's sheet, hanging under that player's row in the encounter builder. */
export function PlayerCreatureRow({ creature, ownerName, isLast, alreadyIn, onAdd }: {
  creature: PlayerCreatureDto;
  ownerName: string;
  /** The line down from the owner ends at the last creature. */
  isLast: boolean;
  alreadyIn: boolean;
  onAdd: () => void;
}) {
  const translateUi = useUiTranslation("dmUi");
  const color = creature.hpCurrent > 0 ? theme.colors.green : theme.colors.muted;
  const stat = { display: "inline-flex", alignItems: "center", gap: 4, fontWeight: 900, fontVariantNumeric: "tabular-nums" } as const;
  return (
    <div
      role="group"
      aria-label={translateUi("{{creature}}, creature of {{owner}}", { creature: creature.name, owner: ownerName })}
      style={{ position: "relative", display: "flex", minWidth: 0, marginLeft: 22, paddingLeft: 18 }}
    >
      <CreatureBranch isLast={isLast} gap={5} />
      <div style={{
        flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 8, padding: "5px 9px",
        borderRadius: 8, border: `1px solid ${withAlpha(theme.colors.panelBorder, 0.8)}`, background: withAlpha(theme.colors.shadowColor, 0.1),
      }}>
        <span style={{ flex: "0 0 auto", display: "inline-flex", color }}><IconMonster size={16} /></span>
        <div style={{ flex: "1 1 0", minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          <span style={{ fontWeight: 800, color: creature.hpCurrent > 0 ? theme.colors.text : theme.colors.muted }}>{creature.name}</span>
          {creature.label ? <span style={{ color: theme.colors.muted, fontSize: "var(--fs-small)", marginLeft: 6 }}>{creature.label}</span> : null}
        </div>
        <span style={stat}><IconShield size={12} style={{ opacity: 0.55, color: theme.colors.muted }} />{creature.ac}</span>
        <span style={stat}><IconHeart size={12} style={{ opacity: 0.55, color: theme.colors.muted }} />{creature.hpCurrent}/{creature.hpMax}</span>
        <IconButton
          title={alreadyIn ? translateUi("Already in encounter") : translateUi("Add {{value1}} to encounter", { value1: creature.name })}
          onClick={onAdd}
          disabled={alreadyIn}
          variant="ghost"
          size="sm"
        >
          <IconPlus />
        </IconButton>
      </div>
    </div>
  );
}
