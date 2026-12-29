import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { useNavigate } from "react-router-dom";
import { theme } from "@/theme/theme";
import { Button } from "@/ui/Button";
import { IconButton } from "@/ui/IconButton";
import { IconChest, IconDice, IconNotes, IconSpells, IconUndo } from "@/icons";
import { useIsNarrow } from "@/hooks/useIsNarrow";

type Props = {
  onUndo?: () => void;
  undoAvailable?: boolean;
  undoBusy?: boolean;
  backTo: string;
  backTitle?: string;
  title: string;
  started: boolean;
  needsInitiative?: boolean;
  complete?: boolean;
  canRoll?: boolean;
  rollLabel: string;
  initiativeBusy?: boolean;
  initiativeError?: string;
  onRollOrReset: () => void;
  onResetFight?: () => void;
  onOpenRewards?: () => void;
  onEndCombat: () => void;
  onOpenSpellBook: () => void;
  onOpenAdventureNotes: () => void;
  difficulty?: {
    officialDifficulty: string;
    displayDifficulty: string;
    projectedThreat: string;
    roundsToTpk: number;
    partyHpMax: number;
    hostileDpr: number;
    projectedDpr: number;
    burstFactor: number;
    encounterXp: number;
    lowBudget: number;
    moderateBudget: number;
    highBudget: number;
    monsterSurvivalRounds: number;
    expectedPartyDamageRatio: number;
    roundsToFirstDown: number;
  };
};

/**
 * Top-of-screen combat header.
 *
 * NOTE: This file intentionally owns the name `CombatantHeader` because the
 * route-level view imports it. (It used to be a small "combatant label" widget,
 * which caused a runtime crash when the CombatView passed header props.)
 */
export function CombatantHeader(props: Props) {
  const translateUi = useUiTranslation("dmUi");
  const { title, rollLabel } = props;
  const navigate = useNavigate();
  const isPhone = useIsNarrow("(max-width: 1024px)");

  const compactButton = isPhone
    ? { minWidth: 44, minHeight: 44, padding: "6px 10px" }
    : undefined;
  const iconButton = { width: isPhone ? 44 : 36, height: isPhone ? 44 : 36, padding: 0 };
  const actions = (
    <div
      style={{
        display: "flex",
        gap: isPhone ? 4 : 8,
        alignItems: "center",
        justifyContent: isPhone ? "flex-start" : "flex-end",
        flexWrap: "wrap",
        minWidth: 0,
        whiteSpace: "normal",
        width: "100%",
      }}
    >
      {props.onUndo && (
        <IconButton
          style={iconButton}
          onClick={props.onUndo}
          disabled={!props.undoAvailable || props.undoBusy}
          title={translateUi("Undo last action")}
          aria-label={translateUi("Undo")}
        >
          <IconUndo size={19} />
        </IconButton>
      )}
      {(props.started || props.complete) && props.onResetFight ? (
        <Button
          style={compactButton}
          variant="primary"
          onClick={props.onResetFight}
          title={translateUi("Reset monsters HP and conditions to full")}
        >
          {isPhone ? <IconDice size={18} /> : translateUi("Reset Fight")}
        </Button>
      ) : null}
      {!props.complete && props.canRoll !== false && (!props.started || !props.onResetFight || props.needsInitiative) && (
        <Button
          style={compactButton}
          variant="primary"
          disabled={props.initiativeBusy}
          onClick={props.onRollOrReset}
          title={rollLabel}
        >
          <span
            style={{ display: "inline-flex", alignItems: "center", gap: 8 }}
          >
            <IconDice size={18} title={translateUi("Roll Initiative")} />
            {!isPhone && rollLabel}
          </span>
        </Button>
      )}
      {props.started && !props.complete ? (
        <Button
          style={compactButton}
          variant="danger"
          onClick={props.onEndCombat}
        >
          {translateUi("End")}
        </Button>
      ) : null}
      {props.onOpenRewards && (
        <IconButton style={iconButton} onClick={props.onOpenRewards}
          title={translateUi("Encounter rewards: XP and loot")} aria-label={translateUi("Rewards")}>
          <IconChest size={18} />
        </IconButton>
      )}
      <IconButton style={iconButton} onClick={props.onOpenSpellBook}
        title={translateUi("Spell Book")} aria-label={translateUi("Spell Book")}>
        <IconSpells size={18} />
      </IconButton>
      <IconButton style={iconButton} onClick={props.onOpenAdventureNotes}
        title={translateUi("Adventure Notes")} aria-label={translateUi("Adventure Notes")}>
        <IconNotes size={18} />
      </IconButton>
    </div>
  );

  return (
    <header className="dm-combat-header">
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            flexWrap: "wrap",
            minWidth: 0,
            whiteSpace: "normal",
            width: "100%",
          }}
        >
          <Button
            style={compactButton}
            variant="ghost"
            onClick={() => navigate(props.backTo)}
            title={props.backTitle ?? translateUi("Back")}
          >
            {translateUi("Back")}
          </Button>
          <h1 className="dm-combat-title">{title}</h1>
          {props.difficulty?.displayDifficulty ? (
            <span
              style={{
                fontSize: "var(--fs-subtitle)",
                fontWeight: 900,
                color: theme.colors.muted,
                border: `1px solid ${theme.colors.panelBorder}`,
                background: theme.colors.panelBg,
                padding: "2px 6px",
                borderRadius: 999,
                whiteSpace: "nowrap",
              }}
              title={
                translateUi("Official difficulty: {{value1}}\n", {
                  value1: props.difficulty.officialDifficulty,
                }) +
                translateUi("Damage projection: {{value1}}\n", {
                  value1: props.difficulty.projectedThreat,
                }) +
                translateUi("Party HP: {{value1}}\n", {
                  value1: Math.round(
                    props.difficulty.partyHpMax,
                  ).toLocaleString(),
                }) +
                translateUi("Sustained DPR: {{value1}}\n", {
                  value1: Math.round(
                    props.difficulty.hostileDpr,
                  ).toLocaleString(),
                }) +
                translateUi("Projected DPR: {{value1}}\n", {
                  value1: Math.round(
                    props.difficulty.projectedDpr,
                  ).toLocaleString(),
                }) +
                (props.difficulty.burstFactor > 1
                  ? translateUi("Encounter pressure factor: ×{{value1}}\n", {
                      value1: props.difficulty.burstFactor.toFixed(2),
                    })
                  : "") +
                (Number.isFinite(props.difficulty.monsterSurvivalRounds)
                  ? translateUi(
                      "Estimated monster survival: {{value1}} rounds\n",
                      {
                        value1:
                          props.difficulty.monsterSurvivalRounds.toFixed(1),
                      },
                    )
                  : "") +
                (Number.isFinite(props.difficulty.roundsToFirstDown)
                  ? translateUi(
                      "Estimated first character down: {{value1}} rounds\n",
                      { value1: props.difficulty.roundsToFirstDown.toFixed(1) },
                    )
                  : "") +
                (Number.isFinite(props.difficulty.expectedPartyDamageRatio)
                  ? translateUi("Expected party HP lost: {{value1}}%\n", {
                      value1: Math.round(
                        props.difficulty.expectedPartyDamageRatio * 100,
                      ),
                    })
                  : "") +
                (Number.isFinite(props.difficulty.roundsToTpk)
                  ? translateUi("Rounds to party collapse: {{value1}}", {
                      value1: props.difficulty.roundsToTpk.toFixed(1),
                    })
                  : translateUi("Rounds to party collapse: ∞"))
              }
            >
              {props.difficulty.displayDifficulty}
            </span>
          ) : null}
        </div>
      {actions}
      {props.initiativeError && <div className="dm-combat-alert" role="alert">{translateUi(props.initiativeError)}</div>}
    </header>
  );
}
