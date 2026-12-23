// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { RefetchFailureNotice } from "./RefetchFailureNotice";
import { clearRefetchFailure, reportRefetchFailure } from "./refetchFailures";

vi.mock("../i18n/useUiTranslation", () => ({ useUiTranslation: () => (source: string) => source }));

it("appears only while something failed, and tries every failed reload again", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  await act(async () => root.render(<RefetchFailureNotice />));
  expect(host.textContent).toBe("");
  const retries = [vi.fn(), vi.fn()];
  await act(async () => retries.forEach(reportRefetchFailure));
  expect(host.querySelector('[role="status"]')?.textContent).toContain("may be out of date");
  await act(async () => host.querySelector("button")!.click());
  for (const retry of retries) expect(retry).toHaveBeenCalledTimes(1);
  await act(async () => retries.forEach(clearRefetchFailure));
  expect(host.textContent).toBe("");
  await act(async () => root.unmount());
});
