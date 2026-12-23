import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { theme, withAlpha } from "@/theme/theme";
import { togglePillStyle } from "@beholden/shared/ui";
import { Input } from "@/ui/Input";
import { splitLeadingNumberAndDetail } from "@/lib/parse/statDetails";
import type { AttackOverridesByMonsterId } from "@/views/CampaignView/monsterPicker/types";
import { MonsterStatblock } from "@beholden/shared/views/statblock/MonsterStatblock";

function cleanDetail(detail: string): string {
  const d = String(detail ?? "").trim();
  if (!d) return "";
  // If the detail already has parentheses (e.g. "(10d8)"), strip them so we don't render "((10d8))".
  if (d.startsWith("(") && d.endsWith(")") && d.length > 2) return d.slice(1, -1).trim();
  return d;
}

export function MonsterPickerDetailPane(props: {
  selectedMonsterPath: string | null;
  compact?: boolean;
  monster: any | null;
  label: string;
  onChangeLabel: (v: string) => void;
  ac: string;
  acDetail: string;
  hp: string;
  hpDetail: string;
  friendly: boolean;
  onChangeAc: (numText: string, detail: string) => void;
  onChangeHp: (numText: string, detail: string) => void;
  onChangeFriendly: (v: boolean) => void;
  attackOverrides: AttackOverridesByMonsterId;
  onChangeAttack: (actionName: string, patch: { toHit?: number; damage?: string; damageType?: string }) => void;
}) {
  const translateUi = useUiTranslation("dmUi");
  const id = props.selectedMonsterPath;
  const disabled = !id;

  return (
    <div style={{ display: "flex", flexDirection: "column", minHeight: 0, minWidth: 0, flex: 1, overflow: "auto" }}>
      <div style={{ paddingBottom: 10 }}>
        <Input value={props.label ?? ""} onChange={(e) => props.onChangeLabel(e.target.value)} placeholder={translateUi("Label")} disabled={disabled} />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: props.compact ? "minmax(0, 1fr)" : "repeat(2, minmax(0, 1fr))", gap: 5, paddingBottom: 10 }}>
        <div style={{ color: theme.colors.text, display: "grid", gridTemplateColumns: "auto minmax(0, 1fr)", gap: 6, alignItems: "center" }}>
          <span style={{ fontWeight: 700 }}>
            {translateUi("Armor Class")}{cleanDetail(props.acDetail) ? ` (${cleanDetail(props.acDetail)})` : ""}:
          </span>
          <Input
            value={props.ac ?? ""}
            onChange={(e) => {
              const next = splitLeadingNumberAndDetail(e.target.value);
              props.onChangeAc(next.numText, next.detail);
            }}
            placeholder={translateUi("AC")}
            disabled={disabled}
          />
        </div>

        <div style={{ color: theme.colors.text, display: "grid", gridTemplateColumns: "auto minmax(0, 1fr)", gap: 6, alignItems: "center" }}>
          <span style={{ fontWeight: 700 }}>
            {translateUi("Hit Points")}{cleanDetail(props.hpDetail) ? ` (${cleanDetail(props.hpDetail)})` : ""}:
          </span>
          <Input
            value={props.hp ?? ""}
            onChange={(e) => {
              const next = splitLeadingNumberAndDetail(e.target.value);
              props.onChangeHp(next.numText, next.detail);
            }}
            placeholder={translateUi("HP")}
            disabled={disabled}
          />
        </div>
      </div>

      <div style={{ display: "flex", alignItems: "center", paddingBottom: 12 }}>
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 2,
            padding: 2,
            borderRadius: 999,
            border: `1px solid ${theme.colors.panelBorder}`,
            background: withAlpha(theme.colors.panelBorder, 0.12),
            opacity: disabled ? 0.5 : 1,
          }}
        >
          <button
            type="button"
            disabled={disabled}
            onClick={() => props.onChangeFriendly(false)}
            style={{
              ...togglePillStyle(!props.friendly, theme.colors.red, theme.colors.panelBorder, theme.colors.muted),
              minWidth: 82,
              border: "none",
              cursor: disabled ? "not-allowed" : "pointer",
            }}
          >
            {translateUi("Hostile")}
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => props.onChangeFriendly(true)}
            style={{
              ...togglePillStyle(props.friendly, theme.colors.green, theme.colors.panelBorder, theme.colors.muted),
              minWidth: 82,
              border: "none",
              cursor: disabled ? "not-allowed" : "pointer",
            }}
          >
            {translateUi("Friendly")}
          </button>
        </div>
      </div>

      <div style={{ flex: 1, minHeight: 0, overflow: "auto", paddingRight: 6 }}>
        <MonsterStatblock
          monster={props.monster}
          hideSummary
          attackOverrides={id ? props.attackOverrides[id] : undefined}
          onChangeAttack={props.onChangeAttack}
        />
      </div>
    </div>
  );
}
