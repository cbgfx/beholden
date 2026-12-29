import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { Button } from "@/ui/Button";

export const MAX_CHARGE_PIPS = 8;

export function ItemChargeStepper({ current, max, disabled, onChange }: {
  current: number;
  max: number;
  disabled?: boolean;
  onChange: (charges: number) => void;
}) {
  const t = useUiTranslation("playerUi");
  const useCharge = t("Use charge");
  const recoverCharge = t("Recover charge");
  const buttonStyle = { minWidth: 30, minHeight: 30, padding: "0 6px" };

  return (
    <>
      <Button variant="ghost" aria-label={useCharge} title={useCharge} style={buttonStyle}
        disabled={disabled || current <= 0} onClick={() => onChange(current - 1)}>
        {"\u2212"}
      </Button>
      <Button variant="ghost" aria-label={recoverCharge} title={recoverCharge} style={buttonStyle}
        disabled={disabled || current >= max} onClick={() => onChange(current + 1)}>
        +
      </Button>
    </>
  );
}
