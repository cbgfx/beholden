import { monsterRowPath } from "@beholden/shared/domain/compendium/monsterPath";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import * as React from "react";
import { theme, withAlpha } from "@/theme/theme";
import { Button } from "@/ui/Button";
import type { AddMonsterOptions } from "@/domain/types/domain";
import type { CompendiumMonsterRow, AttackOverridesByMonsterId } from "@/views/CampaignView/monsterPicker/types";
import { formatCr, parseLeadingNumberLoose } from "@beholden/shared/domain/monsters";
import { QtyStepper } from "@/views/CampaignView/monsterPicker/components/QtyStepper";

export function MonsterRow(props: {
  row: CompendiumMonsterRow;
  compact?: boolean;
  active: boolean;
  qty: number;
  onSelect: () => void;
  onChangeQty: (n: number) => void;
  labelBase: string;
  acRaw: string;
  acDetail: string;
  hpRaw: string;
  hpDetail: string;
  friendly: boolean;
  attackOverridesById: AttackOverridesByMonsterId;
  onSetLabelBase: (s: string) => void;
  onAddMonster: (monsterId: string, qty: number, opts?: AddMonsterOptions) => void;
}) {
  const translateUi = useUiTranslation("dmUi");
  const m = props.row;
  const [showAddedFeedback, setShowAddedFeedback] = React.useState(false);
  const feedbackTimerRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    return () => {
      if (feedbackTimerRef.current != null) {
        window.clearTimeout(feedbackTimerRef.current);
        feedbackTimerRef.current = null;
      }
    };
  }, []);

  const triggerAddedFeedback = React.useCallback(() => {
    setShowAddedFeedback(true);
    if (feedbackTimerRef.current != null) window.clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = window.setTimeout(() => {
      setShowAddedFeedback(false);
      feedbackTimerRef.current = null;
    }, 500);
  }, []);

  return (
    <div
      onClick={props.onSelect}
      role="button" tabIndex={0} aria-label={m.name}
      onKeyDown={(event) => { if (event.target !== event.currentTarget) return; if (event.key === "Enter" || event.key === " ") { event.preventDefault(); props.onSelect(); } }}
      style={{
        height: props.compact ? 158 : 94,
        minWidth: 0,
        padding: 10,
        boxSizing: "border-box",
        borderRadius: theme.radius.control,
        borderBottom: `1px solid ${withAlpha(theme.colors.panelBorder, 0.5)}`,
        background: props.active ? "color-mix(in srgb, var(--campaign-accent, var(--accent)) 18%, transparent)" : "transparent",
        cursor: "pointer",
        display: "grid",
        gridTemplateColumns: props.compact ? "minmax(0, 1fr)" : "minmax(0, 1fr) auto",
        gap: 5,
        alignItems: "center",
      }}
    >
      <div style={{ minWidth: 0 }}>
        <div style={{ color: theme.colors.text, fontWeight: 750, whiteSpace: props.compact ? "normal" : "nowrap", overflow: "hidden", textOverflow: "ellipsis", overflowWrap: "anywhere", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}>{m.name}</div>
        <div style={{ color: theme.colors.muted, fontSize: "var(--fs-medium)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {translateUi("CR {{value1}}", { value1: formatCr(m.cr) })}
          {m.type ? ` - ${m.type}` : ""}
          {m.environment ? ` - ${m.environment}` : ""}
        </div>
      </div>

      <div style={{ display: "flex", gap: 4, alignItems: "center", justifyContent: "space-between", minWidth: 0 }}>
        <QtyStepper value={props.qty} onChange={props.onChangeQty} />
        <Button
          type="button"
          disabled={showAddedFeedback}
          onClick={(e: React.MouseEvent<HTMLButtonElement>) => {
            e.preventDefault();
            e.stopPropagation();
            triggerAddedFeedback();

            const acNum = parseLeadingNumberLoose(props.acRaw);
            const hpNum = parseLeadingNumberLoose(props.hpRaw);

            props.onAddMonster(m.id, props.qty, {
              ruleset: m.ruleset,
              labelBase: props.labelBase,
              ac: Number.isFinite(acNum) ? acNum : undefined,
              acDetails: props.acDetail.trim() || undefined,
              hpMax: Number.isFinite(hpNum) ? hpNum : undefined,
              hpDetails: props.hpDetail.trim() || undefined,
              friendly: props.friendly,
              attackOverrides: props.attackOverridesById[monsterRowPath(m)],
            });
          }}
        >
          {showAddedFeedback ? translateUi("Added") : translateUi("Add")}
        </Button>
      </div>
    </div>
  );
}
