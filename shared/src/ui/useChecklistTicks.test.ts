// @vitest-environment jsdom
import { act } from "react";
import { expect, it, vi } from "vitest";
import { deferred, renderHook } from "../tests/renderHook";
import { useChecklistTicks } from "./useChecklistTicks";

const note = { id: "n", text: "- [ ] A\n- [ ] B" };

it("builds quick ticks on each other and saves them one after another", async () => {
  const first = deferred<void>();
  const save = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue(undefined);
  const hook = await renderHook(() => useChecklistTicks(save));
  let done!: Promise<unknown>;
  await act(async () => { done = Promise.all([hook.result.tick(note, 0, true), hook.result.tick(note, 1, true)]); });
  expect(save.mock.calls).toEqual([["n", "- [x] A\n- [ ] B"]]);
  expect(hook.result.textOf(note)).toBe("- [x] A\n- [x] B");
  await act(async () => { first.resolve(undefined); await done; });
  expect(save).toHaveBeenLastCalledWith("n", "- [x] A\n- [x] B");
  // The stored note is what counts again as soon as it changes.
  expect(hook.result.textOf({ id: "n", text: "- [ ] New" })).toBe("- [ ] New");
});

it("takes a tick back and reports it when the save fails", async () => {
  const hook = await renderHook(() => useChecklistTicks(vi.fn().mockRejectedValue(new Error("offline"))));
  await act(async () => { await expect(hook.result.tick(note, 0, true)).rejects.toThrow("offline"); });
  expect(hook.result.textOf(note)).toBe(note.text);
});
