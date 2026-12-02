// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CreatorNavigation, NavButtons, StepHeader } from "./CharacterCreatorParts";
import { renderBiographyFromContext } from "../steps/CharacterCreatorBiographyStep";
import { renderClassFeatSingleChoicePanel } from "../steps/CharacterCreatorPanelHelpers";
import type { CharacterCreatorStepRenderContext } from "../steps/CharacterCreatorStepContext";
import type { Step } from "../utils/CharacterCreatorFormUtils";

vi.mock("@beholden/shared/i18n/useUiTranslation", () => ({
  useUiTranslation: () => (text: string) => text,
  UiText: ({ text }: { text: string }) => text,
}));
vi.mock("@beholden/shared/ui", async (original) => ({
  ...await original<typeof import("@beholden/shared/ui")>(),
  WysiwygNoteEditor: ({ value, onChange }: { value: string; onChange: (value: string) => void }) => <textarea value={value} onChange={(event) => onChange(event.target.value)} />,
}));
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
async function click(text: string) { await act(async () => [...host.querySelectorAll("button")].find((button) => button.textContent === text)!.click()); }

it("preserves biography when moving to assignment and back through wizard navigation", async () => {
  function Harness() {
    const [step, setStep] = useState<Step>(11);
    const [biography, setBiography] = useState("");
    return <CreatorNavigation value={{ step, setStep, isEditing: false }}>
      {step === 11 ? renderBiographyFromContext({ form: { biography }, setField: (_key, value) => setBiography(String(value)) } as CharacterCreatorStepRenderContext).main
        : <><p>Assign</p><NavButtons /></>}
    </CreatorNavigation>;
  }
  await act(async () => root.render(<Harness />));
  await act(async () => {
    const textarea = host.querySelector("textarea")!;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(textarea, "An unfinished history");
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await click("Next →");
  expect(host.textContent).toContain("Assign");
  await click("← Back");
  expect(host.querySelector("textarea")!.value).toBe("An unfinished history");
});

it("keeps edit mode from navigating back into the locked ruleset and respects each step's gate", async () => {
  const setStep = vi.fn();
  await act(async () => root.render(<CreatorNavigation value={{ step: 2, isEditing: true, setStep }}><NavButtons nextDisabled /></CreatorNavigation>));
  const [back, next] = [...host.querySelectorAll("button")];
  expect(back.disabled).toBe(true);
  expect(next.disabled).toBe(true);
  await act(async () => { back.click(); next.click(); });
  expect(setStep).not.toHaveBeenCalled();
});

it("allows changing a completed single class choice without losing its option labels", async () => {
  function Harness() {
    const [selected, setSelected] = useState("a");
    return renderClassFeatSingleChoicePanel({ choice: { featureName: "Training", featGroup: "Style", options: [{ id: "a", name: "Archery" }, { id: "b", name: "Defense" }] }, selectedId: selected, getChoiceLabel: (name) => name, getOptionLabel: (name) => name, onSelect: setSelected });
  }
  await act(async () => root.render(<Harness />));
  await click("Defense");
  expect(host.textContent).toContain("1 / 1");
  expect([...host.querySelectorAll("button")].find((button) => button.textContent === "Defense")!.getAttribute("aria-pressed")).toBe("true");
});

it("ticks only finished steps, even after skipping ahead", async () => {
  await act(async () => root.render(<StepHeader current={5} onStepClick={vi.fn()} incomplete={new Set([3, 8])} />));
  expect([...host.querySelectorAll("button")].slice(0, 5).map((button) => button.textContent)).toEqual([
    "\u2713 Ruleset", "\u2713 Class", "3. Species", "\u2713 Background", "5. Ability Scores",
  ]);
});
