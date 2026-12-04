// @vitest-environment jsdom
import { beforeEach, afterEach, expect, it, vi } from "vitest";

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { deferred } from "@beholden/shared/tests/renderHook";
const harness = vi.hoisted(() => ({ raw: vi.fn(), api: vi.fn() }));
vi.mock("@beholden/shared/api/browserClient", () => ({
  apiRaw: harness.raw, api: harness.api, AUTH_INVALID_EVENT: "beholden:auth-invalid", CSRF_STORAGE_KEY: "beholden_csrf",
}));
import { AuthProvider, useAuth, type AuthUser } from "@beholden/shared/ui/AuthContext";

const user: AuthUser = { id: "1", username: "test", name: "Test", isAdmin: false, hasDmAccess: false, textScale: 1 };
async function renderAuth() {
  const host = document.createElement("div"); document.body.appendChild(host);
  const root = createRoot(host); roots.push({ root, host });
  function Consumer() { current = useAuth(); return null; }
  let current!: ReturnType<typeof useAuth>;
  await act(async () => { root.render(createElement(AuthProvider, null, createElement(Consumer))); });
  return { get result() { return current; } };
}
const roots: Array<{ root: Root; host: HTMLDivElement }> = [];
beforeEach(() => {
  harness.raw.mockReset(); harness.api.mockReset().mockResolvedValue({});
  localStorage.clear(); localStorage.setItem("beholden_token", "old");
});
afterEach(async () => {
  for (const { root, host } of roots.splice(0)) { await act(async () => root.unmount()); host.remove(); }
  localStorage.clear();
});

it("a late verification cannot restore a logged-out user", async () => {
  const request = deferred<unknown>(); harness.raw.mockReturnValue(request.promise);
  const auth = await renderAuth();
  act(() => auth.result.logout());
  await act(async () => { request.resolve({ ...user, csrfToken: "stale-proof" }); });
  expect(auth.result.user).toBeNull(); expect(localStorage.getItem("beholden_token")).toBeNull();
  expect(localStorage.getItem("beholden_csrf")).toBeNull();
});

it("a current verification establishes both the user and its session proof", async () => {
  harness.raw.mockResolvedValue({ ...user, csrfToken: "current-proof" });
  const auth = await renderAuth();
  expect(auth.result.user).toMatchObject(user);
  expect(localStorage.getItem("beholden_csrf")).toBe("current-proof");
  expect(auth.result.isLoading).toBe(false);
});

it("an older verification cannot overwrite a newer session proof", async () => {
  const request = deferred<unknown>(); harness.raw.mockReturnValue(request.promise);
  const auth = await renderAuth();
  act(() => auth.result.updateUser(user, "new-proof"));
  await act(async () => { request.resolve({ ...user, name: "Old profile", csrfToken: "old-proof" }); });
  expect(auth.result.user).toEqual(user);
  expect(localStorage.getItem("beholden_csrf")).toBe("new-proof");
});
it("a stale authorization error cannot discard a newer profile/token", async () => {
  const request = deferred<unknown>(); harness.raw.mockReturnValue(request.promise);
  const auth = await renderAuth();
  act(() => auth.result.updateUser(user, "new"));
  await act(async () => { request.reject({ status: 401 }); });
  expect(auth.result.user).toEqual(user); expect(localStorage.getItem("beholden_csrf")).toBe("new");
});
it("discards a leftover bearer token without sending it, and clears credentials on authorization rejection", async () => {
  // The server no longer accepts bearer tokens, so one left by an old build is dropped, never migrated.
  localStorage.setItem("beholden_csrf", "proof");
  harness.raw.mockRejectedValueOnce(new Error("offline"));
  const auth = await renderAuth();
  expect(localStorage.getItem("beholden_token")).toBeNull();
  expect(harness.raw).toHaveBeenCalledTimes(1);
  expect(harness.raw).toHaveBeenCalledWith("/api/auth/me");
  // A network failure is not a rejection: the session proof survives it.
  expect(localStorage.getItem("beholden_csrf")).toBe("proof");
  act(() => window.dispatchEvent(new Event("beholden:auth-invalid")));
  expect(localStorage.getItem("beholden_csrf")).toBeNull();
  expect(auth.result.isLoading).toBe(false);
});
it("a pending login cannot undo logout", async () => {
  localStorage.removeItem("beholden_token");
  harness.raw.mockRejectedValueOnce({ status: 401 });
  const auth = await renderAuth();
  const request = deferred<unknown>(); harness.raw.mockReturnValueOnce(request.promise);
  let login!: Promise<void>;
  act(() => { login = auth.result.login("test", "password"); auth.result.logout(); });
  await act(async () => { request.resolve({ csrfToken: "late", user }); await login; });
  expect(auth.result.user).toBeNull(); expect(localStorage.getItem("beholden_csrf")).toBeNull();
});
it("an authenticated API rejection signs the current tab out", async () => {
  localStorage.removeItem("beholden_token"); harness.raw.mockResolvedValue(user);
  const auth = await renderAuth(); expect(auth.result.user).toEqual(user);
  act(() => window.dispatchEvent(new Event("beholden:auth-invalid")));
  expect(auth.result.user).toBeNull(); expect(localStorage.getItem("beholden_token")).toBeNull();
});

it("revalidates the account when another tab switches the shared cookie session", async () => {
  harness.raw.mockResolvedValueOnce({ ...user, csrfToken: "first-proof" });
  const auth = await renderAuth();
  const request = deferred<unknown>(); harness.raw.mockReturnValueOnce(request.promise);
  act(() => {
    localStorage.setItem("beholden_csrf", "second-proof");
    window.dispatchEvent(new StorageEvent("storage", { key: "beholden_csrf", newValue: "second-proof" }));
  });
  expect(auth.result.user).toBeNull();
  expect(auth.result.isLoading).toBe(true);
  const second = { ...user, id: "2", username: "second" };
  await act(async () => request.resolve({ ...second, csrfToken: "second-proof" }));
  expect(auth.result.user).toMatchObject(second);
  expect(auth.result.isLoading).toBe(false);
});

it("a late cross-tab verification cannot undo a later logout", async () => {
  harness.raw.mockResolvedValueOnce(user);
  const auth = await renderAuth();
  const request = deferred<unknown>(); harness.raw.mockReturnValueOnce(request.promise);
  act(() => window.dispatchEvent(new StorageEvent("storage", { key: "beholden_csrf", newValue: "new-proof" })));
  act(() => window.dispatchEvent(new StorageEvent("storage", { key: "beholden_csrf", newValue: null })));
  await act(async () => request.resolve({ ...user, csrfToken: "stale-proof" }));
  expect(auth.result.user).toBeNull();
  expect(localStorage.getItem("beholden_csrf")).not.toBe("stale-proof");
});

it("retires the current account when another tab clears browser storage", async () => {
  harness.raw.mockResolvedValueOnce(user);
  const auth = await renderAuth();
  act(() => window.dispatchEvent(new StorageEvent("storage", { key: null })));
  expect(auth.result.user).toBeNull();
});
