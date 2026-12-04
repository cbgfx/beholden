// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { InitiativeInput } from "./panels/CombatOrderPanel/components/InitiativeInput";

it("tabs directly between initiative inputs and commits once when Enter leaves the field", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const commit = vi.fn();
  try {
    await act(async () => root.render(<div data-initiative-list><InitiativeInput value={10} onCommit={commit}/><button>Row action</button><InitiativeInput value={null} onCommit={commit}/></div>));
    const [first, second] = host.querySelectorAll("input");
    await act(async () => { first!.focus(); first!.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true })); });
    expect(document.activeElement).toBe(second);
    expect(commit).not.toHaveBeenCalled();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(second, "14");
      second!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { second!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
    expect(commit).toHaveBeenCalledExactlyOnceWith(14);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
