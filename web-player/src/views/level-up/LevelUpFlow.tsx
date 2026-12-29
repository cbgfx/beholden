import { useEffect, useRef, useState, type ReactNode } from "react";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { C } from "@/lib/theme";
import { Button } from "@/ui/Button";
import { StepTab } from "@/ui/StepTab";

/** Keep every pane mounted so navigation preserves control state and pending reads. */
export function LevelUpFlow(props: {
  classStep: ReactNode;
  choicesStep: ReactNode;
  reviewStep: ReactNode;
  classReady: boolean;
  blockers: string[];
  saving: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  confirmLabel: string;
}) {
  const t = useUiTranslation("playerUi");
  const [step, setStep] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const labels = [t("Class"), t("Choices"), t("Review")];
  const ready = props.classReady && props.blockers.length === 0;
  useEffect(() => { heading.current?.focus(); }, [step]);
  return <>
    <nav aria-label={t("Level-up progress")} style={{ display: "flex", gap: 2, flexWrap: "wrap", marginBottom: 12, padding: 4, borderRadius: "var(--radius-panel)", background: "var(--chrome)" }}>
      {labels.map((label, index) => <StepTab key={index} active={step === index} disabled={props.saving} onClick={() => setStep(index)}>
        {index + 1}. {label}
      </StepTab>)}
    </nav>
    <h2 ref={heading} tabIndex={-1} style={{ margin: 0, fontSize: "var(--fs-title)", outline: "none" }}>{labels[step]}</h2>
    <p role="status" style={{ margin: "2px 0 12px", color: C.muted, fontSize: "var(--fs-subtitle)" }}>
      {ready ? t("Ready to review and apply.") : t("{{value1}} requirements remaining", { value1: props.blockers.length || 1 })}
    </p>
    {[props.classStep, props.choicesStep, props.reviewStep].map((pane, index) => <div key={index} hidden={step !== index}>{pane}</div>)}
    {step > 0 && props.blockers.length > 0 && <div role="status" style={{ color: C.text }}>
      <strong>{t("Before you can level up:")}</strong>
      <ul>{props.blockers.map((message) => <li key={message}>{message}</li>)}</ul>
    </div>}
    <div style={{ marginTop: 16, display: "flex", gap: 10, flexWrap: "wrap" }}>
      <Button variant="ghost" disabled={props.saving} onClick={props.onCancel}>{t("Cancel")}</Button>
      {step > 0 && <Button variant="ghost" disabled={props.saving} onClick={() => setStep(step - 1)}>{t("\u2190 Back")}</Button>}
      {step < 2 ? <Button variant="primary" disabled={props.saving || (step === 0 ? !props.classReady : !ready)} onClick={() => setStep(step + 1)}>
        {step === 1 ? t("Review changes") : t("Next \u2192")}
      </Button> : <Button variant="primary" disabled={props.saving || !ready} onClick={() => { if (ready && !props.saving) props.onConfirm(); }}>
        {props.saving ? t("Saving\u2026") : props.confirmLabel}
      </Button>}
    </div>
  </>;
}
