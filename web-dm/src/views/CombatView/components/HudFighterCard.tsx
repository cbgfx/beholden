import { IconHeart, IconShield } from "@/icons";
import { HealthBar } from "@beholden/shared/ui";
import { combatantIconColor } from "@/views/CombatView/utils/combatantColors";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import * as React from "react";

import { theme, withAlpha } from "@/theme/theme";
import { HudConditionsStrip } from "@/views/CombatView/components/HudConditionsStrip";
import { getHudHp, getHudHpFill, getHudNames } from "@/views/CombatView/utils/hud";
import type { EncounterActor, CampaignCharacter } from "@/domain/types/domain";

import "@/views/CombatView/combatView.css";

type Role = "active" | "target";

type Props = {
  combatant: EncounterActor | null;
  role: Role;
  playersById: Record<string, CampaignCharacter>;
  renderCombatantIcon: (c: EncounterActor | null) => React.ReactNode;
  activeId: string | null;
  targetId: string | null;
  onOpenConditions: (combatantId: string, role: Role, casterId: string | null) => void;
};

/**
 * Combat HUD fighter card ("fighting game" style) shown above the 3-column layout.
 * View orchestrates state; this component only renders.
 */
export function HudFighterCard(props: Props) {
  const translateUi = useUiTranslation("dmUi");
  const c = props.combatant;
  const names = React.useMemo(() => getHudNames(c, props.playersById), [c, props.playersById]);
  const { hpCurrent, hpMax, tempHp } = React.useMemo(() => getHudHp(c), [c]);

  const rawConditions = c?.conditions ?? [];

  const hpFill = getHudHpFill(hpCurrent / hpMax);

  const isSelfTarget =
    props.role === "target" &&
    props.targetId != null &&
    props.activeId != null &&
    String(props.targetId) === String(props.activeId);

  const player = c?.baseType === "player" ? props.playersById[c.baseId] : null;
  const isConcentrating = rawConditions.some((condition) => condition.key === "concentration");
  const concentrationSpell = isConcentrating ? player?.concentrationSpell ?? null : null;

  const isDead = (c?.hpCurrent ?? 1) <= 0;
  const portraitAccent = c ? combatantIconColor(c, isDead) : theme.colors.muted;
  const roleAccent = props.role === "target" ? theme.colors.accentPrimary : portraitAccent;
  const roleLabel = isSelfTarget ? "SELF" : props.role === "active" ? "ACTIVE" : "TARGET";

  const { activeId, onOpenConditions, role } = props;

  const openHudConditions = React.useCallback(() => {
    const id = c?.id ?? null;
    if (!id) return;
    const casterId = role === "active" ? id : (activeId ? String(activeId) : null);
    onOpenConditions(id, role, casterId);
  }, [c, role, activeId, onOpenConditions]);

  if (!c) {
    return <div className="cvHudCard cvHudEmpty">
      <div style={{ fontWeight: 900 }}>{translateUi(props.role === "target" ? "No target selected" : "No active combatant")}</div>
    </div>;
  }

  return (
    <div
      className={`cvHudCard cvHudCard--${props.role}`}
      style={
        {
          "--cv-roleAccent": roleAccent,
          "--cv-panelBg": theme.colors.panelBg,
          "--cv-panelBorder": theme.colors.panelBorder,
          "--cv-bg": theme.colors.bg,
          "--cv-text": isDead ? theme.colors.muted : theme.colors.text,
          "--cv-muted": theme.colors.muted,
          "--cv-accent": theme.colors.accentHighlight,
          "--cv-portraitAccent": portraitAccent,
        } as React.CSSProperties
      }
    >
      <div className="cvHudTopRow">
        {/* Icon + hex backing for extra oomph */}
        <div className="cvHudPortraitWrap">
          <svg
            viewBox="0 0 100 100"
            className="cvHudPortraitHex"
            aria-hidden
          >
            <polygon
              points="50 4, 91 27, 91 73, 50 96, 9 73, 9 27"
              fill={withAlpha(portraitAccent, 0.13)}
              stroke={withAlpha(portraitAccent, 0.8)}
              strokeWidth="5"
              strokeLinejoin="round"
            />
          </svg>

          <div className="cvHudPortraitIcon">
            {props.renderCombatantIcon(c)}
          </div>
        </div>

        <div className="cvHudNames">
          <div className="cvHudBadgeRow">
            <span
              className="cvHudBadge"
              title={props.role === "active" ? translateUi("Active") : isSelfTarget ? translateUi("Self target") : translateUi("Target")}
            >
              {roleLabel}
            </span>
          </div>

          <div
            title={names.primary}
            className="cvHudPrimaryName"
          >
            {names.primary} &nbsp;
            {names.secondary ? (
              <span
                title={names.secondary}
                className="cvHudSecondaryName"
              >
                {names.secondary}
              </span>
            ) : null}
          </div>
        </div>
      </div>

      <div className="cvHudHpRow">
        <div className="cvHudHpText">
          <span className="cvHudStat" title={translateUi("Armor Class")}>
            <IconShield size={16} title={translateUi("Armor Class")} />
            {Math.max(0, Number(c.ac ?? 0) + Number(c.overrides?.acBonus ?? 0))}
          </span>
          <span className="cvHudStat">
            <IconHeart size={16} title={translateUi("HP")} />
            {Math.max(0, Math.floor(hpCurrent))} / {Math.max(1, Math.floor(hpMax))}
            {tempHp > 0 && <span className="cvHudTempText">+{Math.floor(tempHp)}</span>}
          </span>
        </div>
        <HudConditionsStrip
          conditions={rawConditions}
          concentrationSpell={concentrationSpell}
          onClick={openHudConditions}
        />
      </div>
      <HealthBar
        ariaLabel={translateUi("HP")}
        current={hpCurrent}
        max={hpMax}
        temp={tempHp}
        trackColor={theme.colors.panelBorder}
        fillColor={hpFill}
        tempColor={theme.colors.accentHighlight}
      />
    </div>
  );
}
