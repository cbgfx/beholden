import type React from "react";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { C } from "@/lib/theme";
import { ChoiceBtn } from "./LevelUpParts";
import type { InvocationFeatChoiceEntry } from "@/domain/character/invocationFeatChoices";

export function GrantedFeatChoicesSection({ choices, selectedOptions, setSelectedOptions, accentColor }: {
  choices: InvocationFeatChoiceEntry[];
  selectedOptions: Record<string, string[]>;
  setSelectedOptions: React.Dispatch<React.SetStateAction<Record<string, string[]>>>;
  accentColor: string;
}) {
  const translateUi = useUiTranslation("playerUi");
  return <>
        {choices.filter((choice) => !choice.readOnly).map((choice) => {
          const selected = selectedOptions[choice.key] ?? [];
          return (
            <div key={choice.key}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, gap: 8, flexWrap: "wrap" }}>
                <div style={{ fontSize: "var(--fs-medium)", fontWeight: 800, color: "#fff" }}>{translateUi(choice.title)} <span style={{ color: C.muted }}>({choice.sourceLabel})</span></div>
                <div style={{ fontSize: "var(--fs-small)", color: selected.length >= choice.count ? accentColor : C.muted }}>{selected.length} / {choice.count}</div>
              </div>
              {choice.replacement ? <div style={{ color: C.muted, marginBottom: 8 }}>Replacing this choice is optional. Keep the current selection to continue.</div> : null}
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {choice.options.map((option) => {
                  const active = selected.includes(option.id);
                  const blocked = !active && selected.length >= choice.count;
                  return <ChoiceBtn key={option.id} active={active} onClick={() => {
                    if (blocked) return;
                    setSelectedOptions((prev) => {
                      const current = prev[choice.key] ?? [];
                      const next = current.includes(option.id) ? current.filter((id) => id !== option.id) : [...current, option.id];
                      return { ...prev, [choice.key]: next };
                    });
                  }}>{option.name}</ChoiceBtn>;
                })}
              </div>
              {choice.options.length === 0 ? <div style={{ marginTop: 8, fontSize: "var(--fs-small)", color: C.muted }}>{translateUi("No eligible feats found.")}</div> : null}
            </div>
          );
        })}

  </>;
}
