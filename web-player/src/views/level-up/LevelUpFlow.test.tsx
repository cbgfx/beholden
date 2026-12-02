// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LevelUpFlow } from "./LevelUpFlow";
import { LevelUpSelectionReview } from "./LevelUpSelectionReview";

vi.mock("@beholden/shared/i18n/useUiTranslation", () => ({ useUiTranslation: () => (text: string) => text }));
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
function button(text: string) { return [...host.querySelectorAll("button")].find((element) => element.textContent === text)!; }
async function click(text: string) { await act(async () => button(text).click()); }

it("preserves mounted choices across review/back and only applies on the final action", async () => {
  const confirm = vi.fn();
  function Harness() {
    const [chosen, setChosen] = useState(false);
    return <LevelUpFlow classReady blockers={chosen ? [] : ["Choose a spell"]} saving={false} onConfirm={confirm} onCancel={vi.fn()} confirmLabel="Apply level"
      classStep={<p>Class options</p>}
      choicesStep={<input aria-label="Spell" type="checkbox" checked={chosen} onChange={(event) => setChosen(event.target.checked)} />}
      reviewStep={<p>{chosen ? "Fire Bolt" : "No spell selected"}</p>} />;
  }
  await act(async () => root.render(<Harness />));
  await click("2. Choices");
  const input = host.querySelector<HTMLInputElement>("input")!;
  expect(button("Review changes").disabled).toBe(true);
  await act(async () => input.click());
  await click("Review changes");
  expect(confirm).not.toHaveBeenCalled();
  expect(host.querySelector("h2")?.textContent).toBe("Review");
  expect(document.activeElement).toBe(host.querySelector("h2"));
  await click("← Back");
  expect(host.querySelector("input")).toBe(input);
  expect(input.checked).toBe(true);
  await click("Review changes");
  await click("Apply level");
  expect(confirm).toHaveBeenCalledOnce();
});

it("blocks review confirmation after requirements change and disables navigation while saving", async () => {
  const confirm = vi.fn();
  const render = async (classReady: boolean, blockers: string[], saving = false) => act(async () => root.render(
    <LevelUpFlow classReady={classReady} blockers={blockers} saving={saving} onConfirm={confirm} onCancel={vi.fn()} confirmLabel="Apply level"
      classStep={null} choicesStep={null} reviewStep={null} />,
  ));
  await render(false, ["Loading options"]);
  expect(button("Next →").disabled).toBe(true);
  await click("3. Review");
  await click("Apply level");
  expect(confirm).not.toHaveBeenCalled();
  expect(host.textContent).toContain("Loading options");
  await render(true, []);
  expect(button("Apply level").disabled).toBe(false);
  await render(true, ["Finish feat choices"]);
  expect(button("Apply level").disabled).toBe(true);
  await render(true, [], true);
  expect([...host.querySelectorAll("button")].every((element) => element.disabled)).toBe(true);
  await render(true, []);
  await click("Apply level");
  expect(confirm).toHaveBeenCalledOnce();
});

it("reviews named replacements and retains repeated invocation selections", async () => {
  await act(async () => root.render(<LevelUpSelectionReview groups={[
    { title: "Cantrips", previous: ["cold"], selected: ["fire"], options: [{ id: "cold", name: "Ray of Frost" }, { id: "fire", name: "Fire Bolt" }] },
    { title: "Invocations", selected: ["repeat", "repeat"], options: [{ id: "repeat", name: "Repeatable Invocation" }] },
    { title: "Unused choice", selected: [] },
  ]} />));
  expect(host.textContent).toContain("Ray of Frost → Fire Bolt");
  expect(host.textContent).toContain("Repeatable Invocation, Repeatable Invocation");
  expect(host.textContent).not.toContain("Unused choice");
});
