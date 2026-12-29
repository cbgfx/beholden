import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import * as React from "react";
import { conditionLabel } from "@beholden/shared/domain";

import { theme } from "@/theme/theme";
import { conditionIconByKey } from "@beholden/shared/icons";
import type { ConditionInstance } from "@/domain/conditions";

import "@/views/CombatView/combatView.css";

type Props = {
  conditions: ConditionInstance[];
  onClick: () => void;
  concentrationSpell?: string | null;
};

export function HudConditionsStrip(props: Props) {
  const translateUi = useUiTranslation("dmUi");
  const rawConditions = Array.isArray(props.conditions) ? props.conditions : [];
  if (!rawConditions.length) return null;

  const conditionSummary = rawConditions.map(({ key }) => (
    key === "concentration" && props.concentrationSpell
      ? `${conditionLabel(key)}: ${props.concentrationSpell}`
      : conditionLabel(key)
  )).join(", ");
  const editLabel = `${translateUi("Edit conditions")}: ${conditionSummary}`;

  return (
    <button
      type="button"
      onClick={props.onClick}
      title={editLabel}
      aria-label={editLabel}
      className="cvCondStrip"
      style={
        {
          "--cv-panelBorder": theme.colors.panelBorder,
          "--cv-panelBg": theme.colors.panelBg,
          "--cv-bg": theme.colors.bg,
          "--cv-muted": theme.colors.muted,
          "--cv-condIconColor": theme.colors.text
        } as React.CSSProperties
      }
    >
      {rawConditions.map((cond, idx) => {
        const key = String(cond?.key ?? "");
        const CondIcon = Object.hasOwn(conditionIconByKey, key)
          ? conditionIconByKey[key as keyof typeof conditionIconByKey]
          : undefined;
        const hexAbility = typeof cond.hexAbility === "string"
          ? cond.hexAbility.toUpperCase()
          : null;
        const label = conditionLabel(key);

        return (
          <span
            key={`${key}-${cond?.casterId ?? ""}-${idx}`}
            className={`cvCondChip${hexAbility || !CondIcon ? " cvCondChipWithLabel" : ""}`}
            title={`${conditionLabel(key)}${hexAbility ? ` · ${hexAbility}` : ""}`}
          >
            {CondIcon ? <CondIcon size={14} /> : <span className="cvCondName">{label}</span>}
            {hexAbility ? <span className="cvCondAbility">{hexAbility}</span> : null}
          </span>
        );
      })}

    </button>
  );
}
