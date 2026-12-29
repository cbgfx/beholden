// @vitest-environment jsdom
import * as dice from "@beholden/shared/domain/dice";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CombatOrderPanel } from "./panels/CombatOrderPanel";
import { CombatantHeader } from "./components/CombatantHeader";
import { CombatRosterHeader } from "../CombatRosterView/components/CombatRosterHeader";
import { CombatDeltaControls } from "./components/CombatDeltaControls";
vi.mock("@beholden/shared/i18n/useUiTranslation", () => ({
  useUiTranslation: () => (source: string) => source,
}));
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({
    matches: true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
it("retains the complete roster title and a working Back action on compact screens", async () => {
  const name = "Combat Roster: An exceptionally long encounter name";
  const router = createMemoryRouter([
    {
      path: "/",
      element: (
        <CombatRosterHeader title={name} backTo="/campaign" totalXp={1234} />
      ),
    },
    { path: "/campaign", element: <div>Campaign</div> },
  ]);
  await act(async () => root.render(<RouterProvider router={router} />));
  expect(host.textContent).toContain(name);
  const title = [...host.querySelectorAll("h1")].find(
    (element) => element.textContent === name,
  )!;
  expect(title.style.overflowWrap).toBe("anywhere");
  await act(async () =>
    host
      .querySelector<HTMLButtonElement>('button[title="Back to Campaign"]')!
      .click(),
  );
  expect(router.state.location.pathname).toBe("/campaign");
});
it("keeps initiative, rewards, spells and notes available in the compact combat header", async () => {
  const roll = vi.fn();
  const undo = vi.fn();
  const rewards = vi.fn();
  const spells = vi.fn();
  const notes = vi.fn();
  const router = createMemoryRouter([
    {
      path: "/",
      element: (
        <CombatantHeader
          title="A very long combat name"
          backTo="/roster"
          started={false}
          rollLabel="Roll Initiative"
          onRollOrReset={roll}
          onUndo={undo}
          undoAvailable
          onOpenRewards={rewards}
          onOpenSpellBook={spells}
          onOpenAdventureNotes={notes}
          onEndCombat={vi.fn()}
        />
      ),
    },
  ]);
  await act(async () => root.render(<RouterProvider router={router} />));
  const buttons = [...host.querySelectorAll("button")];
  for (const label of ["Undo", "Rewards", "Spell Book", "Adventure Notes"]) {
    const action = buttons.find((button) => button.getAttribute("aria-label") === label)!;
    expect(action.textContent?.trim()).toBe("");
    expect(action.querySelector("svg")).not.toBeNull();
    await act(async () => action.click());
  }
  expect(undo).toHaveBeenCalledOnce();
  const initiative = buttons.find(
    (button) => button.title === "Roll Initiative",
  )!;
  expect(initiative.textContent?.trim()).toBe("");
  await act(async () => initiative.click());
  expect(roll).toHaveBeenCalledOnce();
  expect(rewards).toHaveBeenCalledOnce();
  expect(spells).toHaveBeenCalledOnce();
  expect(notes).toHaveBeenCalledOnce();
});
it("retains damage, healing, conditions and bulk callbacks with the compact controls", async () => {
  const damage = vi.fn();
  const heal = vi.fn();
  const conditions = vi.fn();
  const bulk = vi.fn();
  const change = vi.fn();
  await act(async () =>
    root.render(
      <CombatDeltaControls
        value="12"
        onChange={change}
        onApplyDamage={damage}
        onApplyHeal={heal}
        onOpenConditions={conditions}
        onToggleBulkMode={bulk}
      />,
    ),
  );
  for (const title of [
    "Apply damage",
    "Apply heal",
    "Conditions",
    "Bulk Damage - select multiple targets",
  ])
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>(`button[title="${title}"]`)!
        .click(),
    );
  expect(damage).toHaveBeenCalledOnce();
  expect(heal).toHaveBeenCalledOnce();
  expect(conditions).toHaveBeenCalledOnce();
  expect(bulk).toHaveBeenCalledOnce();
  const input = host.querySelector("input")!;
  await act(async () =>
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    ),
  );
  expect(damage).toHaveBeenCalledTimes(2);
  await act(async () =>
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    ),
  );
  expect(change).toHaveBeenCalledWith("");
});
it("does not focus the mobile math field when selecting a target or applying damage", async () => {
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    callback(0);
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  await act(async () =>
    root.render(
      <CombatDeltaControls
        targetId="target"
        value="12"
        onChange={vi.fn()}
        onApplyDamage={vi.fn()}
        onApplyHeal={vi.fn()}
      />,
    ),
  );
  const input = host.querySelector("input")!;
  expect(document.activeElement).not.toBe(input);
  await act(async () =>
    host
      .querySelector<HTMLButtonElement>('button[title="Apply damage"]')!
      .click(),
  );
  expect(document.activeElement).not.toBe(input);
});

it("shows the roll live, retains it on target changes, and applies that exact value for damage and healing", async () => {
  const evaluate = vi.spyOn(dice, "evaluateDiceExpr").mockReturnValueOnce(11).mockReturnValueOnce(12);
  const damage = vi.fn(), heal = vi.fn(), change = vi.fn();
  const render = async (value: string, targetId: string) => act(async () => root.render(
    <CombatDeltaControls value={value} targetId={targetId} onChange={change} onApplyDamage={damage} onApplyHeal={heal} />,
  ));
  await render("2d6+3", "first");
  expect(host.querySelector("output")?.textContent).toBe("11");
  expect(host.querySelector("input")?.value).toBe("2d6+3");
  expect(host.querySelector('button[title="Roll dice"]')).toBeNull();
  await render("2d6+3", "second");
  expect(evaluate).toHaveBeenCalledTimes(1);
  await act(async () => host.querySelector<HTMLButtonElement>('button[title="Apply damage"]')!.click());
  await act(async () => host.querySelector<HTMLButtonElement>('button[title="Apply heal"]')!.click());
  await act(async () => host.querySelector("input")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  expect(damage.mock.calls).toEqual([["11"], ["11"]]);
  expect(heal).toHaveBeenCalledWith("11");
  expect(change).not.toHaveBeenCalled();
  expect(evaluate).toHaveBeenCalledTimes(1);
  await render("2d6+4", "second");
  expect(host.querySelector("output")?.textContent).toBe("12");
});
it.each([["(8+4)/2", "6"], ["+2d1+3", "+5"], ["-2d1+3", "-5"], ["2d1-2", "0"], ["2d1+", null]])(
  "calculates math, signed and zero rolls live, without applying incomplete expressions: %s", async (value, result) => {
    const damage = vi.fn();
    await act(async () => root.render(<CombatDeltaControls value={value!} onChange={vi.fn()} onApplyDamage={damage} onApplyHeal={vi.fn()} />));
    expect(host.querySelector("output")?.textContent).toBe(result ?? "\u2014");
    await act(async () => host.querySelector<HTMLButtonElement>('button[title="Apply damage"]')!.click());
    expect(damage.mock.calls).toEqual(result === null ? [] : [[result]]);
  },
);

it.each([true, false])("adds reinforcements from the Initiative title bar without resetting the fight (compact: %s)", async compact => {
  vi.stubGlobal("matchMedia", () => ({ matches: compact, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const add = vi.fn(), roll = vi.fn(), reset = vi.fn();
  const router = createMemoryRouter([{ path: "/", element: <><CombatantHeader title="Round three" backTo="/roster" started needsInitiative
    rollLabel="Roll Initiative" onRollOrReset={roll} onResetFight={reset}
    onEndCombat={vi.fn()} onOpenSpellBook={vi.fn()} onOpenAdventureNotes={vi.fn()} />
    <CombatOrderPanel combatants={[]} playersById={{}} activeId={null} targetId={null}
      onSelectTarget={vi.fn()} onSetInitiative={vi.fn()} onToggleReaction={vi.fn()} onAddMonsters={add} />
    </> }]);
  await act(async () => root.render(<RouterProvider router={router} />));
  const button = host.querySelector<HTMLButtonElement>('button[aria-label="Add monsters"]')!;
  expect(button).not.toBeNull();
  expect(button.textContent).toBe("");
  expect(button.querySelectorAll("svg")).toHaveLength(2);
  await act(async () => button.click());
  expect(host.querySelector("[data-initiative-list]")).not.toBeNull();
  expect(add).toHaveBeenCalledOnce();
  expect(reset).not.toHaveBeenCalled();
  expect(roll).not.toHaveBeenCalled();
  await act(async () => host.querySelector<HTMLButtonElement>('button[title="Roll Initiative"]')!.click());
  expect(roll).toHaveBeenCalledOnce();
  expect(reset).not.toHaveBeenCalled();
});
