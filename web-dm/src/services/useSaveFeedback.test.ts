// @vitest-environment jsdom
import { act } from "react";
import { expect, it, vi } from "vitest";
import { renderHook } from "@beholden/shared/tests/renderHook";
import { useSaveFeedback } from "./useSaveFeedback";
import { SAVE_FEEDBACK_EVENT, type SaveFeedback } from "@beholden/shared/api/browserClient";
it("keeps overlapping saves pending and does not hide a failed save behind an unrelated success", async () => {
  vi.useFakeTimers();
  try {
    const hook = await renderHook(useSaveFeedback);
    const send = (detail: SaveFeedback) => act(() => { window.dispatchEvent(new CustomEvent(SAVE_FEEDBACK_EVENT, { detail })); });
    send({ id: 1, path: "/api/notes/a", phase: "saving" });
    send({ id: 2, path: "/api/notes/b", phase: "saving" });
    send({ id: 1, path: "/api/notes/a", phase: "failed", message: "offline" });
    expect(hook.result.status).toBe("saving");
    send({ id: 2, path: "/api/notes/b", phase: "saved" });
    expect(hook.result.status).toBe("failed"); expect(hook.result.message).toBe("offline");
    await act(async () => vi.advanceTimersByTimeAsync(5000));
    expect(hook.result.status).toBe("failed");
    send({ id: 3, path: "/api/notes/a", phase: "saving" });
    send({ id: 3, path: "/api/notes/a", phase: "saved" });
    expect(hook.result.status).toBe("saved");
    await act(async () => vi.advanceTimersByTimeAsync(3000));
    expect(hook.result.status).toBe("idle");
  } finally { vi.useRealTimers(); }
});
