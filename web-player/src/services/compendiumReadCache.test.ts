// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
const request = vi.hoisted(() => vi.fn());
vi.mock("@beholden/shared/api/browserClient", () => ({ api: request, CSRF_STORAGE_KEY: "csrf", jsonInit: vi.fn(), resolveAssetUrl: vi.fn() }));
import { api } from "./api";
afterEach(() => { localStorage.clear(); request.mockReset(); vi.useRealTimers(); });
it("shares catalogs across 371 rows, separates rulesets, and isolates returned data", async () => {
  localStorage.setItem("csrf", "large-account");
  request.mockResolvedValue([{ id: "fighter" }]);
  const rows = await Promise.all(Array.from({ length: 371 }, () => api<any[]>("/api/compendium/classes?ruleset=5e")));
  expect(request).toHaveBeenCalledTimes(1);
  rows[0].push({ id: "mutated" });
  expect(rows[1]).toHaveLength(1);
  await api("/api/compendium/classes?ruleset=5.5e");
  expect(request).toHaveBeenCalledTimes(2);
  localStorage.setItem("csrf", "another-account");
  await api("/api/compendium/classes?ruleset=5e");
  expect(request).toHaveBeenCalledTimes(3);
});
it("retries failures, expires results, and invalidates after compendium writes", async () => {
  vi.useFakeTimers(); localStorage.setItem("csrf", "retry-account");
  request.mockRejectedValueOnce(new Error("offline")).mockResolvedValue([]);
  await expect(api("/api/compendium/feats")).rejects.toThrow("offline");
  await api("/api/compendium/feats");
  await api("/api/compendium/feats");
  expect(request).toHaveBeenCalledTimes(2);
  vi.advanceTimersByTime(30_001);
  await api("/api/compendium/feats");
  await api("/api/compendium/feats", { method: "POST" });
  await api("/api/compendium/feats");
  expect(request).toHaveBeenCalledTimes(5);
});

it("shares spell, talent and POST lookup reads without invalidating catalogs or mixing lookup bodies", async () => {
  localStorage.setItem("csrf", "lookups"); request.mockResolvedValue([]);
  await Promise.all(Array.from({ length: 371 }, async () => {
    await api("/api/compendium/classes");
    await api("/api/spells/search?classes=Warlock");
    await api("/api/class-talents/search?kind=invocation");
    await api("/api/compendium/feats/lookup", { method: "POST", body: JSON.stringify({ ids: ["tough"] }) });
  }));
  expect(request).toHaveBeenCalledTimes(4);
  await api("/api/compendium/classes"); expect(request).toHaveBeenCalledTimes(4);
  await api("/api/compendium/feats/lookup", { method: "POST", body: JSON.stringify({ ids: ["alert"] }) });
  expect(request).toHaveBeenCalledTimes(5);
});
