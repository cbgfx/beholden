import { createContext, useContext } from "react";
import type { Step } from "../utils/CharacterCreatorFormUtils";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { Button } from "@/ui/Button";
import { StepTab } from "@/ui/StepTab";

export { SpellPicker } from "./CharacterCreatorSpellPicker";
export { ItemPicker } from "./CharacterCreatorItemPicker";

export function StepHeader({ current, onStepClick, isEditing, action, incomplete }: { current: number; onStepClick: (s: number) => void; isEditing?: boolean; action?: React.ReactNode; incomplete: ReadonlySet<number> }) {
  const translateUi = useUiTranslation("playerUi");
  const steps = ["Ruleset", "Class", "Species", "Background", "Ability Scores", "Class Details", "Skills", "Spells", "Stats", "Identity", "Biography", "Assign"];
  return (
    <div className="character-creator-stepbar">
      <div className="character-creator-steps">
        {steps.map((label, i) => {
        const n = i + 1;
        if (isEditing && n === 1) return null;
        const active = n === current;
        // Passing a step isn't finishing it: the step buttons can skip ahead.
        const done = n < current && !incomplete.has(n);
        return (
          <StepTab key={n} active={active} done={done} onClick={() => onStepClick(n)}>
            {done ? "✓ " : `${n}. `}
            {translateUi(label)}
          </StepTab>
        );
        })}
      </div>
      {action ? <div className="character-creator-step-action">{action}</div> : null}
    </div>
  );
}

export const CreatorNavigation = createContext<{
  step: Step;
  isEditing: boolean;
  setStep: (step: Step) => void;
} | null>(null);

export function NavButtons({ nextDisabled = false }: { nextDisabled?: boolean }) {
  const translateUi = useUiTranslation("playerUi");
  const navigation = useContext(CreatorNavigation);
  if (!navigation) throw new Error("Creator navigation is missing");
  const { step, isEditing, setStep } = navigation;
  return (
    <div style={{ display: "flex", gap: 10, marginTop: 24, justifyContent: "space-between" }}>
      <Button type="button" variant="ghost" onClick={() => setStep((step - 1) as Step)} disabled={step === (isEditing ? 2 : 1)}>
        {translateUi("\u2190 Back")}
      </Button>
      <Button type="button" variant="primary" onClick={() => setStep((step + 1) as Step)} disabled={nextDisabled}>
        {translateUi("Next \u2192")}
      </Button>
    </div>
  );
}
