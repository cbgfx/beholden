// @vitest-environment jsdom
import { act } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { renderHook } from "@beholden/shared/tests/renderHook";
import { useProfileSave } from "@beholden/shared/ui/useProfileSave";
import { AUTH_INVALID_EVENT } from "@beholden/shared/api/browserClient";

afterEach(() => vi.unstubAllGlobals());
it.each([422, 401])("profile saves through the real API client distinguish validation (%s) from expired sessions", async (status) => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: "Current password is incorrect" }), { status, headers: { "Content-Type": "application/json" } })));
  const signedOut = vi.fn(); const onSaved = vi.fn();
  window.addEventListener(AUTH_INVALID_EVENT, signedOut);
  const hook = await renderHook(() => useProfileSave(onSaved));
  try {
    await expect(act(async () => hook.result.save({ currentPassword: "wrong", newPassword: "replacement" }))).rejects.toThrow("Current password is incorrect");
    expect(signedOut).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
    expect(onSaved).not.toHaveBeenCalled();
    expect(hook.result.busy).toBe(false);
  } finally { await hook.unmount(); window.removeEventListener(AUTH_INVALID_EVENT, signedOut); }
});
